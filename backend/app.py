"""
YEN NEETHI 2K2VI - Registration backend (Flask + MySQL)

Run:   python app.py
Needs: pip install flask flask-cors mysql-connector-python

On start it AUTOMATICALLY creates the database `yen_neethi` and 3 tables:
  1. teams            -> team_id, college_name, registration_type, overall_eligible
  2. student_details  -> team_id, team_leader_name, event_name, student_name, phone, email
  3. payments         -> team_id, screenshot, no_of_events, no_of_students, total_amount, payment_status
team_id is the key that connects all three tables.
Open phpMyAdmin (XAMPP/WAMP) -> database `yen_neethi` to see the data.
"""
import os
import re
import json
import random
import string
from datetime import datetime, timezone
from flask import Flask, request, jsonify
from flask_cors import CORS
import mysql.connector
from mysql.connector import Error

# ------------------------- CONFIG (edit or set env vars) -------------------------
DB_CONFIG = {
    "host": os.environ.get("DB_HOST", "localhost"),
    "port": int(os.environ.get("DB_PORT", "3306")),
    "user": os.environ.get("DB_USER", "root"),        # XAMPP / WAMP default
    "password": os.environ.get("DB_PASSWORD", ""),    # XAMPP default is empty
}
DB_NAME = os.environ.get("DB_NAME", "yen_neethi")
UPLOAD_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "uploads")
CORE_NEED = 4              # events needed from core track for Overall title
GENERAL_NEED = 3           # general events needed for Overall title
ENFORCE_ONE_TEAM_PER_EVENT = True   # same college cannot register same event twice
ALLOWED_EXT = {"png", "jpg", "jpeg", "webp", "gif"}
# ---------------------------------------------------------------------------

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024
CORS(app)
os.makedirs(UPLOAD_DIR, exist_ok=True)

PHONE_RE = re.compile(r"^[6-9]\d{9}$")
MAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def get_conn():
    return mysql.connector.connect(database=DB_NAME, **DB_CONFIG)


def init_db():
    """Create the database and the 3 tables if they don't exist."""
    conn = mysql.connector.connect(**DB_CONFIG)
    cur = conn.cursor()
    cur.execute(f"CREATE DATABASE IF NOT EXISTS `{DB_NAME}` CHARACTER SET utf8mb4")
    cur.execute(f"USE `{DB_NAME}`")

    # TABLE 1 - teams
    cur.execute("""
        CREATE TABLE IF NOT EXISTS teams (
            team_id           VARCHAR(20)  NOT NULL PRIMARY KEY,
            college_name      VARCHAR(200) NOT NULL,
            registration_type ENUM('Group','Individual') NOT NULL,
            overall_eligible  ENUM('Eligible','Not Eligible') NOT NULL,
            leader_phone      VARCHAR(15),
            team_email        VARCHAR(150),
            created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB
    """)

    # TABLE 2 - student_details (one row per student per event)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS student_details (
            id               INT AUTO_INCREMENT PRIMARY KEY,
            team_id          VARCHAR(20)  NOT NULL,
            team_leader_name VARCHAR(120) NOT NULL,
            event_name       VARCHAR(150) NOT NULL,
            student_name     VARCHAR(120) NOT NULL,
            phone_number     VARCHAR(15)  NOT NULL,
            email_id         VARCHAR(150) NOT NULL,
            FOREIGN KEY (team_id) REFERENCES teams(team_id) ON DELETE CASCADE
        ) ENGINE=InnoDB
    """)

    # TABLE 3 - payments
    cur.execute("""
        CREATE TABLE IF NOT EXISTS payments (
            id                 INT AUTO_INCREMENT PRIMARY KEY,
            team_id            VARCHAR(20) NOT NULL UNIQUE,
            payment_screenshot VARCHAR(255),
            no_of_events       INT NOT NULL,
            no_of_students     INT NOT NULL,
            total_amount       INT NOT NULL,
            payment_status     ENUM('Paid','Not Paid') NOT NULL DEFAULT 'Not Paid',
            paid_at            TIMESTAMP NULL,
            FOREIGN KEY (team_id) REFERENCES teams(team_id) ON DELETE CASCADE
        ) ENGINE=InnoDB
    """)
    conn.commit()
    cur.close()
    conn.close()
    print(f"[OK] Database '{DB_NAME}' and tables are ready.")





def new_team_id(cur):
    """Next sequential ID: YN26-001, YN26-002, ... (continues from the last one in the table)."""
    cur.execute("SELECT GET_LOCK('yn_team_id', 10)")   # stops two people getting the same number
    cur.fetchone()
    cur.execute(
        "SELECT COALESCE(MAX(CAST(SUBSTRING(team_id, 6) AS UNSIGNED)), 0) "
        "FROM teams WHERE team_id REGEXP '^YN26-[0-9]+$'"
    )
    last = cur.fetchone()[0]
    return f"YN26-{int(last) + 1:03d}"


def fail(msg, code=400):
    return jsonify({"ok": False, "error": msg}), code


@app.route("/")
def home():
    return "YEN NEETHI backend is running."


@app.route("/api/health", methods=["GET"])
def health():
    conn = None
    try:
        conn = get_conn()
        cur = conn.cursor()
        cur.execute("SELECT 1")
        cur.fetchone()
        return jsonify({"ok": True, "service": "yen-neethi-backend"})
    except Error as err:
        return fail("DB health check failed: " + str(err), 500)
    finally:
        if conn and conn.is_connected():
            conn.close()


@app.route("/api/log", methods=["POST"])
def ingest_log():
    """Game telemetry sink (opt-in ?ynlog=1 builds). Write-only, no DB dependency:
    appends one JSON line per beacon to logs/perf.jsonl. Read via ssh tail."""
    try:
        raw = request.get_data(cache=False)
        if not raw or len(raw) > 65536:
            return fail("bad size", 413)
        rec = {
            "recv": datetime.now(timezone.utc).isoformat(),
            "ua": request.headers.get("User-Agent", "")[:160],
            "body": json.loads(raw),
        }
        log_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "logs")
        os.makedirs(log_dir, exist_ok=True)
        with open(os.path.join(log_dir, "perf.jsonl"), "a") as f:
            f.write(json.dumps(rec) + "\n")
        return jsonify({"ok": True})
    except Exception:
        return fail("log write failed", 500)


@app.route("/api/register", methods=["POST"])
def register():
    # ---- read data ----
    try:
        data = json.loads(request.form.get("data", ""))
    except ValueError:
        return fail("Invalid form data.")
    shot = request.files.get("screenshot")

    college = str(data.get("college", "")).strip()
    leader = str(data.get("leader", "")).strip()
    lphone = str(data.get("phone", "")).strip()
    temail = str(data.get("email", "")).strip()
    mode = "Individual" if data.get("mode") == "individual" else "Group"
    events = data.get("events") or []
    fee = int(data.get("fee") or 0)
    paid = str(data.get("paid", "")).lower() in ("1", "true", "yes")
    core_n = int(data.get("coreN") or 0)
    gen_n = int(data.get("gen") or 0)

    # ---- validate ----
    if not college or not leader:
        return fail("College name and team leader name are required.")
    if not PHONE_RE.match(lphone):
        return fail("Team leader phone must be a valid 10-digit number.")
    if not MAIL_RE.match(temail):
        return fail("Team email is invalid.")
    if not events:
        return fail("Select at least one event.")
    if mode == "Individual" and len(events) != 1:
        return fail("Individual entry allows only one event.")
    if mode == "Group" and len(events) < 2:
        return fail("Group entry needs at least 2 events. For a single event use Individual.")
    if fee <= 0:
        return fail("Invalid fee.")
    if not paid:
        return fail("Please tick the 'I have paid' box.")
    if not shot or not shot.filename:
        return fail("Payment screenshot is required.")
    ext = shot.filename.rsplit(".", 1)[-1].lower() if "." in shot.filename else ""
    if ext not in ALLOWED_EXT:
        return fail("Screenshot must be an image (png, jpg, jpeg, webp, gif).")

    student_rows = []
    for ev in events:
        ename = str(ev.get("name", "")).strip()
        members = ev.get("members") or []
        if not ename or not members:
            return fail("Each event needs at least one member.")
        for m in members:
            n, p, e = str(m.get("name", "")).strip(), str(m.get("phone", "")).strip(), str(m.get("email", "")).strip()
            if not n:
                return fail(f"Member name missing in {ename}.")
            if not PHONE_RE.match(p):
                return fail(f"Invalid phone number for {n} in {ename}.")
            if not MAIL_RE.match(e):
                return fail(f"Invalid email for {n} in {ename}.")
            student_rows.append((ename, n, p, e))

    no_events = len(events)
    no_students = len(student_rows)
    total = no_students * fee   # computed on the server, not trusted from browser
    eligible = "Eligible" if (mode == "Group" and core_n >= CORE_NEED and gen_n >= GENERAL_NEED) else "Not Eligible"

    # ---- save ----
    conn = None
    saved_path = None
    try:
        conn = get_conn()
        cur = conn.cursor()

        if ENFORCE_ONE_TEAM_PER_EVENT:
            for ev in events:
                cur.execute(
                    """SELECT 1 FROM student_details s JOIN teams t ON t.team_id = s.team_id
                       WHERE LOWER(t.college_name)=LOWER(%s) AND s.event_name=%s LIMIT 1""",
                    (college, ev["name"]),
                )
                if cur.fetchone():
                    conn.close()
                    return fail(f"{college} has already registered a team for {ev['name']}. Only one team per event is allowed.")

        team_id = new_team_id(cur)
        filename = f"{team_id}.{ext}"
        saved_path = os.path.join(UPLOAD_DIR, filename)
        shot.save(saved_path)

        cur.execute(
            "INSERT INTO teams (team_id, college_name, registration_type, overall_eligible, leader_phone, team_email) "
            "VALUES (%s,%s,%s,%s,%s,%s)",
            (team_id, college, mode, eligible, lphone, temail),
        )
        cur.executemany(
            "INSERT INTO student_details (team_id, team_leader_name, event_name, student_name, phone_number, email_id) "
            "VALUES (%s,%s,%s,%s,%s,%s)",
            [(team_id, leader, *r) for r in student_rows],
        )
        cur.execute(
            "INSERT INTO payments (team_id, payment_screenshot, no_of_events, no_of_students, total_amount, payment_status, paid_at) "
            "VALUES (%s,%s,%s,%s,%s,'Paid',NOW())",
            (team_id, filename, no_events, no_students, total),
        )
        conn.commit()
        return jsonify({"ok": True, "team_id": team_id, "total": total, "eligible": eligible})
    except Error as err:
        if conn:
            conn.rollback()
        if saved_path and os.path.exists(saved_path):
            os.remove(saved_path)
        print("DB error:", err)
        return fail("Database error. Is MySQL running? " + str(err), 500)
    finally:
        if conn and conn.is_connected():
            conn.close()


if __name__ == "__main__":
    init_db()
    app.run(host="0.0.0.0", port=5002, debug=True)
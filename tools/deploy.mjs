#!/usr/bin/env node
/* ============================================================================
   deploy.mjs — build and deploy YEN NEETHI 2K2VI to backserv
   ----------------------------------------------------------------------------
   The production site serves the MINIFIED build, not the repo, so a deploy is:

     1. git pull on the server (keeps the source tree in sync for reference)
     2. build locally            -> dist/
     3. stream dist/ to the server and swap it in atomically
     4. reload nginx

   Step 3 extracts into a staging directory and renames it over the live one, so a
   failed transfer never leaves the site half-updated.

   Usage: node tools/deploy.mjs [--skip-build] [--dry]
   ========================================================================== */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const argv = process.argv.slice(2);
const SKIP_BUILD = argv.includes('--skip-build');
const DRY = argv.includes('--dry');
const HOST = process.env.YN_HOST || 'backserv';
const LIVE = '/var/www/yen-neethi-26';
const DIST = join(REPO, 'dist');

const run = (cmd, args, opts = {}) => {
  console.log(`  $ ${cmd} ${args.join(' ')}`);
  if (DRY) return '';
  return execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', ...opts });
};

if (!SKIP_BUILD) {
  console.log('[deploy] building');
  run(process.execPath, [join(HERE, 'build.mjs')], { stdio: 'inherit' });
}
if (!existsSync(DIST)) {
  console.error('[deploy] no dist/ — run the build first');
  process.exit(1);
}

console.log('[deploy] syncing source tree on the server');
run('ssh', ['-o', 'ConnectTimeout=20', HOST,
  `sudo -u www-data git -C ${LIVE} pull --ff-only 2>&1 | tail -n 2`], { stdio: 'inherit' });

console.log('[deploy] uploading dist/');
// tar over ssh: no rsync dependency, and it preserves the tree exactly.
// The staging dir lives under /var/www which is root-owned, so it needs sudo.
run('ssh', ['-o', 'ConnectTimeout=20', HOST,
  `sudo rm -rf ${LIVE}/dist.new && sudo mkdir -p ${LIVE}/dist.new && sudo chown "$(id -un):$(id -gn)" ${LIVE}/dist.new`]);
const { spawnSync } = await import('node:child_process');
const tar = spawnSync('tar', ['-czf', '-', '-C', DIST, '.'], { maxBuffer: 1024 * 1024 * 512 });
if (tar.status !== 0) { console.error('[deploy] tar failed'); process.exit(1); }
const ssh = spawnSync('ssh', ['-o', 'ConnectTimeout=20', HOST, `tar -xzf - -C ${LIVE}/dist.new`], { input: tar.stdout });
if (ssh.status !== 0) { console.error('[deploy] upload failed'); process.exit(1); }

console.log('[deploy] swapping in and reloading nginx');
run('ssh', ['-o', 'ConnectTimeout=20', HOST,
  `set -e; sudo rm -rf ${LIVE}/dist.old; sudo mv ${LIVE}/dist ${LIVE}/dist.old 2>/dev/null || true; ` +
  `sudo mv ${LIVE}/dist.new ${LIVE}/dist; sudo chown -R www-data:www-data ${LIVE}/dist; ` +
  `sudo nginx -t 2>&1 | tail -1; sudo systemctl reload nginx; ` +
  `sudo -u www-data git -C ${LIVE} rev-parse --short HEAD`], { stdio: 'inherit' });

console.log('[deploy] done — https://yen.cyberkunju.com/game.html');

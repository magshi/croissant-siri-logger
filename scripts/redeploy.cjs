// Require an existing deployment ID; never create a new web app by accident.
const { spawnSync } = require('node:child_process');
const [id, ...extra] = process.argv.slice(2);
if (!id || !/^[A-Za-z0-9_-]+$/.test(id) || id.length < 20 || extra.length) {
  console.error('Usage: npm run clasp:deploy -- EXISTING_DEPLOYMENT_ID');
  process.exit(1);
}
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const tested = spawnSync(npm, ['test'], { stdio: 'inherit' });
if (tested.status !== 0) process.exit(tested.status || 1);
const result = spawnSync(npm, ['exec', '--', 'clasp', 'update-deployment', id], { stdio: 'inherit' });
process.exit(result.status ?? 1);

// The public repository (tengolabs/killbottleneck) is exported without desktop/, docs/ and mobile/
// (cloud/export-verejny.sh). Suites skip checks of those folders ONLY there — in the monorepo
// (product/ next to cloud/) they stay mandatory, so a folder deleted by mistake still fails.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MONOREPO = path.basename(ROOT) === 'product' && fs.existsSync(path.join(ROOT, '..', 'cloud'));

// true = the folder is missing because this is the public clone → the caller skips its checks
function chybiVeVerejnemKlonu(dir) {
  if (MONOREPO || fs.existsSync(path.join(ROOT, dir))) return false;
  console.log(`  ⏭️  skipped: ${dir}/ is not part of the public repository`);
  return true;
}

module.exports = { MONOREPO, chybiVeVerejnemKlonu };

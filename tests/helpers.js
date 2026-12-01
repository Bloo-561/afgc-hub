// tests/helpers.js — shared bits for the test files.
const fs = require('fs');
const os = require('os');
const path = require('path');

const dist = (p) => path.join(__dirname, '..', 'dist', 'main', p);

/** A fresh scratch folder that is removed when the process exits. */
function scratchDir(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `afgc-${name}-`));
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);

module.exports = { dist, scratchDir, DAY, now };

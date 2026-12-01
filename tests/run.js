// tests/run.js
//
// Runs every *.test.js file under tests/ with Node's built-in test runner
// (no extra packages needed). The tests load the compiled main-process code
// from dist/main, so `npm test` compiles it first.
//
//   npm test                    → all tests
//   node tests/run.js rating    → only files whose path contains "rating"
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = __dirname;
const filter = process.argv[2] || '';

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const full = path.join(dir, d.name);
    if (d.isDirectory()) return d.name === 'fixtures' ? [] : walk(full);
    return d.name.endsWith('.test.js') ? [full] : [];
  });
}

if (!fs.existsSync(path.join(root, '..', 'dist', 'main', 'index.js'))) {
  console.error('dist/main is missing. Run "npm run build:main" first (npm test does this for you).');
  process.exit(1);
}

const files = walk(root)
  .filter((f) => f.includes(filter))
  .sort();
if (!files.length) {
  console.error(`No test files match "${filter}".`);
  process.exit(1);
}

const res = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exit(res.status ?? 1);

// Copies the parts of this project that are meant to be public into another folder,
// leaving out everything private or generated (your database, .env, builds, scratch files).
//   node scripts/make-public-copy.js "C:\path\to\afgc-hub-public"
// Run it again to refresh that folder; it never deletes anything there (so its .git stays).
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const dest = process.argv[2] ? path.resolve(process.argv[2]) : '';
if (!dest) {
  console.error('Give the folder to copy into.');
  process.exit(1);
}
const KEEP = ['src', 'tests', 'resources', 'scripts', 'index.html', 'package.json', 'package-lock.json', 'tsconfig.json', 'tsconfig.main.json', 'tsconfig.node.json', 'vite.config.ts', 'electron-builder.yml', '.gitignore', '.prettierrc', '.env.example', 'README.md', 'CHANGES.md', 'LICENSE', 'Build AFGC Hub.bat', 'Quick Start AFGC Hub (no build).bat'];
const SKIP = [/(^|[\\/])_to_delete([\\/]|$)/, /(^|[\\/])node_modules([\\/]|$)/, /\.db(-shm|-wal)?$/i, /(^|[\\/])\.env$/, /\.log$/i];

let files = 0;
function copy(rel) {
  const from = path.join(root, rel);
  if (!fs.existsSync(from) || SKIP.some((r) => r.test(rel))) return;
  const st = fs.statSync(from);
  if (st.isDirectory()) {
    for (const name of fs.readdirSync(from)) copy(path.join(rel, name));
    return;
  }
  const to = path.join(dest, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, fs.readFileSync(from));
  files++;
}
for (const k of KEEP) copy(k);
console.log(`Copied ${files} files to ${dest}`);

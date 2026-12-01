// scripts/make-portable.js
//
// Builds a ready-to-run copy of the app in the "AFGC Hub" folder:
//   AFGC Hub\AFGC Hub.exe        ← double-click this
//   AFGC Hub\resources\app\      ← the app itself
// It only copies files that are already on this computer (Electron from
// node_modules, the built app from dist), so it needs no downloads and no
// special Windows permissions. Copy the whole folder to take it anywhere.
//
// Run "npm run build" first (Build AFGC Hub.bat does both).
const fs = require('fs');
const path = require('path');
const { builtinModules } = require('module');

const root = path.join(__dirname, '..');
const out = path.resolve(root, process.env.AFGC_PORTABLE_DIR || 'AFGC Hub');
const nm = path.join(root, 'node_modules');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

// Only needed to install packages, never at run time.
const INSTALL_ONLY = new Set(['prebuild-install', 'node-gyp', 'tar', 'node-addon-api', 'node-gyp-build']);

function fail(msg) {
  console.error(`\n${msg}`);
  process.exit(1);
}

for (const f of ['dist/main/index.js', 'dist/renderer/index.html']) {
  if (!fs.existsSync(path.join(root, f))) fail(`${f} is missing. Run "npm run build" first.`);
}
const electronDist = path.join(nm, 'electron', 'dist');
if (!fs.existsSync(electronDist)) fail('Electron is missing from node_modules. Run "npm install" first.');

// Packages the main process loads at run time (the window's code is bundled).
function runtimeRequires(dir) {
  const found = new Set();
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) runtimeRequires(full).forEach((x) => found.add(x));
    else if (entry.name.endsWith('.js')) {
      const src = fs.readFileSync(full, 'utf8');
      for (const m of src.matchAll(/require\(["']([^"'./][^"']*)["']\)|import\(["']([^"'./][^"']*)["']\)/g)) {
        const spec = m[1] || m[2];
        const name = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
        if (name !== 'electron' && !builtinModules.includes(name) && !name.startsWith('node:')) found.add(name);
      }
    }
  }
  return found;
}

/** Finds where Node would load `name` from, starting at `fromDir`. */
function resolvePackage(name, fromDir) {
  let dir = fromDir;
  for (;;) {
    const candidate = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

// Collect every package the app needs, with its dependencies.
const needed = new Map(); // source dir → path relative to node_modules
const queue = [...runtimeRequires(path.join(root, 'dist', 'main'))].map((name) => ({ name, from: root }));
while (queue.length) {
  const { name, from } = queue.shift();
  if (INSTALL_ONLY.has(name)) continue;
  const dir = resolvePackage(name, from);
  if (!dir) {
    if (from === root) fail(`The app needs "${name}", which is not installed. Run "npm install" first.`);
    continue; // optional dependency that isn't installed
  }
  if (needed.has(dir)) continue;
  needed.set(dir, path.relative(nm, dir));
  const p = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  for (const dep of Object.keys({ ...(p.dependencies || {}), ...(p.optionalDependencies || {}) })) queue.push({ name: dep, from: dir });
}

const SKIP_DIRS = new Set(['test', 'tests', '.github']);
// sqlite3 ships its C sources; only the compiled module is needed.
const SKIP_IN = { sqlite3: new Set(['deps', 'src']) };
function copyDir(from, to, skip = () => false) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, entry.name);
    const b = path.join(to, entry.name);
    if (skip(entry, a)) continue;
    if (entry.isDirectory()) copyDir(a, b, skip);
    else if (entry.isFile()) fs.copyFileSync(a, b);
  }
}

console.log(`Making ${out}`);
try {
  fs.rmSync(out, { recursive: true, force: true });
} catch (e) {
  fail(`Could not replace "${out}". Close AFGC Hub and try again.\n${e.message}`);
}

// 1. Electron itself, renamed.
copyDir(electronDist, out);
const isWin = fs.existsSync(path.join(out, 'electron.exe'));
const exeName = isWin ? 'AFGC Hub.exe' : 'AFGC Hub';
fs.renameSync(path.join(out, isWin ? 'electron.exe' : 'electron'), path.join(out, exeName));
fs.rmSync(path.join(out, 'resources', 'default_app.asar'), { force: true });

// 2. The app.
const app = path.join(out, 'resources', 'app');
copyDir(path.join(root, 'dist'), path.join(app, 'dist'), (e) => e.name.endsWith('.map'));
for (const r of ['icons', 'flags']) {
  if (fs.existsSync(path.join(root, 'resources', r))) copyDir(path.join(root, 'resources', r), path.join(app, 'resources', r));
}
fs.writeFileSync(
  path.join(app, 'package.json'),
  JSON.stringify({ name: pkg.name, version: pkg.version, description: pkg.description, main: pkg.main, license: pkg.license }, null, 2)
);
for (const [dir, rel] of needed) {
  const extra = SKIP_IN[path.basename(dir)] || new Set();
  copyDir(dir, path.join(app, 'node_modules', rel), (e, full) => {
    if (!e.isDirectory()) return false;
    if (e.name === 'node_modules' || SKIP_DIRS.has(e.name)) return true;
    return path.dirname(full) === dir && extra.has(e.name);
  });
}

console.log(`Included ${needed.size} packages: ${[...needed.values()].sort().join(', ')}`);
console.log(`\nReady: ${path.join(out, exeName)}`);

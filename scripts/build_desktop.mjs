import { execFileSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { build } from 'esbuild';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runtimeDir = path.join(rootDir, 'desktop-runtime');
const nodeRuntimeName = process.platform === 'win32' ? 'node.exe' : 'node';

execFileSync(process.execPath, [
  path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js'),
  'build'
], { cwd: rootDir, stdio: 'inherit' });

fs.mkdirSync(runtimeDir, { recursive: true });
await build({
  entryPoints: [path.join(rootDir, 'server.ts')],
  outfile: path.join(runtimeDir, 'server.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  packages: 'bundle',
  external: ['vite'],
  sourcemap: false
});

for (const item of ['dist', 'public', 'scripts', 'package.json']) {
  fs.cpSync(path.join(rootDir, item), path.join(runtimeDir, item), {
    recursive: true,
    force: true
  });
}
if (process.platform === 'win32') {
  const localDotnet = path.join(os.homedir(), '.dotnet', 'dotnet.exe');
  const dotnetExecutable = process.env.DOTNET_EXE ||
    (process.env.DOTNET_ROOT ? path.join(process.env.DOTNET_ROOT, 'dotnet.exe') : null) ||
    (fs.existsSync(localDotnet) ? localDotnet : 'dotnet');
  execFileSync(dotnetExecutable, [
    'publish',
    path.join(rootDir, 'voice', 'ZeroVoice.csproj'),
    '--configuration', 'Release',
    '--output', path.join(runtimeDir, 'voice'),
    '--verbosity', 'quiet'
  ], { cwd: rootDir, stdio: 'inherit' });
}
fs.copyFileSync(process.execPath, path.join(runtimeDir, nodeRuntimeName));

const runtimeHash = crypto.createHash('sha256');
for (const item of ['server.cjs', 'package.json', 'dist', 'public', 'scripts', 'voice']) {
  const itemPath = path.join(runtimeDir, item);
  if (!fs.existsSync(itemPath)) continue;
  const paths = [itemPath];
  while (paths.length > 0) {
    const currentPath = paths.pop();
    const stat = fs.statSync(currentPath);
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(currentPath)) {
        paths.push(path.join(currentPath, entry));
      }
    } else {
      runtimeHash.update(path.relative(runtimeDir, currentPath));
      runtimeHash.update(fs.readFileSync(currentPath));
    }
  }
}
fs.writeFileSync(path.join(runtimeDir, 'runtime.version'), runtimeHash.digest('hex'));

console.log(`Desktop runtime prepared at ${path.relative(rootDir, runtimeDir)}.`);

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execSync } from 'child_process';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version || '1.1.0';
const releaseDir = path.join(root, 'release');

fs.mkdirSync(releaseDir, { recursive: true });

const archiveName = `zero-os-v${version}-bundle.tar.gz`;
const relativeArchivePath = `release/${archiveName}`;
const archivePath = path.join(releaseDir, archiveName);

const includeItems = [
  'dist',
  'public',
  'scripts',
  'server.ts',
  'package.json',
  '.env.example',
  'README.md',
  'tsconfig.json',
  'vite.config.ts'
].filter((item) => fs.existsSync(path.join(root, item)));

execSync(`tar -czf "${relativeArchivePath}" ${includeItems.map((i) => `"${i}"`).join(' ')}`, {
  cwd: root,
  stdio: 'inherit'
});

const fileBuffer = fs.readFileSync(archivePath);
const sha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');

let commitSha = 'unknown';
try {
  commitSha = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim();
} catch {
  // Ignore if git metadata not present
}

const manifest = {
  name: 'ZERO OS',
  version,
  tag: `v${version}`,
  commit: commitSha,
  publishedAt: new Date().toISOString(),
  archive: archiveName,
  sha256,
  sizeBytes: fileBuffer.length,
  repo: 'https://github.com/zazanew88/zero'
};

fs.writeFileSync(path.join(releaseDir, 'latest.json'), JSON.stringify(manifest, null, 2));
console.log(`Release bundle created: release/${archiveName} (${(fileBuffer.length / 1024 / 1024).toFixed(2)} MB)`);
console.log(`Manifest written: release/latest.json (tag v${version}, sha256 ${sha256.slice(0, 12)}...)`);

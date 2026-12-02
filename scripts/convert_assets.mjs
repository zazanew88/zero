import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const assetsDir = path.resolve('public/assets/aistudio');
const imageMagickBin = process.platform === 'win32' ? 'magick' : 'convert';

if (!fs.existsSync(assetsDir)) {
  console.error(`Directory not found: ${assetsDir}`);
  process.exit(1);
}

const files = fs.readdirSync(assetsDir).filter(f => f.endsWith('.jpg') || f.endsWith('.jpeg'));

console.log(`Found ${files.length} JPG files to convert in ${assetsDir}...`);

for (const file of files) {
  const baseName = path.parse(file).name;
  const inputPath = path.join(assetsDir, file);
  const outputPath = path.join(assetsDir, `${baseName}.png`);

  console.log(`Converting ${file} -> ${baseName}.png with outside-in floodfill transparency...`);
  try {
    const args = [
      inputPath,
      '-bordercolor', 'white',
      '-border', '1x1',
      '-fuzz', '14%',
      '-fill', 'none',
      '-floodfill', '+0+0', 'white',
      '-shave', '1x1',
      outputPath
    ];
    execFileSync(imageMagickBin, args, { stdio: 'inherit' });
    console.log(`✓ Generated ${baseName}.png`);
  } catch (err) {
    console.error(`Failed to convert ${file} (pastikan ImageMagick terpasang):`, err);
  }
}

console.log('All avatar assets converted to clean transparent PNGs successfully!');

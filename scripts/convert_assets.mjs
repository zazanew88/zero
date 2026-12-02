import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const assetsDir = path.resolve('public/assets/aistudio');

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
    // 1. Add 1px white border around image to ensure floodfill connects all 4 outer edges
    // 2. Fuzz 14% to capture anti-aliased white/off-white background
    // 3. Floodfill transparent from (0,0)
    // 4. Shave off the 1px temporary border
    const cmd = `convert "${inputPath}" -bordercolor white -border 1x1 -fuzz 14% -fill none -floodfill +0+0 white -shave 1x1 "${outputPath}"`;
    execSync(cmd, { stdio: 'inherit' });
    console.log(`✓ Generated ${baseName}.png`);
  } catch (err) {
    console.error(`Failed to convert ${file}:`, err);
  }
}

console.log('All avatar assets converted to clean transparent PNGs successfully!');

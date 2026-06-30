const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const projectRoot = path.join(__dirname, '..');
const sourceSvgPath = path.join(projectRoot, 'src', 'assets', 'jobcakes-logo.svg');
const outputIconPath = path.join(projectRoot, 'src', 'assets', 'jobcakes.ico');
const iconSizes = [16, 24, 32, 48, 64, 128, 256];

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

async function main() {
  const sanitizedSvg = fs.readFileSync(sourceSvgPath, 'utf8')
    .replace(/fill="var\(--[^,]+,\s*(#[0-9a-fA-F]{6})\)"/g, 'fill="$1"');

  const pngs = await Promise.all(iconSizes.map((size) => {
    return sharp(Buffer.from(sanitizedSvg))
      .resize(size, size, {
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 }
      })
      .png()
      .toBuffer();
  }));

  fs.writeFileSync(outputIconPath, createIco(pngs, iconSizes));
}

function createIco(images, sizes) {
  const headerSize = 6;
  const entrySize = 16;
  const directorySize = headerSize + images.length * entrySize;
  const imageOffset = images.reduce((offsets, image, index) => {
    offsets.push(index === 0 ? directorySize : offsets[index - 1] + images[index - 1].length);
    return offsets;
  }, []);
  const totalSize = directorySize + images.reduce((sum, image) => sum + image.length, 0);
  const buffer = Buffer.alloc(totalSize);

  buffer.writeUInt16LE(0, 0);
  buffer.writeUInt16LE(1, 2);
  buffer.writeUInt16LE(images.length, 4);

  images.forEach((image, index) => {
    const size = sizes[index] >= 256 ? 0 : sizes[index];
    const entryOffset = headerSize + index * entrySize;

    buffer.writeUInt8(size, entryOffset);
    buffer.writeUInt8(size, entryOffset + 1);
    buffer.writeUInt8(0, entryOffset + 2);
    buffer.writeUInt8(0, entryOffset + 3);
    buffer.writeUInt16LE(1, entryOffset + 4);
    buffer.writeUInt16LE(32, entryOffset + 6);
    buffer.writeUInt32LE(image.length, entryOffset + 8);
    buffer.writeUInt32LE(imageOffset[index], entryOffset + 12);
    image.copy(buffer, imageOffset[index]);
  });

  return buffer;
}

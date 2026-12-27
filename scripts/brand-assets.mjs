#!/usr/bin/env node
// Makes the icons and the share image from the owner's artwork, which is not redrawn or recoloured.
//   node scripts/brand-assets.mjs <kit> <avatar, square>      <kit> holds brand/favicon.svg, brand/colbyte-on-dark.svg and art/night/hero.webp
// Writes public/brand/{mark,token,share}.webp, public/icon-512.png, public/apple-icon.png and public/favicon.ico.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import sharp from "sharp";

const [kit, avatar] = process.argv.slice(2);
if (!kit || !avatar) {
  console.error("usage: node scripts/brand-assets.mjs <kit> <avatar>");
  process.exit(2);
}
const pub = fileURLToPath(new URL("../public/", import.meta.url));
mkdirSync(join(pub, "brand"), { recursive: true });

const icon = readFileSync(join(kit, "brand/favicon.svg"));
const draw = (size) => sharp(icon, { density: (72 * size) / 32 }).resize(size, size);
/** The square avatar: phones and token lists cut their own shape. */
const full = (size) => sharp(avatar).resize(size, size);

await draw(192).webp({ lossless: true }).toFile(join(pub, "brand/mark.webp"));
await full(512).webp({ lossless: true }).toFile(join(pub, "brand/token.webp"));
await draw(512).png().toFile(join(pub, "icon-512.png"));
await full(180).png().toFile(join(pub, "apple-icon.png"));

const word = await sharp(readFileSync(join(kit, "brand/colbyte-on-dark.svg")), { density: 160 }).resize({ width: 590 }).png().toBuffer();
const { height } = await sharp(word).metadata();
await sharp(join(kit, "art/night/hero.webp"))
  .resize(1200, 630, { fit: "cover", position: "right bottom" })
  .composite([{ input: word, left: 84, top: Math.round(262 - height / 2) }])
  .webp({ quality: 90 })
  .toFile(join(pub, "brand/share.webp"));

// favicon.ico with PNG images inside
const sizes = [16, 32, 48];
const pngs = await Promise.all(sizes.map((s) => draw(s).png().toBuffer()));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((s, i) => {
  const e = 6 + i * 16;
  head.writeUInt8(s, e);
  head.writeUInt8(s, e + 1);
  head.writeUInt16LE(1, e + 4);
  head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(pngs[i].length, e + 8);
  head.writeUInt32LE(offset, e + 12);
  offset += pngs[i].length;
});
writeFileSync(join(pub, "favicon.ico"), Buffer.concat([head, ...pngs]));
console.log("brand images written");

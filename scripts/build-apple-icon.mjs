// Compose the original emoji pair from Google's Apache-2.0 Noto 3D artwork.
// Run from the repository root: node scripts/build-apple-icon.mjs
import sharp from "sharp";

const images = await Promise.all(
  ["lime", "wheel"].map((name) =>
    sharp(`public/brand/noto-emoji/${name}-3d.png`).resize(440, 440).png().toBuffer(),
  ),
);
const master = await sharp({
  create: { width: 1024, height: 1024, channels: 3, background: "#ffffff" },
})
  .composite([
    { input: images[0], left: 64, top: 292 },
    { input: images[1], left: 520, top: 292 },
  ])
  .removeAlpha()
  .png()
  .toBuffer();

await sharp(master).toFile("public/brand/lime-wheels-app-icon.png");
await sharp(master).resize(180, 180).png().toFile("public/apple-touch-icon.png");

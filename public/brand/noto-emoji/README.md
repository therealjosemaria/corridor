# Home Screen emoji artwork

Original 🍋‍🟩 (lime) and 🛞 (wheel) 3D artwork from Google Noto Emoji:

- https://github.com/googlefonts/noto-emoji/blob/main/3D/png/512/emoji_u1f34b_200d_1f7e9.png
- https://github.com/googlefonts/noto-emoji/blob/main/3D/png/512/emoji_u1f6de.png

Downloaded 2026-10-23. Image artwork is licensed under Apache 2.0; see LICENSE
and the upstream repository README. The individual 512px PNGs are unmodified.
Lime Wheels combines them side by side on
white, with no custom symbol or text, using `node scripts/build-apple-icon.mjs`.
This produces a 1024px export and a 180px Apple touch icon. Noto's artwork is
used for consistent raster output; it is not Apple's proprietary emoji artwork.
The source images are downsampled, never upscaled. The 180px iPhone export
is generated from the combined 1024px master using Lanczos resampling.

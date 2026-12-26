import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const ICONS_DIR = path.join(ROOT_DIR, 'public', 'icons');

// IEEE 802.3 CRC-32 lookup table
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBytes, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBytes, data, crcBuf]);
}

function encodePngRgba(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // color type RGBA
  ihdrData[10] = 0; // compression
  ihdrData[11] = 0; // filter
  ihdrData[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdrData),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function blendPixel(buf, idx, r, g, b, alpha) {
  if (alpha <= 0) return;
  const a = clamp(alpha, 0, 1);
  const inv = 1 - a;
  buf[idx] = Math.round(buf[idx] * inv + r * a);
  buf[idx + 1] = Math.round(buf[idx + 1] * inv + g * a);
  buf[idx + 2] = Math.round(buf[idx + 2] * inv + b * a);
  buf[idx + 3] = Math.round(clamp(buf[idx + 3] + 255 * a * (1 - buf[idx + 3] / 255), 0, 255));
}

// Signed distance to a rounded rectangle centered at (cx, cy) with half-sizes (hx, hy) and radius r
function sdRoundedBox(px, py, cx, cy, hx, hy, r) {
  const dx = Math.abs(px - cx) - (hx - r);
  const dy = Math.abs(py - cy) - (hy - r);
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const inside = Math.min(Math.max(dx, dy), 0);
  return outside + inside - r;
}

// Distance from point (px, py) to segment (ax, ay) -> (bx, by)
function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy;
  const t = lenSq === 0 ? 0 : clamp((wx * vx + wy * vy) / lenSq, 0, 1);
  const projX = ax + t * vx;
  const projY = ay + t * vy;
  return Math.hypot(px - projX, py - projY);
}

function renderIconPng(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const aa = 1.2 / size;

  for (let y = 0; y < size; y += 1) {
    const ny = (y + 0.5) / size;
    for (let x = 0; x < size; x += 1) {
      const nx = (x + 0.5) / size;
      const idx = (y * size + x) * 4;

      // Outer rounded square container
      const bgDist = sdRoundedBox(nx, ny, 0.5, 0.5, 0.46, 0.46, 0.19);
      const bgAlpha = clamp(0.5 - bgDist / aa, 0, 1);
      if (bgAlpha > 0) {
        const gradT = clamp((nx * 0.45 + ny * 0.75) / 1.15, 0, 1);
        const r = Math.round(mix(132, 78, gradT));
        const g = Math.round(mix(32, 14, gradT));
        const b = Math.round(mix(188, 124, gradT));
        rgba[idx] = r;
        rgba[idx + 1] = g;
        rgba[idx + 2] = b;
        rgba[idx + 3] = Math.round(bgAlpha * 255);
      }

      // Soft drop shadow behind notebook card
      const shadowDist = sdRoundedBox(nx, ny, 0.515, 0.53, 0.285, 0.315, 0.06);
      const shadowAlpha = clamp(0.5 - shadowDist / (aa * 8), 0, 1) * 0.22 * bgAlpha;
      blendPixel(rgba, idx, 20, 8, 36, shadowAlpha);

      // OneNote binder spine on the left of the page
      const spineDist = sdRoundedBox(nx, ny, 0.275, 0.5, 0.055, 0.31, 0.035);
      const spineAlpha = clamp(0.5 - spineDist / aa, 0, 1);
      blendPixel(rgba, idx, 29, 111, 216, spineAlpha);

      // Cream notebook sheet
      const sheetDist = sdRoundedBox(nx, ny, 0.53, 0.5, 0.255, 0.31, 0.05);
      const sheetAlpha = clamp(0.5 - sheetDist / aa, 0, 1);
      blendPixel(rgba, idx, 250, 247, 240, sheetAlpha);

      // Subtle ruled lines on the right/bottom of the sheet
      if (sheetAlpha > 0.05) {
        const lineYs = [0.68, 0.745];
        for (const ly of lineYs) {
          const ld = sdRoundedBox(nx, ny, 0.54, ly, 0.165, 0.008, 0.004);
          const la = clamp(0.5 - ld / aa, 0, 1) * 0.25 * sheetAlpha;
          blendPixel(rgba, idx, 119, 25, 170, la);
        }
      }

      // Crisp Sigma (Σ) LaTeX symbol in OneNote Purple on the cream sheet
      const strokeRadius = 0.022;
      const d1 = distToSegment(nx, ny, 0.65, 0.315, 0.425, 0.315); // top bar
      const d2 = distToSegment(nx, ny, 0.425, 0.315, 0.555, 0.455); // upper diagonal
      const d3 = distToSegment(nx, ny, 0.555, 0.455, 0.425, 0.595); // lower diagonal
      const d4 = distToSegment(nx, ny, 0.425, 0.595, 0.65, 0.595); // bottom bar
      const d5 = distToSegment(nx, ny, 0.65, 0.315, 0.65, 0.355); // top serif
      const d6 = distToSegment(nx, ny, 0.65, 0.595, 0.65, 0.555); // bottom serif
      const sigmaDist = Math.min(d1, d2, d3, d4, d5, d6) - strokeRadius;
      const sigmaAlpha = clamp(0.5 - sigmaDist / aa, 0, 1) * sheetAlpha;
      blendPixel(rgba, idx, 108, 21, 158, sigmaAlpha);
    }
  }

  return encodePngRgba(size, size, rgba);
}

const SVG_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="Defterim Uygulama Simgesi">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#8420BC" />
      <stop offset="100%" stop-color="#4E0E7C" />
    </linearGradient>
  </defs>
  <rect x="20" y="20" width="472" height="472" rx="96" fill="url(#bg)" />
  <rect x="116" y="102" width="60" height="308" rx="18" fill="#1D6FD8" />
  <rect x="148" y="102" width="246" height="308" rx="26" fill="#FAF7F0" />
  <path d="M332 182 L332 162 L218 162 L286 234 L218 306 L332 306 L332 286" fill="none" stroke="#6C159E" stroke-width="24" stroke-linecap="round" stroke-linejoin="round" />
  <rect x="202" y="344" width="150" height="10" rx="5" fill="#7719AA" opacity="0.28" />
  <rect x="202" y="374" width="118" height="10" rx="5" fill="#7719AA" opacity="0.22" />
</svg>
`;

fs.mkdirSync(ICONS_DIR, { recursive: true });
fs.writeFileSync(path.join(ICONS_DIR, 'icon.svg'), SVG_ICON, 'utf8');
fs.writeFileSync(path.join(ICONS_DIR, 'icon-192.png'), renderIconPng(192));
fs.writeFileSync(path.join(ICONS_DIR, 'icon-512.png'), renderIconPng(512));

console.log('Defterim ikonları üretildi:', path.join(ICONS_DIR, 'icon.svg'), 'icon-192.png', 'icon-512.png');

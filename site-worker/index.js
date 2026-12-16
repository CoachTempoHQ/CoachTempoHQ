const APP_ORIGIN = 'https://coachtempohq.github.io/CoachTempoHQ/';
const CONTACT_EMAIL = 'tempohq@foundrylift.com';

const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <radialGradient id="thq-bg" cx="44" cy="16" r="56" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#163668" />
      <stop offset="1" stop-color="#08162E" />
    </radialGradient>
  </defs>
  <rect width="64" height="64" rx="14" fill="url(#thq-bg)" />
  <rect x="3.5" y="3.5" width="57" height="57" rx="11" stroke="#C8A951" stroke-opacity="0.55" stroke-width="1.8" />
  <path d="M10 53.5Q34 52.5 54 42.5" stroke="#C8A951" stroke-width="3.2" stroke-linecap="round" />
  <path d="M14 57.5Q37 56.5 54.5 48" stroke="#E8D59B" stroke-opacity="0.75" stroke-width="1.8" stroke-linecap="round" />
  <path d="M11 26.5H20.5" stroke="#C8A951" stroke-opacity="0.8" stroke-width="2.2" stroke-linecap="round" />
  <path d="M13.5 32H19.5" stroke="#C8A951" stroke-opacity="0.6" stroke-width="1.8" stroke-linecap="round" />
  <circle cx="41" cy="15.5" r="4.3" fill="#F8FAFC" />
  <path d="M37 23L31.5 34.5" stroke="#F8FAFC" stroke-width="5.2" stroke-linecap="round" />
  <path d="M37 23.5L43.5 27.5L49.5 23.5" stroke="#F8FAFC" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" />
  <path d="M35.5 24L27.5 25L23.5 30.5" stroke="#F8FAFC" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" />
  <path d="M32 34.5L42.5 36L40.5 45" stroke="#F8FAFC" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />
  <path d="M31.5 34.5L25.5 42L17.5 45" stroke="#F8FAFC" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />
</svg>
`;

const PNG_CACHE = new Map();

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - (hw - r);
  const dy = Math.abs(py - cy) - (hh - r);
  return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - r;
}

function distSeg(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy;
  const t = lenSq > 0 ? clamp01((wx * vx + wy * vy) / lenSq) : 0;
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function sampleQuadBezier(x0, y0, cx, cy, x1, y1, steps = 12) {
  const segs = [];
  let px = x0;
  let py = y0;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const nx = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
    const ny = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
    segs.push([px, py, nx, ny]);
    px = nx;
    py = ny;
  }
  return segs;
}

const OUTER_LANE_SEGS = sampleQuadBezier(10, 53.5, 34, 52.5, 54, 42.5, 12);
const INNER_LANE_SEGS = sampleQuadBezier(14, 57.5, 37, 56.5, 54.5, 48, 12);
const RUNNER_CAPSULES = [
  [37, 23, 31.5, 34.5, 2.6],
  [37, 23.5, 43.5, 27.5, 1.7],
  [43.5, 27.5, 49.5, 23.5, 1.7],
  [35.5, 24, 27.5, 25, 1.7],
  [27.5, 25, 23.5, 30.5, 1.7],
  [32, 34.5, 42.5, 36, 2.0],
  [42.5, 36, 40.5, 45, 2.0],
  [31.5, 34.5, 25.5, 42, 2.0],
  [25.5, 42, 17.5, 45, 2.0],
];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const len = data.length;
  const out = new Uint8Array(12 + len);
  const view = new DataView(out.buffer);
  view.setUint32(0, len, false);
  out[4] = type.charCodeAt(0);
  out[5] = type.charCodeAt(1);
  out[6] = type.charCodeAt(2);
  out[7] = type.charCodeAt(3);
  out.set(data, 8);
  view.setUint32(8 + len, crc32(out.subarray(4, 8 + len)), false);
  return out;
}

async function renderIconPng(size) {
  if (PNG_CACHE.has(size)) return PNG_CACHE.get(size);

  const scale = size / 64;
  const rowBytes = 1 + size * 4;
  const raw = new Uint8Array(size * rowBytes);

  for (let y = 0; y < size; y++) {
    const py = (y + 0.5) / scale;
    const rowOff = y * rowBytes;
    raw[rowOff] = 0;

    for (let x = 0; x < size; x++) {
      const px = (x + 0.5) / scale;
      const sdOuter = sdRoundRect(px, py, 32, 32, 32, 32, 14);
      const badgeA = clamp01(0.5 - sdOuter * scale);
      if (badgeA <= 0) continue;

      const gradT = clamp01(Math.hypot(px - 44, py - 16) / 56);
      let r = 22 + (8 - 22) * gradT;
      let g = 54 + (22 - 54) * gradT;
      let b = 104 + (46 - 104) * gradT;

      const sdInner = sdRoundRect(px, py, 32, 32, 28.5, 28.5, 11);
      const borderA = 0.55 * clamp01(0.5 - (Math.abs(sdInner) - 0.9) * scale);
      if (borderA > 0) {
        r = r + (200 - r) * borderA;
        g = g + (169 - g) * borderA;
        b = b + (81 - b) * borderA;
      }

      if (py >= 38 && py <= 61 && px >= 7 && px <= 58) {
        let minOuter = 1e9;
        for (let i = 0; i < OUTER_LANE_SEGS.length; i++) {
          const s = OUTER_LANE_SEGS[i];
          const d = distSeg(px, py, s[0], s[1], s[2], s[3]) - 1.6;
          if (d < minOuter) minOuter = d;
        }
        const outerA = clamp01(0.5 - minOuter * scale);
        if (outerA > 0) {
          r = r + (200 - r) * outerA;
          g = g + (169 - g) * outerA;
          b = b + (81 - b) * outerA;
        }

        let minInner = 1e9;
        for (let i = 0; i < INNER_LANE_SEGS.length; i++) {
          const s = INNER_LANE_SEGS[i];
          const d = distSeg(px, py, s[0], s[1], s[2], s[3]) - 0.9;
          if (d < minInner) minInner = d;
        }
        const innerA = 0.75 * clamp01(0.5 - minInner * scale);
        if (innerA > 0) {
          r = r + (232 - r) * innerA;
          g = g + (213 - g) * innerA;
          b = b + (155 - b) * innerA;
        }
      }

      if (py >= 23 && py <= 35 && px >= 8 && px <= 23) {
        const dDash1 = distSeg(px, py, 11, 26.5, 20.5, 26.5) - 1.1;
        const dash1A = 0.8 * clamp01(0.5 - dDash1 * scale);
        if (dash1A > 0) {
          r = r + (200 - r) * dash1A;
          g = g + (169 - g) * dash1A;
          b = b + (81 - b) * dash1A;
        }

        const dDash2 = distSeg(px, py, 13.5, 32, 19.5, 32) - 0.9;
        const dash2A = 0.6 * clamp01(0.5 - dDash2 * scale);
        if (dash2A > 0) {
          r = r + (200 - r) * dash2A;
          g = g + (169 - g) * dash2A;
          b = b + (81 - b) * dash2A;
        }
      }

      if (py >= 9 && py <= 50 && px >= 13 && px <= 54) {
        let minRunner = Math.hypot(px - 41, py - 15.5) - 4.3;
        for (let i = 0; i < RUNNER_CAPSULES.length; i++) {
          const c = RUNNER_CAPSULES[i];
          const d = distSeg(px, py, c[0], c[1], c[2], c[3]) - c[4];
          if (d < minRunner) minRunner = d;
        }
        const runnerA = clamp01(0.5 - minRunner * scale);
        if (runnerA > 0) {
          r = r + (248 - r) * runnerA;
          g = g + (250 - g) * runnerA;
          b = b + (252 - b) * runnerA;
        }
      }

      const idx = rowOff + 1 + x * 4;
      raw[idx] = Math.round(r);
      raw[idx + 1] = Math.round(g);
      raw[idx + 2] = Math.round(b);
      raw[idx + 3] = Math.round(badgeA * 255);
    }
  }

  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  writer.write(raw);
  writer.close();
  const idat = new Uint8Array(await new Response(cs.readable).arrayBuffer());

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, size, false);
  ihdrView.setUint32(4, size, false);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = makePngChunk('IHDR', ihdr);
  const idatChunk = makePngChunk('IDAT', idat);
  const iendChunk = makePngChunk('IEND', new Uint8Array(0));

  const png = new Uint8Array(sig.length + ihdrChunk.length + idatChunk.length + iendChunk.length);
  let off = 0;
  png.set(sig, off);
  off += sig.length;
  png.set(ihdrChunk, off);
  off += ihdrChunk.length;
  png.set(idatChunk, off);
  off += idatChunk.length;
  png.set(iendChunk, off);

  PNG_CACHE.set(size, png);
  return png;
}

const BASE_STYLES = `
  :root {
    color-scheme: light;
    --navy: #0B1D3A;
    --navy-soft: #132B52;
    --gold: #C8A951;
    --gold-light: #E8D59B;
    --gold-tint: rgba(200, 169, 81, 0.14);
    --bg: #F4F6FA;
    --card: #FFFFFF;
    --border: #E2E8F0;
    --text: #0F172A;
    --secondary: #334155;
    --muted: #64748B;
  }
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Inter, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.6;
    -webkit-font-smoothing: antialiased;
  }
  a { color: inherit; }
  .container {
    max-width: 1120px;
    margin: 0 auto;
    padding: 0 20px;
  }
  header.site-header {
    position: sticky;
    top: 0;
    z-index: 40;
    background: rgba(11, 29, 58, 0.96);
    backdrop-filter: blur(10px);
    color: #FFFFFF;
    border-bottom: 3px solid var(--gold);
  }
  .header-inner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 68px;
    flex-wrap: wrap;
    padding: 10px 0;
  }
  .brand {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    text-decoration: none;
    font-weight: 800;
    font-size: 1.2rem;
    letter-spacing: -0.02em;
  }
  .brand-mark {
    width: 34px;
    height: 34px;
    border-radius: 9px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: rgba(200, 169, 81, 0.15);
    border: 1.5px solid var(--gold);
    flex-shrink: 0;
  }
  .brand span.accent { color: var(--gold); }
  nav.nav-links {
    display: flex;
    align-items: center;
    gap: 18px;
    flex-wrap: wrap;
    font-size: 0.9rem;
    font-weight: 600;
  }
  nav.nav-links a {
    color: #E2E8F0;
    text-decoration: none;
    transition: color 0.15s ease;
  }
  nav.nav-links a:hover,
  nav.nav-links a[aria-current="page"] {
    color: var(--gold);
  }
  .btn-launch {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 9px 16px;
    border-radius: 10px;
    background: var(--gold);
    color: var(--navy) !important;
    font-weight: 800;
    font-size: 0.875rem;
    text-decoration: none;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.22);
  }
  .btn-launch:hover {
    background: var(--gold-light);
  }
  .hero {
    background: radial-gradient(circle at top right, rgba(200, 169, 81, 0.18), transparent 52%),
                linear-gradient(180deg, var(--navy) 0%, #10264C 100%);
    color: #FFFFFF;
    padding: 64px 0 72px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  }
  .hero-grid {
    display: grid;
    grid-template-columns: 1.1fr 0.9fr;
    gap: 40px;
    align-items: center;
  }
  @media (max-width: 900px) {
    .hero { padding: 48px 0 56px; }
    .hero-grid { grid-template-columns: 1fr; gap: 32px; }
  }
  .hero-badge {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 6px 12px;
    border-radius: 999px;
    background: rgba(200, 169, 81, 0.16);
    border: 1px solid rgba(200, 169, 81, 0.45);
    color: var(--gold-light);
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    margin-bottom: 16px;
  }
  .hero h1 {
    margin: 0 0 16px;
    font-size: clamp(2rem, 3.6vw, 3rem);
    line-height: 1.12;
    letter-spacing: -0.025em;
    font-weight: 900;
  }
  .hero p.lead {
    margin: 0 0 26px;
    font-size: 1.08rem;
    color: #CBD5E1;
    max-width: 560px;
  }
  .hero-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
  }
  .btn-primary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 13px 22px;
    border-radius: 12px;
    background: var(--gold);
    color: var(--navy);
    font-weight: 800;
    font-size: 0.96rem;
    text-decoration: none;
    box-shadow: 0 6px 20px rgba(200, 169, 81, 0.25);
  }
  .btn-primary:hover { background: var(--gold-light); }
  .btn-secondary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 12px 20px;
    border-radius: 12px;
    border: 1.5px solid rgba(255, 255, 255, 0.28);
    background: rgba(255, 255, 255, 0.07);
    color: #FFFFFF;
    font-weight: 700;
    font-size: 0.94rem;
    text-decoration: none;
  }
  .btn-secondary:hover {
    border-color: var(--gold);
    background: rgba(255, 255, 255, 0.13);
  }
  .mockup-card {
    background: #FFFFFF;
    color: var(--text);
    border-radius: 18px;
    border: 1px solid rgba(255, 255, 255, 0.2);
    box-shadow: 0 24px 48px rgba(4, 12, 28, 0.42);
    overflow: hidden;
  }
  .mockup-topbar {
    background: #0F274F;
    color: #FFFFFF;
    padding: 12px 16px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 0.78rem;
    font-weight: 700;
    border-bottom: 2px solid var(--gold);
  }
  .mockup-body {
    padding: 16px;
    display: grid;
    gap: 12px;
  }
  .pace-strip {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 8px;
  }
  .pace-pill {
    border: 1px solid var(--border);
    background: #F8FAFC;
    border-radius: 10px;
    padding: 8px 10px;
  }
  .pace-pill .label {
    font-size: 0.65rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
  }
  .pace-pill .val {
    font-size: 0.88rem;
    font-weight: 800;
    color: var(--navy);
    margin-top: 2px;
  }
  .workout-rows {
    display: grid;
    gap: 8px;
  }
  .w-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid var(--border);
    background: #FFFFFF;
    font-size: 0.82rem;
  }
  .w-band {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-weight: 800;
    font-size: 0.76rem;
    padding: 3px 9px;
    border-radius: 999px;
    flex-shrink: 0;
  }
  .band-blue { background: rgba(37, 99, 235, 0.12); color: #1D4ED8; }
  .band-gold { background: rgba(200, 169, 81, 0.22); color: #8A6D1B; }
  .band-emerald { background: rgba(5, 150, 105, 0.12); color: #047857; }
  section.section {
    padding: 64px 0;
  }
  section.section-alt {
    background: #FFFFFF;
    border-top: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
  }
  .section-head {
    max-width: 680px;
    margin-bottom: 34px;
  }
  .eyebrow {
    font-size: 0.78rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #9A7B26;
    margin-bottom: 8px;
  }
  .section-head h2 {
    margin: 0 0 10px;
    font-size: clamp(1.55rem, 2.6vw, 2.15rem);
    line-height: 1.2;
    letter-spacing: -0.02em;
    color: var(--navy);
  }
  .section-head p {
    margin: 0;
    color: var(--secondary);
    font-size: 1rem;
  }
  .modes-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 24px;
  }
  @media (max-width: 780px) {
    .modes-grid { grid-template-columns: 1fr; }
    .pace-strip { grid-template-columns: repeat(2, 1fr); }
  }
  .card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 26px;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.05);
  }
  .card h3 {
    margin: 0 0 8px;
    font-size: 1.2rem;
    color: var(--navy);
  }
  .card p {
    margin: 0 0 14px;
    color: var(--secondary);
    font-size: 0.95rem;
  }
  .card ul {
    margin: 0;
    padding-left: 18px;
    color: var(--secondary);
    font-size: 0.92rem;
  }
  .card li + li { margin-top: 7px; }
  .features-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 20px;
  }
  @media (max-width: 900px) { .features-grid { grid-template-columns: repeat(2, 1fr); } }
  @media (max-width: 600px) { .features-grid { grid-template-columns: 1fr; } }
  .feature-tag {
    display: inline-block;
    padding: 4px 10px;
    border-radius: 8px;
    background: var(--gold-tint);
    color: #8A6D1B;
    font-size: 0.72rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin-bottom: 12px;
  }
  .steps-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 20px;
  }
  @media (max-width: 760px) { .steps-grid { grid-template-columns: 1fr; } }
  .step-num {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    background: var(--navy);
    color: var(--gold);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-weight: 900;
    font-size: 0.95rem;
    margin-bottom: 12px;
  }
  footer.site-footer {
    background: var(--navy);
    color: #CBD5E1;
    padding: 34px 0;
    border-top: 3px solid var(--gold);
    font-size: 0.88rem;
  }
  .footer-inner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }
  .footer-links {
    display: flex;
    gap: 18px;
    flex-wrap: wrap;
  }
  .footer-links a {
    color: #E2E8F0;
    text-decoration: none;
  }
  .footer-links a:hover {
    color: var(--gold);
    text-decoration: underline;
  }
  .legal-wrap {
    max-width: 780px;
    margin: 34px auto 56px;
    padding: 0 20px;
  }
  .legal-card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 30px 26px;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);
  }
  .legal-card h1 {
    margin: 0 0 6px;
    font-size: 1.75rem;
    line-height: 1.25;
    color: var(--navy);
  }
  .legal-card .effective {
    margin: 0 0 22px;
    font-size: 0.88rem;
    font-weight: 600;
    color: var(--muted);
  }
  .legal-card h2 {
    margin: 24px 0 8px;
    font-size: 1.08rem;
    color: var(--navy);
  }
  .legal-card a { color: #1D4ED8; }
  .pricing-promo {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    background: var(--gold-tint);
    border: 1px solid rgba(200, 169, 81, 0.45);
    color: var(--navy);
    border-radius: 12px;
    padding: 10px 16px;
    font-size: 0.9rem;
    font-weight: 600;
    margin-top: 14px;
  }
  .pricing-promo code {
    background: var(--navy);
    color: var(--gold);
    padding: 3px 9px;
    border-radius: 6px;
    font-weight: 800;
    letter-spacing: 0.04em;
    font-size: 0.85rem;
  }
  .pricing-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 24px;
  }
  @media (max-width: 820px) { .pricing-grid { grid-template-columns: 1fr; } }
  .pricing-card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 18px;
    padding: 26px;
    box-shadow: 0 2px 6px rgba(15, 23, 42, 0.05);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .pricing-card.featured {
    border-color: var(--gold);
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.09);
  }
  .pricing-tier-row {
    border-top: 1px solid var(--border);
    padding: 14px 0;
  }
  .pricing-tier-row:first-of-type { margin-top: 10px; }
  .pricing-tier-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .pricing-tier-name {
    font-weight: 800;
    color: var(--navy);
    font-size: 1.02rem;
  }
  .pricing-tier-cap {
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--muted);
  }
  .pricing-rates {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
    margin-top: 10px;
  }
  @media (max-width: 520px) { .pricing-rates { grid-template-columns: 1fr; } }
  .rate-box {
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 10px 11px;
  }
  .rate-box.best {
    background: rgba(200, 169, 81, 0.12);
    border-color: rgba(200, 169, 81, 0.55);
  }
  .rate-label {
    font-size: 0.72rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
  }
  .rate-price {
    font-size: 1.15rem;
    font-weight: 900;
    color: var(--navy);
    margin-top: 2px;
  }
  .rate-sub {
    font-size: 0.76rem;
    color: var(--secondary);
    margin-top: 2px;
  }
  .pricing-cta {
    margin-top: 18px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    padding: 12px 18px;
    border-radius: 10px;
    background: var(--navy);
    color: #FFFFFF;
    font-weight: 700;
    text-decoration: none;
    transition: background 0.15s ease;
  }
  .pricing-cta:hover { background: var(--navy-soft); }
  .pricing-notes {
    margin-top: 20px;
    padding: 16px 20px;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 14px;
    font-size: 0.9rem;
    color: var(--secondary);
    display: flex;
    flex-wrap: wrap;
    gap: 14px 28px;
    justify-content: space-between;
  }
`;

function renderHeader(activePath = '/') {
  return `
    <header class="site-header">
      <div class="container header-inner">
        <a class="brand" href="/">
          <span class="brand-mark" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 64 64" fill="none">
              <path d="M10 53.5Q34 52.5 54 42.5" stroke="#C8A951" stroke-width="3.4" stroke-linecap="round"/>
              <path d="M14 57.5Q37 56.5 54.5 48" stroke="#E8D59B" stroke-opacity="0.75" stroke-width="2" stroke-linecap="round"/>
              <path d="M11 26.5H20.5" stroke="#C8A951" stroke-opacity="0.85" stroke-width="2.4" stroke-linecap="round"/>
              <path d="M13.5 32H19.5" stroke="#C8A951" stroke-opacity="0.65" stroke-width="2" stroke-linecap="round"/>
              <circle cx="41" cy="15.5" r="4.3" fill="#F8FAFC"/>
              <path d="M37 23L31.5 34.5" stroke="#F8FAFC" stroke-width="5.2" stroke-linecap="round"/>
              <path d="M37 23.5L43.5 27.5L49.5 23.5" stroke="#F8FAFC" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="M35.5 24L27.5 25L23.5 30.5" stroke="#F8FAFC" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="M32 34.5L42.5 36L40.5 45" stroke="#F8FAFC" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="M31.5 34.5L25.5 42L17.5 45" stroke="#F8FAFC" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </span>
          <span>Tempo<span class="accent">HQ</span></span>
        </a>
        <nav class="nav-links" aria-label="Primary navigation">
          <a href="/#features">Features</a>
          <a href="/#high-school">High School</a>
          <a href="/#private-coaches">Private Coaches</a>
          <a href="/#pricing">Pricing</a>
          <a href="/privacy.html"${activePath === '/privacy.html' ? ' aria-current="page"' : ''}>Privacy</a>
          <a href="/terms.html"${activePath === '/terms.html' ? ' aria-current="page"' : ''}>Terms</a>
          <a href="/support.html"${activePath === '/support.html' ? ' aria-current="page"' : ''}>Support</a>
          <a class="btn-launch" href="${APP_ORIGIN}">Launch App &rarr;</a>
        </nav>
      </div>
    </header>
  `;
}

function renderFooter() {
  return `
    <footer class="site-footer">
      <div class="container footer-inner">
        <div>
          <strong>TempoHQ</strong> &bull; Distance, XC &amp; Track Coaching Platform &bull;
          <a href="mailto:${CONTACT_EMAIL}" style="color:#E8D59B;">${CONTACT_EMAIL}</a>
        </div>
        <div class="footer-links">
          <a href="${APP_ORIGIN}">Open App</a>
          <a href="/support.html">Support</a>
          <a href="/privacy.html">Privacy Policy</a>
          <a href="/terms.html">Terms of Service</a>
          <a href="https://foundrylift.com">Foundry Lift</a>
        </div>
      </div>
    </footer>
  `;
}

function renderPage({ title, description, body, activePath = '/' }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#0B1D3A" />
    <meta name="description" content="${description}" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <title>${title}</title>
    <style>${BASE_STYLES}</style>
  </head>
  <body>
    ${renderHeader(activePath)}
    ${body}
    ${renderFooter()}
  </body>
</html>`;
}

function renderHomePage() {
  return renderPage({
    title: 'TempoHQ — Distance Running, XC & Track Coaching Platform',
    description:
      'Training schedules, live VDOT & sprint paces, meet entry matrices, activation checklists, and athlete workout logs for high school teams and private coaches.',
    activePath: '/',
    body: `
      <main>
        <section class="hero">
          <div class="container hero-grid">
            <div>
              <div class="hero-badge">Built for XC, Track &amp; Distance Coaches</div>
              <h1>One Coaching Hub for Every Runner, Event Group &amp; Season.</h1>
              <p class="lead">
                Plan weekly and monthly cycles by training band or individual runner, prescribe
                automatic VDOT &amp; sprint split targets, run meet entries in a spreadsheet matrix,
                and keep athletes connected from one mobile-ready PWA.
              </p>
              <div class="hero-actions">
                <a class="btn-primary" href="${APP_ORIGIN}">Launch TempoHQ App &rarr;</a>
                <a class="btn-secondary" href="mailto:${CONTACT_EMAIL}?subject=TempoHQ%20Coach%20Access">
                  Request Coach Access
                </a>
              </div>
            </div>

            <div class="mockup-card" aria-label="Sample TempoHQ workspace preview">
              <div class="mockup-topbar">
                <span>Coach Command &bull; Competition Phase</span>
                <span style="color:#E8D59B;">VDOT 54 &bull; Live Paces</span>
              </div>
              <div class="mockup-body">
                <div class="pace-strip">
                  <div class="pace-pill">
                    <div class="label">Easy</div>
                    <div class="val">7:12–7:48</div>
                  </div>
                  <div class="pace-pill">
                    <div class="label">Tempo</div>
                    <div class="val">6:14 /mi</div>
                  </div>
                  <div class="pace-pill">
                    <div class="label">CV / I</div>
                    <div class="val">5:36 /mi</div>
                  </div>
                  <div class="pace-pill">
                    <div class="label">800m Rep</div>
                    <div class="val">2:44</div>
                  </div>
                </div>
                <div class="workout-rows">
                  <div class="w-row">
                    <div>
                      <strong>Distance &bull; Tempo + Strides</strong>
                      <div style="color:#64748B;font-size:0.75rem;">20 min @ Tempo + 4 &times; 100m &bull; Alpha Hard</div>
                    </div>
                    <span class="w-band band-blue">Blue Band</span>
                  </div>
                  <div class="w-row">
                    <div>
                      <strong>Mid-Distance &bull; 400m / 800m Cutdown</strong>
                      <div style="color:#64748B;font-size:0.75rem;">3 &times; (400 / 200) @ Race Effort &bull; XC Warmup</div>
                    </div>
                    <span class="w-band band-gold">Mid-D</span>
                  </div>
                  <div class="w-row">
                    <div>
                      <strong>Sprints &amp; Hurdles &bull; 5-Hurdle Rhythm</strong>
                      <div style="color:#64748B;font-size:0.75rem;">4 &times; 5H 3-step + Block Starts &bull; Recovery Drills</div>
                    </div>
                    <span class="w-band band-emerald">Hurdles</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section class="section section-alt" id="high-school">
          <div class="container">
            <div class="section-head">
              <div class="eyebrow">Two Isolated Workspace Modes</div>
              <h2>Tailored for Full High School Staffs and 1-on-1 Private Coaches</h2>
              <p>
                Every program runs inside its own isolated tenant with dedicated rosters,
                terminology, training bands, and season dates.
              </p>
            </div>
            <div class="modes-grid">
              <div class="card">
                <div class="feature-tag">High School Teams</div>
                <h3>XC &amp; Multi-Discipline Track Staffs</h3>
                <p>
                  Built around multi-coach programs with Distance, Mid-Distance (400m/800m),
                  Sprints, and Hurdles working cleanly side by side.
                </p>
                <ul>
                  <li>Scope assistant coaches to their assigned event group(s) while head coaches manage all groups</li>
                  <li>Varsity/JV Cross Country plus Indoor &amp; Outdoor Track meet entry spreadsheets with CSV export</li>
                  <li>School-domain self-join requests (e.g., verified student emails) with 1-click coach approval</li>
                  <li>Season milestone calendars: Conditioning, Callout, First Practice, Postseason, State &amp; Banquet</li>
                </ul>
              </div>
              <div class="card" id="private-coaches">
                <div class="feature-tag">Adult &amp; 1-on-1 Coaching</div>
                <h3>Private Distance &amp; Marathon Coaches</h3>
                <p>
                  A streamlined, roster-private coaching dashboard built for post-collegiate,
                  marathon, half-marathon, and adult fitness runners.
                </p>
                <ul>
                  <li>Private runner cohorts with no shared public athlete roster dropdowns</li>
                  <li>Per-coach default Miles or Minutes preference plus customizable workout categories</li>
                  <li>Individual athlete weekly planners, goal-race timelines, and 1-click VDOT overrides</li>
                  <li>Instant workout undo history, compact Monthly view toggle, and week-copy workflows</li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section class="section" id="features">
          <div class="container">
            <div class="section-head">
              <div class="eyebrow">Built from Real Coaching Workflows</div>
              <h2>Everything Required Between Monday Practice and Championship Saturday</h2>
            </div>
            <div class="features-grid">
              <div class="card">
                <div class="feature-tag">Planning</div>
                <h3>Weekly &amp; Monthly Planners</h3>
                <p>
                  Build schedules by training band or individual runner, copy prior weeks intact,
                  toggle Monthly overview, and undo edits in one click.
                </p>
              </div>
              <div class="card">
                <div class="feature-tag">Precision Pacing</div>
                <h3>Live VDOT &amp; Sprint Targets</h3>
                <p>
                  Automatically translate every runner&apos;s current VDOT or sprint PRs into exact
                  training splits on their daily workout card.
                </p>
              </div>
              <div class="card">
                <div class="feature-tag">Routines</div>
                <h3>Activation &amp; Mobility Checklists</h3>
                <p>
                  Order pre-run and post-run circuits, Alpha checklists, dynamic warmups, hip
                  series, and custom coach drills directly into practice flow.
                </p>
              </div>
              <div class="card">
                <div class="feature-tag">Meets</div>
                <h3>Meet Registration Matrix</h3>
                <p>
                  Check athlete events in a discipline-highlighted spreadsheet grid, archive past
                  meets, copy registrations forward, and export clean CSVs.
                </p>
              </div>
              <div class="card">
                <div class="feature-tag">Accountability</div>
                <h3>Mobile PWA Logs &amp; Alerts</h3>
                <p>
                  Athletes install TempoHQ on iOS or Android, log miles/minutes and RPE offline, and
                  flag trainer pain alerts directly on Coach Home.
                </p>
              </div>
              <div class="card">
                <div class="feature-tag">Security</div>
                <h3>Row-Level Tenant Isolation</h3>
                <p>
                  Backed by Supabase PostgreSQL Row-Level Security so athletes see only their own
                  logs and every coaching workspace remains strictly fenced.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section class="section section-alt">
          <div class="container">
            <div class="section-head">
              <div class="eyebrow">30-Second Onboarding</div>
              <h2>Ready for Your Roster Before Practice Starts</h2>
            </div>
            <div class="steps-grid">
              <div class="card">
                <div class="step-num">1</div>
                <h3>Share One Invite Link</h3>
                <p>
                  Coaches copy a single team or personal invite link from Roster &amp; Staff and send
                  it to athletes or assistant staff.
                </p>
              </div>
              <div class="card">
                <div class="step-num">2</div>
                <h3>Sign In with Google or Email</h3>
                <p>
                  Returning athletes match automatically or claim their roster name; unrostered
                  students submit a Request to Join for coach approval.
                </p>
              </div>
              <div class="card">
                <div class="step-num">3</div>
                <h3>Train, Pace &amp; Log Anywhere</h3>
                <p>
                  Athletes add TempoHQ to their home screen to check paces, watch checklists, and
                  submit workout logs in seconds.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="pricing" class="section">
          <div class="container">
            <div class="section-head">
              <div class="eyebrow">Head Coach Pricing</div>
              <h2>Simple Program Pricing — Athletes &amp; Assistants Are Always Free</h2>
              <p>
                Only Head Coach accounts subscribe. Seasonal (6-month, 10% off) and Annual (20% off)
                plans start with a <strong>14-day free trial</strong> for easy school or club
                reimbursement, and teams can pause off-season anytime.
              </p>
              <div class="pricing-promo">
                <span>Indiana High School Coaches:</span>
                <span>Enter promo code <code>IHSAA-2027</code> at checkout for $15/mo (Standard) or $25/mo (Program) rates with full seasonal &amp; annual discounts.</span>
              </div>
            </div>

            <div class="pricing-grid">
              <div class="pricing-card featured">
                <div>
                  <div class="feature-tag">High School XC &amp; Track</div>
                  <h3>High School Head Coach</h3>
                  <p>
                    Built for full XC and Track programs with event-group training bands, meet entry
                    matrices, VDOT &amp; sprint paces, and trainer alerts.
                  </p>

                  <div class="pricing-tier-row">
                    <div class="pricing-tier-head">
                      <span class="pricing-tier-name">HS Standard</span>
                      <span class="pricing-tier-cap">Up to 40 active athletes</span>
                    </div>
                    <div class="pricing-rates">
                      <div class="rate-box">
                        <div class="rate-label">Monthly</div>
                        <div class="rate-price">$20<span style="font-size:0.75rem;font-weight:600;">/mo</span></div>
                        <div class="rate-sub">$15/mo w/ IHSAA-2027</div>
                      </div>
                      <div class="rate-box">
                        <div class="rate-label">Seasonal &bull; 6 mo</div>
                        <div class="rate-price">$108</div>
                        <div class="rate-sub">14d trial &bull; $81 w/ code</div>
                      </div>
                      <div class="rate-box best">
                        <div class="rate-label">Annual &bull; 20% off</div>
                        <div class="rate-price">$192</div>
                        <div class="rate-sub">14d trial &bull; $144 w/ code</div>
                      </div>
                    </div>
                  </div>

                  <div class="pricing-tier-row">
                    <div class="pricing-tier-head">
                      <span class="pricing-tier-name">HS Program</span>
                      <span class="pricing-tier-cap">41+ Unlimited athletes</span>
                    </div>
                    <div class="pricing-rates">
                      <div class="rate-box">
                        <div class="rate-label">Monthly</div>
                        <div class="rate-price">$30<span style="font-size:0.75rem;font-weight:600;">/mo</span></div>
                        <div class="rate-sub">$25/mo w/ IHSAA-2027</div>
                      </div>
                      <div class="rate-box">
                        <div class="rate-label">Seasonal &bull; 6 mo</div>
                        <div class="rate-price">$162</div>
                        <div class="rate-sub">14d trial &bull; $135 w/ code</div>
                      </div>
                      <div class="rate-box best">
                        <div class="rate-label">Annual &bull; 20% off</div>
                        <div class="rate-price">$288</div>
                        <div class="rate-sub">14d trial &bull; $240 w/ code</div>
                      </div>
                    </div>
                  </div>
                </div>

                <a class="pricing-cta" href="${APP_ORIGIN}?start=coach">
                  Start 14-Day Free Trial (High School) &rarr;
                </a>
              </div>

              <div class="pricing-card">
                <div>
                  <div class="feature-tag">Adult &amp; Private Coaching</div>
                  <h3>Adult &amp; Club Head Coach</h3>
                  <p>
                    Individualized miles-or-minutes training calendars, race buildouts, custom run
                    categories, and private athlete logs for adult distance coaches.
                  </p>

                  <div class="pricing-tier-row">
                    <div class="pricing-tier-head">
                      <span class="pricing-tier-name">Adult Starter</span>
                      <span class="pricing-tier-cap">Up to 15 active runners</span>
                    </div>
                    <div class="pricing-rates">
                      <div class="rate-box">
                        <div class="rate-label">Monthly</div>
                        <div class="rate-price">$15<span style="font-size:0.75rem;font-weight:600;">/mo</span></div>
                        <div class="rate-sub">Cancel or pause anytime</div>
                      </div>
                      <div class="rate-box">
                        <div class="rate-label">Seasonal &bull; 6 mo</div>
                        <div class="rate-price">$81</div>
                        <div class="rate-sub">10% off &bull; 14-day trial</div>
                      </div>
                      <div class="rate-box best">
                        <div class="rate-label">Annual &bull; 20% off</div>
                        <div class="rate-price">$144</div>
                        <div class="rate-sub">Best value &bull; 14-day trial</div>
                      </div>
                    </div>
                  </div>

                  <div class="pricing-tier-row">
                    <div class="pricing-tier-head">
                      <span class="pricing-tier-name">Adult Pro</span>
                      <span class="pricing-tier-cap">16+ Unlimited runners</span>
                    </div>
                    <div class="pricing-rates">
                      <div class="rate-box">
                        <div class="rate-label">Monthly</div>
                        <div class="rate-price">$25<span style="font-size:0.75rem;font-weight:600;">/mo</span></div>
                        <div class="rate-sub">Cancel or pause anytime</div>
                      </div>
                      <div class="rate-box">
                        <div class="rate-label">Seasonal &bull; 6 mo</div>
                        <div class="rate-price">$135</div>
                        <div class="rate-sub">10% off &bull; 14-day trial</div>
                      </div>
                      <div class="rate-box best">
                        <div class="rate-label">Annual &bull; 20% off</div>
                        <div class="rate-price">$240</div>
                        <div class="rate-sub">Best value &bull; 14-day trial</div>
                      </div>
                    </div>
                  </div>
                </div>

                <a class="pricing-cta" href="${APP_ORIGIN}?start=coach">
                  Start 14-Day Free Trial (Adult Coach) &rarr;
                </a>
              </div>
            </div>

            <div class="pricing-notes">
              <span><strong>Off-Season Pause:</strong> Suspend billing between XC and Track while preserving every past log &amp; PR in read-only mode (future plan locked until resumed).</span>
              <span><strong>$0 Per Athlete &amp; Assistant:</strong> Every runner and assistant staff member joins free.</span>
            </div>
          </div>
        </section>
      </main>
    `,
  });
}

function renderPrivacyPage() {
  return renderPage({
    title: 'Privacy Policy — TempoHQ',
    description: 'TempoHQ Privacy Policy',
    activePath: '/privacy.html',
    body: `
      <main class="legal-wrap">
        <article class="legal-card">
          <h1>TempoHQ Privacy Policy</h1>
          <p class="effective">Effective Date: December 11, 2026</p>

          <p>
            TempoHQ is a cross country, track &amp; field, and distance running coaching platform
            built for invited high school teams and private coaches. This Privacy Policy describes
            what information we collect, how it is used, and how athletes and coaches can manage
            their data.
          </p>

          <h2>1. Information We Collect</h2>
          <ul>
            <li>
              <strong>Account Identity:</strong> When you sign in with Google or create an
              email/password account via Supabase Auth, we receive your email address and display
              name solely to verify your identity and match you to your invited team workspace.
            </li>
            <li>
              <strong>Team &amp; Roster Information:</strong> Coaches and approved join requests
              provide athletic roster details such as name, graduation year, competition division,
              event discipline(s), training group, and performance benchmarks (such as VDOT or sprint
              times).
            </li>
            <li>
              <strong>Training Activity:</strong> Daily workout schedules, athlete workout logs
              (minutes, miles/meters, effort ratings, optional notes, and trainer check-in flags),
              race results, meet RSVPs/entries, and coach feedback.
            </li>
          </ul>

          <h2>2. How We Use Information</h2>
          <ul>
            <li>Authenticate athletes and coaches securely into their assigned team workspace.</li>
            <li>Calculate individualized training paces, daily schedules, and season progression summaries.</li>
            <li>Enable coaches to publish practices, coordinate meets, and respond to athlete logs or join requests.</li>
          </ul>

          <h2>3. Google User Data &amp; Zero Advertising Commitment</h2>
          <p>
            TempoHQ requests only basic Google sign-in identity scopes (<code>openid</code>,
            <code>email</code>, and <code>profile</code>) through Supabase Auth. We do not access
            Gmail messages, Google Drive files, Google Calendar events, or Google Contacts. TempoHQ
            contains no advertisements and never sells, rents, or shares user or student data with
            third-party data brokers or marketers.
          </p>

          <h2>4. Student Privacy &amp; Data Isolation</h2>
          <p>
            Application data is stored in Supabase PostgreSQL with Row-Level Security (RLS)
            enforcing strict per-program workspace isolation (<code>program_id</code>). Athletes can
            view their own training logs and team workout schedules, and cannot access other
            students&apos; private workout logs, injury notes, or email addresses.
          </p>

          <h2>5. Data Retention &amp; Deletion Requests</h2>
          <p>
            Coaches manage their program&apos;s active roster during the season. Athletes, parents,
            or coaches may request corrections or removal of profile details or workout logs at any
            time by contacting their head coach or emailing
            <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.
          </p>
        </article>
      </main>
    `,
  });
}

function renderTermsPage() {
  return renderPage({
    title: 'Terms of Service — TempoHQ',
    description: 'TempoHQ Terms of Service',
    activePath: '/terms.html',
    body: `
      <main class="legal-wrap">
        <article class="legal-card">
          <h1>TempoHQ Terms of Service</h1>
          <p class="effective">Effective Date: December 11, 2026</p>

          <p>
            By accessing or using TempoHQ, you agree to these Terms of Service. If you are using
            TempoHQ on behalf of a school team or coaching program, you agree on behalf of that
            organization.
          </p>

          <h2>1. Service Description</h2>
          <p>
            TempoHQ provides training calendars, pace calculators, meet entry tools, and daily
            workout logging for invited high school cross country/track programs and private
            distance coaches.
          </p>

          <h2>2. Accounts &amp; Acceptable Use</h2>
          <ul>
            <li>
              Access to team workspaces is by coach invitation or verified school-domain join
              request.
            </li>
            <li>
              You must provide accurate name and roster information, use only invite codes intended
              for your team, and never impersonate another athlete or coach.
            </li>
            <li>
              You may not attempt to bypass program isolation controls, scrape team data, or
              disrupt service availability.
            </li>
          </ul>

          <h2>3. Training &amp; Medical Disclaimer</h2>
          <p>
            Workout prescriptions, pace calculations, and injury check-in flags in TempoHQ are
            coaching organization tools only and do not constitute medical, diagnostic, or
            healthcare advice. Always follow your coach&apos;s in-person guidance and consult a
            licensed athletic trainer or physician for pain, illness, or injury.
          </p>

          <h2>4. Availability &amp; Updates</h2>
          <p>
            TempoHQ is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis.
            Features may be updated, improved, or modified over time to support seasonal coaching
            needs.
          </p>

          <h2>5. Contact</h2>
          <p>
            Questions about these Terms or a team workspace can be directed to
            <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.
          </p>
        </article>
      </main>
    `,
  });
}

function renderSupportPage() {
  return renderPage({
    title: 'Support — TempoHQ',
    description: 'TempoHQ Support & Help Center',
    activePath: '/support.html',
    body: `
      <main class="legal-wrap">
        <article class="legal-card">
          <h1>TempoHQ Support</h1>
          <p class="effective">Bebop Solutions LLC &bull; Distance Running Coaching Platform</p>

          <p>
            Need help with your team workspace, athlete invite code, calendar subscription, or
            mobile app? Email us anytime at
            <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a> and we will respond promptly.
          </p>

          <h2>Common Questions</h2>
          <ul>
            <li>
              <strong>How do athletes join a team?</strong> Ask your coach for your team invite link
              or code, then sign in with Google or email on the join screen.
            </li>
            <li>
              <strong>Does TempoHQ work offline at meets and practice?</strong> Yes. Recent training
              plans, VDOT target paces, and logged runs are cached locally and sync automatically
              when connectivity returns.
            </li>
            <li>
              <strong>How do I subscribe my Apple or Google Calendar?</strong> Open the Schedule or
              Meets tab and tap <em>Subscribe</em> to copy your private calendar feed URL.
            </li>
            <li>
              <strong>How do I delete my account or data?</strong> Coaches can remove athlete records
              from Roster Manager, or you can request full account deletion by emailing
              <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.
            </li>
          </ul>
        </article>
      </main>
    `,
  });
}

function htmlResponse(html, status = 200, maxAge = 300) {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': `public, max-age=${maxAge}`,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    },
  });
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (url.hostname === 'www.tempohq.run' || url.hostname === 'tempohq.foundrylift.com') {
      return Response.redirect(`https://tempohq.run${url.pathname}${url.search}`, 301);
    }

    if (path === '/app' || path.startsWith('/app/')) {
      const target = new URL(APP_ORIGIN);
      target.search = url.search;
      return Response.redirect(target.toString(), 302);
    }

    if (path === '/' || path === '/index.html') {
      if (
        url.searchParams.has('invite') ||
        url.searchParams.has('code') ||
        url.searchParams.has('state') ||
        url.searchParams.has('token_hash')
      ) {
        const target = new URL(APP_ORIGIN);
        target.search = url.search;
        return Response.redirect(target.toString(), 302);
      }
      return htmlResponse(renderHomePage(), 200, 300);
    }

    if (path === '/privacy' || path === '/privacy.html') {
      return htmlResponse(renderPrivacyPage(), 200, 300);
    }

    if (path === '/terms' || path === '/terms.html') {
      return htmlResponse(renderTermsPage(), 200, 300);
    }

    if (path === '/support' || path === '/support.html') {
      return htmlResponse(renderSupportPage(), 200, 300);
    }

    if (path === '/favicon.svg') {
      return new Response(FAVICON_SVG, {
        status: 200,
        headers: {
          'Content-Type': 'image/svg+xml; charset=utf-8',
          'Cache-Control': 'public, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    if (path === '/icon-192.png' || path === '/apple-touch-icon.png') {
      const png = await renderIconPng(192);
      return new Response(png, {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'public, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    if (path === '/icon-512.png') {
      const png = await renderIconPng(512);
      return new Response(png, {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'public, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    return htmlResponse(
      renderPage({
        title: 'Page Not Found — TempoHQ',
        description: 'Page not found',
        body: `
          <main class="legal-wrap">
            <article class="legal-card">
              <h1>Page Not Found</h1>
              <p>The page you requested does not exist on TempoHQ.</p>
              <p style="margin-top:20px;">
                <a class="btn-primary" href="/">Back to Home</a>
              </p>
            </article>
          </main>
        `,
      }),
      404,
      60
    );
  },
};

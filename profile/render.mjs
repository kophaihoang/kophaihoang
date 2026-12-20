// Draws every profile card (light + dark) into profile/cards/ and rewrites readme.md.
// Edit profile/config.json, then run: npm run render
import { mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as icons from 'simple-icons';

const root = new URL('../', import.meta.url);
const config = JSON.parse(await readFile(new URL('profile/config.json', root), 'utf8'));
const data = await loadData();

/* ---------------- colours ---------------- */

function toHsl(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  if (!d) return [0, 0, l];
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
}
function hsl(h, s, l) {
  const f = (n) => {
    const k = (n + h / 30) % 12;
    const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
const [H, S] = toHsl(config.accent || '#FF6A1A');
const THEMES = {
  dark: {
    card: '#110C0A', border: '#2B1E18', text: '#F6EEE8', sub: '#9D8E85', tile: '#1A1310',
    sq: [0.09, 0.2, 0.34, 0.52, 0.68].map((l) => hsl(H, Math.min(1, S), l)),
  },
  light: {
    card: '#FFF8F2', portraitInvert: true, border: '#E3CDBD', text: '#140A05', sub: '#5C4B41', tile: '#F5E6DA',
    sq: [0.87, 0.7, 0.55, 0.45, 0.28].map((l) => hsl(H, Math.min(1, S), l)),
  },
};
const ACC = (t) => t.sq[3];

/* ---------------- helpers ---------------- */

const FONT = "ui-monospace, 'SFMono-Regular', 'JetBrains Mono', Menlo, Consolas, 'Liberation Mono', monospace";
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));

function text(x, y, str, { size = 13, fill, weight = 400, anchor = 'start', opacity } = {}) {
  return `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="${weight}" text-anchor="${anchor}"${opacity ? ` opacity="${opacity}"` : ''}>${esc(str)}</text>`;
}

function wrap(str, max) {
  const lines = [];
  let line = '';
  for (const word of str.split(' ')) {
    if ((line + ' ' + word).trim().length > max) { lines.push(line); line = word; } else line = (line + ' ' + word).trim();
  }
  if (line) lines.push(line);
  return lines;
}

// A terminal-style card: rounded frame, three dots and a "$ command" title.
function card(w, h, t, command, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="${FONT}">
<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="${t.card}" stroke="${t.border}"/>
${command ? `<circle cx="20" cy="20" r="4" fill="${t.sq[2]}"/><circle cx="34" cy="20" r="4" fill="${t.sq[1]}"/><circle cx="48" cy="20" r="4" fill="${t.border}"/>
${text(66, 24, '$ ', { fill: ACC(t), weight: 700 })}<text x="82" y="24" font-size="13" fill="${t.text}" font-weight="700">${esc(command)}</text>` : ''}
${body}
</svg>`;
}

function iconPath(slug, x, y, size, fill) {
  const key = 'si' + slug[0].toUpperCase() + slug.slice(1);
  const icon = icons[key];
  if (!icon) return `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="4" fill="${fill}" opacity="0.4"/>`;
  return `<g transform="translate(${x} ${y}) scale(${size / 24})"><path d="${icon.path}" fill="${fill}"/></g>`;
}
const GLOBE = 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm6.9 6h-2.9a15.7 15.7 0 0 0-1.4-3.6A8 8 0 0 1 18.9 8ZM12 4c.8 1.2 1.5 2.5 1.9 4h-3.8c.4-1.5 1.1-2.8 1.9-4ZM4.3 14a8.2 8.2 0 0 1 0-4h3.4a16.5 16.5 0 0 0 0 4H4.3Zm.8 2h2.9c.3 1.3.8 2.5 1.4 3.6A8 8 0 0 1 5.1 16ZM8 8H5.1a8 8 0 0 1 4.3-3.6C8.8 5.5 8.3 6.7 8 8Zm4 12c-.8-1.2-1.5-2.5-1.9-4h3.8c-.4 1.5-1.1 2.8-1.9 4Zm2.3-6H9.7a14.7 14.7 0 0 1 0-4h4.6a14.7 14.7 0 0 1 0 4Zm.3 5.6c.6-1.1 1.1-2.3 1.4-3.6h2.9a8 8 0 0 1-4.3 3.6ZM16.3 14a16.5 16.5 0 0 0 0-4h3.4a8.2 8.2 0 0 1 0 4h-3.4Z';
const MAIL = 'M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm1 2.4V17h16V7.4l-8 5.3-8-5.3ZM5.6 7 12 11.2 18.4 7H5.6Z';

/* ---------------- data ---------------- */

async function loadData() {
  try {
    return JSON.parse(await readFile(new URL('profile/data/github.json', root), 'utf8'));
  } catch {
    if (process.env.PREVIEW_SAMPLE) return sampleData();
    return null;
  }
}
function sampleData() {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const days = [];
  const start = new Date(Date.now() - 364 * 864e5);
  for (let i = 0; i < 365; i++) {
    const d = new Date(start.getTime() + i * 864e5);
    days.push([d.toISOString().slice(0, 10), rnd() < 0.35 ? 0 : Math.floor(rnd() * 12 * (i / 365 + 0.3))]);
  }
  return {
    sample: true, commits: 612, prs: 4, issues: 2, stars: 9, repos: 12, followers: 5,
    contributions: days.reduce((a, d) => a + d[1], 0), days,
    languages: { Python: { size: 40 }, JavaScript: { size: 28 }, HTML: { size: 14 }, CSS: { size: 9 }, TypeScript: { size: 5 }, Shell: { size: 4 } },
  };
}

/* ---------------- pixel portrait ---------------- */

async function facePixels(n) {
  const { file, crop } = config.photo;
  const src = sharp(fileURLToPath(new URL(file, root))).ensureAlpha();
  const meta = await src.metadata();
  // Shrink the alpha mask so sticker outlines around the person disappear.
  const { data: raw, info } = await src.clone().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, Hh = info.height, r = Math.round(Math.min(W, Hh) * 0.03);
  const a = new Uint8Array(W * Hh);
  for (let i = 0; i < W * Hh; i++) a[i] = raw[i * 4 + 3] > 128 ? 1 : 0;
  const tmp = new Uint8Array(W * Hh), er = new Uint8Array(W * Hh);
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    let m = 1;
    for (let k = -r; k <= r && m; k++) { const xx = x + k; m = xx < 0 || xx >= W ? 0 : a[y * W + xx]; }
    tmp[y * W + x] = m;
  }
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    let m = 1;
    for (let k = -r; k <= r && m; k++) { const yy = y + k; m = yy < 0 || yy >= Hh ? 0 : tmp[yy * W + x]; }
    er[y * W + x] = m;
  }
  for (let i = 0; i < W * Hh; i++) raw[i * 4 + 3] = er[i] ? 255 : 0;

  const cut = sharp(raw, { raw: { width: W, height: Hh, channels: 4 } })
    .extract({ left: crop.x, top: crop.y, width: Math.min(crop.size, meta.width - crop.x), height: Math.min(crop.size, meta.height - crop.y) })
    .resize(n, n, { fit: 'cover', kernel: 'lanczos3' });
  const alpha = await cut.clone().extractChannel(3).raw().toBuffer();
  const grey = await cut.clone().flatten({ background: '#808080' }).greyscale().normalise().sharpen({ sigma: 0.6 }).raw().toBuffer();
  // Levels 1..4 for the person (0 is left for the background), split by brightness quantiles.
  const vals = [...grey].filter((_, i) => alpha[i] > 128).sort((x, y) => x - y);
  const q = [0.36, 0.6, 0.82].map((p) => vals[Math.floor(p * (vals.length - 1))] ?? 128);
  return [...grey].map((g, i) => (alpha[i] <= 128 ? 0 : g <= q[0] ? 1 : g <= q[1] ? 2 : g <= q[2] ? 3 : 4));
}

/* ---------------- dot-matrix letters ---------------- */

const GLYPHS = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '10001', '11001', '10101', '10011', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  ' ': Array(7).fill('00000'),
};

/* ---------------- cards ---------------- */

const FACE_N = 42;
const face = await facePixels(FACE_N);

function header(t) {
  const W = 840, Hh = 300;
  let out = '';
  const cell = 6, fx = 24, fy = 24;
  out += `<rect x="${fx - 6}" y="${fy - 6}" width="${FACE_N * cell + 12}" height="${FACE_N * cell + 12}" rx="10" fill="${t.tile}"/>`;
  face.forEach((lv, i) => {
    const x = fx + (i % FACE_N) * cell, y = fy + Math.floor(i / FACE_N) * cell;
    out += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(cell - 1.2).toFixed(1)}" height="${(cell - 1.2).toFixed(1)}" rx="1.2" fill="${t.sq[lv && t.portraitInvert ? 5 - lv : lv]}"${lv ? '' : ' opacity="0.55"'}/>`;
  });

  const name = config.name.toUpperCase();
  const left = 310, avail = W - left - 28;
  const cols = name.length * 6 - 1;
  const c = Math.min(16, avail / cols);
  const ny = 46;
  [...name].forEach((ch, li) => {
    const g = GLYPHS[ch] ?? GLYPHS[' '];
    g.forEach((row, ry) => [...row].forEach((bit, rx) => {
      const x = left + (li * 6 + rx) * c, y = ny + ry * c;
      out += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(c - 3).toFixed(1)}" height="${(c - 3).toFixed(1)}" rx="2" fill="${bit === '1' ? ACC(t) : t.sq[0]}"${bit === '1' ? '' : ' opacity="0.35"'}/>`;
    }));
  });
  const roleLines = wrap(config.role, Math.floor(avail / 8.2));
  let y = ny + 7 * c + 34;
  roleLines.forEach((l) => { out += text(left, y, l, { size: 14, fill: t.text, weight: 600 }); y += 21; });
  out += text(left, y + 8, `◉ ${config.location}`, { size: 12, fill: t.sub });
  out += text(left, y + 30, `@${config.username}`, { size: 12, fill: ACC(t), weight: 700 });
  return card(W, Hh, t, null, out);
}

function about(t) {
  const rows = config.about;
  const Hh = 52 + rows.length * 30 + 12;
  let out = '';
  const x0 = 30;
  out += `<line x1="${x0}" y1="62" x2="${x0}" y2="${52 + (rows.length - 1) * 30 + 10}" stroke="${t.sq[2]}" stroke-width="2"/>`;
  rows.forEach((r, i) => {
    const y = 66 + i * 30;
    const hash = hashOf(r.message);
    out += `<rect x="${x0 - 5}" y="${y - 9}" width="10" height="10" rx="2" fill="${i ? t.sq[2] : ACC(t)}"/>`;
    out += text(x0 + 20, y, hash, { size: 13, fill: ACC(t) });
    let x = x0 + 20 + 8 * 8.2;
    if (i === 0) {
      out += text(x, y, '(HEAD -> main)', { size: 13, fill: t.sq[4] });
      x += 15 * 8.2;
    }
    const [type, ...rest] = r.message.split(':');
    out += text(x, y, `${type}:`, { size: 13, fill: t.text, weight: 700 });
    out += text(x + (type.length + 2) * 8.2, y, rest.join(':').trim(), { size: 13, fill: t.text });
    out += text(840 - 24, y, r.date, { size: 12, fill: t.sub, anchor: 'end' });
  });
  return card(840, Hh, t, 'git log --graph --oneline', out);
}
function hashOf(s) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h.toString(16).padStart(8, '0').slice(0, 7);
}

function stack(t) {
  const items = config.stack, perRow = 8, tw = 92, th = 82, gap = 8;
  const rows = Math.ceil(items.length / perRow);
  const Hh = 50 + rows * (th + gap) + 10;
  let out = '';
  items.forEach((it, i) => {
    const x = 24 + (i % perRow) * (tw + gap), y = 46 + Math.floor(i / perRow) * (th + gap);
    out += `<rect x="${x}" y="${y}" width="${tw}" height="${th}" rx="8" fill="${t.tile}" stroke="${t.border}"/>`;
    out += iconPath(it.icon, x + tw / 2 - 15, y + 14, 30, t.text);
    out += text(x + tw / 2, y + th - 13, it.label, { size: 11, fill: t.sub, anchor: 'middle' });
  });
  return card(840, Hh, t, 'ls stack/', out);
}

function stats(t) {
  const d = data ?? {};
  const rows = [['commits', d.commits], ['pull requests', d.prs], ['issues', d.issues], ['stars', d.stars], ['public repos', d.repos]];
  const max = Math.max(1, ...rows.map((r) => Math.log10((r[1] ?? 0) + 1)));
  let out = '';
  rows.forEach(([label, v], i) => {
    const y = 66 + i * 28;
    out += text(24, y, label, { size: 13, fill: t.sub });
    const n = v == null ? 0 : Math.max(1, Math.round((Math.log10(v + 1) / max) * 12));
    for (let k = 0; k < 12; k++) out += `<rect x="${150 + k * 13}" y="${y - 10}" width="10" height="10" rx="2" fill="${k < n ? t.sq[Math.min(4, 1 + Math.floor((k / 12) * 4))] : t.sq[0]}"/>`;
    out += text(410 - 24, y, fmt(v), { size: 13, fill: t.text, weight: 700, anchor: 'end' });
  });
  return card(410, 220, t, 'git stats', out);
}

function languages(t) {
  const langs = Object.entries(data?.languages ?? {}).sort((a, b) => b[1].size - a[1].size);
  const total = langs.reduce((a, [, v]) => a + v.size, 0);
  let out = '';
  if (!total) {
    out += text(205, 125, 'counting lines…', { size: 13, fill: t.sub, anchor: 'middle' });
    return card(410, 220, t, 'cloc --languages', out);
  }
  let top = langs.slice(0, 5).map(([n, v]) => [n, v.size / total]);
  const rest = 1 - top.reduce((a, [, p]) => a + p, 0);
  if (rest > 0.005) top.push(['Other', rest]);
  // Waffle: 10 x 5 squares, each square 2%.
  const cells = [];
  top.forEach(([, p], i) => { for (let k = 0; k < Math.round(p * 50); k++) cells.push(i); });
  while (cells.length < 50) cells.push(top.length - 1);
  const shade = (i) => [t.sq[4], t.sq[3], t.sq[2], t.sq[1], t.border, t.sub][i] ?? t.sub;
  cells.slice(0, 50).forEach((c, k) => {
    out += `<rect x="${24 + (k % 10) * 15}" y="${48 + Math.floor(k / 10) * 15}" width="12" height="12" rx="2" fill="${shade(c)}"/>`;
  });
  top.forEach(([n, p], i) => {
    const y = 58 + i * 24;
    out += `<rect x="194" y="${y - 10}" width="10" height="10" rx="2" fill="${shade(i)}"/>`;
    out += text(212, y, n, { size: 12, fill: t.text });
    out += text(410 - 24, y, `${(p * 100).toFixed(0)}%`, { size: 12, fill: t.sub, anchor: 'end' });
  });
  return card(410, 220, t, 'cloc --languages', out);
}

function streakNumbers(days) {
  let longest = 0, run = 0;
  for (const [, c] of days) { run = c ? run + 1 : 0; longest = Math.max(longest, run); }
  let current = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i][1]) current++;
    else if (i === days.length - 1) continue; // today may still be empty
    else break;
  }
  return { current, longest };
}

function streak(t) {
  const days = data?.days ?? [];
  let out = '';
  const weeks = 53, s = 11, g = 3, x0 = 24, y0 = 48;
  const recent = days.slice(-weeks * 7);
  const firstDow = recent.length ? new Date(recent[0][0] + 'T00:00:00Z').getUTCDay() : 0;
  const max = Math.max(1, ...recent.map((d) => d[1]));
  for (let w = 0; w < weeks; w++) for (let dd = 0; dd < 7; dd++) {
    const idx = w * 7 + dd - firstDow;
    const v = idx >= 0 && idx < recent.length ? recent[idx][1] : 0;
    const lv = v === 0 ? 0 : Math.min(4, 1 + Math.floor((v / max) * 3.999));
    out += `<rect x="${x0 + w * (s + g)}" y="${y0 + dd * (s + g)}" width="${s}" height="${s}" rx="2" fill="${t.sq[lv]}"/>`;
  }
  const { current, longest } = streakNumbers(days);
  const y = y0 + 7 * (s + g) + 24;
  const parts = [[fmt(data?.contributions), 'contributions this year'], [data ? `${current} days` : '—', 'current streak'], [data ? `${longest} days` : '—', 'longest streak']];
  parts.forEach(([v, l], i) => {
    const x = x0 + i * 270;
    out += text(x, y, v, { size: 16, fill: ACC(t), weight: 700 });
    out += text(x + String(v).length * 9.8 + 10, y, l, { size: 12, fill: t.sub });
  });
  return card(840, y + 22, t, 'git log --since="1 year ago"', out);
}

function projectsHeading(t) {
  return card(840, 42, t, 'ls projects/ --featured', '');
}

function project(t, p) {
  let out = '';
  out += text(24, 34, `▸ ${p.name}`, { size: 15, fill: ACC(t), weight: 700 });
  wrap(p.description, 44).slice(0, 3).forEach((l, i) => { out += text(24, 62 + i * 19, l, { size: 12, fill: t.text }); });
  let x = 24;
  for (const tag of p.tags) {
    const w = tag.length * 7 + 16;
    if (x + w > 386) break;
    out += `<rect x="${x}" y="122" width="${w}" height="20" rx="10" fill="${t.tile}" stroke="${t.border}"/>`;
    out += text(x + w / 2, 136, tag, { size: 11, fill: t.sub, anchor: 'middle' });
    x += w + 6;
  }
  return card(410, 158, t, null, out);
}

function link(t, l) {
  let out = '';
  const icon = l.key === 'github' ? iconPath('github', 22, 16, 22, t.text)
    : `<g transform="translate(22 16) scale(${22 / 24})"><path d="${l.key === 'email' ? MAIL : GLOBE}" fill="${t.text}"/></g>`;
  out += icon;
  out += text(56, 32, l.label, { size: 14, fill: t.text, weight: 700 });
  out += text(188, 32, '↗', { size: 14, fill: ACC(t), anchor: 'end' });
  return card(200, 54, t, null, out);
}

function footer(t) {
  let out = '';
  out += text(24, 30, '$ ', { fill: ACC(t), weight: 700 });
  out += text(40, 30, 'git push origin main', { fill: t.text, weight: 700 });
  out += text(24, 52, 'Everything up-to-date', { fill: t.sub });
  out += `<rect x="${24 + 22 * 7.9}" y="41" width="8" height="14" fill="${ACC(t)}"><animate attributeName="opacity" values="1;1;0;0" dur="1.1s" repeatCount="indefinite"/></rect>`;
  if (data?.fetchedAt) out += text(816, 52, `updated ${data.fetchedAt.slice(0, 10)}`, { size: 11, fill: t.sub, anchor: 'end' });
  return card(840, 70, t, null, out);
}

/* ---------------- write ---------------- */

const cardsDir = new URL('profile/cards/', root);
await rm(cardsDir, { recursive: true, force: true });
await mkdir(cardsDir, { recursive: true });

const make = {
  header, about, stack, stats, languages, streak, projects: projectsHeading, footer,
  ...Object.fromEntries(config.projects.map((p, i) => [`project-${i + 1}`, (t) => project(t, p)])),
  ...Object.fromEntries(config.links.map((l) => [`link-${l.key}`, (t) => link(t, l)])),
};
for (const [name, fn] of Object.entries(make)) {
  for (const mode of ['light', 'dark']) await writeFile(new URL(`${name}-${mode}.svg`, cardsDir), fn(THEMES[mode]));
}

const pic = (name, width, alt) =>
  `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt)}"></picture>`;
const row = (...items) => `<p align="center">\n${items.join('\n')}\n</p>\n`;
const a = (url, inner) => `<a href="${esc(url)}">${inner}</a>`;

let md = '<!-- Generated by profile/render.mjs. Edit profile/config.json, not this file. -->\n\n';
md += row(pic('header', '100%', `${config.name}: ${config.role}, ${config.location}`));
md += row(pic('about', '100%', 'About: ' + config.about.map((r) => `${r.message} (${r.date})`).join('; ')));
md += row(pic('stack', '100%', 'Stack: ' + config.stack.map((s) => s.label).join(', ')));
md += row(pic('stats', '49%', 'GitHub stats'), pic('languages', '49%', 'Languages'));
md += row(pic('streak', '100%', 'Contributions in the last year'));
md += row(pic('projects', '100%', 'Projects'));
for (let i = 0; i < config.projects.length; i += 2) {
  md += row(...config.projects.slice(i, i + 2).map((p, k) => a(p.url, pic(`project-${i + k + 1}`, '49%', `${p.name}: ${p.description}`))));
}
md += row(...config.links.map((l) => a(l.url, pic(`link-${l.key}`, '23%', l.label))));
md += row(pic('footer', '100%', 'git push origin main: Everything up-to-date'));

await writeFile(new URL('readme.md', root), md);
console.log(`Rendered ${Object.keys(make).length * 2} cards${data?.sample ? ' (SAMPLE DATA)' : data ? '' : ' (no GitHub data yet)'}.`);

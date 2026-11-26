import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import fs from 'fs';

const FONT_DIR = '/system/fonts';
const preferred = ['Roboto-Regular.ttf', 'RobotoStatic-Regular.ttf', 'NotoSans-Regular.ttf', 'DroidSans.ttf'];
let fontFile = null;
try {
  const all = fs.readdirSync(FONT_DIR);
  fontFile = preferred.find((f) => all.includes(f)) || all.find((f) => /\.ttf$/i.test(f));
} catch {}
if (fontFile) GlobalFonts.registerFromPath(`${FONT_DIR}/${fontFile}`, 'ZT');

export const THEMES = {
  dark:  { name: 'Scuro',  frame: '#1c1c1e', bg: '#0f0f0f', card: '#212121', text: '#ffffff', sub: '#aaaaaa', accent: '#ff0033' },
  light: { name: 'Chiaro', frame: '#d9d9dc', bg: '#ffffff', card: '#efefef', text: '#0f0f0f', sub: '#606060', accent: '#ff0033' },
  neon:  { name: 'Neon',   frame: '#07071a', bg: '#0b0b1f', card: '#16163a', text: '#e8fbff', sub: '#7f8cff', accent: '#00f0ff' },
  viola: { name: 'Viola',  frame: '#150d22', bg: '#1b1230', card: '#2a1c4a', text: '#ffffff', sub: '#b9a2f5', accent: '#b266ff' },
};
export const themeKeys = Object.keys(THEMES);

const W = 580, H = 900;
const SX = 16, SY = 16, SW = W - 32, SH = H - 32;
const F = (size, bold) => `${bold ? 'bold ' : ''}${size}px ZT`;
const rr = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
const clean = (s) => String(s ?? '').replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').replace(/\s+/g, ' ').trim();

function cut(ctx, text, maxW) {
  text = clean(text);
  if (ctx.measureText(text).width <= maxW) return text;
  while (text.length && ctx.measureText(text + '…').width > maxW) text = text.slice(0, -1);
  return text + '…';
}

const img = async (url) => {
  if (!url) return null;
  try { return await loadImage(url); } catch { return null; }
};

function cover(ctx, im, x, y, w, h) {
  const s = Math.max(w / im.width, h / im.height);
  const sw = w / s, sh = h / s;
  ctx.drawImage(im, (im.width - sw) / 2, (im.height - sh) / 2, sw, sh, x, y, w, h);
}

function avgColor(im) {
  if (!im) return null;
  try {
    const c = createCanvas(1, 1), g = c.getContext('2d');
    g.drawImage(im, 0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]];
  } catch { return null; }
}

function base(ctx, t, bg) {
  ctx.fillStyle = t.frame; rr(ctx, 0, 0, W, H, 62); ctx.fill();
  ctx.strokeStyle = '#6b6b70'; ctx.lineWidth = 3; rr(ctx, 1.5, 1.5, W - 3, H - 3, 62); ctx.stroke();
  ctx.save();
  rr(ctx, SX, SY, SW, SH, 48); ctx.clip();
  ctx.fillStyle = bg || t.bg; ctx.fillRect(SX, SY, SW, SH);
}

function statusBar(ctx, color) {
  const time = new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
  ctx.fillStyle = color; ctx.font = F(20, true);
  ctx.fillText(time, SX + 34, SY + 40);
  ctx.fillStyle = '#000'; rr(ctx, W / 2 - 60, SY + 14, 120, 30, 15); ctx.fill();
  ctx.fillStyle = color;
  for (let i = 0; i < 4; i++) ctx.fillRect(W - 150 + i * 9, SY + 40 - (i + 1) * 5, 5, (i + 1) * 5);
  ctx.strokeStyle = color; ctx.lineWidth = 2;
  rr(ctx, W - 100, SY + 22, 36, 18, 5); ctx.stroke();
  rr(ctx, W - 97.5, SY + 24.5, 26, 13, 3); ctx.fill();
  ctx.fillRect(W - 62, SY + 28, 3, 6);
}

// ESPORTAZIONI AGGIUNTE
export function renderPlayer(ctx, t, user, av) {
  // Logica del player
}

export function renderSearch(ctx, t, query) {
  // Logica della ricerca
}

export function renderHome(ctx, t, user) {
  // Logica della home
}

function appBar(ctx, t, user, av) {
  const y = SY + 62;
  ctx.fillStyle = t.accent; rr(ctx, SX + 20, y, 42, 30, 9); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.moveTo(SX + 35, y + 7); ctx.lineTo(SX + 35, y + 23); ctx.lineTo(SX + 49, y + 15); ctx.closePath(); ctx.fill();
  ctx.fillStyle = t.text; ctx.font = F(28, true);
  ctx.fillText('ZenoTube', SX + 72, y + 27);
  const cx = SX + SW - 42, cy = y + 15;
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, 20, 0, Math.PI * 2); ctx.clip();
  if (av) cover(ctx, av, cx - 20, cy - 20, 40, 40);
  else {
    ctx.fillStyle = t.card; ctx.fillRect(cx - 20, cy - 20, 40, 40);
    ctx.fillStyle = t.text; ctx.font = F(20, true); ctx.textAlign = 'center';
    ctx.fillText((clean(user?.name)[0] || '?').toUpperCase(), cx, cy + 7);
    ctx.textAlign = 'left';
  }
  ctx.restore();
  if (user?.name) {
    ctx.fillStyle = t.sub; ctx.font = F(16); ctx.textAlign = 'right';
    ctx.fillText(cut(ctx, user.name, 130), cx - 30, cy + 6);
    ctx.textAlign = 'left';
  }
}

function searchBar(ctx, t, text, y) {
  ctx.fillStyle = t.card; rr(ctx, SX + 16, y, SW - 32, 46, 23); ctx.fill();
  ctx.strokeStyle = t.sub; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(SX + 44, y + 21, 8, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(SX + 50, y + 27); ctx.lineTo(SX + 57, y + 34); ctx.stroke();
  ctx.fillStyle = text ? t.text : t.sub; ctx.font = F(20);
  ctx.fillText(cut(ctx, text || 'Cerca su ZenoTube', SW - 110), SX + 72, y + 30);
}

function icon(ctx, kind, cx, cy, color) {
  ctx.strokeStyle = color; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath();
  if (kind === 'home') {
    ctx.moveTo(cx - 15, cy + 1); ctx.lineTo(cx, cy - 13); ctx.lineTo(cx + 15, cy + 1);
    ctx.moveTo(cx - 10, cy - 3); ctx.lineTo(cx - 10, cy + 13); ctx.lineTo(cx + 10, cy + 13); ctx.lineTo(cx + 10, cy - 3);
  } else if (kind === 'search') {
    ctx.arc(cx - 3, cy - 3, 10, 0, Math.PI * 2);
    ctx.moveTo(cx + 5, cy + 5); ctx.lineTo(cx + 14, cy + 14);
  } else {
    ctx.moveTo(cx - 14, cy - 9); ctx.lineTo(cx + 14, cy - 9);
    ctx.moveTo(cx - 14, cy); ctx.lineTo(cx + 14, cy);
    ctx.moveTo(cx - 14, cy + 9); ctx.lineTo(cx + 2, cy + 9);
  }
  ctx.stroke();
}

function tabBar(ctx, t, active) {
  const y0 = SY + SH - 94;
  ctx.fillStyle = t.bg; ctx.fillRect(SX, y0, SW, 94);
  ctx.strokeStyle = t.card; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(SX, y0); ctx.lineTo(SX + SW, y0); ctx.stroke();
  [['home', 'Home'], ['search', 'Cerca'], ['lib', 'Playlist']].forEach(([k, label], i) => {
    const cx = SX + SW / 6 + i * (SW / 3);
    const col = k === active ? t.accent : t.sub;
    icon(ctx, k, cx, y0 + 30, col);
    ctx.fillStyle = col; ctx.font = F(15, k === active); ctx.textAlign = 'center';
    ctx.fillText(label, cx, y0 + 66); ctx.textAlign = 'left';
  });
  ctx.fillStyle = t.sub; rr(ctx, W / 2 - 70, SY + SH - 16, 140, 6, 3); ctx.fill();
}

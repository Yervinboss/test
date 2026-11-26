// Strumenti condivisi dai plugin di Zeno: embed, risposte unificate (messaggio + slash),
// salvataggio JSON, economia, formattazione.
import fs from 'fs';
import path from 'path';
import { EmbedBuilder, MessageFlags } from 'discord.js';
import { isOwner } from './ui.js';

export { isOwner };

/* ───────────── Stile ───────────── */

export const PALETTE = {
  brand: 0x7c5cff, ok: 0x2ecc71, err: 0xe74c3c, warn: 0xf1c40f,
  info: 0x3498db, gold: 0xf5b82e, pink: 0xff6fb5, dark: 0x2b2d31,
};
export const MONEY = { name: 'Zeni', icon: '🪙' };
export const medal = (i) => ['🥇', '🥈', '🥉'][i] ?? `\`${i + 1}.\``;

/** Embed in stile Zeno. */
export function card({
  title, description, color = PALETTE.brand, fields, thumbnail, image, footer, author, url, timestamp = true,
} = {}) {
  const e = new EmbedBuilder().setColor(color);
  if (title) e.setTitle(String(title).slice(0, 256));
  if (description) e.setDescription(String(description).slice(0, 4096));
  if (url) e.setURL(url);
  if (fields?.length) {
    e.addFields(fields.slice(0, 25).map((f) => ({
      name: String(f.name).slice(0, 256),
      value: String(f.value || '—').slice(0, 1024),
      inline: f.inline ?? false,
    })));
  }
  if (thumbnail) e.setThumbnail(thumbnail);
  if (image) e.setImage(image);
  if (author) e.setAuthor(author);
  e.setFooter(typeof footer === 'object' && footer ? footer : { text: footer ?? 'Zeno' });
  if (timestamp) e.setTimestamp();
  return e;
}
export const ok = (text, title = '✅ Fatto') => card({ title, description: text, color: PALETTE.ok, timestamp: false });
export const fail = (text, title = '⚠️ Ops') => card({ title, description: text, color: PALETTE.err, timestamp: false });

/* ───────────── Contesto (messaggio o slash) ───────────── */

export const isSlash = (ctx) => typeof ctx?.isChatInputCommand === 'function' && ctx.isChatInputCommand();
export const userOf = (ctx) => ctx.user ?? ctx.author;

/** Risponde allo stesso modo a un messaggio con prefisso o a uno slash command. */
export async function say(ctx, payload, { ephemeral = false } = {}) {
  const p = typeof payload === 'string' ? { content: payload } : { ...payload };
  if (isSlash(ctx)) {
    if (ephemeral) p.flags = MessageFlags.Ephemeral;
    return ctx.deferred || ctx.replied ? ctx.followUp(p) : ctx.reply(p);
  }
  p.allowedMentions ??= { repliedUser: false };
  return ctx.reply(p);
}

/** Come say(), ma restituisce { edit } per animazioni (es. slot machine). */
export async function live(ctx, payload) {
  const sent = await say(ctx, payload);
  return { edit: (p) => (isSlash(ctx) ? ctx.editReply(p) : sent.edit(p)) };
}

export function can(ctx, perm) {
  const u = userOf(ctx);
  return isOwner(u.id) || (ctx.member?.permissions?.has(perm) ?? false);
}

export const textWithoutMentions = (text = '') =>
  text.replace(/<@[!&]?\d+>/g, '').replace(/<#\d+>/g, '').replace(/\b\d{17,20}\b/g, '').replace(/\s+/g, ' ').trim();

/** Utente indicato (menzione, ID o opzione slash); se manca restituisce chi ha scritto. */
export async function resolveUser(ctx, text = '', opt = 'utente') {
  if (isSlash(ctx)) return ctx.options.getUser(opt) ?? ctx.user;
  const mentioned = ctx.mentions?.users?.first();
  if (mentioned) return mentioned;
  const id = text.match(/\d{17,20}/)?.[0];
  if (id) { try { return await ctx.client.users.fetch(id); } catch (e) {} }
  return ctx.author;
}

export async function fetchMember(ctx, user) {
  if (!ctx.guild) return null;
  return ctx.guild.members.cache.get(user.id) ?? (await ctx.guild.members.fetch(user.id).catch(() => null));
}

/* ───────────── Formattazione & random ───────────── */

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const fmtNum = (n) => Number(n || 0).toLocaleString('it-IT');
export const money = (n) => `${MONEY.icon} **${fmtNum(n)}** ${MONEY.name}`;
/** Timestamp Discord: R = "tra 5 minuti", F = data completa, d = data breve. */
export const ts = (ms, style = 'R') => `<t:${Math.floor(ms / 1000)}:${style}>`;

export function bar(value, max, len = 12) {
  const r = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const f = Math.round(r * len);
  return '▰'.repeat(f) + '▱'.repeat(len - f);
}

export function fmtDur(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const parts = [d && `${d}g`, h && `${h}h`, m && `${m}m`, (!d && !h && (sec || !m)) && `${sec}s`].filter(Boolean);
  return parts.join(' ') || '0s';
}

/** "10m", "2h", "1g", "1h30m", "45s", "1w" -> millisecondi (null se non valido). */
export function parseDuration(str = '') {
  const clean = String(str).toLowerCase().replace(/\s+/g, '');
  if (!clean || clean.replace(/\d+[smhgdw]/g, '') !== '') return null;
  const unit = { s: 1e3, m: 6e4, h: 36e5, g: 864e5, d: 864e5, w: 6048e5 };
  let total = 0;
  for (const [, n, u] of clean.matchAll(/(\d+)([smhgdw])/g)) total += Number(n) * unit[u];
  return total > 0 ? total : null;
}

/* ───────────── Storage JSON (salvataggio ritardato + atomico) ───────────── */

const DATA_DIR = path.resolve('data');
const stores = (globalThis.__zenoStores ??= new Map());

/** Restituisce sempre lo stesso oggetto per lo stesso nome (anche dopo un hot-reload). */
export function store(name, fallback = {}) {
  if (stores.has(name)) return stores.get(name);
  const file = path.join(DATA_DIR, `${name}.json`);
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf-8')); } catch (e) { data = structuredClone(fallback); }
  let timer = null;
  let dirty = false;
  const s = {
    data,
    flush() {
      clearTimeout(timer); timer = null;
      if (!dirty) return;
      try {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        const tmp = `${file}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(s.data, null, 2), 'utf-8');
        fs.renameSync(tmp, file);
        dirty = false;
      } catch (e) { console.error(`[store:${name}] salvataggio fallito: ${e.message}`); }
    },
    save() {
      dirty = true;
      if (!timer) { timer = setTimeout(s.flush, 1500); timer.unref?.(); }
    },
  };
  stores.set(name, s);
  return s;
}

if (!globalThis.__zenoExitHook) {
  globalThis.__zenoExitHook = true;
  process.on('exit', () => { for (const s of globalThis.__zenoStores?.values() ?? []) s.flush(); });
}

/* ───────────── Economia condivisa (Zeni) ───────────── */

export function ecoUser(id) {
  const s = store('economia', { users: {} });
  s.data.users ??= {};
  return (s.data.users[id] ??= { wallet: 0, streak: 0, lastDaily: 0, lastWork: 0 });
}
export function ecoAdd(id, delta) {
  const u = ecoUser(id);
  u.wallet = Math.max(0, Math.round(u.wallet + delta));
  store('economia').save();
  return u.wallet;
}

import { SlashCommandBuilder } from 'discord.js';
import {
  card, fail, ok, say, isSlash, userOf, parseDuration, ts, fmtDur, store, PALETTE,
} from '../lib/kit.js';

const db = store('promemoria', { items: [], next: 1 });
db.data.items ??= [];
db.data.next ??= 1;

const timers = (globalThis.__zenoRemTimers ??= new Map());
const MAX_TIMEOUT = 2_000_000_000; // setTimeout non regge più di ~24 giorni: si ricontrolla a tappe
const MIN_MS = 10_000;
const MAX_MS = 365 * 86_400_000;
const MAX_PER_USER = 20;

export const datas = [
  new SlashCommandBuilder().setName('ricorda').setDescription('⏰ Ti ricordo qualcosa tra un po\'')
    .addStringOption((o) => o.setName('tempo').setDescription('Es. 10m, 2h, 1g, 1h30m').setRequired(true))
    .addStringOption((o) => o.setName('testo').setDescription('Cosa devo ricordarti?').setRequired(true).setMaxLength(500)),
  new SlashCommandBuilder().setName('promemoria').setDescription('📋 I tuoi promemoria attivi')
    .addIntegerOption((o) => o.setName('cancella').setDescription('Numero del promemoria da cancellare').setMinValue(1)),
];

function schedule(item) {
  clearTimeout(timers.get(item.id));
  const delay = Math.max(2000, item.at - Date.now());
  const t = setTimeout(() => {
    if (item.at - Date.now() > 1000) return schedule(item); // timeout lungo: ricontrollo
    fire(item);
  }, Math.min(delay, MAX_TIMEOUT));
  t.unref?.();
  timers.set(item.id, t);
}

async function fire(item) {
  timers.delete(item.id);
  const idx = db.data.items.findIndex((x) => x.id === item.id);
  if (idx === -1) return; // cancellato nel frattempo
  db.data.items.splice(idx, 1);
  db.save();

  const client = global.zenoConn;
  if (!client) return;
  const late = Date.now() - item.at > 60_000;
  const embed = card({
    title: '⏰ Promemoria!',
    description: item.text,
    color: PALETTE.gold,
    footer: late ? 'Consegnato in ritardo (il bot era offline)' : `Impostato ${fmtDur(Date.now() - item.created)} fa`,
  });
  try {
    const ch = await client.channels.fetch(item.channel);
    await ch.send({ content: `<@${item.user}>`, embeds: [embed] });
  } catch (e) {
    try { await (await client.users.fetch(item.user)).send({ embeds: [embed] }); } catch (e2) {}
  }
}

// Chiamata da main.js dopo il caricamento plugin (anche a ogni reload): riprogramma tutto
export async function init() {
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  for (const item of db.data.items) schedule(item);
}

async function ricorda(ctx, text) {
  const user = userOf(ctx);
  let when, what;
  if (isSlash(ctx)) {
    when = ctx.options.getString('tempo');
    what = ctx.options.getString('testo');
  } else {
    const [first, ...rest] = text.split(/\s+/);
    when = first;
    what = rest.join(' ');
  }
  const ms = parseDuration(when);
  if (!ms || !what?.trim()) {
    return say(ctx, { embeds: [fail('Uso: `.ricorda <tempo> <testo>`\nEsempio: `.ricorda 2h chiamare Marco`\nTempi: `30s` `10m` `2h` `1g` `1h30m`')] });
  }
  if (ms < MIN_MS) return say(ctx, { embeds: [fail('Il tempo minimo è **10 secondi**.')] });
  if (ms > MAX_MS) return say(ctx, { embeds: [fail('Il tempo massimo è **1 anno**.')] });
  if (db.data.items.filter((x) => x.user === user.id).length >= MAX_PER_USER) {
    return say(ctx, { embeds: [fail(`Hai già ${MAX_PER_USER} promemoria attivi, cancellane qualcuno.`)] });
  }
  const item = {
    id: db.data.next++,
    user: user.id,
    channel: ctx.channelId,
    at: Date.now() + ms,
    created: Date.now(),
    text: what.trim().slice(0, 500),
  };
  db.data.items.push(item);
  db.save();
  schedule(item);
  return say(ctx, {
    embeds: [card({
      title: '⏰ Promemoria impostato',
      description: `Ti avviserò ${ts(item.at)} (${ts(item.at, 'F')}):\n> ${item.text}`,
      color: PALETTE.ok,
    })],
  });
}

async function lista(ctx, text) {
  const user = userOf(ctx);
  const mine = db.data.items.filter((x) => x.user === user.id).sort((a, b) => a.at - b.at);

  const del = isSlash(ctx) ? ctx.options.getInteger('cancella') : parseInt(text.match(/(?:cancella|elimina|del|rimuovi)\s+(\d+)/i)?.[1], 10);
  if (del) {
    const item = mine[del - 1];
    if (!item) return say(ctx, { embeds: [fail(`Non hai un promemoria numero **${del}**.`)] }, { ephemeral: true });
    db.data.items.splice(db.data.items.indexOf(item), 1);
    clearTimeout(timers.get(item.id));
    timers.delete(item.id);
    db.save();
    return say(ctx, { embeds: [ok(`Promemoria **${del}** cancellato.`)] });
  }

  if (!mine.length) return say(ctx, { embeds: [fail('Non hai promemoria attivi. Creane uno con `.ricorda 1h qualcosa`', '📋 Nessun promemoria')] });
  return say(ctx, {
    embeds: [card({
      title: '📋 I tuoi promemoria',
      description: mine.map((x, i) => `\`${i + 1}.\` ${ts(x.at)} — ${x.text}`).join('\n').slice(0, 4000),
      footer: 'Per cancellarne uno: .promemoria cancella <numero>',
    })],
  }, { ephemeral: true });
}

async function handler(ctx, { text = '', command = '' } = {}) {
  const cmd = String(command).toLowerCase();
  if (/^(ricorda|ricordami|remind|remindme)$/.test(cmd)) return ricorda(ctx, text);
  if (/^(promemoria|reminders)$/.test(cmd)) return lista(ctx, text);
}

handler.command = /^(ricorda|ricordami|remind|remindme|promemoria|reminders)$/i;
handler.desc = 'Promemoria che sopravvivono anche ai riavvii del bot';
handler.tags = ['utility'];
handler.help = ['ricorda <tempo> <testo>', 'promemoria', 'promemoria cancella <n>'];
handler.cooldown = 3;

export default handler;

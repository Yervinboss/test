import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import {
  card, fail, ok, say, rand, bar, resolveUser, can, isSlash, PALETTE,
  money, fmtNum, store, ecoAdd, medal,
} from '../lib/kit.js';

const db = store('livelli', { guilds: {}, config: {} });
db.data.guilds ??= {};
db.data.config ??= {};

const XP_COOLDOWN = 60_000;
const lastXp = new Map();
const need = (level) => 5 * level * level + 50 * level + 100; // XP per passare al livello successivo

export const datas = [
  new SlashCommandBuilder().setName('rank').setDescription('📈 Mostra il tuo livello')
    .addUserOption((o) => o.setName('utente').setDescription('Di chi? (default: tu)')),
  new SlashCommandBuilder().setName('classifica').setDescription('🏆 Top 10 dei livelli del server'),
  new SlashCommandBuilder().setName('levelup').setDescription('🔔 Attiva o disattiva gli annunci di level up')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addBooleanOption((o) => o.setName('attivo').setDescription('Annunci attivi?').setRequired(true)),
];

// Ogni messaggio normale (max 1 al minuto) dà 15-25 XP
export async function messageHook(client, m) {
  if (!m.guild || m.author.bot || !m.content || m.content.length < 3) return;
  if (/^[.!?#~+=|_^&*$%\/]/.test(m.content[0])) return;

  const key = `${m.guild.id}:${m.author.id}`;
  const now = Date.now();
  if ((lastXp.get(key) || 0) > now - XP_COOLDOWN) return;
  lastXp.set(key, now);
  if (lastXp.size > 5000) for (const [k, t] of lastXp) if (t < now - XP_COOLDOWN) lastXp.delete(k);

  const g = (db.data.guilds[m.guild.id] ??= {});
  const u = (g[m.author.id] ??= { level: 0, xp: 0, total: 0, msgs: 0 });
  const gain = rand(15, 25);
  u.xp += gain;
  u.total += gain;
  u.msgs++;

  let leveled = false;
  while (u.xp >= need(u.level)) { u.xp -= need(u.level); u.level++; leveled = true; }
  db.save();

  if (leveled && db.data.config[m.guild.id]?.announce !== false) {
    const reward = u.level * 50;
    ecoAdd(m.author.id, reward);
    m.channel.send({
      content: `${m.author}`,
      embeds: [card({
        title: '🎉 Level up!',
        description: `Sei salito al **livello ${u.level}**!\nPremio: ${money(reward)}`,
        thumbnail: m.author.displayAvatarURL({ size: 128 }),
        color: PALETTE.gold,
      })],
    }).catch(() => {});
  }
}

async function rank(ctx, text) {
  if (!ctx.guild) return say(ctx, { embeds: [fail('Funziona solo nei server.')] });
  const user = await resolveUser(ctx, text);
  if (user.bot) return say(ctx, { embeds: [fail('I bot non salgono di livello 🤖')] });
  const g = db.data.guilds[ctx.guild.id] ?? {};
  const u = g[user.id] ?? { level: 0, xp: 0, total: 0, msgs: 0 };
  const pos = Object.entries(g).sort((a, b) => b[1].total - a[1].total).findIndex(([id]) => id === user.id) + 1;
  const goal = need(u.level);
  return say(ctx, {
    embeds: [card({
      title: `📈 ${user.displayName}`,
      description: `## Livello ${u.level}\n${bar(u.xp, goal, 16)}\n**${fmtNum(u.xp)}** / ${fmtNum(goal)} XP`,
      thumbnail: user.displayAvatarURL({ size: 256 }),
      color: PALETTE.brand,
      fields: [
        { name: '🏅 Posizione', value: pos ? `#${pos}` : '—', inline: true },
        { name: '💬 Messaggi', value: fmtNum(u.msgs), inline: true },
        { name: '✨ XP totali', value: fmtNum(u.total), inline: true },
      ],
    })],
  });
}

async function classifica(ctx) {
  if (!ctx.guild) return say(ctx, { embeds: [fail('Funziona solo nei server.')] });
  const top = Object.entries(db.data.guilds[ctx.guild.id] ?? {}).sort((a, b) => b[1].total - a[1].total).slice(0, 10);
  if (!top.length) return say(ctx, { embeds: [fail('Nessuno ha ancora XP: scrivete qualcosa! 💬', '🏆 Classifica vuota')] });
  return say(ctx, {
    embeds: [card({
      title: `🏆 Top livelli • ${ctx.guild.name}`,
      description: top.map(([id, u], i) => `${medal(i)} <@${id}> — **Lv. ${u.level}** · ${fmtNum(u.total)} XP`).join('\n'),
      thumbnail: ctx.guild.iconURL({ size: 128 }),
    })],
  });
}

async function levelup(ctx, text) {
  if (!ctx.guild) return say(ctx, { embeds: [fail('Funziona solo nei server.')] });
  if (!can(ctx, PermissionFlagsBits.ManageGuild)) {
    return say(ctx, { embeds: [fail('Ti serve il permesso **Gestisci server**.')] }, { ephemeral: true });
  }
  let on;
  if (isSlash(ctx)) on = ctx.options.getBoolean('attivo');
  else if (/^(on|si|sì|attiva)$/i.test(text.trim())) on = true;
  else if (/^(off|no|disattiva)$/i.test(text.trim())) on = false;
  if (on === undefined) return say(ctx, { embeds: [fail('Uso: `.levelup on` oppure `.levelup off`')] });
  (db.data.config[ctx.guild.id] ??= {}).announce = on;
  db.save();
  return say(ctx, { embeds: [ok(on ? 'Annunci di level up **attivati** 🔔' : 'Annunci di level up **disattivati** 🔕')] });
}

async function handler(ctx, { text = '', command = '' } = {}) {
  const cmd = String(command).toLowerCase();
  if (/^(rank|livello|lvl|rango)$/.test(cmd)) return rank(ctx, text);
  if (/^(classifica|leaderboard|toplivelli)$/.test(cmd)) return classifica(ctx);
  if (cmd === 'levelup') return levelup(ctx, text);
}

handler.command = /^(rank|livello|lvl|rango|classifica|leaderboard|toplivelli|levelup)$/i;
handler.desc = 'Sistema di livelli e XP con classifica e premi in Zeni';
handler.tags = ['livelli'];
handler.help = ['rank [@utente]', 'classifica', 'levelup on/off'];
handler.cooldown = 3;

export default handler;

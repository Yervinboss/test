import { SlashCommandBuilder, PermissionFlagsBits as P, MessageFlags } from 'discord.js';
import {
  card, fail, ok, say, can, isOwner, isSlash, userOf, fetchMember, textWithoutMentions,
  parseDuration, fmtDur, ts, store, PALETTE,
} from '../lib/kit.js';

const db = store('moderazione', { warns: {} });
db.data.warns ??= {};

const MAX_TIMEOUT = 28 * 86_400_000;

const withUser = (b, req = true) => b.addUserOption((o) => o.setName('utente').setDescription('L\'utente').setRequired(req));
const withReason = (b) => b.addStringOption((o) => o.setName('motivo').setDescription('Motivo (facoltativo)'));
const base = (name, desc, perm) => new SlashCommandBuilder().setName(name).setDescription(desc).setDefaultMemberPermissions(perm);

export const datas = [
  withReason(withUser(base('kick', '👢 Espelle un utente dal server', P.KickMembers))),
  withReason(withUser(base('ban', '🔨 Banna un utente', P.BanMembers))),
  withReason(withUser(base('unban', '🕊️ Rimuove il ban a un utente', P.BanMembers))),
  withReason(base('timeout', '🔇 Silenzia un utente per un po\'', P.ModerateMembers)
    .addUserOption((o) => o.setName('utente').setDescription('L\'utente').setRequired(true))
    .addStringOption((o) => o.setName('durata').setDescription('Es. 10m, 2h, 1g (default 10m, max 28g)'))),
  withUser(base('untimeout', '🔊 Toglie il silenzio a un utente', P.ModerateMembers)),
  base('clear', '🧹 Cancella gli ultimi messaggi del canale', P.ManageMessages)
    .addIntegerOption((o) => o.setName('numero').setDescription('Quanti (1-100)').setMinValue(1).setMaxValue(100).setRequired(true)),
  withReason(withUser(base('warn', '⚠️ Avverte un utente', P.ModerateMembers))),
  withUser(base('warns', '📋 Mostra gli avvertimenti di un utente', P.ModerateMembers)),
  withUser(base('resetwarns', '🧽 Azzera gli avvertimenti di un utente', P.ModerateMembers)),
];

/* ───────────── helper ───────────── */

const denied = (ctx, text) => say(ctx, { embeds: [fail(text)] }, { ephemeral: true });

async function prep(ctx, perm, permName) {
  if (!ctx.guild) return { err: 'Questo comando funziona solo nei server.' };
  if (!can(ctx, perm)) return { err: `Ti serve il permesso **${permName}**.` };
  const me = ctx.guild.members.me ?? await ctx.guild.members.fetchMe();
  if (!me.permissions.has(perm)) return { err: `Mi manca il permesso **${permName}**.` };
  return { me };
}

async function getTarget(ctx, text) {
  if (isSlash(ctx)) return ctx.options.getUser('utente');
  const m = ctx.mentions.users.first();
  if (m) return m;
  const id = text.match(/\d{17,20}/)?.[0];
  return id ? ctx.client.users.fetch(id).catch(() => null) : null;
}

function hierarchyError(ctx, me, member) {
  const exec = ctx.member;
  if (member.id === ctx.guild.ownerId) return 'Non puoi farlo al proprietario del server.';
  if (member.id === exec.id) return 'Non puoi farlo a te stesso 😅';
  if (member.id === me.id) return 'Non posso farlo a me stesso.';
  if (exec.id !== ctx.guild.ownerId && !isOwner(exec.id) && member.roles.highest.position >= exec.roles.highest.position) {
    return 'Il suo ruolo è pari o superiore al tuo.';
  }
  if (member.roles.highest.position >= me.roles.highest.position) return 'Il suo ruolo è pari o superiore al mio.';
  return null;
}

function getReason(ctx, text, drop = []) {
  if (isSlash(ctx)) return ctx.options.getString('motivo') || '';
  let t = textWithoutMentions(text);
  for (const d of drop) t = t.replace(d, '');
  return t.trim();
}

/** Flusso comune di kick / ban / timeout / untimeout. */
async function modAction(ctx, text, o) {
  const pre = await prep(ctx, o.perm, o.permName);
  if (pre.err) return denied(ctx, pre.err);
  const user = await getTarget(ctx, text);
  if (!user) return denied(ctx, 'Indica un utente (menzione o ID).');
  const member = await fetchMember(ctx, user);
  if (!member && o.needMember) return denied(ctx, 'Quell\'utente non è nel server.');
  if (member) {
    const he = hierarchyError(ctx, pre.me, member);
    if (he) return denied(ctx, he);
    const ce = o.check?.(member);
    if (ce) return denied(ctx, ce);
  }
  const extra = o.parse?.(ctx, text) ?? {};
  if (extra.err) return denied(ctx, extra.err);
  const reason = (extra.reason ?? getReason(ctx, text)) || 'Nessun motivo';
  const audit = `${reason} • da ${userOf(ctx).username}`.slice(0, 500);

  if (o.dm) {
    await user.send({
      embeds: [card({ title: `${o.emoji} ${o.dm} in ${ctx.guild.name}`, description: `**Motivo:** ${reason}`, color: o.color })],
    }).catch(() => {});
  }
  try {
    await o.run({ member, user, ctx, audit, ...extra });
  } catch (e) {
    return denied(ctx, `Operazione non riuscita: ${e.message}`);
  }
  return say(ctx, {
    embeds: [card({
      title: `${o.emoji} ${o.title}`,
      description: `${user} (\`${user.username}\`)`,
      thumbnail: user.displayAvatarURL({ size: 128 }),
      color: o.color,
      fields: [
        { name: 'Motivo', value: reason },
        ...(extra.until ? [{ name: 'Fino a', value: ts(extra.until, 'F') }] : []),
        { name: 'Moderatore', value: `${userOf(ctx)}`, inline: true },
      ],
    })],
  });
}

/* ───────────── comandi ───────────── */

const kick = (ctx, text) => modAction(ctx, text, {
  perm: P.KickMembers, permName: 'Espelli membri', needMember: true,
  emoji: '👢', title: 'Utente espulso', dm: 'Sei stato espulso', color: PALETTE.warn,
  check: (m) => (m.kickable ? null : 'Non posso espellere quell\'utente.'),
  run: ({ member, audit }) => member.kick(audit),
});

const ban = (ctx, text) => modAction(ctx, text, {
  perm: P.BanMembers, permName: 'Banna membri',
  emoji: '🔨', title: 'Utente bannato', dm: 'Sei stato bannato', color: PALETTE.err,
  check: (m) => (m.bannable ? null : 'Non posso bannare quell\'utente.'),
  run: ({ ctx, user, audit }) => ctx.guild.members.ban(user.id, { reason: audit, deleteMessageSeconds: 0 }),
});

const unban = (ctx, text) => modAction(ctx, text, {
  perm: P.BanMembers, permName: 'Banna membri',
  emoji: '🕊️', title: 'Ban rimosso', color: PALETTE.ok,
  run: ({ ctx, user, audit }) => ctx.guild.members.unban(user.id, audit),
});

const timeout = (ctx, text) => modAction(ctx, text, {
  perm: P.ModerateMembers, permName: 'Metti in timeout i membri', needMember: true,
  emoji: '🔇', title: 'Utente silenziato', dm: 'Sei stato silenziato', color: PALETTE.warn,
  check: (m) => (m.moderatable ? null : 'Non posso silenziare quell\'utente.'),
  parse: (c, t) => {
    let raw, reason;
    if (isSlash(c)) { raw = c.options.getString('durata') || '10m'; reason = c.options.getString('motivo') || ''; }
    else {
      const token = t.split(/\s+/).find((x) => parseDuration(x));
      raw = token || '10m';
      reason = getReason(c, t, token ? [token] : []);
    }
    const ms = parseDuration(raw);
    if (!ms) return { err: 'Durata non valida. Esempi: `10m`, `2h`, `1g`.' };
    if (ms > MAX_TIMEOUT) return { err: 'Il timeout massimo è **28 giorni**.' };
    return { ms, reason, until: Date.now() + ms };
  },
  run: ({ member, ms, audit }) => member.timeout(ms, audit),
});

const untimeout = (ctx, text) => modAction(ctx, text, {
  perm: P.ModerateMembers, permName: 'Metti in timeout i membri', needMember: true,
  emoji: '🔊', title: 'Silenzio rimosso', color: PALETTE.ok,
  run: ({ member, audit }) => member.timeout(null, audit),
});

async function clear(ctx, text) {
  const pre = await prep(ctx, P.ManageMessages, 'Gestisci messaggi');
  if (pre.err) return denied(ctx, pre.err);
  const n = isSlash(ctx) ? ctx.options.getInteger('numero') : parseInt(text.match(/\d+/)?.[0], 10);
  if (!n || n < 1 || n > 100) return denied(ctx, 'Indica un numero tra **1** e **100**.');
  if (isSlash(ctx)) await ctx.deferReply({ flags: MessageFlags.Ephemeral });
  let deleted;
  try {
    // da messaggio si cancella anche il comando stesso
    deleted = await ctx.channel.bulkDelete(isSlash(ctx) ? n : Math.min(n + 1, 100), true);
  } catch (e) {
    return denied(ctx, `Non riesco a cancellare: ${e.message}`);
  }
  const count = isSlash(ctx) ? deleted.size : Math.max(0, deleted.size - 1);
  const sent = await say(ctx, {
    embeds: [ok(`Cancellati **${count}** messaggi 🧹${count < n ? '\n-# I messaggi più vecchi di 14 giorni non si possono cancellare.' : ''}`)],
  });
  if (!isSlash(ctx)) setTimeout(() => sent.delete().catch(() => {}), 5000);
}

async function warn(ctx, text) {
  const pre = await prep(ctx, P.ModerateMembers, 'Metti in timeout i membri');
  if (pre.err) return denied(ctx, pre.err);
  const user = await getTarget(ctx, text);
  if (!user) return denied(ctx, 'Indica un utente (menzione o ID).');
  if (user.bot) return denied(ctx, 'Non puoi avvertire un bot.');
  const member = await fetchMember(ctx, user);
  if (member) {
    const he = hierarchyError(ctx, pre.me, member);
    if (he) return denied(ctx, he);
  }
  const reason = (getReason(ctx, text) || 'Nessun motivo').slice(0, 400);
  const list = (((db.data.warns[ctx.guild.id] ??= {})[user.id]) ??= []);
  list.push({ by: userOf(ctx).id, reason, at: Date.now() });
  db.save();
  await user.send({
    embeds: [card({ title: `⚠️ Avvertimento in ${ctx.guild.name}`, description: `**Motivo:** ${reason}`, color: PALETTE.warn })],
  }).catch(() => {});
  return say(ctx, {
    embeds: [card({
      title: '⚠️ Utente avvertito',
      description: `${user} ora ha **${list.length}** ${list.length === 1 ? 'avvertimento' : 'avvertimenti'}.`,
      thumbnail: user.displayAvatarURL({ size: 128 }),
      color: PALETTE.warn,
      fields: [{ name: 'Motivo', value: reason }, { name: 'Moderatore', value: `${userOf(ctx)}`, inline: true }],
    })],
  });
}

async function warns(ctx, text) {
  const pre = await prep(ctx, P.ModerateMembers, 'Metti in timeout i membri');
  if (pre.err) return denied(ctx, pre.err);
  const user = await getTarget(ctx, text);
  if (!user) return denied(ctx, 'Indica un utente (menzione o ID).');
  const list = db.data.warns[ctx.guild.id]?.[user.id] ?? [];
  if (!list.length) return say(ctx, { embeds: [ok(`${user} ha la fedina pulita ✨`, '📋 Nessun avvertimento')] });
  const lines = list.slice(-10).map((w, i) => `\`${list.length - Math.min(10, list.length) + i + 1}.\` ${ts(w.at, 'd')} — ${w.reason} _(da <@${w.by}>)_`);
  return say(ctx, {
    embeds: [card({
      title: `📋 Avvertimenti di ${user.displayName}`,
      description: lines.join('\n'),
      thumbnail: user.displayAvatarURL({ size: 128 }),
      color: PALETTE.warn,
      footer: `${list.length} totali`,
    })],
  });
}

async function resetwarns(ctx, text) {
  const pre = await prep(ctx, P.ModerateMembers, 'Metti in timeout i membri');
  if (pre.err) return denied(ctx, pre.err);
  const user = await getTarget(ctx, text);
  if (!user) return denied(ctx, 'Indica un utente (menzione o ID).');
  const had = db.data.warns[ctx.guild.id]?.[user.id]?.length ?? 0;
  if (db.data.warns[ctx.guild.id]) delete db.data.warns[ctx.guild.id][user.id];
  db.save();
  return say(ctx, { embeds: [ok(`Azzerati **${had}** avvertimenti di ${user}.`)] });
}

/* ───────────── dispatcher ───────────── */
async function handler(ctx, { text = '', command = '' } = {}) {
  const cmd = String(command).toLowerCase();
  if (/^(kick|espelli)$/.test(cmd)) return kick(ctx, text);
  if (/^(ban|banna)$/.test(cmd)) return ban(ctx, text);
  if (cmd === 'unban') return unban(ctx, text);
  if (/^(timeout|mute|silenzia)$/.test(cmd)) return timeout(ctx, text);
  if (/^(untimeout|unmute)$/.test(cmd)) return untimeout(ctx, text);
  if (/^(clear|pulisci|purge)$/.test(cmd)) return clear(ctx, text);
  if (/^(warn|avverti)$/.test(cmd)) return warn(ctx, text);
  if (/^(warns|avvisi)$/.test(cmd)) return warns(ctx, text);
  if (cmd === 'resetwarns') return resetwarns(ctx, text);
}

handler.command = /^(kick|espelli|ban|banna|unban|timeout|mute|silenzia|untimeout|unmute|clear|pulisci|purge|warn|avverti|warns|avvisi|resetwarns)$/i;
handler.desc = 'Moderazione: kick, ban, timeout, clear e avvertimenti';
handler.tags = ['admin'];
handler.help = ['kick @utente [motivo]', 'ban @utente [motivo]', 'unban @utente', 'timeout @utente 10m [motivo]', 'untimeout @utente', 'clear <1-100>', 'warn @utente [motivo]', 'warns @utente', 'resetwarns @utente'];
handler.cooldown = 2;

export default handler;

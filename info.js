import {
  SlashCommandBuilder, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle, version as djsVersion,
} from 'discord.js';
import { card, fail, say, resolveUser, fetchMember, fmtDur, fmtNum, ts, PALETTE } from '../lib/kit.js';

const userOpt = (b) => b.addUserOption((o) => o.setName('utente').setDescription('Di chi? (default: tu)'));

export const datas = [
  new SlashCommandBuilder().setName('botinfo').setDescription('📊 Statistiche e stato del bot'),
  new SlashCommandBuilder().setName('serverinfo').setDescription('🏠 Informazioni sul server'),
  userOpt(new SlashCommandBuilder().setName('userinfo').setDescription('👤 Informazioni su un utente')),
  userOpt(new SlashCommandBuilder().setName('avatar').setDescription('🖼️ Mostra l\'avatar di un utente')),
  userOpt(new SlashCommandBuilder().setName('banner').setDescription('🎨 Mostra il banner di un utente')),
];

const STATUS = { online: '🟢 Online', idle: '🌙 Assente', dnd: '⛔ Non disturbare', offline: '⚫ Offline' };

async function botinfo(ctx) {
  const c = ctx.client;
  const st = global.zenoStats;
  const users = c.guilds.cache.reduce((a, g) => a + (g.memberCount || 0), 0);
  const top = Object.entries(st.byCmd).sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([k, v], i) => `\`${i + 1}.\` \`${k}\` · ${fmtNum(v)}`).join('\n') || '_Ancora nessun comando eseguito_';
  return say(ctx, {
    embeds: [card({
      title: `🤖 ${c.user.username}`,
      description: 'Stato e statistiche in tempo reale.',
      thumbnail: c.user.displayAvatarURL({ size: 256 }),
      fields: [
        { name: '⏱️ Uptime', value: fmtDur(Date.now() - st.started), inline: true },
        { name: '📡 Latenza', value: `${c.ws.ping} ms`, inline: true },
        { name: '💾 RAM', value: `${(process.memoryUsage().rss / 1048576).toFixed(0)} MB`, inline: true },
        { name: '🏠 Server', value: fmtNum(c.guilds.cache.size), inline: true },
        { name: '👥 Utenti', value: fmtNum(users), inline: true },
        { name: '🧩 Plugin', value: fmtNum(global.zenoPluginsList?.length || 0), inline: true },
        { name: '⚡ Comandi eseguiti', value: fmtNum(st.commands), inline: true },
        { name: '💥 Errori', value: fmtNum(st.errors || 0), inline: true },
        { name: '🛠️ Versioni', value: `Node ${process.version}\ndiscord.js v${djsVersion}`, inline: true },
        { name: '🏆 Comandi più usati', value: top },
      ],
    })],
  });
}

async function serverinfo(ctx) {
  const g = ctx.guild;
  if (!g) return say(ctx, { embeds: [fail('Questo comando funziona solo nei server.')] }, { ephemeral: true });
  const ch = g.channels.cache;
  const count = (...types) => ch.filter((c) => types.includes(c.type)).size;
  return say(ctx, {
    embeds: [card({
      title: `🏠 ${g.name}`,
      description: g.description || undefined,
      thumbnail: g.iconURL({ size: 256 }),
      image: g.bannerURL({ size: 1024 }),
      fields: [
        { name: '👑 Proprietario', value: `<@${g.ownerId}>`, inline: true },
        { name: '📅 Creato', value: ts(g.createdTimestamp), inline: true },
        { name: '👥 Membri', value: fmtNum(g.memberCount), inline: true },
        { name: '💬 Canali', value: `${count(ChannelType.GuildText, ChannelType.GuildAnnouncement)} testo · ${count(ChannelType.GuildVoice, ChannelType.GuildStageVoice)} vocali · ${count(ChannelType.GuildCategory)} categorie` },
        { name: '🎭 Ruoli', value: fmtNum(g.roles.cache.size - 1), inline: true },
        { name: '😀 Emoji', value: fmtNum(g.emojis.cache.size), inline: true },
        { name: '💎 Boost', value: `Livello ${g.premiumTier} · ${g.premiumSubscriptionCount || 0} boost`, inline: true },
      ],
      footer: `ID: ${g.id}`,
    })],
  });
}

async function userinfo(ctx, text) {
  const user = await resolveUser(ctx, text);
  const member = await fetchMember(ctx, user);
  const full = await user.fetch().catch(() => user);
  const roles = member
    ? [...member.roles.cache.values()].filter((r) => r.id !== ctx.guild.id).sort((a, b) => b.position - a.position)
    : [];
  const flags = full.flags?.toArray?.().map((f) => f.replace(/([a-z])([A-Z])/g, '$1 $2')).join(', ');
  const fields = [
    { name: '🆔 ID', value: `\`${user.id}\``, inline: true },
    { name: '📅 Account creato', value: ts(user.createdTimestamp), inline: true },
  ];
  if (member) {
    fields.push({ name: '📥 Entrato nel server', value: ts(member.joinedTimestamp), inline: true });
    fields.push({ name: '📶 Stato', value: STATUS[member.presence?.status ?? 'offline'], inline: true });
    if (member.premiumSinceTimestamp) fields.push({ name: '💎 Booster da', value: ts(member.premiumSinceTimestamp), inline: true });
    if (roles.length) {
      const shown = roles.slice(0, 10).map((r) => `<@&${r.id}>`).join(' ');
      fields.push({ name: `🎭 Ruoli (${roles.length})`, value: shown + (roles.length > 10 ? ` +${roles.length - 10}` : '') });
    }
  }
  if (flags) fields.push({ name: '🏅 Badge', value: flags });
  return say(ctx, {
    embeds: [card({
      title: `${user.bot ? '🤖' : '👤'} ${user.displayName}`,
      description: `@${user.username}`,
      color: member?.displayColor || full.accentColor || PALETTE.brand,
      thumbnail: (member ?? user).displayAvatarURL({ size: 512 }),
      image: full.bannerURL?.({ size: 1024 }),
      fields,
    })],
  });
}

async function avatar(ctx, text) {
  const user = await resolveUser(ctx, text);
  const member = await fetchMember(ctx, user);
  const target = member?.avatar ? member : user; // avatar del server se presente
  const url = (ext) => target.displayAvatarURL({ size: 1024, extension: ext });
  const row = new ActionRowBuilder().addComponents(
    ['png', 'jpg', 'webp'].map((ext) => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(ext.toUpperCase()).setURL(url(ext))),
  );
  return say(ctx, {
    embeds: [card({ title: `🖼️ Avatar di ${user.displayName}`, image: url('png'), color: member?.displayColor || PALETTE.brand })],
    components: [row],
  });
}

async function banner(ctx, text) {
  const user = await resolveUser(ctx, text);
  const full = await user.fetch(true).catch(() => user);
  const url = full.bannerURL?.({ size: 1024 });
  if (!url) return say(ctx, { embeds: [fail(`**${user.displayName}** non ha un banner.`)] }, { ephemeral: true });
  return say(ctx, { embeds: [card({ title: `🎨 Banner di ${user.displayName}`, image: url })] });
}

async function handler(ctx, { text = '', command = '' } = {}) {
  const cmd = String(command).toLowerCase();
  if (/^(botinfo|stats|statistiche)$/.test(cmd)) return botinfo(ctx);
  if (/^(serverinfo|server)$/.test(cmd)) return serverinfo(ctx);
  if (/^(userinfo|whois|utente)$/.test(cmd)) return userinfo(ctx, text);
  if (/^(avatar|pfp)$/.test(cmd)) return avatar(ctx, text);
  if (cmd === 'banner') return banner(ctx, text);
}

handler.command = /^(botinfo|stats|statistiche|serverinfo|server|userinfo|whois|utente|avatar|pfp|banner)$/i;
handler.desc = 'Info su bot, server e utenti, avatar e banner';
handler.tags = ['info'];
handler.help = ['botinfo', 'serverinfo', 'userinfo [@utente]', 'avatar [@utente]', 'banner [@utente]'];
handler.cooldown = 3;

export default handler;

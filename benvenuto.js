import { SlashCommandBuilder, PermissionFlagsBits, ChannelType } from 'discord.js';
import { card, fail, ok, say, can, isSlash, store, PALETTE } from '../lib/kit.js';

const db = store('benvenuto', { guilds: {} });
db.data.guilds ??= {};

const DEF_WELCOME = 'Ciao {user}, benvenuto in **{server}**! 🎉\nSei il membro n°**{count}**.';
const DEF_BYE = '**{username}** ha lasciato il server. A presto! 👋';

const fill = (tpl, member) => String(tpl)
  .replaceAll('{user}', `<@${member.id}>`)
  .replaceAll('{username}', member.user?.username ?? 'Qualcuno')
  .replaceAll('{server}', member.guild.name)
  .replaceAll('{count}', String(member.guild.memberCount));

const chanOpt = (s, name, desc) => s.setName(name).setDescription(desc)
  .addChannelOption((o) => o.setName('canale').setDescription('Il canale').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true));

export const datas = [
  new SlashCommandBuilder().setName('benvenuto').setDescription('👋 Configura benvenuto, addio e autoruolo')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => chanOpt(s, 'canale', 'Canale dei messaggi di benvenuto'))
    .addSubcommand((s) => chanOpt(s, 'addio', 'Canale dei messaggi di addio'))
    .addSubcommand((s) => s.setName('messaggio').setDescription('Testo di benvenuto ({user} {username} {server} {count})')
      .addStringOption((o) => o.setName('testo').setDescription('Il messaggio').setRequired(true)))
    .addSubcommand((s) => s.setName('messaggio-addio').setDescription('Testo di addio')
      .addStringOption((o) => o.setName('testo').setDescription('Il messaggio').setRequired(true)))
    .addSubcommand((s) => s.setName('ruolo').setDescription('Ruolo dato automaticamente a chi entra')
      .addRoleOption((o) => o.setName('ruolo').setDescription('Il ruolo').setRequired(true)))
    .addSubcommand((s) => s.setName('test').setDescription('Anteprima del messaggio di benvenuto'))
    .addSubcommand((s) => s.setName('off').setDescription('Disattiva tutto'))
    .addSubcommand((s) => s.setName('stato').setDescription('Mostra la configurazione attuale')),
];

/* ───────────── Eventi (gestiti da main.js tramite "events") ───────────── */

function welcomeEmbed(member, cfg) {
  return card({
    title: '👋 Nuovo membro!',
    description: fill(cfg.message || DEF_WELCOME, member),
    thumbnail: member.user.displayAvatarURL({ size: 256 }),
    color: PALETTE.ok,
    footer: `Membro #${member.guild.memberCount}`,
  });
}

export const events = {
  async guildMemberAdd(client, member) {
    const cfg = db.data.guilds[member.guild.id];
    if (!cfg || member.user.bot) return;
    if (cfg.role) member.roles.add(cfg.role, 'Autoruolo Zeno').catch(() => {});
    const ch = cfg.welcome && member.guild.channels.cache.get(cfg.welcome);
    if (ch?.isTextBased()) ch.send({ content: `<@${member.id}>`, embeds: [welcomeEmbed(member, cfg)] }).catch(() => {});
  },

  async guildMemberRemove(client, member) {
    const cfg = db.data.guilds[member.guild.id];
    if (!cfg?.goodbye) return;
    const ch = member.guild.channels.cache.get(cfg.goodbye);
    if (!ch?.isTextBased()) return;
    ch.send({
      embeds: [card({
        title: '😢 Addio',
        description: fill(cfg.byeMessage || DEF_BYE, member),
        thumbnail: member.user?.displayAvatarURL?.({ size: 256 }),
        color: PALETTE.pink,
      })],
    }).catch(() => {});
  },
};

/* ───────────── Comando di configurazione ───────────── */

async function handler(ctx, { text = '' } = {}) {
  if (!ctx.guild) return say(ctx, { embeds: [fail('Funziona solo nei server.')] });
  if (!can(ctx, PermissionFlagsBits.ManageGuild)) {
    return say(ctx, { embeds: [fail('Ti serve il permesso **Gestisci server**.')] }, { ephemeral: true });
  }

  let sub, channel, role, value;
  if (isSlash(ctx)) {
    sub = ctx.options.getSubcommand();
    channel = ctx.options.getChannel('canale');
    role = ctx.options.getRole('ruolo');
    value = ctx.options.getString('testo');
  } else {
    const [first = 'stato', ...rest] = text.trim().split(/\s+/);
    sub = first.toLowerCase();
    value = rest.join(' ');
    channel = ctx.mentions.channels.first() ?? ctx.guild.channels.cache.get(rest[0]?.replace(/\D/g, ''));
    role = ctx.mentions.roles.first() ?? ctx.guild.roles.cache.get(rest[0]?.replace(/\D/g, ''));
    if (sub === 'messaggioaddio') sub = 'messaggio-addio';
  }

  const cfg = (db.data.guilds[ctx.guild.id] ??= {});

  switch (sub) {
    case 'canale':
      if (!channel) return say(ctx, { embeds: [fail('Indica un canale: `.benvenuto canale #generale`')] });
      cfg.welcome = channel.id; db.save();
      return say(ctx, { embeds: [ok(`I benvenuti andranno in <#${channel.id}> 👋`)] });
    case 'addio':
      if (!channel) return say(ctx, { embeds: [fail('Indica un canale: `.benvenuto addio #generale`')] });
      cfg.goodbye = channel.id; db.save();
      return say(ctx, { embeds: [ok(`Gli addii andranno in <#${channel.id}> 😢`)] });
    case 'messaggio':
    case 'messaggio-addio': {
      if (!value) return say(ctx, { embeds: [fail('Scrivi il testo. Segnaposto: `{user}` `{username}` `{server}` `{count}`')] });
      cfg[sub === 'messaggio' ? 'message' : 'byeMessage'] = value.slice(0, 1500); db.save();
      return say(ctx, { embeds: [ok('Messaggio aggiornato! Provalo con `test`.')] });
    }
    case 'ruolo': {
      if (!role) return say(ctx, { embeds: [fail('Indica un ruolo: `.benvenuto ruolo @Membro`')] });
      const me = ctx.guild.members.me;
      if (role.managed || role.position >= me.roles.highest.position) {
        return say(ctx, { embeds: [fail('Non posso assegnare quel ruolo: è sopra (o uguale) al mio ruolo più alto.')] });
      }
      cfg.role = role.id; db.save();
      return say(ctx, { embeds: [ok(`Chi entra riceverà <@&${role.id}>.`)] });
    }
    case 'test':
      return say(ctx, { embeds: [welcomeEmbed(ctx.member, cfg)] });
    case 'off':
      delete db.data.guilds[ctx.guild.id]; db.save();
      return say(ctx, { embeds: [ok('Benvenuto, addio e autoruolo **disattivati**.')] });
    default:
      return say(ctx, {
        embeds: [card({
          title: '⚙️ Benvenuto & addio',
          fields: [
            { name: '👋 Canale benvenuto', value: cfg.welcome ? `<#${cfg.welcome}>` : '_non impostato_', inline: true },
            { name: '😢 Canale addio', value: cfg.goodbye ? `<#${cfg.goodbye}>` : '_non impostato_', inline: true },
            { name: '🎭 Autoruolo', value: cfg.role ? `<@&${cfg.role}>` : '_nessuno_', inline: true },
            { name: '💬 Messaggio', value: cfg.message || DEF_WELCOME },
          ],
          description: 'Sottocomandi: `canale` `addio` `messaggio` `messaggio-addio` `ruolo` `test` `off`\nSegnaposto: `{user}` `{username}` `{server}` `{count}`',
        })],
      });
  }
}

handler.command = /^(benvenuto|welcome)$/i;
handler.desc = 'Messaggi di benvenuto/addio e ruolo automatico';
handler.tags = ['admin'];
handler.help = ['benvenuto canale #canale', 'benvenuto addio #canale', 'benvenuto messaggio <testo>', 'benvenuto ruolo @ruolo', 'benvenuto test', 'benvenuto off'];
handler.cooldown = 3;

export default handler;

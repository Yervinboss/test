import {
  SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags,
} from 'discord.js';
import { card, fail, say, pick, rand, bar, isSlash, userOf, PALETTE } from '../lib/kit.js';

export const prefix = 'giochi'; // customId dei bottoni: giochi:rps:<utente>:<scelta>

export const datas = [
  new SlashCommandBuilder().setName('8ball').setDescription('🎱 Fai una domanda alla palla magica')
    .addStringOption((o) => o.setName('domanda').setDescription('La tua domanda').setRequired(true)),
  new SlashCommandBuilder().setName('dado').setDescription('🎲 Tira uno o più dadi (es. 2d6+3)')
    .addStringOption((o) => o.setName('dadi').setDescription('Formato XdY+Z, default d6')),
  new SlashCommandBuilder().setName('moneta').setDescription('🪙 Testa o croce?'),
  new SlashCommandBuilder().setName('scegli').setDescription('🤔 Scelgo io al posto tuo')
    .addStringOption((o) => o.setName('opzioni').setDescription('Separate da | oppure da virgole').setRequired(true)),
  new SlashCommandBuilder().setName('ship').setDescription('💘 Quanto sono compatibili due persone?')
    .addUserOption((o) => o.setName('primo').setDescription('Prima persona').setRequired(true))
    .addUserOption((o) => o.setName('secondo').setDescription('Seconda persona (default: tu)')),
  new SlashCommandBuilder().setName('morra').setDescription('✂️ Sasso, carta, forbici contro il bot'),
];

/* ───────────── 8ball ───────────── */
const BALL = [
  ['Assolutamente sì!', 'g'], ['Senza dubbio.', 'g'], ['Tutto indica di sì.', 'g'], ['Puoi contarci.', 'g'],
  ['Sì, decisamente.', 'g'], ['Le stelle dicono di sì ✨', 'g'],
  ['Non è chiaro, riprova.', 'n'], ['Chiedimelo più tardi.', 'n'], ['Meglio non dirtelo adesso.', 'n'],
  ['Concentrati e richiedi.', 'n'], ['Mmh… difficile da dire.', 'n'],
  ['Non ci conterei.', 'b'], ['La mia risposta è no.', 'b'], ['Le mie fonti dicono di no.', 'b'],
  ['Molto dubbioso…', 'b'], ['Neanche per sogno.', 'b'],
];
const BALL_COLOR = { g: PALETTE.ok, n: PALETTE.warn, b: PALETTE.err };

async function eightBall(ctx, text) {
  const q = isSlash(ctx) ? ctx.options.getString('domanda') : text;
  if (!q) return say(ctx, { embeds: [fail('Fai una domanda! Esempio: `.8ball Passerò l\'esame?`')] });
  const [answer, kind] = pick(BALL);
  return say(ctx, {
    embeds: [card({
      title: '🎱 La palla magica ha parlato',
      color: BALL_COLOR[kind],
      fields: [{ name: '❓ Domanda', value: q.slice(0, 500) }, { name: '🔮 Risposta', value: `**${answer}**` }],
    })],
  });
}

/* ───────────── dado ───────────── */
function parseRoll(spec) {
  const m = String(spec || 'd6').trim().replace(/\s/g, '').match(/^(\d{1,2})?d(\d{1,4})([+-]\d{1,4})?$/i);
  if (!m) return null;
  const n = Math.min(Number(m[1] || 1), 20);
  const faces = Number(m[2]);
  const mod = Number(m[3] || 0);
  if (n < 1 || faces < 2) return null;
  const rolls = Array.from({ length: n }, () => rand(1, faces));
  return { n, faces, mod, rolls, total: rolls.reduce((a, b) => a + b, 0) + mod };
}

async function dado(ctx, text) {
  const spec = isSlash(ctx) ? ctx.options.getString('dadi') : text;
  const r = parseRoll(spec);
  if (!r) return say(ctx, { embeds: [fail('Formato non valido. Esempi: `d20`, `2d6`, `3d8+2` (max 20 dadi).')] });
  const modTxt = r.mod ? ` ${r.mod > 0 ? '+' : '−'} ${Math.abs(r.mod)}` : '';
  return say(ctx, {
    embeds: [card({
      title: `🎲 ${r.n}d${r.faces}${r.mod ? (r.mod > 0 ? '+' : '') + r.mod : ''}`,
      description: `# ${r.total}`,
      fields: [{ name: 'Tiri', value: `${r.rolls.map((x) => `\`${x}\``).join(' ')}${modTxt}` }],
      color: r.n === 1 && r.rolls[0] === r.faces ? PALETTE.gold : PALETTE.brand,
    })],
  });
}

/* ───────────── moneta ───────────── */
async function moneta(ctx) {
  const edge = Math.random() < 0.01;
  const head = Math.random() < 0.5;
  return say(ctx, {
    embeds: [card({
      title: '🪙 Lancio della moneta',
      description: edge ? '# 😱 È caduta di taglio!' : `# ${head ? '👑 Testa' : '⚜️ Croce'}`,
      color: edge ? PALETTE.gold : PALETTE.info,
    })],
  });
}

/* ───────────── scegli ───────────── */
async function scegli(ctx, text) {
  const raw = isSlash(ctx) ? ctx.options.getString('opzioni') : text;
  const opts = String(raw || '').split(/[|,]/).map((s) => s.trim()).filter(Boolean);
  if (opts.length < 2) return say(ctx, { embeds: [fail('Dammi almeno 2 opzioni separate da `|` o virgole.\nEsempio: `.scegli pizza | sushi | kebab`')] });
  return say(ctx, {
    embeds: [card({
      title: '🤔 Ho scelto!',
      description: `# ${pick(opts)}`,
      fields: [{ name: 'Tra', value: opts.map((o) => `• ${o}`).join('\n').slice(0, 1000) }],
    })],
  });
}

/* ───────────── ship ───────────── */
function hashPct(a, b) {
  let h = 7;
  for (const c of [a, b].sort().join(':')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 101;
}

async function ship(ctx, text) {
  let a, b;
  if (isSlash(ctx)) {
    a = ctx.options.getUser('primo');
    b = ctx.options.getUser('secondo') ?? ctx.user;
  } else {
    const list = [...(ctx.mentions?.users?.values() ?? [])];
    if (list.length >= 2) [a, b] = list;
    else if (list.length === 1) [a, b] = [ctx.author, list[0]];
  }
  if (!a || !b) return say(ctx, { embeds: [fail('Menziona una o due persone: `.ship @utente1 @utente2`')] });
  const pct = hashPct(a.id, b.id);
  const verdict = pct >= 90 ? '💞 Anime gemelle!' : pct >= 70 ? '😍 Coppia perfetta' : pct >= 50 ? '🙂 C\'è del potenziale' : pct >= 30 ? '😬 Mmh, dura…' : '💔 Meglio amici (forse)';
  const n1 = a.displayName, n2 = b.displayName;
  const shipName = n1.slice(0, Math.ceil(n1.length / 2)) + n2.slice(Math.floor(n2.length / 2));
  return say(ctx, {
    embeds: [card({
      title: `💘 ${n1} × ${n2}`,
      description: `**${shipName}**\n\n${bar(pct, 100, 10)} **${pct}%**\n${verdict}`,
      color: PALETTE.pink,
    })],
  });
}

/* ───────────── morra (sasso carta forbici con bottoni) ───────────── */
const RPS = { sasso: ['🪨', 'Sasso'], carta: ['📄', 'Carta'], forbici: ['✂️', 'Forbici'] };
const BEATS = { sasso: 'forbici', carta: 'sasso', forbici: 'carta' };

function rpsRow(owner) {
  return new ActionRowBuilder().addComponents(
    Object.entries(RPS).map(([k, [emoji, label]]) =>
      new ButtonBuilder().setCustomId(`giochi:rps:${owner}:${k}`).setEmoji(emoji).setLabel(label).setStyle(ButtonStyle.Primary)),
  );
}

async function morra(ctx) {
  const u = userOf(ctx);
  return say(ctx, {
    embeds: [card({ title: '✂️ Sasso, carta, forbici', description: `${u}, scegli la tua mossa!`, color: PALETTE.info })],
    components: [rpsRow(u.id)],
  });
}

export async function onComponent(i) {
  const [, kind, owner, choice] = i.customId.split(':');
  if (kind !== 'rps' || !RPS[choice]) return;
  if (i.user.id !== owner) {
    return i.reply({ content: '🙅 Questa partita non è tua! Usa `/morra` per giocare.', flags: MessageFlags.Ephemeral });
  }
  const bot = pick(Object.keys(RPS));
  const res = choice === bot ? 'draw' : BEATS[choice] === bot ? 'win' : 'lose';
  const meta = {
    win: ['🏆 Hai vinto!', PALETTE.ok],
    lose: ['💀 Hai perso!', PALETTE.err],
    draw: ['🤝 Pareggio!', PALETTE.warn],
  }[res];
  return i.update({
    embeds: [card({
      title: meta[0],
      color: meta[1],
      description: `Tu: ${RPS[choice][0]} **${RPS[choice][1]}**\nBot: ${RPS[bot][0]} **${RPS[bot][1]}**\n\n-# Premi un bottone per rigiocare`,
    })],
    components: [rpsRow(owner)],
  });
}

/* ───────────── dispatcher ───────────── */
async function handler(ctx, { text = '', command = '' } = {}) {
  const cmd = String(command).toLowerCase();
  if (/^(8ball|palla)$/.test(cmd)) return eightBall(ctx, text);
  if (/^(dado|dice|roll)$/.test(cmd)) return dado(ctx, text);
  if (/^(moneta|flip|coinflip)$/.test(cmd)) return moneta(ctx);
  if (/^(scegli|choose)$/.test(cmd)) return scegli(ctx, text);
  if (cmd === 'ship') return ship(ctx, text);
  if (/^(morra|rps)$/.test(cmd)) return morra(ctx);
}

handler.command = /^(8ball|palla|dado|dice|roll|moneta|flip|coinflip|scegli|choose|ship|morra|rps)$/i;
handler.desc = 'Giochi e passatempi: palla magica, dadi, moneta, ship, morra';
handler.tags = ['giochi'];
handler.help = ['8ball <domanda>', 'dado [2d6+3]', 'moneta', 'scegli a | b | c', 'ship @a @b', 'morra'];
handler.cooldown = 3;

export default handler;

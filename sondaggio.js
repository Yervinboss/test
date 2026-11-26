import { SlashCommandBuilder } from 'discord.js';
import { card, fail, say, isSlash, userOf, PALETTE } from '../lib/kit.js';

const NUMS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];

export const datas = [
  new SlashCommandBuilder().setName('sondaggio').setDescription('📊 Crea un sondaggio con reazioni')
    .addStringOption((o) => o.setName('domanda').setDescription('La domanda').setRequired(true).setMaxLength(250))
    .addStringOption((o) => o.setName('opzioni').setDescription('Da 2 a 10 opzioni separate da | (vuoto = sì/no)')),
];

async function handler(ctx, { text = '' } = {}) {
  let question, rawOpts;
  if (isSlash(ctx)) {
    question = ctx.options.getString('domanda');
    rawOpts = (ctx.options.getString('opzioni') || '').split('|');
  } else {
    const parts = text.split('|');
    question = parts.shift();
    rawOpts = parts;
  }
  question = question?.trim();
  const opts = rawOpts.map((s) => s.trim()).filter(Boolean);
  if (!question) {
    return say(ctx, { embeds: [fail('Uso: `.sondaggio domanda | opzione 1 | opzione 2`\nSenza opzioni diventa un sì/no.')] });
  }
  if (opts.length === 1 || opts.length > 10) {
    return say(ctx, { embeds: [fail('Servono **da 2 a 10** opzioni (oppure nessuna per un sì/no).')] });
  }

  const yesNo = opts.length === 0;
  const emojis = yesNo ? ['👍', '👎'] : NUMS.slice(0, opts.length);
  const lines = yesNo ? ['👍 Sì', '👎 No'] : opts.map((o, i) => `${NUMS[i]} ${o}`);
  const author = userOf(ctx);

  const reply = await say(ctx, {
    embeds: [card({
      title: `📊 ${question}`,
      description: lines.join('\n\n'),
      color: PALETTE.info,
      footer: { text: `Sondaggio di ${author.displayName} • reagisci per votare`, iconURL: author.displayAvatarURL({ size: 64 }) },
    })],
  });
  const msg = isSlash(ctx) ? await ctx.fetchReply() : reply;
  for (const e of emojis) await msg.react(e).catch(() => {});
}

handler.command = /^(sondaggio|poll)$/i;
handler.desc = 'Sondaggi con reazioni numerate o sì/no';
handler.tags = ['utility'];
handler.help = ['sondaggio domanda | opz1 | opz2'];
handler.cooldown = 5;

export default handler;

import { SlashCommandBuilder } from 'discord.js';
import {
  card, fail, say, live, sleep, pick, rand, resolveUser, isSlash, userOf, PALETTE,
  money, fmtNum, fmtDur, ts, store, ecoUser, ecoAdd, medal,
} from '../lib/kit.js';

const DAY = 86_400_000;
const HOUR = 3_600_000;

export const datas = [
  new SlashCommandBuilder().setName('saldo').setDescription('👛 Mostra il tuo portafoglio')
    .addUserOption((o) => o.setName('utente').setDescription('Di chi? (default: tu)')),
  new SlashCommandBuilder().setName('daily').setDescription('🎁 Ritira il premio giornaliero'),
  new SlashCommandBuilder().setName('lavora').setDescription('💼 Lavora per guadagnare qualche Zeno (ogni ora)'),
  new SlashCommandBuilder().setName('paga').setDescription('💸 Invia Zeni a un altro utente')
    .addUserOption((o) => o.setName('utente').setDescription('Chi riceve').setRequired(true))
    .addIntegerOption((o) => o.setName('importo').setDescription('Quanti Zeni').setMinValue(1).setRequired(true)),
  new SlashCommandBuilder().setName('slot').setDescription('🎰 Prova la fortuna alla slot machine')
    .addIntegerOption((o) => o.setName('puntata').setDescription('Default 10, max 5000').setMinValue(10).setMaxValue(5000)),
  new SlashCommandBuilder().setName('ricchi').setDescription('🏆 I più ricchi di sempre'),
];

/* ───────────── saldo ───────────── */
async function saldo(ctx, text) {
  const user = await resolveUser(ctx, text);
  if (user.bot) return say(ctx, { embeds: [fail('I bot non hanno un portafoglio 🤖')] });
  const u = ecoUser(user.id);
  const ranking = Object.entries(store('economia').data.users).sort((a, b) => b[1].wallet - a[1].wallet);
  const pos = ranking.findIndex(([id]) => id === user.id) + 1;
  return say(ctx, {
    embeds: [card({
      title: `👛 Portafoglio di ${user.displayName}`,
      description: `# ${money(u.wallet)}`,
      thumbnail: user.displayAvatarURL({ size: 256 }),
      color: PALETTE.gold,
      fields: [
        { name: '🏅 Posizione', value: `#${pos} su ${ranking.length}`, inline: true },
        { name: '🔥 Streak daily', value: `${u.streak} ${u.streak === 1 ? 'giorno' : 'giorni'}`, inline: true },
      ],
    })],
  });
}

/* ───────────── daily ───────────── */
async function daily(ctx) {
  const id = userOf(ctx).id;
  const u = ecoUser(id);
  const now = Date.now();
  if (u.lastDaily + DAY > now) {
    return say(ctx, { embeds: [fail(`Hai già ritirato il premio di oggi!\nTorna ${ts(u.lastDaily + DAY)}.`, '⏳ Troppo presto')] });
  }
  u.streak = now - u.lastDaily < 2 * DAY ? u.streak + 1 : 1;
  const reward = 200 + Math.min(u.streak - 1, 30) * 25;
  u.lastDaily = now;
  u.wallet += reward;
  store('economia').save();
  return say(ctx, {
    embeds: [card({
      title: '🎁 Premio giornaliero',
      description: `Hai ricevuto ${money(reward)}!\n🔥 Streak: **${u.streak}** ${u.streak === 1 ? 'giorno' : 'giorni'} (più giorni di fila = premio più alto)`,
      fields: [{ name: 'Saldo', value: money(u.wallet) }],
      color: PALETTE.ok,
    })],
  });
}

/* ───────────── lavora ───────────── */
const JOBS = [
  ['programmatore', 'hai sistemato un bug in produzione di venerdì sera'],
  ['pizzaiolo', 'hai sfornato 40 margherite'],
  ['streamer', 'hai fatto una live con 3 spettatori (e un bot)'],
  ['fattorino', 'hai consegnato sushi sotto la pioggia'],
  ['barista', 'hai servito 100 caffè prima delle 9'],
  ['detective', 'hai trovato il telecomando perduto'],
  ['astronauta', 'hai riparato un satellite a mani nude'],
  ['DJ', 'hai fatto ballare tutta la discoteca'],
];

async function lavora(ctx) {
  const id = userOf(ctx).id;
  const u = ecoUser(id);
  const now = Date.now();
  if (u.lastWork + HOUR > now) {
    return say(ctx, { embeds: [fail(`Sei stanco morto 😮‍💨\nPotrai lavorare di nuovo ${ts(u.lastWork + HOUR)}.`, '⏳ Riposa un po\'')] });
  }
  const [job, what] = pick(JOBS);
  const reward = rand(40, 140);
  u.lastWork = now;
  u.wallet += reward;
  store('economia').save();
  return say(ctx, {
    embeds: [card({
      title: `💼 Turno da ${job}`,
      description: `Oggi ${what} e hai guadagnato ${money(reward)}.`,
      fields: [{ name: 'Saldo', value: money(u.wallet) }],
      color: PALETTE.info,
    })],
  });
}

/* ───────────── paga ───────────── */
async function paga(ctx, text) {
  const from = userOf(ctx);
  let to, amount;
  if (isSlash(ctx)) {
    to = ctx.options.getUser('utente');
    amount = ctx.options.getInteger('importo');
  } else {
    to = ctx.mentions?.users?.first();
    amount = text.split(/\s+/).map((t) => (/^\d{1,9}$/.test(t) ? Number(t) : NaN)).find((n) => !Number.isNaN(n));
  }
  if (!to || !amount) return say(ctx, { embeds: [fail('Uso: `.paga @utente <importo>`')] });
  if (to.bot) return say(ctx, { embeds: [fail('I bot non sanno cosa farsene dei soldi 🤖')] });
  if (to.id === from.id) return say(ctx, { embeds: [fail('Non puoi pagare te stesso.')] });
  if (amount < 1) return say(ctx, { embeds: [fail('L\'importo deve essere almeno 1.')] });
  const a = ecoUser(from.id);
  if (a.wallet < amount) return say(ctx, { embeds: [fail(`Non hai abbastanza Zeni: ne hai ${money(a.wallet)}.`)] });
  ecoAdd(from.id, -amount);
  ecoAdd(to.id, amount);
  return say(ctx, {
    embeds: [card({
      title: '💸 Pagamento effettuato',
      description: `${from} ha inviato ${money(amount)} a ${to}.`,
      color: PALETTE.ok,
    })],
  });
}

/* ───────────── slot ───────────── */
// pesi: 🍒×3 🍋×3 🍇×2 🔔×2 💎×1 7️⃣×1
const REEL = ['🍒', '🍒', '🍒', '🍋', '🍋', '🍋', '🍇', '🍇', '🔔', '🔔', '💎', '7️⃣'];
const PAYOUT = { '🍒': 3, '🍋': 4, '🍇': 6, '🔔': 10, '💎': 25, '7️⃣': 50 };

const slotCard = (a, b, c, extra = {}) => card({
  title: '🎰 Slot machine',
  description: `## ┃ ${a} ┃ ${b} ┃ ${c} ┃`,
  color: PALETTE.gold,
  ...extra,
});

async function slot(ctx, text) {
  const id = userOf(ctx).id;
  const u = ecoUser(id);
  let bet = 10;
  if (isSlash(ctx)) bet = ctx.options.getInteger('puntata') ?? 10;
  else if (/^(tutto|all)$/i.test(text.trim())) bet = Math.min(u.wallet, 5000);
  else if (/^\d{1,9}$/.test(text.trim())) bet = Number(text.trim());
  if (bet < 10 || bet > 5000) return say(ctx, { embeds: [fail('La puntata deve essere tra **10** e **5000** Zeni.')] });
  if (u.wallet < bet) return say(ctx, { embeds: [fail(`Non hai abbastanza Zeni: ne hai ${money(u.wallet)}.`)] });

  ecoAdd(id, -bet); // si scala subito, così non si può spammare
  const [a, b, c] = [pick(REEL), pick(REEL), pick(REEL)];
  const msg = await live(ctx, { embeds: [slotCard('🌀', '🌀', '🌀', { footer: `Puntata: ${fmtNum(bet)}` })] });
  await sleep(800);
  await msg.edit({ embeds: [slotCard(a, '🌀', '🌀', { footer: `Puntata: ${fmtNum(bet)}` })] });
  await sleep(800);
  await msg.edit({ embeds: [slotCard(a, b, '🌀', { footer: `Puntata: ${fmtNum(bet)}` })] });
  await sleep(800);

  let win = 0, label, color;
  if (a === b && b === c) {
    win = bet * PAYOUT[a];
    label = a === '7️⃣' ? '🎉 **JACKPOT!!!**' : '🎉 **TRIS!**';
    color = PALETTE.gold;
  } else if (a === b || b === c || a === c) {
    win = bet;
    label = '😅 Coppia: ti ridò la puntata';
    color = PALETTE.warn;
  } else {
    label = '💀 Niente da fare, ritenta!';
    color = PALETTE.err;
  }
  const wallet = win ? ecoAdd(id, win) : u.wallet;
  const net = win - bet;
  await msg.edit({
    embeds: [slotCard(a, b, c, {
      color,
      footer: `Puntata: ${fmtNum(bet)}`,
      fields: [
        { name: 'Risultato', value: `${label}\n${net > 0 ? `+${fmtNum(net)}` : net < 0 ? `−${fmtNum(-net)}` : '±0'} ${'Zeni'}`, inline: true },
        { name: 'Saldo', value: money(wallet), inline: true },
      ],
    })],
  });
}

/* ───────────── ricchi ───────────── */
async function ricchi(ctx) {
  const top = Object.entries(store('economia').data.users ?? {})
    .filter(([, u]) => u.wallet > 0)
    .sort((a, b) => b[1].wallet - a[1].wallet)
    .slice(0, 10);
  if (!top.length) return say(ctx, { embeds: [fail('Nessuno ha ancora Zeni! Prova `.daily` 🎁', '🏆 Classifica vuota')] });
  return say(ctx, {
    embeds: [card({
      title: '🏆 I più ricchi',
      description: top.map(([id, u], i) => `${medal(i)} <@${id}> — ${money(u.wallet)}`).join('\n'),
      color: PALETTE.gold,
    })],
  });
}

/* ───────────── dispatcher ───────────── */
async function handler(ctx, { text = '', command = '' } = {}) {
  const cmd = String(command).toLowerCase();
  if (/^(saldo|bal|balance|soldi)$/.test(cmd)) return saldo(ctx, text);
  if (/^(daily|giornaliero)$/.test(cmd)) return daily(ctx);
  if (/^(lavora|work)$/.test(cmd)) return lavora(ctx);
  if (/^(paga|pay)$/.test(cmd)) return paga(ctx, text);
  if (cmd === 'slot') return slot(ctx, text);
  if (/^(ricchi|richlist)$/.test(cmd)) return ricchi(ctx);
}

handler.command = /^(saldo|bal|balance|soldi|daily|giornaliero|lavora|work|paga|pay|slot|ricchi|richlist)$/i;
handler.desc = 'Economia a Zeni: daily, lavoro, pagamenti, slot e classifica';
handler.tags = ['economia'];
handler.help = ['saldo [@utente]', 'daily', 'lavora', 'paga @utente <importo>', 'slot [puntata]', 'ricchi'];
handler.cooldown = 4;

export default handler;

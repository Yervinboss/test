import 'dotenv/config';
import {
  Client, GatewayIntentBits, REST, Routes, PermissionFlagsBits, MessageFlags, ActivityType, EmbedBuilder,
} from 'discord.js';
import chalk from 'chalk';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { pathToFileURL } from 'url';
import { isOwner, solo, box, COLORS } from './lib/ui.js';
import { getPrefix } from './plugins/prefix.js';

const BRAND = 0x7c5cff;
const plugins = {};
const components = new Map(); // prefisso customId -> modulo
const pluginFolder = path.resolve('plugins');
const LOG_DIR = path.resolve('logs');
const LOG_FILE = path.join(LOG_DIR, 'zenobot.log');
const MAX_LOG_BYTES = 5 * 1024 * 1024; // oltre 5 MB il log viene ruotato
const cooldowns = new Map();
const registeredHash = new Map(); // guildId -> hash dei comandi già registrati
const pluginInits = []; // funzioni init() esportate dai plugin
let pluginListeners = []; // listener eventi registrati dai plugin
global.zenoStats = { started: Date.now(), commands: 0, errors: 0, byCmd: {} };
global.zenoPluginsList = [];

const client = new Client({
  rest: { timeout: 120_000 },
  // libera dalla cache i messaggi vecchi: meno RAM sui bot attivi
  sweepers: { messages: { interval: 300, lifetime: 1800 } },
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildPresences,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

/* ───────────────────────── Log & utilità ───────────────────────── */

function logToFile(type, text) {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > MAX_LOG_BYTES) {
      fs.renameSync(LOG_FILE, `${LOG_FILE}.old`);
    }
    fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] [${type.toUpperCase()}] ${text}\n`, 'utf-8');
  } catch (e) {}
}

const stamp = () => chalk.gray(new Date().toLocaleTimeString('it-IT'));
const log = {
  info: (...a) => console.log(stamp(), chalk.cyan('ℹ'), ...a),
  ok: (...a) => console.log(stamp(), chalk.green('✔'), ...a),
  warn: (...a) => console.log(stamp(), chalk.yellow('⚠'), ...a),
  err: (...a) => console.log(stamp(), chalk.red('✖'), ...a),
};

global.saveJsonAtomic = function (filePath, data) {
  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tempPath, filePath);
};

function fmtUptime(ms) {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return [d && `${d}g`, (d || h) && `${h}h`, `${m}m`].filter(Boolean).join(' ');
}

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

// "Intendevi...?" quando il comando è scritto male
function suggestCommand(cmd) {
  if (!/^[a-z0-9]{3,}$/.test(cmd)) return null;
  let best = null, bestD = 99;
  for (const p of global.zenoPluginsList) {
    const n = String(p.name).toLowerCase();
    if (!/^[a-z0-9]+$/.test(n)) continue;
    const d = levenshtein(cmd, n);
    if (d <= (n.length <= 4 ? 1 : 2) && d < bestD) { bestD = d; best = n; }
  }
  return best;
}

function errorId() { return crypto.randomBytes(3).toString('hex'); }

process.on('unhandledRejection', (reason) => {
  const msg = reason?.message || reason;
  global.zenoStats.errors++;
  log.err(chalk.red('Promise non gestita (il bot resta acceso):'), msg);
  logToFile('error', `Unhandled Rejection: ${msg}`);
});
process.on('uncaughtException', (err) => {
  const msg = err?.message || err;
  global.zenoStats.errors++;
  log.err(chalk.red('Eccezione non gestita (il bot resta acceso):'), msg);
  logToFile('error', `Uncaught Exception: ${msg}`);
});

// Un comando alla volta per utente: evita lo spam (owner escluso)
function cooldownLeft(userId, command, secs = 2) {
  const key = `${userId}:${command}`;
  const now = Date.now();
  const until = cooldowns.get(key) || 0;
  if (until > now) return Math.ceil((until - now) / 1000);
  cooldowns.set(key, now + secs * 1000);
  return 0;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of cooldowns) if (v < now) cooldowns.delete(k);
}, 60_000).unref();

function bump(command) {
  global.zenoStats.commands++;
  global.zenoStats.byCmd[command] = (global.zenoStats.byCmd[command] || 0) + 1;
}

/* ───────────────────────── Grafica console ───────────────────────── */

function printBanner() {
  const art = [
    '███████╗███████╗███╗   ██╗ ██████╗ ',
    '╚══███╔╝██╔════╝████╗  ██║██╔═══██╗',
    '  ███╔╝ █████╗  ██╔██╗ ██║██║   ██║',
    ' ███╔╝  ██╔══╝  ██║╚██╗██║██║   ██║',
    '███████╗███████╗██║ ╚████║╚██████╔╝',
    '╚══════╝╚══════╝╚═╝  ╚═══╝ ╚═════╝ ',
  ];
  const grad = ['#7c5cff', '#8a6bff', '#6f8bff', '#5aa7ff', '#47c2ff', '#34dcff'];
  console.log('');
  art.forEach((line, i) => console.log(chalk.hex(grad[i]).bold('   ' + line)));
  console.log(chalk.gray('   ───────────  Discord bot • modulare • hot-reload  ───────────\n'));
}

function printReadyCard() {
  const users = client.guilds.cache.reduce((a, g) => a + (g.memberCount || 0), 0);
  const rows = [
    ['Bot', client.user.tag],
    ['Server', client.guilds.cache.size],
    ['Utenti', users],
    ['Plugin', global.zenoPluginsList.length],
    ['Prefisso', getPrefix()],
    ['Ping', `${client.ws.ping} ms`],
    ['Node', process.version],
  ];
  const c = chalk.hex('#7c5cff');
  console.log(c('   ┌' + '─'.repeat(38) + '┐'));
  console.log(c('   │') + chalk.bold.green(' ✓ ZENO ONLINE'.padEnd(38)) + c('│'));
  console.log(c('   ├' + '─'.repeat(38) + '┤'));
  for (const [k, v] of rows) {
    console.log(c('   │ ') + chalk.gray(String(k).padEnd(9)) + ' ' + chalk.white(String(v).slice(0, 26).padEnd(26)) + c(' │'));
  }
  console.log(c('   └' + '─'.repeat(38) + '┘\n'));
}

/* ───────────────────────── Plugin ───────────────────────── */

function detachPluginListeners() {
  for (const { event, fn } of pluginListeners) client.off(event, fn);
  pluginListeners = [];
}

function attachPluginListeners(defs) {
  for (const { file, events } of defs) {
    for (const [event, handler] of Object.entries(events)) {
      if (typeof handler !== 'function') continue;
      const fn = async (...args) => {
        try { await handler(client, ...args); }
        catch (e) {
          global.zenoStats.errors++;
          log.err(`Evento "${event}" in ${file}: ${e.message}`);
          logToFile('error', `Event Error [${file} / ${event}]: ${e.message}`);
        }
      };
      client.on(event, fn);
      pluginListeners.push({ event, fn });
    }
  }
}

async function runInits() {
  for (const { file, init } of pluginInits) {
    try { await init(client); }
    catch (e) {
      log.err(`init() di ${file}: ${e.message}`);
      logToFile('error', `Plugin Init Error [${file}]: ${e.message}`);
    }
  }
}

// Caricamento dinamico plugin (hot-reload). Si costruisce tutto "a parte" e si scambia alla fine:
// durante il reload i comandi continuano a funzionare.
async function loadPlugins() {
  fs.mkdirSync(pluginFolder, { recursive: true });
  const next = {};
  const nextComponents = new Map();
  const nextList = [];
  const nextInits = [];
  const nextEvents = [];
  let loaded = 0, failed = 0;
  const t0 = Date.now();

  const files = fs.readdirSync(pluginFolder).filter((f) => f.endsWith('.js')).sort();
  for (const file of files) {
    try {
      const mod = await import(`${pathToFileURL(path.join(pluginFolder, file))}?update=${Date.now()}`);
      if (typeof mod.default !== 'function') throw new Error('export default mancante o non è una funzione');

      const fn = mod.default;
      if (typeof mod.messageHook === 'function') fn.messageHook = mod.messageHook;
      if (typeof mod.autocomplete === 'function') fn.autocomplete = mod.autocomplete;
      // un plugin può avere più slash command: export const datas = [...]
      fn.datas = mod.datas || (mod.data ? [mod.data] : []);
      if (mod.prefix && typeof mod.onComponent === 'function') nextComponents.set(mod.prefix, mod);
      if (typeof mod.init === 'function') nextInits.push({ file, init: mod.init });
      if (mod.events && typeof mod.events === 'object') nextEvents.push({ file, events: mod.events });
      next[file] = fn;

      let cmdName = mod.data?.name || file;
      if (!mod.data && fn.command?.source) {
        const first = fn.command.source.replace(/[\^$()]/g, '').split('|')[0];
        if (first) cmdName = first;
      }
      nextList.push({
        file, name: cmdName, desc: fn.desc || '',
        tags: fn.tags || ['altro'], help: fn.help || [],
      });
      loaded++;
    } catch (e) {
      failed++;
      log.err(chalk.red(`[Errore Plugin] ${file}: ${e.message}`));
      logToFile('error', `Plugin Error [${file}]: ${e.message}`);
    }
  }

  // scambio atomico
  for (const k of Object.keys(plugins)) delete plugins[k];
  Object.assign(plugins, next);
  components.clear();
  for (const [k, v] of nextComponents) components.set(k, v);
  global.zenoPluginsList = nextList;
  detachPluginListeners();
  attachPluginListeners(nextEvents);
  pluginInits.length = 0;
  pluginInits.push(...nextInits);

  log.ok(`Caricati ${chalk.bold(loaded)} plugin in ${Date.now() - t0}ms`);
  logToFile('info', `Caricati ${loaded} plugin (${failed} falliti).`);
  if (failed > 0) log.warn(`${failed} plugin non caricati (vedi errori sopra)`);
  if (client.isReady()) await runInits();
}

// Registrazione slash command (solo se sono cambiati)
function buildCommandBody() {
  const byName = new Map();
  for (const [file, p] of Object.entries(plugins)) {
    for (const d of p.datas || []) {
      if (byName.has(d.name)) { log.warn(`/${d.name} è definito due volte (${file}): uso il primo`); continue; }
      byName.set(d.name, d.toJSON());
    }
  }
  const body = [...byName.values()];
  if (body.length > 100) {
    log.warn(`Discord accetta max 100 slash command per server: ne ho ${body.length}, taglio gli ultimi.`);
    return body.slice(0, 100);
  }
  return body;
}

async function registerCommands(onlyGuild) {
  if (!client.user) return;
  const body = buildCommandBody();
  const hash = crypto.createHash('sha1').update(JSON.stringify(body)).digest('hex');
  const rest = new REST().setToken(process.env.TOKEN);
  const guilds = onlyGuild ? [onlyGuild] : [...client.guilds.cache.values()];
  let synced = 0;
  for (const guild of guilds) {
    if (registeredHash.get(guild.id) === hash) continue;
    try {
      await rest.put(Routes.applicationGuildCommands(client.user.id, guild.id), { body });
      registeredHash.set(guild.id, hash);
      synced++;
    } catch (e) {
      log.err(`Registrazione comandi fallita in ${guild.name}: ${e.message}`);
    }
  }
  if (synced) log.ok(`Slash command sincronizzati: ${body.length} comandi in ${synced} server`);
}

let reloading = null;
function reloadAll() {
  if (reloading) return reloading;
  reloading = (async () => {
    await loadPlugins();
    await registerCommands();
  })().finally(() => { reloading = null; });
  return reloading;
}
globalThis.zeno = { reload: reloadAll };

// Ricarica automatica quando salvi un file in /plugins (HOT_RELOAD=0 per disattivarla)
function watchPlugins() {
  if (process.env.HOT_RELOAD === '0') return;
  let timer;
  try {
    fs.watch(pluginFolder, (evt, file) => {
      if (!file || !file.endsWith('.js')) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        log.info(`Modifica rilevata in ${chalk.bold(file)}, ricarico i plugin...`);
        reloadAll().catch((e) => log.err(`Reload fallito: ${e.message}`));
      }, 1000);
    });
  } catch (e) {
    log.warn(`Hot-reload automatico non disponibile: ${e.message}`);
  }
}

/* ───────────────────────── Permessi & stato ───────────────────────── */

// Controllo SoloAdmin (vale per messaggi e slash command)
function isAllowed(ctx, command) {
  if (!ctx.guildId || !solo.has(ctx.guildId)) return true;
  if (command === 'soloadmin' || command.startsWith('soloadmin')) return true;
  const userId = ctx.user?.id ?? ctx.author?.id;
  if (isOwner(userId)) return true;
  return ctx.member?.permissions.has(PermissionFlagsBits.Administrator) ?? false;
}

// Stato del bot che cambia ogni 30 secondi
let statusIdx = 0;
function rotatePresence() {
  if (!client.isReady()) return;
  const users = client.guilds.cache.reduce((a, g) => a + (g.memberCount || 0), 0);
  const list = [
    { name: `🎵 ${getPrefix()}menu • tutti i comandi`, type: ActivityType.Listening },
    { name: `${client.guilds.cache.size} server`, type: ActivityType.Watching },
    { name: `${users.toLocaleString('it-IT')} utenti`, type: ActivityType.Watching },
    { name: `${global.zenoPluginsList.length} plugin attivi`, type: ActivityType.Playing },
    { name: `${global.zenoStats.commands.toLocaleString('it-IT')} comandi eseguiti`, type: ActivityType.Competing },
    { name: `online da ${fmtUptime(Date.now() - global.zenoStats.started)}`, type: ActivityType.Playing },
  ];
  client.user.setPresence({ activities: [list[statusIdx++ % list.length]], status: 'online' });
}

function mentionCard() {
  const p = getPrefix();
  return new EmbedBuilder()
    .setColor(BRAND)
    .setAuthor({ name: client.user.username, iconURL: client.user.displayAvatarURL() })
    .setTitle('👋 Ehi, sono qui!')
    .setDescription(`Il mio prefisso è \`${p}\`\nScrivi **${p}menu** per vedere tutti i comandi, oppure usa gli **slash command** (\`/\`).`)
    .addFields(
      { name: '🧩 Plugin', value: String(global.zenoPluginsList.length), inline: true },
      { name: '🏠 Server', value: String(client.guilds.cache.size), inline: true },
      { name: '⏱️ Uptime', value: fmtUptime(Date.now() - global.zenoStats.started), inline: true },
    )
    .setThumbnail(client.user.displayAvatarURL({ size: 256 }))
    .setFooter({ text: `Latenza ${client.ws.ping}ms` })
    .setTimestamp();
}

/* ───────────────────────── Eventi Discord ───────────────────────── */

client.once('clientReady', async () => {
  global.zenoConn = client;
  printReadyCard();
  logToFile('info', `Zeno connesso a Discord come ${client.user.tag}.`);
  await registerCommands();
  await runInits();
  rotatePresence();
  setInterval(rotatePresence, 30_000).unref();
});

client.on('error', (e) => { log.err(`Client: ${e.message}`); logToFile('error', `Client Error: ${e.message}`); });
client.on('warn', (w) => logToFile('warn', String(w)));
client.on('guildCreate', (g) => registerCommands(g));

// Comandi con prefisso + messageHook
client.on('messageCreate', async (m) => {
  try {
    if (m.author.bot) return;

    for (const name in plugins) {
      const hook = plugins[name].messageHook;
      if (typeof hook === 'function') {
        try { await hook(client, m); } catch (e) { log.err(`messageHook in ${name}: ${e.message}`); }
      }
    }

    const budy = m.content?.trim();
    if (!budy) return;

    // @Zeno da solo -> biglietto da visita
    if (budy === `<@${client.user.id}>` || budy === `<@!${client.user.id}>`) {
      if (!isAllowed(m, 'menu')) return;
      m.reply({ embeds: [mentionCard()], allowedMentions: { repliedUser: false } }).catch(() => {});
      return;
    }

    const customPrefix = getPrefix();
    let prefix = '';
    if (budy.startsWith(customPrefix)) prefix = customPrefix;
    else if (/^[.!?#~+=|_^&*$%\/]/.test(budy[0])) prefix = budy[0];
    if (!prefix) return;

    const cmdPart = budy.slice(prefix.length).trim().split(/\s+/);
    const command = (cmdPart[0] || '').toLowerCase();
    if (!command) return;
    const textArg = budy.slice(prefix.length + command.length).trim();

    if (command === 'reload' && isOwner(m.author.id)) {
      const t0 = Date.now();
      await reloadAll();
      await m.reply({ embeds: [box(COLORS.ok, '🟢 Plugin ricaricati', `${global.zenoPluginsList.length} plugin attivi in ${Date.now() - t0}ms, comandi slash aggiornati.`)] });
      return;
    }

    if (!isAllowed(m, command)) return;

    let handled = false;
    for (const name in plugins) {
      const plugin = plugins[name];
      if (!plugin.command || !plugin.command.test(command)) continue;
      handled = true;

      if (!isOwner(m.author.id)) {
        const left = cooldownLeft(m.author.id, command, plugin.cooldown ?? 2);
        if (left) { m.react('⏳').catch(() => {}); return; }
      }
      bump(command);
      try {
        await plugin(m, { conn: client, text: textArg, command });
      } catch (e) {
        const id = errorId();
        global.zenoStats.errors++;
        console.error(`Errore nel plugin "${name}" (comando "${command}") [${id}]:`, e);
        logToFile('error', `Plugin Execution Error [${id}] [${name} / ${command}]: ${e.message}`);
        m.reply({ embeds: [box(COLORS.err, '💥 Errore', `Il comando ha avuto un problema, riprova tra poco.\n-# Codice errore: \`${id}\``)] }).catch(() => {});
      }
      break; // un solo plugin per comando (evita risposte doppie se due plugin hanno lo stesso nome)
    }

    if (!handled && prefix === customPrefix && process.env.NO_SUGGEST !== '1') {
      const best = suggestCommand(command);
      if (best) m.reply({ content: `🤔 Comando non trovato. Intendevi \`${prefix}${best}\`?`, allowedMentions: { repliedUser: false } }).catch(() => {});
    }
  } catch (e) {
    global.zenoStats.errors++;
    console.error(e);
  }
});

// Slash command, bottoni, menu a tendina, modali e autocomplete
client.on('interactionCreate', async (i) => {
  try {
    if (i.isChatInputCommand()) {
      if (!isAllowed(i, i.commandName)) {
        return i.reply({ content: '⛔ Solo admin.', flags: MessageFlags.Ephemeral });
      }
      const plugin = Object.values(plugins).find((p) => p.datas?.some((d) => d.name === i.commandName));
      if (!plugin) return;
      if (!isOwner(i.user.id)) {
        const left = cooldownLeft(i.user.id, i.commandName, plugin.cooldown ?? 2);
        if (left) return i.reply({ content: `⏳ Aspetta ${left}s prima di riusare \`/${i.commandName}\`.`, flags: MessageFlags.Ephemeral });
      }
      bump(i.commandName);
      await plugin(i, { conn: client, text: '', command: i.commandName });
    } else if (i.isAutocomplete()) {
      const plugin = Object.values(plugins).find((p) => p.datas?.some((d) => d.name === i.commandName));
      await plugin?.autocomplete?.(i, client);
    } else if (i.isButton() || i.isStringSelectMenu() || i.isModalSubmit()) {
      const [prefix] = i.customId.split(':');
      await components.get(prefix)?.onComponent(i, client);
    }
  } catch (e) {
    if (i.isAutocomplete?.()) return;
    const id = errorId();
    global.zenoStats.errors++;
    console.error(`Interaction Error [${id}]:`, e);
    logToFile('error', `Interaction Error [${id}]: ${e.message}`);
    const msg = { content: `❌ Errore nel comando. (codice \`${id}\`)`, flags: MessageFlags.Ephemeral };
    if (i.deferred || i.replied) await i.followUp(msg).catch(() => {});
    else await i.reply(msg).catch(() => {});
  }
});

/* ───────────────────────── Avvio & spegnimento ───────────────────────── */

async function startZenoBot() {
  printBanner();
  if (!process.env.TOKEN) {
    log.err('TOKEN mancante nel file .env!');
    process.exit(1);
  }
  await loadPlugins();
  watchPlugins();
  try {
    await client.login(process.env.TOKEN);
  } catch (e) {
    log.err(`Login fallito: ${e.message}`);
    logToFile('error', `Login fallito: ${e.message}`);
    process.exit(1);
  }
}

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    console.log(chalk.yellow(`\n   [!] Arresto richiesto (${sig}), chiudo Zeno...`));
    logToFile('info', `Arresto richiesto (${sig}).`);
    client.destroy();
    process.exit(0); // l'evento 'exit' salva anche i dati dei plugin
  });
}

startZenoBot();

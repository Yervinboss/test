import yts from 'yt-search';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import {
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder,
  ButtonStyle, AttachmentBuilder, MessageFlags,
  ModalBuilder, TextInputBuilder, TextInputStyle,
} from 'discord.js';
import { renderSearch, renderPlayer } from '../lib/song_ui.js';

const PER_PAGE = 5;
const sessions = new Map();

// ───────────── TRACKER PROFILO ─────────────
function trackPlay(userId, title, artist = 'Sconosciuto') {
  try {
    const PROFILES_DB = path.resolve('profiles_db.json');
    let db = fs.existsSync(PROFILES_DB) ? JSON.parse(fs.readFileSync(PROFILES_DB, 'utf8')) : {};
    if (!db[userId]) db[userId] = { stars: 0, topSongs: [] };

    let cleanTitle = (title || 'Sconosciuto').trim();
    let cleanArtist = (artist || 'Sconosciuto').trim();

    if ((cleanArtist === 'Sconosciuto' || !cleanArtist) && cleanTitle.includes(' - ')) {
      const parts = cleanTitle.split(' - ');
      cleanArtist = parts[0].trim();
      cleanTitle = parts.slice(1).join(' - ').trim();
    }

    const existing = db[userId].topSongs.find(s => s.title === cleanTitle && s.artist === cleanArtist);
    if (existing) existing.count = (existing.count || 0) + 1;
    else db[userId].topSongs.push({ title: cleanTitle, artist: cleanArtist, count: 1 });

    if (typeof global.saveJsonAtomic === 'function') global.saveJsonAtomic(PROFILES_DB, db);
    else fs.writeFileSync(PROFILES_DB, JSON.stringify(db, null, 2), 'utf8');
  } catch (e) {
    console.error('Errore tracking play:', e.message);
  }
}
// ───────────── FINE TRACKER ─────────────

const run = promisify(execFile);
const PLAYLIST_DB = path.resolve('playlist_db.json');
const MAX_UPLOAD = 10 * 1024 * 1024;
const YT_ID = /^[\w-]{11}$/;

const readDb = (p) => {
  if (!fs.existsSync(p)) return {};
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return {}; }
};

const safeName = (t) => t.replace(/[^\w\s-]/g, '').trim().slice(0, 60) || 'zeno';

export const data = new SlashCommandBuilder()
  .setName('song')
  .setDescription('Cerca una canzone')
  .addStringOption((o) =>
    o.setName('query').setDescription('Titolo e artista').setRequired(true));

function rows(count, page, pages) {
  const nums = new ActionRowBuilder().addComponents(
    ...Array.from({ length: count }, (_, i) =>
      new ButtonBuilder().setCustomId(`song:pick:${i}`).setLabel(String(i + 1)).setStyle(ButtonStyle.Primary)));
  const nav = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('song:up:x').setLabel('⬆️').setStyle(ButtonStyle.Secondary).setDisabled(page === 0),
    new ButtonBuilder().setCustomId('song:down:x').setLabel('⬇️').setStyle(ButtonStyle.Secondary).setDisabled(page >= pages - 1),
    new ButtonBuilder().setCustomId('song:find:x').setLabel('🔍 Cerca').setStyle(ButtonStyle.Success),
  );
  return [nums, nav];
}

async function view(s) {
  const items = s.list.slice(s.page * PER_PAGE, (s.page + 1) * PER_PAGE);
  const pages = Math.ceil(s.list.length / PER_PAGE);
  const png = await renderSearch(s.query, items, s.page, pages);
  return {
    content: '',
    embeds: [],
    files: [new AttachmentBuilder(png, { name: 'zenotube.png' })],
    components: rows(items.length, s.page, pages),
  };
}

async function song(ctx, { text } = {}) {
  const isSlash = Boolean(ctx.isChatInputCommand?.());
  const query = (isSlash ? ctx.options.getString('query') : text || '').trim();

  if (!query) return ctx.reply('❌ Inserisci il titolo della canzone! (Esempio: `.song bistia 18K`)');

  if (isSlash) await ctx.deferReply();
  else ctx.channel.sendTyping().catch(() => {});
  const send = (payload) => (isSlash ? ctx.editReply(payload) : ctx.reply(payload));

  const { videos } = await yts(query);
  const list = (videos || []).slice(0, 15);
  if (!list.length) return send(`❌ Nessun risultato trovato per: "${query}"`);

  const s = { userId: isSlash ? ctx.user.id : ctx.author.id, query, list, page: 0 };
  const msg = await send(await view(s));
  sessions.set(msg.id, s);
  return msg;
}

song.command = /^(song|play)$/i;
song.help = ['song'];
song.tags = ['downloader'];
song.desc = 'Cerca una canzone e scaricala';

export default song;

async function download(id, kind) {
  const base = path.join(os.tmpdir(), `zeno_${id}_${Date.now()}`);
  const common = [
    '--no-playlist', '-q', '--no-warnings', '--no-progress',
    '--extractor-args', 'youtube:player-client=android,web',
    '-o', `${base}.%(ext)s`,
  ];
  const url = `https://www.youtube.com/watch?v=${id}`;
  const args = kind === 'audio'
    ? ['-x', '--audio-format', 'mp3', '--audio-quality', '96K', ...common, url]
    : ['-f', 'best[ext=mp4][height<=480]/best[ext=mp4]/best', ...common, url];

  await run('yt-dlp', args, { timeout: 5 * 60 * 1000, maxBuffer: 10 * 1024 * 1024 });

  const found = fs.readdirSync(os.tmpdir()).find((f) => f.startsWith(path.basename(base)));
  return found ? path.join(os.tmpdir(), found) : null;
}

export const prefix = 'song';

function playerRows(id) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`song:audio:${id}`).setLabel('🎵 Audio').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`song:video:${id}`).setLabel('🎬 Video').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`song:pl:${id}`).setLabel('➕ .PL').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('song:back:x').setLabel('⬅️ Indietro').setStyle(ButtonStyle.Secondary),
  )];
}

const expired = (i) => i.reply({ content: '❌ Ricerca scaduta, rifai .song', flags: MessageFlags.Ephemeral });

export async function onComponent(i) {
  const [, action, arg] = i.customId.split(':');
  const s = sessions.get(i.message.id);
  if (!s) return expired(i);

  if (s.userId !== i.user.id) {
    return i.reply({ content: '❌ Questo telefono è di un altro utente. Fai .song anche tu!', flags: MessageFlags.Ephemeral });
  }

  const pages = Math.ceil(s.list.length / PER_PAGE);

  if (action === 'up' || action === 'down') {
    s.page = Math.max(0, Math.min(pages - 1, s.page + (action === 'down' ? 1 : -1)));
    return i.update({ ...(await view(s)), attachments: [] });
  }

  if (action === 'back') {
    s.current = null;
    return i.update({ ...(await view(s)), attachments: [] });
  }

  if (action === 'pick') {
    const v = s.list[s.page * PER_PAGE + Number(arg)];
    if (!v) return expired(i);
    s.current = v;
    const png = await renderPlayer(v);
    return i.update({
      files: [new AttachmentBuilder(png, { name: 'zenotube.png' })],
      attachments: [],
      components: playerRows(v.videoId),
    });
  }

  if (action === 'find') {
    const modal = new ModalBuilder().setCustomId('zt_modal').setTitle('Cerca su ZenoTube')
      .addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('q').setLabel('Titolo e artista')
          .setStyle(TextInputStyle.Short).setRequired(true)));
    await i.showModal(modal);
    const m = await i.awaitModalSubmit({
      time: 120000,
      filter: (x) => x.customId === 'zt_modal' && x.user.id === i.user.id,
    }).catch(() => null);
    if (!m) return;
    await m.deferUpdate();
    const q = m.fields.getTextInputValue('q').trim();
    const { videos } = await yts(q);
    if (!videos?.length) return m.followUp({ content: `❌ Nessun risultato per "${q}"`, flags: MessageFlags.Ephemeral });
    s.query = q; s.list = videos.slice(0, 15); s.page = 0; s.current = null;
    return m.editReply({ ...(await view(s)), attachments: [] });
  }

  const id = arg;
  if (!YT_ID.test(id || '')) {
    return i.reply({ content: '❌ Pulsante non valido.', flags: MessageFlags.Ephemeral });
  }
  const title = s.current?.title || 'Brano';

  if (action === 'pl') {
    const url = `https://www.youtube.com/watch?v=${id}`;
    const db = readDb(PLAYLIST_DB);
    if (!db[i.user.id]) db[i.user.id] = [];
    if (db[i.user.id].some((t) => t.url === url)) {
      return i.reply({ content: '⚠️ Questo brano è già nella tua playlist (.PL)!', flags: MessageFlags.Ephemeral });
    }
    db[i.user.id].push({ url, title, duration: s.current?.timestamp || '' });
    global.saveJsonAtomic(PLAYLIST_DB, db);
    return i.reply({ content: `✅ Aggiunto alla tua playlist (.PL)!\n📌 **${title}**`, flags: MessageFlags.Ephemeral });
  }

  if (action === 'audio' || action === 'video') {
    await i.deferReply();
    let file = null;
    try {
      file = await download(id, action);
      if (!file) throw new Error('file non generato');
      if (fs.statSync(file).size > MAX_UPLOAD) {
        return i.editReply('❌ Il file supera il limite di upload di Discord (10 MB).');
      }
      if (action === 'audio') trackPlay(i.user.id, title);
      await i.editReply({
        content: `${action === 'audio' ? '🎵' : '🎬'} **${title}**`,
        files: [new AttachmentBuilder(file, { name: `${safeName(title)}${path.extname(file)}` })],
      });
    } catch (e) {
      console.error(`Errore download ${action}:`, e.stderr || e.message);
      await i.editReply('❌ Errore durante il download.').catch(() => {});
    } finally {
      if (file && fs.existsSync(file)) fs.unlinkSync(file);
    }
  }
}

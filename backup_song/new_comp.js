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

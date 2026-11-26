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


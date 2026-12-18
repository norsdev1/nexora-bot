require('dotenv').config();
const {
  Client, GatewayIntentBits, EmbedBuilder, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, Events, MessageFlags,
  ModalBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const { createPin, downloadUrl, getScanResult, getScanStats, getMe } = require('./nexora');
const { cancelTracking, trackedCount, trackPin, startPolling, buildResultMessage, buildResultEmbed, parseLogText } = require('./results');

const { setupVoice, joinVoice, voiceEnabled } = require('./voice');
const { commandEnabled } = require('./commands');
const { setupTickets } = require('./tickets');
const { setupReport, bump } = require('./report');

// Ses kanalı özelliği açıksa botun ses durumunu görebilmesi için ek izin
const intents = [GatewayIntentBits.Guilds];
if (voiceEnabled()) intents.push(GatewayIntentBits.GuildVoiceStates);
const client = new Client({ intents });

// .env'den yazı/renk okuma (boşsa varsayılan)
function env(key, def) {
  const v = process.env[key];
  return v != null && String(v).trim() !== '' ? String(v) : def;
}
function envColor(key, def) {
  const v = String(process.env[key] || '').trim().replace(/^#/, '');
  return /^[0-9a-f]{6}$/i.test(v) ? parseInt(v, 16) : def;
}
setupVoice(client);
setupTickets(client);
setupReport(client);

const allowedRoles = (process.env.ALLOWED_ROLE_IDS || '')
  .split(',').map((s) => s.trim()).filter(Boolean);

function hasPermission(interaction) {
  if (!allowedRoles.length) return true;
  const roles = interaction.member?.roles?.cache;
  return !!roles && allowedRoles.some((id) => roles.has(id));
}

client.once(Events.ClientReady, (c) => {
  console.log(`✅ ${c.user.tag} olarak giriş yapıldı.`);
  if (voiceEnabled()) joinVoice(client).catch((e) => console.error('Ses kanalına girilemedi:', e.message));
  startPolling(client);
});

client.on(Events.InteractionCreate, async (interaction) => {
  // ---------- "📋 Tespitleri Ekle" butonu -> yapıştırma penceresi ----------
  if (interaction.isButton() && interaction.customId.startsWith('addlog:')) {
    if (!hasPermission(interaction)) {
      return interaction.reply({ content: '❌ Bunu kullanma yetkin yok.', flags: MessageFlags.Ephemeral });
    }
    const pin = interaction.customId.split(':')[1];
    const modal = new ModalBuilder()
      .setCustomId(`addlogmodal:${pin}`)
      .setTitle(`Indication Log – ${pin}`)
      .addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('log')
            .setLabel('Paneldeki Indication Log yazısını yapıştır')
            .setStyle(TextInputStyle.Paragraph)
            .setPlaceholder('Cheating\nTraces Found ...\n!\nWarning\nExplorer Restarted After Boot')
            .setRequired(true)
            .setMaxLength(4000),
        ),
      );
    return interaction.showModal(modal);
  }

  // ---------- Yapıştırılan yazıyı işle, mesajı güncelle ----------
  if (interaction.isModalSubmit() && interaction.customId.startsWith('addlogmodal:')) {
    const pin = interaction.customId.split(':')[1];
    const detections = parseLogText(interaction.fields.getTextInputValue('log'));
    if (!detections.length) {
      return interaction.reply({
        content: '❌ Yazıda Cheating / Warning satırı bulamadım. Paneldeki Indication Log kutusunu başlıklarıyla birlikte kopyala.',
        flags: MessageFlags.Ephemeral,
      });
    }
    try {
      const result = await getScanResult(pin);
      const embed = buildResultEmbed({ ...result, detections }, client);
      if (interaction.isFromMessage()) {
        await interaction.update({ embeds: [embed], components: [] });
      } else {
        await interaction.reply({ embeds: [embed] });
      }
    } catch (err) {
      await interaction.reply({ content: `❌ Güncellenemedi: ${err.message}`, flags: MessageFlags.Ephemeral });
    }
    return;
  }

  if (!interaction.isChatInputCommand()) return;
  if (!['nexorapin', 'nexorasonuc', 'nexoraistatistik', 'durum', 'nexorahesap', 'yardim', 'nexoraiptal'].includes(interaction.commandName)) return;

  if (!commandEnabled(interaction.commandName)) {
    return interaction.reply({ content: '⛔ Bu komut şu an kapalı.', flags: MessageFlags.Ephemeral });
  }

  if (!hasPermission(interaction)) {
    return interaction.reply({ content: '❌ Bu komutu kullanma yetkin yok.', flags: MessageFlags.Ephemeral });
  }

  // ---------- /nexorapin ----------
  if (interaction.commandName === 'nexorapin') {
    await interaction.deferReply();
    try {
      const { pin, status, expiresAt } = await createPin({ requestedBy: interaction.user.id });
      const unix = Math.floor(expiresAt.getTime() / 1000);

      const embed = new EmbedBuilder()
        .setColor(envColor('PIN_COLOR', 0x2b9fb3))
        .setTitle(env('PIN_TITLE', 'Nexora PIN'))
        .setDescription(env('PIN_DESCRIPTION', 'Yeni PIN olusturuldu!'))
        .addFields(
          { name: 'PIN', value: `\`${pin}\``, inline: true },
          { name: 'Durum', value: status, inline: true },
          { name: 'Son Kullanma', value: `<t:${unix}:R>`, inline: true },
        )
        .setFooter({ text: env('EMBED_FOOTER', 'Nexora'), iconURL: client.user.displayAvatarURL() })
        .setTimestamp();

      // İndirme linkini mesajda yazı olarak da göster (kopyalayıp atmak için)
      if (String(process.env.SHOW_DOWNLOAD_LINK ?? 'true').toLowerCase() !== 'false') {
        embed.addFields({ name: env('PIN_LINK_LABEL', 'İndirme Linki'), value: downloadUrl(pin) });
      }

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setLabel(env('PIN_BUTTON_LABEL', 'Indir')).setStyle(ButtonStyle.Link).setURL(downloadUrl(pin)),
      );

      await interaction.editReply({
        content: process.env.CONNECT_TEXT || null,
        embeds: [embed],
        components: [row],
      });

      bump('pins');
      trackPin(pin, interaction.user.id, expiresAt); // başlayınca, bitince ve süresi dolunca kanala bildirilecek
    } catch (err) {
      console.error('PIN oluşturma hatası:', err);
      await interaction.editReply({ content: `❌ PIN oluşturulamadı: ${err.message}` });
    }
    return;
  }

  // ---------- /nexoraiptal ----------
  if (interaction.commandName === 'nexoraiptal') {
    const pin = interaction.options.getString('pin', true).trim().toUpperCase();
    const ok = await cancelTracking(client, pin);
    return interaction.reply({
      content: ok
        ? `🚫 \`${pin}\` takipten çıkarıldı. Bu PIN için artık bildirim gelmeyecek.\n-# Not: PIN Nexora tarafında süresi dolana kadar geçerli kalır.`
        : `❌ \`${pin}\` takip edilen PIN'ler arasında yok (süresi dolmuş, bitmiş ya da bot ile oluşturulmamış olabilir).`,
      flags: MessageFlags.Ephemeral,
    });
  }

  // ---------- /yardim ----------
  if (interaction.commandName === 'yardim') {
    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle('📖 Komutlar')
      .setDescription('Botun tüm komutları ve ne işe yaradıkları:')
      .addFields(
        [
          { name: '🔑 /nexorapin', value: 'Yeni bir scan PIN\'i oluşturur. İndirme linki ve **Indir** butonu mesajda gelir.' },
          { name: '🔍 /nexorasonuc `pin`', value: 'Verdiğin PIN\'in tarama sonucunu gösterir. Eski taramalar için de çalışır.' },
          { name: '📊 /nexoraistatistik', value: 'Toplam tarama sayısını ve kaçının cheating, warning ya da clean çıktığını gösterir.' },
          { name: '🚫 /nexoraiptal `pin`', value: 'Yanlış oluşturulan bir PIN\'i takipten çıkarır (Nexora\'da PIN geçerli kalır).' },
          { name: '👤 /nexorahesap', value: 'Nexora planını, aboneliğinin bitmesine kalan gün sayısını ve toplam tarama sayını gösterir.' },
          { name: '🩺 /durum', value: 'Botun ne kadar süredir açık olduğunu, ping\'ini, Nexora bağlantısını ve ses kanalı durumunu gösterir.' },
          { name: '📖 /yardim', value: 'Bu listeyi gösterir.' },
        ].filter((f) => commandEnabled(f.name.split('/')[1].split(' ')[0])),
      )
      .setFooter({ text: env('EMBED_FOOTER', 'Nexora'), iconURL: client.user.displayAvatarURL() });
    return interaction.reply({ embeds: [embed] });
  }

  // ---------- /nexorahesap ----------
  if (interaction.commandName === 'nexorahesap') {
    await interaction.deferReply();
    try {
      const me = await getMe();
      const sub = me.subscription || {};
      const active = sub.active !== false;
      const days = sub.daysRemaining;
      const end = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd) : null;

      let subLine = active ? '✅ Aktif' : '❌ Aktif değil';
      if (days != null) subLine += ` • **${days} gün** kaldı`;
      if (end && !isNaN(end)) subLine += `\nBitiş: <t:${Math.floor(end.getTime() / 1000)}:D> (<t:${Math.floor(end.getTime() / 1000)}:R>)`;

      // Renk: aktif değilse kırmızı, 3 gün veya azsa sarı, değilse yeşil
      const color = !active ? 0xed4245 : days != null && days <= 3 ? 0xfee75c : 0x57f287;

      const embed = new EmbedBuilder()
        .setColor(color)
        .setTitle('👤 Nexora Hesabı')
        .addFields(
          { name: 'Kullanıcı', value: me.username ? `\`${me.username}\`` : '?', inline: true },
          { name: 'Rol', value: me.role ? String(me.role) : '?', inline: true },
          { name: 'Plan', value: me.plan ? String(me.plan).toUpperCase() : '?', inline: true },
          { name: 'Abonelik', value: subLine },
          { name: 'Toplam Tarama', value: String(me.totalScans ?? '?'), inline: true },
        )
        .setFooter({ text: env('EMBED_FOOTER', 'Nexora'), iconURL: client.user.displayAvatarURL() })
        .setTimestamp();
      if (active && days != null && days <= 3) {
        embed.setDescription('⚠️ Aboneliğinin bitmesine az kaldı, yenilemeyi unutma!');
      }
      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      const msg = err.status === 401 ? 'API anahtarı geçersiz.' : err.message;
      await interaction.editReply({ content: `❌ Hesap bilgisi alınamadı: ${msg}` });
    }
    return;
  }

  // ---------- /durum ----------
  if (interaction.commandName === 'durum') {
    await interaction.deferReply();

    const sec = Math.floor(process.uptime());
    const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
    const uptime = `${d ? `${d} gün ` : ''}${h} saat ${m} dakika`;
    const ram = `${Math.round(process.memoryUsage().rss / 1024 / 1024)} MB`;
    const ping = client.ws.ping >= 0 ? `${Math.round(client.ws.ping)} ms` : 'ölçülüyor...';

    // Nexora API kontrolü (hesap bilgisiyle birlikte)
    let apiLine, planLine = null, ok = true;
    const t0 = Date.now();
    try {
      const me = await getMe();
      apiLine = `✅ Bağlı (${Date.now() - t0} ms)`;
      const plan = me.plan ? String(me.plan).toUpperCase() : '?';
      const sub = me.subscription || {};
      const days = sub.daysRemaining;
      planLine = `${plan}${sub.active === false ? ' (abonelik aktif değil)' : ''}${days != null ? ` • ${days} gün kaldı` : ''}`;
      if (sub.active === false) ok = false;
    } catch (err) {
      ok = false;
      apiLine = `❌ ${err.status === 401 ? 'API anahtarı geçersiz' : err.message}`;
    }

    // Ses kanalı durumu
    let voiceLine = 'Kapalı';
    if (voiceEnabled()) {
      const ch = await client.channels.fetch(process.env.VOICE_CHANNEL_ID).catch(() => null);
      const inVoice = ch && ch.guild?.members?.me?.voice?.channelId === ch.id;
      voiceLine = ch ? (inVoice ? `✅ ${ch.name}` : `⚠️ ${ch.name} kanalında değil`) : '❌ Kanal bulunamadı';
    }

    const fields = [
      { name: '⏱️ Çalışma Süresi', value: uptime, inline: true },
      { name: '📶 Discord Ping', value: ping, inline: true },
      { name: '💾 RAM', value: ram, inline: true },
      { name: '🌐 Nexora API', value: apiLine, inline: true },
      { name: '🔎 Takipteki PIN', value: String(trackedCount()), inline: true },
      { name: '🔊 Ses Kanalı', value: voiceLine, inline: true },
    ];
    if (planLine) fields.push({ name: '📦 Nexora Planı', value: planLine });

    const embed = new EmbedBuilder()
      .setColor(ok ? 0x57f287 : 0xed4245)
      .setTitle(ok ? '🟢 Bot Durumu: Her şey yolunda' : '🔴 Bot Durumu: Sorun var')
      .addFields(fields)
      .setFooter({ text: `Nexora • Node.js ${process.version}`, iconURL: client.user.displayAvatarURL() })
      .setTimestamp();
    await interaction.editReply({ embeds: [embed] });
    return;
  }

  // ---------- /nexoraistatistik ----------
  if (interaction.commandName === 'nexoraistatistik') {
    await interaction.deferReply();
    try {
      const st = await getScanStats();
      const n = (v) => Number(v) || 0;
      const total = n(st.total);
      const pct = (v) => (total ? `%${Math.round((n(v) / total) * 100)}` : '%0');
      const bar = (v) => {
        const len = total ? Math.round((n(v) / total) * 12) : 0;
        return '█'.repeat(len) + '░'.repeat(12 - len);
      };
      const row = (emoji, label, v) => `${emoji} **${label}**\n\`${bar(v)}\` ${n(v)} (${pct(v)})`;

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('📊 Nexora Tarama İstatistikleri')
        .setDescription(
          [
            `Toplam tarama: **${total}**`,
            '',
            row('🔴', 'Cheating', st.cheating),
            row('🟡', 'Warning', st.warning),
            row('🟢', 'Clean', st.clean),
            n(st.pending) ? `\n⏳ Devam eden: **${n(st.pending)}**` : '',
          ].join('\n'),
        )
        .setFooter({ text: 'Nexora Scanner', iconURL: client.user.displayAvatarURL() })
        .setTimestamp();
      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      await interaction.editReply({ content: `❌ İstatistikler alınamadı: ${err.message}` });
    }
    return;
  }

  // ---------- /nexorasonuc ----------
  if (interaction.commandName === 'nexorasonuc') {
    const pin = interaction.options.getString('pin', true).trim().toUpperCase();
    await interaction.deferReply();
    try {
      const result = await getScanResult(pin);
      if (String(result.status).toLowerCase() !== 'completed') {
        return interaction.editReply({ content: `⏳ \`${pin}\` için tarama henüz bitmedi (durum: ${result.status}).` });
      }
      await interaction.editReply(await buildResultMessage(result, client));
    } catch (err) {
      const msg = err.status === 404 ? 'Bu PIN için tarama bulunamadı.' : err.message;
      await interaction.editReply({ content: `❌ Sonuç alınamadı: ${msg}` });
    }
  }
});

// Bağlantı kopmalarında bot çökmesin
process.on('unhandledRejection', (err) => console.error('⚠️ Beklenmeyen hata:', err?.message || err));
client.on('error', (err) => console.error('⚠️ Discord bağlantı hatası:', err?.message || err));

// Discord'a bağlanamazsa 15 saniyede bir yeniden dener
async function login() {
  try {
    await client.login(process.env.DISCORD_TOKEN);
  } catch (err) {
    console.error(`❌ Discord'a bağlanılamadı (${err.code || err.message}). 15 saniye sonra tekrar denenecek...`);
    setTimeout(login, 15000);
  }
}
login();

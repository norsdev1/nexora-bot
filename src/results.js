// Scan sonuçlarını takip eden ve Discord'a gönderen modül
const fs = require('fs');
const path = require('path');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getScanStatus, getScanResult } = require('./nexora');

const env = process.env;
const STORE_FILE = path.join(__dirname, '..', 'pins.json');
const POLL_SECONDS = Math.max(5, Number(env.POLL_SECONDS || 10));
const TRACK_HOURS = Number(env.TRACK_HOURS || 3);

// ---------- Takip edilen PIN'ler (bot kapanıp açılınca kaybolmasın diye dosyada) ----------
let tracked = {};
try { tracked = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')); } catch { tracked = {}; }

function save() {
  try { fs.writeFileSync(STORE_FILE, JSON.stringify(tracked, null, 2)); } catch (e) { console.error('pins.json yazılamadı:', e.message); }
}

function trackPin(pin, requestedBy, expiresAt) {
  const exp = expiresAt instanceof Date ? expiresAt.getTime() : Number(expiresAt) || null;
  tracked[pin] = { requestedBy, addedAt: Date.now(), expiresAt: exp, started: false, messageId: null };
  save();
}

const NOTIFY_START = String(env.NOTIFY_SCAN_START ?? 'true').toLowerCase() !== 'false';
const NOTIFY_EXPIRED = String(env.NOTIFY_PIN_EXPIRED ?? 'true').toLowerCase() !== 'false';
const NOTIFY_RESULT = String(env.NOTIFY_SCAN_RESULT ?? 'true').toLowerCase() !== 'false';

// Son gelen ham API cevabını kaydeder (sorun olursa bakmak için)
function saveRaw(result) {
  try { fs.writeFileSync(path.join(__dirname, '..', 'son-sonuc.json'), JSON.stringify(result, null, 2)); } catch {}
}

// Panelden kopyalanan Indication Log yazısını tespitlere çevirir:
// "Cheating / Traces Found ... / ! / Warning / Explorer Restarted ..."
function parseLogText(text) {
  const SEV = /^(WARNING|WARN|CHEATING|CHEAT|SEVERE|DETECTED|CLEAN|INFO|SUSPICIOUS)$/i;
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    .filter((l) => !/^[!×✕xX✓✔?i]$/.test(l))           // ikon karakterleri
    .filter((l) => !/^indication log$/i.test(l))          // başlık
    .filter((l) => !/^\d+\s+indications?$/i.test(l));     // "3 indications"
  const out = [];
  let cur = null;
  for (const line of lines) {
    if (SEV.test(line)) {
      if (cur && cur.name) out.push(cur);
      const s = line.toLowerCase();
      cur = { severity: /cheat|severe|detected/.test(s) ? 'severe' : /clean|info/.test(s) ? 'clean' : 'warning', name: '', extra: [] };
    } else if (cur) {
      if (!cur.name) cur.name = line;
      else cur.extra.push(line);
    }
  }
  if (cur && cur.name) out.push(cur);
  return out.map((d) => ({ name: d.name, severity: d.severity, description: d.extra.join(' ') }));
}

// ---------- Embed ----------
const VERDICTS = {
  cheating: { color: 0xed4245, emoji: '🔴', text: 'CHEATING' },
  warn: { color: 0xfee75c, emoji: '🟡', text: 'WARNING' },
  warning: { color: 0xfee75c, emoji: '🟡', text: 'WARNING' },
  clean: { color: 0x57f287, emoji: '🟢', text: 'CLEAN' },
};

// ---------- API cevabını esnek okuma ----------
// Nexora'nın gerçek cevabı dokümandan farklı olabildiği için birden fazla alan adı denenir.
function findDetections(result) {
  const keys = ['detections', 'indications', 'indicationLog', 'indication_log', 'results', 'findings', 'flags', 'logs'];
  const containers = [result, result?.data, result?.scan, result?.result].filter(Boolean);
  for (const c of containers) {
    for (const k of keys) {
      if (Array.isArray(c[k]) && c[k].length) return c[k];
    }
  }
  // Son çare: içinde name/title alanı olan nesnelerden oluşan ilk diziyi bul
  for (const c of containers) {
    for (const v of Object.values(c)) {
      if (Array.isArray(v) && v.length && typeof v[0] === 'object' && v[0] && (v[0].name || v[0].title || v[0].message)) return v;
    }
  }
  return [];
}

function detName(d) {
  if (typeof d === 'string') return d;
  return d.name || d.title || d.message || d.detection || d.label || d.text || 'Bilinmeyen tespit';
}

function detExtra(d) {
  if (typeof d !== 'object' || !d) return '';
  const v = d.description ?? d.detail ?? d.details ?? d.extra ?? d.info ?? d.tag ?? d.badge ?? d.value ?? '';
  return typeof v === 'string' ? v : Array.isArray(v) ? v.join(', ') : '';
}

// cheating | warning | clean
function detLevel(d) {
  const raw = String(
    (typeof d === 'object' && d && (d.severity ?? d.level ?? d.type ?? d.status ?? d.verdict ?? d.risk)) || '',
  ).toLowerCase();
  if (['severe', 'cheating', 'cheat', 'detected', 'critical', 'high', 'danger', 'ban'].some((w) => raw.includes(w))) return 'cheating';
  if (raw.includes('clean') || raw.includes('safe') || ['ok', 'info', 'none', 'passed'].includes(raw)) return 'clean';
  // warning, warn, suspicious, medium, low ve bilinmeyen her şey uyarı sayılır (gözden kaçmasın)
  return 'warning';
}

function detectionLine(d) {
  const name = detName(d);
  let line = `• ${name}`;
  const desc = detExtra(d).trim();
  const mode = (env.SHOW_DESCRIPTION || 'all').toLowerCase();
  if (desc && desc !== name && (mode === 'all' || (mode === 'short' && desc.length <= 40))) {
    line += `\n\u2003\`${desc.replace(/`/g, "'")}\``;
  }
  return line;
}

// Discord alan sınırı 1024 karakter; uzun listeleri birden fazla alana böler
function addListFields(embed, title, lines) {
  if (!lines.length) return;
  let chunk = '';
  let first = true;
  for (const line of lines) {
    const l = line.length > 1000 ? line.slice(0, 997) + '...' : line;
    if ((chunk + '\n' + l).length > 1024) {
      embed.addFields({ name: first ? title : `${title} (devam)`, value: chunk });
      first = false;
      chunk = l;
    } else {
      chunk = chunk ? `${chunk}\n${l}` : l;
    }
  }
  if (chunk) embed.addFields({ name: first ? title : `${title} (devam)`, value: chunk });
}

function buildResultEmbed(result, client) {
  saveRaw(result);
  const detections = findDetections(result);

  const severe = detections.filter((d) => detLevel(d) === 'cheating');
  const warning = detections.filter((d) => detLevel(d) === 'warning');
  const clean = detections.filter((d) => detLevel(d) === 'clean');

  const verdictKey = String(result.verdict || '').toLowerCase();
  let v = VERDICTS[verdictKey];
  if (!v) {
    if (severe.length) v = VERDICTS.cheating;
    else if (warning.length || ['suspicious', 'suspect'].includes(verdictKey)) v = { ...VERDICTS.warn, text: String(result.verdict || 'WARNING').toUpperCase() };
    else v = { ...VERDICTS.clean, text: String(result.verdict || 'CLEAN').toUpperCase() };
  }

  const descLines = [`PIN: \`${result.pin}\``];
  if (result.suspectName) descLines.push(`Şüpheli: **${result.suspectName}**`);
  if (result.steam) descLines.push(`Steam: \`${String(result.steam).replace(/`/g, '')}\``);
  descLines.push(`Sonuç: **${v.emoji} ${v.text}**`);

  const embed = new EmbedBuilder()
    .setColor(v.color)
    .setTitle('Nexora Scan Sonucu')
    .setDescription(descLines.join('\n'))
    .addFields(
      { name: 'Cheating', value: String(severe.length), inline: true },
      { name: 'Warning', value: String(warning.length), inline: true },
      { name: 'Clean', value: String(clean.length), inline: true },
    );

  addListFields(embed, '🔴 CHEATING', severe.map(detectionLine));
  addListFields(embed, '🟡 WARNING', warning.map(detectionLine));
  const apiCount = Number(result.detectionCount || 0);
  if (!detections.length && apiCount > 0) {
    // Nexora tespit sayısını veriyor ama listeyi boş gönderiyor
    embed.data.fields = embed.data.fields.filter((f) => !['Cheating', 'Warning', 'Clean'].includes(f.name));
    embed.addFields({
      name: `⚠️ ${apiCount} tespit var`,
      value: 'Nexora API tespitlerin detayını göndermedi. Paneldeki Indication Log yazısını kopyalayıp **📋 Tespitleri Ekle** butonuyla ekleyebilirsin.',
    });
  } else if (!severe.length && !warning.length) {
    embed.addFields({ name: '🟢 Temiz', value: 'Herhangi bir tespit bulunamadı.' });
  }

  let footer = 'Nexora Scanner';
  if (result.scanDuration != null) {
    const s = Math.round(Number(result.scanDuration));
    if (Number.isFinite(s)) footer += ` • Süre: ${Math.floor(s / 60)}dk ${s % 60}sn`;
  }
  embed.setFooter({ text: footer, iconURL: client.user.displayAvatarURL() });
  const done = result.completedAt ? new Date(result.completedAt) : new Date();
  if (!isNaN(done)) embed.setTimestamp(done);

  // Embed toplam 6000 karakter / 25 alan sınırı
  if (embed.data.fields && embed.data.fields.length > 25) embed.data.fields = embed.data.fields.slice(0, 25);
  return embed;
}

// Gönderilecek mesaj
async function buildResultMessage(result, client) {
  const msg = { embeds: [buildResultEmbed(result, client)], components: [] };
  const buttons = [];
  if (result.scanUrl && /^https?:\/\//.test(result.scanUrl)) {
    buttons.push(new ButtonBuilder().setLabel('Taramayı Aç').setEmoji('🔗').setStyle(ButtonStyle.Link).setURL(result.scanUrl));
  }
  // API listeyi boş gönderdiyse panelden yapıştırmak için buton ekle
  if (!findDetections(result).length && Number(result.detectionCount || 0) > 0) {
    buttons.unshift(
      new ButtonBuilder()
        .setCustomId(`addlog:${result.pin}`)
        .setLabel('Tespitleri Ekle')
        .setEmoji('📋')
        .setStyle(ButtonStyle.Secondary),
    );
  }
  if (buttons.length) msg.components.push(new ActionRowBuilder().addComponents(...buttons));
  return msg;
}

// ---------- Otomatik takip ----------
async function getResultsChannel(client) {
  const channelId = env.RESULTS_CHANNEL_ID;
  if (!channelId) return null;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    console.error('Sonuç kanalı bulunamadı:', channelId);
    return null;
  }
  return channel;
}

function whoText(info) {
  return info?.requestedBy ? `PIN'i oluşturan: <@${info.requestedBy}>` : null;
}

// 1) Tarama başladı mesajı
async function postStarted(client, pin, info) {
  const channel = await getResultsChannel(client);
  if (!channel) return;
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('⏳ Tarama Başladı')
    .setDescription(`PIN: \`${pin}\`\nTarama sürüyor. Bitince bu mesaj sonuçla güncellenecek.`)
    .setFooter({ text: 'Nexora Scanner', iconURL: client.user.displayAvatarURL() })
    .setTimestamp();
  const msg = await channel.send({ content: whoText(info), embeds: [embed], allowedMentions: { parse: [] } });
  info.messageId = msg.id;
  save();
}

// Sonuç: başladı mesajı varsa onu günceller, yoksa yeni mesaj atar
async function postResult(client, pin) {
  const channel = await getResultsChannel(client);
  if (!channel) return console.warn('RESULTS_CHANNEL_ID ayarlanmamış, sonuç gönderilmedi.');
  const info = tracked[pin];

  // Sonuç mesajı kapalıysa: "Tarama Başladı" mesajı varsa sadece "tamamlandı" olarak işaretle
  if (!NOTIFY_RESULT) {
    if (info?.messageId) {
      const old = await channel.messages.fetch(info.messageId).catch(() => null);
      if (old) {
        const embed = new EmbedBuilder()
          .setColor(0x57f287)
          .setTitle('✅ Tarama Tamamlandı')
          .setDescription(`PIN: \`${pin}\``)
          .setFooter({ text: env.EMBED_FOOTER || 'Nexora', iconURL: client.user.displayAvatarURL() })
          .setTimestamp();
        await old.edit({ content: whoText(info), embeds: [embed], components: [], allowedMentions: { parse: [] } });
      }
    }
    return;
  }

  const result = await getScanResult(pin);
  const msg = await buildResultMessage(result, client);
  const payload = { content: whoText(info), ...msg, allowedMentions: { parse: [] } };

  if (info?.messageId) {
    const old = await channel.messages.fetch(info.messageId).catch(() => null);
    if (old) return old.edit(payload);
  }
  await channel.send(payload);
}

// 2) PIN kullanılmadan süresi doldu mesajı
async function postExpired(client, pin, info) {
  const channel = await getResultsChannel(client);
  if (!channel) return;
  const embed = new EmbedBuilder()
    .setColor(0x80848e)
    .setTitle('⌛ PIN Kullanılmadı')
    .setDescription(`PIN: \`${pin}\`\nBu PIN'in süresi tarama yapılmadan doldu.`)
    .setFooter({ text: 'Nexora Scanner', iconURL: client.user.displayAvatarURL() })
    .setTimestamp();
  const msg = await channel.send({ content: whoText(info), embeds: [embed], allowedMentions: { parse: [] } });
  info.messageId = msg.id;
  save();
}

// Taramanın başlayıp başlamadığını anlamaya çalışır
function looksStarted(status, info) {
  const s = String(status?.status || '').toLowerCase();
  if (s && !['pending', 'completed', 'expired'].includes(s)) return true; // running, scanning, in_progress...
  const created = Date.parse(status?.createdAt);
  // createdAt PIN'in oluşturulmasından belirgin şekilde sonra ise tarama başlamış demektir
  if (Number.isFinite(created) && created - info.addedAt > 15000) return true;
  return false;
}

function saveStatusRaw(pin, status) {
  try { fs.writeFileSync(path.join(__dirname, '..', 'son-durum.json'), JSON.stringify({ pin, alindi: new Date().toISOString(), status }, null, 2)); } catch {}
}

function pinExpiry(info) {
  if (info.expiresAt) return info.expiresAt;
  return info.addedAt + Number(env.DEFAULT_EXPIRE_MINUTES || 15) * 60 * 1000;
}

function forget(pin) {
  delete tracked[pin];
  save();
}

let running = false;
async function pollOnce(client) {
  if (running) return;
  running = true;
  try {
    for (const pin of Object.keys(tracked)) {
      const info = tracked[pin];

      // Başlamış ama saatlerdir bitmeyen taramaları bırak
      if (Date.now() - info.addedAt > TRACK_HOURS * 3600 * 1000) {
        console.log(`PIN ${pin} ${TRACK_HOURS} saat içinde tamamlanmadı, takipten çıkarıldı.`);
        forget(pin);
        continue;
      }

      let status = null;
      try {
        status = await getScanStatus(pin);
        saveStatusRaw(pin, status);
      } catch (err) {
        // 404: tarama henüz başlamamış olabilir
        if (err.status !== 404) console.error(`PIN ${pin} kontrol hatası:`, err.message);
      }

      try {
        const st = String(status?.status || '').toLowerCase();

        if (st === 'completed') {
          await postResult(client, pin);
          console.log(`✅ PIN ${pin} sonucu gönderildi (${status.verdict}).`);
          forget(pin);
        } else if (status && !info.started && looksStarted(status, info)) {
          info.started = true;
          save();
          console.log(`⏳ PIN ${pin} taraması başladı.`);
          if (NOTIFY_START) await postStarted(client, pin, info);
        } else if (!info.started && !info.expiredNotified && Date.now() > pinExpiry(info) + 60 * 1000) {
          console.log(`⌛ PIN ${pin} kullanılmadan süresi doldu.`);
          info.expiredNotified = true;
          save();
          try { require('./report').bump('expired'); } catch {}
          if (NOTIFY_EXPIRED) await postExpired(client, pin, info);
          // 404 ise tarama hiç yok: takibi bırak. Değilse ihtimale karşı izlemeye devam et;
          // sonuç gelirse "kullanılmadı" mesajı sonuçla değiştirilir.
          if (!status) forget(pin);
        }
      } catch (err) {
        console.error(`PIN ${pin} mesaj gönderme hatası:`, err.message);
      }

      await new Promise((r) => setTimeout(r, 1200)); // API limiti için PIN'ler arasında kısa bekleme
    }
  } finally {
    running = false;
  }
}

function startPolling(client) {
  if (!env.RESULTS_CHANNEL_ID) {
    console.warn('⚠️ RESULTS_CHANNEL_ID boş: scan sonuçları otomatik gönderilmeyecek.');
  }
  setInterval(() => pollOnce(client), POLL_SECONDS * 1000);
  console.log(`🔎 Scan takibi açık (${POLL_SECONDS} sn'de bir kontrol, ${Object.keys(tracked).length} PIN bekliyor).`);
}

function trackedCount() {
  return Object.keys(tracked).length;
}

// /nexoraiptal: PIN'i takipten çıkarır, varsa kanaldaki mesajını "iptal edildi" yapar
async function cancelTracking(client, pin) {
  const info = tracked[pin];
  if (!info) return false;
  forget(pin);
  if (info.messageId) {
    const channel = await getResultsChannel(client);
    const old = channel && (await channel.messages.fetch(info.messageId).catch(() => null));
    if (old) {
      const embed = new EmbedBuilder()
        .setColor(0x80848e)
        .setTitle('🚫 PIN İptal Edildi')
        .setDescription(`PIN: \`${pin}\`\nBu PIN artık takip edilmiyor.`)
        .setFooter({ text: env.EMBED_FOOTER || 'Nexora', iconURL: client.user.displayAvatarURL() })
        .setTimestamp();
      await old.edit({ embeds: [embed], components: [] }).catch(() => {});
    }
  }
  try { require('./report').bump('cancelled'); } catch {}
  return true;
}

module.exports = { cancelTracking, trackedCount, trackPin, startPolling, buildResultEmbed, buildResultMessage, parseLogText, _pollOnce: pollOnce };

// Günlük rapor: her gün belirlenen saatte o günün tarama özetini kanala atar.
// Nexora API sadece toplam sayıları verdiği için, günlük sayı = bugünkü toplam - dünkü toplam.
const fs = require('fs');
const path = require('path');

const env = process.env;
const STORE_FILE = path.join(__dirname, '..', 'rapor.json');

// rapor.json: { lastDate, snapshot: {total,clean,warning,cheating}, today: {date, pins, expired, cancelled} }
let store = {};
try { store = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')); } catch { store = {}; }
function save() {
  try { fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2)); } catch {}
}

function tz() {
  return env.REPORT_TIMEZONE || 'Europe/Istanbul';
}

// Türkiye saatine göre bugünün tarihi ve saati
function nowParts() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz(), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(new Date()).map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}` };
}

function reportEnabled() {
  return String(env.DAILY_REPORT ?? 'false').toLowerCase() === 'true';
}

// Bot içi sayaçlar (bugün oluşturulan PIN, kullanılmayan PIN, iptal edilen PIN)
function bump(key) {
  const { date } = nowParts();
  if (!store.today || store.today.date !== date) store.today = { date, pins: 0, expired: 0, cancelled: 0 };
  store.today[key] = (store.today[key] || 0) + 1;
  save();
}

async function sendReport(client) {
  const channelId = env.DAILY_REPORT_CHANNEL_ID || env.RESULTS_CHANNEL_ID;
  if (!channelId) return console.warn('Günlük rapor: kanal ayarlanmamış (DAILY_REPORT_CHANNEL_ID).');
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) return console.error('Günlük rapor kanalı bulunamadı:', channelId);

  const { EmbedBuilder } = require('discord.js');
  const { getScanStats } = require('./nexora');
  const { date } = nowParts();
  const n = (v) => Number(v) || 0;

  let stats = null;
  try { stats = await getScanStats(); } catch (e) { console.error('Günlük rapor: istatistik alınamadı:', e.message); }

  const prev = store.snapshot;
  const counters = store.today && store.today.date === date ? store.today : { pins: 0, expired: 0, cancelled: 0 };
  const lines = [];

  if (stats && prev) {
    const d = (k) => Math.max(0, n(stats[k]) - n(prev[k]));
    lines.push(`Bugün yapılan tarama: **${d('total')}**`, '');
    lines.push(`🔴 Cheating: **${d('cheating')}**`);
    lines.push(`🟡 Warning: **${d('warning')}**`);
    lines.push(`🟢 Clean: **${d('clean')}**`);
  } else if (stats) {
    lines.push('İlk rapor: günlük sayılar yarından itibaren hesaplanacak.', '');
  } else {
    lines.push('⚠️ Nexora istatistikleri alınamadı.');
  }

  lines.push('', `🔑 Bot ile oluşturulan PIN: **${n(counters.pins)}**`);
  if (n(counters.expired)) lines.push(`⌛ Kullanılmayan PIN: **${n(counters.expired)}**`);
  if (n(counters.cancelled)) lines.push(`🚫 İptal edilen PIN: **${n(counters.cancelled)}**`);
  if (stats) lines.push('', `📊 Toplam tarama: **${n(stats.total)}**`);

  const [y, m, dd] = date.split('-');
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`📅 Günlük Rapor • ${dd}.${m}.${y}`)
    .setDescription(lines.join('\n'))
    .setFooter({ text: env.EMBED_FOOTER || 'Nexora', iconURL: client.user.displayAvatarURL() })
    .setTimestamp();

  await channel.send({ embeds: [embed] });
  if (stats) store.snapshot = { total: n(stats.total), clean: n(stats.clean), warning: n(stats.warning), cheating: n(stats.cheating) };
  store.lastDate = date;
  save();
  console.log(`📅 Günlük rapor gönderildi (${date}).`);
}

function setupReport(client) {
  if (!reportEnabled()) return;
  const at = String(env.DAILY_REPORT_TIME || '23:59').trim();
  console.log(`📅 Günlük rapor açık (her gün ${at}, ${tz()}).`);

  // İlk açılışta karşılaştırma için bir başlangıç noktası kaydet
  if (!store.snapshot) {
    require('./nexora').getScanStats()
      .then((s) => {
        const n = (v) => Number(v) || 0;
        store.snapshot = { total: n(s.total), clean: n(s.clean), warning: n(s.warning), cheating: n(s.cheating) };
        save();
      })
      .catch(() => {});
  }

  setInterval(() => {
    const { date, time } = nowParts();
    if (time >= at && store.lastDate !== date) {
      store.lastDate = date; // aynı gün iki kez gönderme
      save();
      sendReport(client).catch((e) => console.error('Günlük rapor gönderilemedi:', e.message));
    }
  }, 30 * 1000);
}

module.exports = { setupReport, sendReport, bump, _nowParts: nowParts };

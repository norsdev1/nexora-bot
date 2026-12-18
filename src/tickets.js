// Yeni ticket kanalı açıldığında:
//  1) kanala GIF gönderir
//  2) sana DM atar (Discord bildirim sesi çalar)
// Ticket kanalı, belirlenen kategoride ya da belirlenen isimle başlayan kanal olarak tanınır.
const fs = require('fs');
const path = require('path');

const env = process.env;

function ticketsEnabled() {
  return !!(env.TICKET_CATEGORY_ID || env.TICKET_NAME_PREFIX);
}

function isTicketChannel(channel) {
  if (!channel || !channel.isTextBased || !channel.isTextBased() || !channel.guild) return false;
  const catIds = String(env.TICKET_CATEGORY_ID || '').split(',').map((s) => s.trim()).filter(Boolean);
  const prefixes = String(env.TICKET_NAME_PREFIX || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const inCategory = catIds.length ? catIds.includes(channel.parentId) : true;
  const nameOk = prefixes.length ? prefixes.some((p) => channel.name.toLowerCase().startsWith(p)) : true;
  return inCategory && nameOk;
}

// GIF: http ile başlıyorsa link olarak, değilse bot klasöründeki dosya olarak gönderilir
function gifPayload() {
  const gif = String(env.TICKET_GIF || 'assets/ticket.gif').trim();
  if (!gif || gif.toLowerCase() === 'false') return null;
  if (/^https?:\/\//i.test(gif)) return { content: gif };
  const file = path.isAbsolute(gif) ? gif : path.join(__dirname, '..', gif);
  if (!fs.existsSync(file)) {
    console.warn(`⚠️ Ticket GIF dosyası bulunamadı: ${file}`);
    return null;
  }
  const { AttachmentBuilder } = require('discord.js');
  return { files: [new AttachmentBuilder(file, { name: path.basename(file) })] };
}

async function onTicket(client, channel) {
  const delay = Math.max(0, Number(env.TICKET_DELAY_SECONDS ?? 3)) * 1000;
  await new Promise((r) => setTimeout(r, delay)); // ticket botunun karşılama mesajı önce gelsin

  // 1) GIF
  const payload = gifPayload();
  if (payload) {
    const me = channel.guild.members.me;
    const perms = channel.permissionsFor(me);
    const need = ['ViewChannel', 'SendMessages', ...(payload.files ? ['AttachFiles'] : [])];
    const missing = perms ? need.filter((p) => !perms.has(p)) : [];
    if (missing.length) {
      console.warn(`⚠️ #${channel.name} kanalına GIF atılamadı, eksik izin: ${missing.join(', ')}`);
    } else {
      await channel.send(payload).catch((e) => console.error(`#${channel.name} GIF gönderilemedi:`, e.message));
    }
  }

  // 2) Sana DM (bildirim sesi için)
  const ids = String(env.TICKET_NOTIFY_USER_ID || '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const id of ids) {
    try {
      const user = await client.users.fetch(id);
      await user.send(`🎫 Yeni ticket açıldı: <#${channel.id}> (**${channel.guild.name}**)`);
    } catch (e) {
      console.error(`Ticket DM'i gönderilemedi (${id}):`, e.message);
    }
  }
  console.log(`🎫 Yeni ticket: #${channel.name}`);
}

function setupTickets(client) {
  if (!ticketsEnabled()) return;
  const { Events } = require('discord.js');
  client.on(Events.ChannelCreate, (channel) => {
    if (!isTicketChannel(channel)) return;
    onTicket(client, channel).catch((e) => console.error('Ticket işlenemedi:', e.message));
  });
  console.log('🎫 Ticket takibi açık.');
}

module.exports = { setupTickets, isTicketChannel, ticketsEnabled };

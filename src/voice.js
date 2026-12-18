// Botu belirlenen ses kanalında, mikrofonu ve kulaklığı kapalı şekilde sürekli tutar.
// Sadece kanalda "görünmek" için; ses göndermez/almaz, bu yüzden ek paket gerekmez.
const env = process.env;

function voiceEnabled() {
  return !!env.VOICE_CHANNEL_ID;
}

async function joinVoice(client) {
  const channelId = env.VOICE_CHANNEL_ID;
  if (!channelId) return;

  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isVoiceBased()) {
    console.error(`❌ Ses kanalı bulunamadı ya da ses kanalı değil: ${channelId}`);
    return;
  }

  // Zaten o kanaldaysa bir şey yapma
  const me = channel.guild.members.me;
  if (me?.voice?.channelId === channelId) return;

  const perms = channel.permissionsFor(me);
  if (perms && (!perms.has('ViewChannel') || !perms.has('Connect'))) {
    console.error(`❌ Botun "${channel.name}" ses kanalına girme izni yok (Kanalı Görüntüle + Bağlan gerekli).`);
    return;
  }

  channel.guild.shard.send({
    op: 4, // Voice State Update
    d: {
      guild_id: channel.guild.id,
      channel_id: channelId,
      self_mute: String(env.VOICE_SELF_MUTE ?? 'true').toLowerCase() !== 'false',
      self_deaf: String(env.VOICE_SELF_DEAF ?? 'true').toLowerCase() !== 'false',
    },
  });
  console.log(`🔊 "${channel.name}" ses kanalına girildi.`);
}

function setupVoice(client) {
  if (!voiceEnabled()) return;
  const { Events } = require('discord.js');

  // Bot kanaldan atılır/çıkarılır ya da başka kanala taşınırsa birkaç saniye sonra geri dön
  client.on(Events.VoiceStateUpdate, (oldState, newState) => {
    if (newState.id !== client.user.id) return;
    if (newState.channelId !== env.VOICE_CHANNEL_ID) {
      setTimeout(() => joinVoice(client).catch(() => {}), 5000);
    }
  });

  // Bağlantı koptuktan sonra yeniden bağlanınca da kanala gir
  client.on(Events.ShardResume, () => setTimeout(() => joinVoice(client).catch(() => {}), 3000));

  // Her ihtimale karşı 5 dakikada bir kontrol et
  setInterval(() => joinVoice(client).catch(() => {}), 5 * 60 * 1000);
}

module.exports = { setupVoice, joinVoice, voiceEnabled };

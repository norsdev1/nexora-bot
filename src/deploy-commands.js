require('dotenv').config();
const { REST, Routes, SlashCommandBuilder } = require('discord.js');
const { commandEnabled } = require('./commands');

const allCommands = [
  new SlashCommandBuilder()
    .setName('nexorapin')
    .setDescription('Nexora scan icin yeni PIN olustur')
    .toJSON(),
  new SlashCommandBuilder()
    .setName('nexorasonuc')
    .setDescription('Bir PIN in scan sonucunu goster')
    .addStringOption((o) =>
      o.setName('pin').setDescription('6 haneli scan PIN').setRequired(true).setMinLength(4).setMaxLength(12),
    )
    .toJSON(),
  new SlashCommandBuilder()
    .setName('nexoraistatistik')
    .setDescription('Nexora tarama istatistiklerini goster')
    .toJSON(),
  new SlashCommandBuilder()
    .setName('durum')
    .setDescription('Botun ve Nexora baglantisinin durumunu goster')
    .toJSON(),
  new SlashCommandBuilder()
    .setName('nexorahesap')
    .setDescription('Nexora hesap, plan ve abonelik bilgilerini goster')
    .toJSON(),
  new SlashCommandBuilder()
    .setName('yardim')
    .setDescription('Botun komutlarini ve ne ise yaradiklarini goster')
    .toJSON(),
  new SlashCommandBuilder()
    .setName('nexoraiptal')
    .setDescription('Bir PIN i takipten cikar')
    .addStringOption((o) =>
      o.setName('pin').setDescription('Iptal edilecek PIN').setRequired(true).setMinLength(4).setMaxLength(12),
    )
    .toJSON(),
];

// .env'de CMD_XXX=false yazan komutlar Discord'a yüklenmez
const commands = allCommands.filter((c) => commandEnabled(c.name));
const disabled = allCommands.filter((c) => !commandEnabled(c.name)).map((c) => '/' + c.name);

(async () => {
  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  try {
    const route = process.env.GUILD_ID
      ? Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID)
      : Routes.applicationCommands(process.env.CLIENT_ID);
    await rest.put(route, { body: commands });
    console.log(`✅ ${commands.length} komut yüklendi: ${commands.map((c) => '/' + c.name).join(', ')}`);
    if (disabled.length) console.log(`⛔ Kapalı komutlar: ${disabled.join(', ')}`);
  } catch (err) {
    console.error('❌ Komut yüklenemedi:', err);
  }
})();

# Nexora Bot

Nexora Scanner için Discord botu. Discord'dan scan PIN'i oluşturur, taramaları takip eder,
sonuçları ve Nexora hesap bilgilerini Discord'da gösterir.

## Özellikler

- **PIN oluşturma:** Nexora API'sinden yeni scan PIN'i alır; PIN, son kullanma süresi,
  indirme linki ve **Indir** butonuyla birlikte mesaj atar.
- **Tarama takibi:** Bot üzerinden oluşturulan PIN'leri izler ve sonuç kanalına bildirim gönderir:
  - ⏳ **Tarama Başladı**: kişi taramayı başlattığında
  - 🔴🟡🟢 **Sonuç**: tarama bitince (aynı mesaj sonuçla güncellenir)
  - ⌛ **PIN Kullanılmadı**: PIN'in süresi tarama yapılmadan dolarsa
- **Tespitleri ekleme:** Nexora API tespit listesini boş gönderirse, sonuç mesajındaki
  **📋 Tespitleri Ekle** butonuyla paneldeki Indication Log yapıştırılabilir.
- **Ses kanalı:** Bot seçilen ses kanalında sürekli durur; düşerse kendisi geri girer.
- **Komut aç/kapat:** Her komut `.env` dosyasından ayrı ayrı kapatılabilir.
- **Günlük rapor:** Her gün belirlenen saatte o günün tarama özetini kanala atar.
- **Ticket bildirimi:** Yeni ticket kanalına GIF atar ve sana DM gönderir.
- **GitHub bildirimi:** Depoya yapılan her yükleme Discord'a bildirilir
  (`.github/workflows/discord-bildirim.yml`).

## Komutlar

| Komut | Ne yapar |
|---|---|
| `/nexorapin` | Yeni scan PIN'i oluşturur |
| `/nexorasonuc pin` | Bir PIN'in tarama sonucunu gösterir |
| `/nexoraistatistik` | Toplam tarama sayısı ve cheating / warning / clean dağılımı |
| `/nexorahesap` | Nexora planı, aboneliğin kalan günü, toplam tarama |
| `/durum` | Çalışma süresi, ping, RAM, Nexora API ve ses kanalı durumu |
| `/nexoraiptal pin` | Bir PIN'i takipten çıkarır |
| `/yardim` | Komut listesi |

## Gereksinimler

- Node.js 18 veya üstü
- Nexora **Enterprise** planı (PIN oluşturma için) ve API anahtarı
- Discord bot uygulaması (Developer Portal)

## Kurulum

1. Paketleri kur:
   ```
   npm install
   ```
2. `.env.example` dosyasını kopyalayıp adını `.env` yap ve içini doldur (aşağıdaki tabloya bak).
3. Komutları Discord'a yükle:
   ```
   npm run deploy
   ```
4. Botu başlat:
   ```
   npm start
   ```

### Botu sunucuya ekleme
Developer Portal → OAuth2 → URL Generator → `bot` ve `applications.commands` seç.
İzinlerden **Send Messages**, **Embed Links**, **Read Message History**, **Connect** (ses kanalı için)
seç ve çıkan linkle botu sunucuya ekle.

## 7/24 çalıştırma (PM2)

```
npm install -g pm2
pm2 start src/index.js --name nexora
pm2 save
```

| Komut | Ne yapar |
|---|---|
| `pm2 list` | Bot çalışıyor mu? |
| `pm2 logs nexora` | Kayıtlar ve hatalar (çıkmak için Ctrl+C) |
| `pm2 restart nexora` | Kod ya da `.env` değişince yeniden başlatır |
| `pm2 stop nexora` | Botu durdurur |

Yeni bir komut eklendiyse ya da bir komut açılıp kapatıldıysa önce `npm run deploy`,
sonra `pm2 restart nexora`.

## Güncelleme

1. Botun çalıştığı yerde `src` klasörünü yenisiyle değiştir.
   `.env`, `node_modules`, `pins.json` ve `rapor.json` dosyalarına dokunma.
2. Yeni ayarlar varsa `.env.example`'a bakıp `.env` dosyana ekle.
3. Sonra:
   ```
   npm run deploy
   pm2 restart nexora
   ```
4. `pm2 logs nexora` ile botun açıldığını kontrol et.

## `.env` ayarları

### Discord
| Ayar | Açıklama |
|---|---|
| `DISCORD_TOKEN` | Bot token'ı (**gizli**) |
| `CLIENT_ID` | Uygulamanın Application ID'si |
| `GUILD_ID` | Sunucu ID'si (boşsa komutlar tüm sunuculara yüklenir) |
| `ALLOWED_ROLE_IDS` | Komutları kullanabilecek rol ID'leri, virgülle (boşsa herkes) |

### Nexora
| Ayar | Açıklama |
|---|---|
| `NEXORA_API_KEY` | Nexora API anahtarı (**gizli**) |
| `NEXORA_BASE_URL` | API adresi (varsayılan `https://nexorascanner.ac/api/v1`) |
| `NEXORA_API_URL` | PIN oluşturma adresi |
| `NEXORA_DOWNLOAD_URL` | İndirme linki, `{pin}` yerine PIN yazılır |
| `DEFAULT_EXPIRE_MINUTES` | API süre göndermezse kullanılacak PIN süresi |

### PIN mesajı
| Ayar | Açıklama |
|---|---|
| `CONNECT_TEXT` | PIN mesajının üstündeki yazı (boş bırakılabilir) |
| `SHOW_DOWNLOAD_LINK` | İndirme linkini mesajda yazı olarak göster (`true` / `false`) |
| `PIN_TITLE` | PIN mesajının başlığı |
| `PIN_DESCRIPTION` | Başlığın altındaki yazı |
| `PIN_COLOR` | Sol kenar rengi, örn. `#2b9fb3` |
| `PIN_LINK_LABEL` | İndirme linki satırının başlığı |
| `PIN_BUTTON_LABEL` | Butonun yazısı |
| `EMBED_FOOTER` | Bot mesajlarının alt yazısı |

### Tarama takibi
| Ayar | Açıklama |
|---|---|
| `RESULTS_CHANNEL_ID` | Bildirimlerin gideceği kanal (boşsa bot kanala mesaj atmaz) |
| `NOTIFY_SCAN_START` | "Tarama Başladı" bildirimi (`true` / `false`) |
| `NOTIFY_PIN_EXPIRED` | "PIN Kullanılmadı" bildirimi (`true` / `false`) |
| `NOTIFY_SCAN_RESULT` | Sonuç mesajı (`false` ise "Tarama Başladı" mesajı sadece "Tamamlandı" olur) |
| `POLL_SECONDS` | Nexora'ya kaç saniyede bir sorulacağı (en az 5) |
| `TRACK_HOURS` | Yarıda kalan taramalar için güvenlik sınırı: PIN bu kadar saat sonra hâlâ bitmediyse takipten çıkarılır (varsayılan 3) |
| `SHOW_DESCRIPTION` | Tespitlerin ek açıklamaları: `all`, `short`, `none` |

### Ses kanalı
| Ayar | Açıklama |
|---|---|
| `VOICE_CHANNEL_ID` | Botun duracağı ses kanalı (boşsa girmez) |
| `VOICE_SELF_MUTE` | Mikrofon kapalı görünsün (`true` / `false`) |
| `VOICE_SELF_DEAF` | Kulaklık kapalı görünsün (`true` / `false`) |

### Günlük rapor
| Ayar | Açıklama |
|---|---|
| `DAILY_REPORT` | Günlük raporu aç (`true` / `false`) |
| `DAILY_REPORT_TIME` | Gönderilme saati, örn. `23:59` |
| `DAILY_REPORT_CHANNEL_ID` | Raporun gideceği kanal (boşsa `RESULTS_CHANNEL_ID`) |
| `REPORT_TIMEZONE` | Saat dilimi (varsayılan `Europe/Istanbul`) |

### Ticket bildirimi
| Ayar | Açıklama |
|---|---|
| `TICKET_CATEGORY_ID` | Ticket kategorisi ID'si |
| `TICKET_NAME_PREFIX` | Ticket kanal adının başı, örn. `ac-` |
| `TICKET_GIF` | Atılacak GIF (`assets/ticket.gif` ya da link) |
| `TICKET_NOTIFY_USER_ID` | DM atılacak kişi |

### Komutları aç / kapat
`CMD_NEXORAPIN`, `CMD_NEXORASONUC`, `CMD_NEXORAISTATISTIK`, `CMD_NEXORAHESAP`, `CMD_DURUM`,
`CMD_YARDIM`, `CMD_NEXORAIPTAL`: `false` yapılan komut Discord'dan kaldırılır. Değişiklikten sonra
`npm run deploy` ve `pm2 restart nexora`.

## Dosya yapısı

```
nexora-bot/
├── .github/workflows/
│   └── discord-bildirim.yml   GitHub yüklemelerini Discord'a bildirir
├── src/
│   ├── index.js               Ana dosya: giriş, komutlar, PIN mesajı
│   ├── nexora.js              Nexora API istekleri
│   ├── results.js             Tarama takibi ve sonuç mesajları
│   ├── voice.js               Ses kanalında durma
│   ├── commands.js            Komut aç/kapat ayarı
│   ├── report.js              Günlük rapor
│   ├── tickets.js             Ticket bildirimi
│   └── deploy-commands.js     Komutları Discord'a yükler (npm run deploy)
├── .env                       Ayarlar ve şifreler (GitHub'a yüklenmez)
├── .env.example               Örnek ayar dosyası
└── package.json
```

Bot çalışırken `pins.json` (takip edilen PIN'ler), `rapor.json` (günlük rapor sayaçları), `son-durum.json` ve `son-sonuc.json`
(son Nexora cevapları, sorun giderme için) dosyalarını kendisi oluşturur.

## Güvenlik

- `.env` dosyasını **asla** GitHub'a yükleme ve kimseyle paylaşma.
- Token ya da API anahtarı sızarsa: Developer Portal → Bot → **Reset Token**, Nexora panelinden
  yeni API anahtarı oluştur, `.env`'i güncelle ve `pm2 restart nexora`.

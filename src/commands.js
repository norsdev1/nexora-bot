// Komutları .env üzerinden açıp kapatmak için.
// Örnek: CMD_DURUM=false  ->  /durum komutu kapanır.
// Satır yoksa ya da "true" ise komut açıktır.
function commandEnabled(name) {
  const key = `CMD_${String(name).toUpperCase()}`;
  return String(process.env[key] ?? 'true').trim().toLowerCase() !== 'false';
}

module.exports = { commandEnabled };

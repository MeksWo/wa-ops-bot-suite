/**
 * ==========================================================
 * WHATSAPP OPS BOT - STANDALONE MODULE 1: ORDER LOOKUP
 * Read-Only Queue & Fulfillment Tracking Lookup (Prefix /)
 * Gateway: FONNTE (https://fonnte.com)
 * ==========================================================
 */

let _cfg = null;
function cfg() {
  if (_cfg) return _cfg;
  let p = {};
  try { p = PropertiesService.getScriptProperties().getProperties() || {}; } catch (err) { console.error("Gagal baca properti: " + err); }
  _cfg = {
    token        : (p.FONNTE_TOKEN    || "").toString().trim(),
    sheetIdOrder : (p.ORDER_SHEET_ID  || "").toString().trim(),
    tabOrderData : (p.ORDER_DATA_TABS || "Orders").toString().trim()
  };
  return _cfg;
}

const GRUP_DIIZINKAN = [];
const URL_KIRIM      = "https://api.fonnte.com/send";
const ZONA_WAKTU     = "Asia/Jakarta";
const MODE_DEBUG     = true;
const JEDA_MIN_DETIK = 3;

const MAKS_HASIL          = 5;
const AKTIFKAN_TYPO       = true;
const URUTAN_HASIL        = "tanggal";
const TAMPILKAN_KATAKUNCI = true;
const TAMPILKAN_TOTAL     = true;
const CACHE_DATA_TTL      = 180;
const BATAS_CHUNK         = 95000;
const MAKS_CHUNK          = 20;

function normalisasiHeader(h) {
  return (h === null || h === undefined ? "" : h.toString())
    .toLowerCase().replace(/[^a-z0-9]/g, "");
}

function normalisasiId(id) {
  return (id === null || id === undefined ? "" : id.toString())
    .toLowerCase().replace(/[^a-z0-9]/g, "");
}

function formatPersentaseUtilisasi(raw) {
  if (raw === null || raw === undefined) return "-";
  let s = raw.toString().trim();
  if (s === "" || s === "-") return "-";
  if (s.indexOf("%") !== -1) return s.toUpperCase();

  let n = parseFloat(s.replace(",", "."));
  if (!isNaN(n)) {
    let v = (n > 0 && n <= 1) ? Math.round(n * 1000) / 10 : Math.round(n * 10) / 10;
    return (v % 1 === 0 ? v.toFixed(0) : v.toString()) + "%";
  }
  return s.toUpperCase();
}

function cariKolom(hNorm, aliases, fallbackIndex, excludeContains) {
  excludeContains = excludeContains || [];
  const dikecualikan = (h) => excludeContains.some(x => h.indexOf(x) !== -1);

  for (let a = 0; a < aliases.length; a++) {
    for (let i = 0; i < hNorm.length; i++) {
      if (hNorm[i] === aliases[a] && !dikecualikan(hNorm[i])) return i;
    }
  }
  for (let a = 0; a < aliases.length; a++) {
    for (let i = 0; i < hNorm.length; i++) {
      if (hNorm[i].indexOf(aliases[a]) !== -1 && !dikecualikan(hNorm[i])) return i;
    }
  }
  return (fallbackIndex !== undefined && fallbackIndex < hNorm.length) ? fallbackIndex : -1;
}

function petakanKolom(hNorm) {
  return {
    nama         : cariKolom(hNorm, ["nama", "namaklien", "namapemohon"], 7, ["petugas", "kantor"]),
    namaPemohon  : cariKolom(hNorm, ["namapemohon", "pemohon"], undefined, ["petugas", "kantor"]),
    idOrder      : cariKolom(hNorm, ["idorder", "kodeklien", "kodeorder"], 6),
    noTiket      : cariKolom(hNorm, ["notiket", "tiket", "noregistrasi"], 4),
    nohp         : cariKolom(hNorm, ["notelhp", "nohp", "notelp", "nomorhp", "nomortelepon", "notelepon", "nohandphone", "handphone", "telepon", "telp"], 14, ["petugas", "kantor", "vendor", "pelaksana"]),
    jenisLayanan : cariKolom(hNorm, ["jenislayanan", "layanan", "jenistransaksi"], 15),
    paketLama    : cariKolom(hNorm, ["paketlama", "tierlama"], 17),
    paketBaru    : cariKolom(hNorm, ["paketbaru", "paket", "tierbaru"], 19, ["paketlama", "tierlama"]),
    kategori     : cariKolom(hNorm, ["kategori", "kategoribaru", "paketkategori"], 18, ["kategorilama"]),
    tglBayar     : cariKolom(hNorm, ["tglbayar", "tanggalbayar", "tglorder", "tanggalpembayaran"], 26),
    zonaArea     : cariKolom(hNorm, ["namazona", "zona", "area"], -1),
    utilisasiZona: cariKolom(hNorm, ["utilisasi", "kapasitaszona", "persenbeban", "persentaseutilisasi"], -1)
  };
}

function jarakLevenshtein(a, b, maks) {
  a = a || ""; b = b || "";
  if (a === b) return 0;
  if (a.length < b.length) { const t = a; a = b; b = t; }

  const m = a.length, n = b.length;
  if (n === 0) return (maks !== undefined && m > maks) ? maks + 1 : m;
  const adaBatas = maks !== undefined;
  if (adaBatas && (m - n) > maks) return maks + 1;

  const d = new Array(n + 1);
  for (let j = 0; j <= n; j++) d[j] = j;

  for (let i = 1; i <= m; i++) {
    let prev = d[0]; d[0] = i; let barisMin = i;
    const ai = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const simpan = d[j];
      const biaya  = ai === b.charCodeAt(j - 1) ? 0 : 1;
      let val = prev + biaya;
      const hapus = simpan + 1; if (hapus < val) val = hapus;
      const sisip = d[j - 1] + 1; if (sisip < val) val = sisip;
      d[j] = val;
      prev = simpan;
      if (val < barisMin) barisMin = val;
    }
    if (adaBatas && barisMin > maks) return maks + 1;
  }
  return d[n];
}

function hitungHariKerja(mulai, akhir) {
  if (!(mulai instanceof Date) || isNaN(mulai)) return 0;
  if (!(akhir instanceof Date) || isNaN(akhir)) return 0;
  let dari = new Date(mulai.getFullYear(), mulai.getMonth(), mulai.getDate());
  let ke   = new Date(akhir.getFullYear(), akhir.getMonth(), akhir.getDate());
  let balik = 1;
  if (dari > ke) { const t = dari; dari = ke; ke = t; balik = -1; }
  let hari = 0; const cur = new Date(dari);
  while (cur < ke) {
    cur.setDate(cur.getDate() + 1);
    const h = cur.getDay();
    if (h !== 0 && h !== 6) hari++;
  }
  return hari * balik;
}

function simpanKeCache(kunci, data, ttl) {
  try {
    const cache = CacheService.getScriptCache();
    const json  = JSON.stringify(data);
    const n     = Math.ceil(json.length / BATAS_CHUNK);
    if (n > MAKS_CHUNK) return;
    const pasangan = {};
    pasangan[kunci + ":m"] = String(n);
    for (let i = 0; i < n; i++) pasangan[kunci + ":" + i] = json.substring(i * BATAS_CHUNK, (i + 1) * BATAS_CHUNK);
    cache.putAll(pasangan, ttl);
  } catch (err) { if (MODE_DEBUG) console.error("Cache write gagal: " + err); }
}

function bacaDariCache(kunci) {
  try {
    const cache = CacheService.getScriptCache();
    const mStr  = cache.get(kunci + ":m");
    if (!mStr) return null;
    const n = parseInt(mStr, 10);
    if (isNaN(n) || n < 1) return null;
    const keys = new Array(n);
    for (let i = 0; i < n; i++) keys[i] = kunci + ":" + i;
    const vals = cache.getAll(keys);
    let json = "";
    for (let i = 0; i < n; i++) {
      const bagian = vals[keys[i]];
      if (!bagian) return null;
      json += bagian;
    }
    return JSON.parse(json);
  } catch (err) { if (MODE_DEBUG) console.error("Cache read gagal: " + err); return null; }
}

// ============================================================
//  FITUR: PENCARIAN ORDER & ANTREAN LAYANAN (100% READ-ONLY)
// ============================================================

function ambilSheetsData(ss) {
  const diminta = cfg().tabOrderData.split(",").map(n => n.trim()).filter(n => n !== "");
  if (diminta.length === 0) return [];
  const semua = ss.getSheets();
  const hasil = [];
  diminta.forEach(nama => {
    const target = nama.toLowerCase();
    let sheet = semua.find(sh => sh.getName() === nama) || semua.find(sh => sh.getName().trim().toLowerCase() === target);
    if (sheet && hasil.indexOf(sheet) === -1) hasil.push(sheet);
  });
  return hasil;
}

function muatTabel(ss) {
  const kunciCache = "tbl_" + cfg().sheetIdOrder;
  const cached = bacaDariCache(kunciCache);
  if (cached) return cached;
  const sheets = ambilSheetsData(ss);
  if (sheets.length === 0) return null;
  const tabel = [];

  sheets.forEach(sheet => {
    const data = sheet.getDataRange().getValues();
    if (data.length < 2) return;
    const hNorm = data[0].map(normalisasiHeader);
    const col   = petakanKolom(hNorm);
    const rows  = [];

    for (let r = 1; r < data.length; r++) {
      const row = data[r];
      const cells = new Array(row.length);
      const searchParts = new Array(row.length);
      for (let j = 0; j < row.length; j++) {
        const cell = row[j];
        if (cell === null || cell === undefined) { cells[j] = ""; searchParts[j] = ""; }
        else if (cell instanceof Date && !isNaN(cell)) {
          const formatted = Utilities.formatDate(cell, ZONA_WAKTU, "dd-MM-yyyy dd MMM yyyy");
          cells[j] = cell.toString(); searchParts[j] = formatted.toLowerCase();
        } else {
          cells[j] = cell.toString(); searchParts[j] = cell.toString().toLowerCase();
        }
      }
      const rawTgl = (col.tglBayar >= 0 && col.tglBayar < row.length) ? row[col.tglBayar] : null;
      const tglTs  = (rawTgl instanceof Date && !isNaN(rawTgl)) ? rawTgl.getTime() : null;
      rows.push({ c: cells, s: searchParts.join(" "), t: tglTs });
    }
    tabel.push({ nama: sheet.getName(), col: col, rows: rows });
  });

  simpanKeCache(kunciCache, tabel, CACHE_DATA_TTL);
  return tabel;
}

function buatMapProgres(ss) {
  const sheetProgress = ss.getSheets().find(sh => sh.getName().toLowerCase().indexOf("progres") !== -1);
  if (!sheetProgress) return null;
  const data = sheetProgress.getDataRange().getValues();
  if (data.length < 2 || data[0].length < 1) return null;

  const hNorm = data[0].map(normalisasiHeader);
  const cId        = cariKolom(hNorm, ["idorder", "kodeklien", "kodeorder"], 0);
  const cProg      = cariKolom(hNorm, ["progres", "progress", "status"], 5);
  const cPekerjaan = cariKolom(hNorm, ["pekerjaan", "jenispekerjaan"], -1);
  const cZona      = cariKolom(hNorm, ["namazona", "zona", "area"], -1);
  const cUtil      = cariKolom(hNorm, ["utilisasi", "kapasitaszona", "persenbeban", "persentaseutilisasi"], -1);

  const map = {};
  for (let r = 1; r < data.length; r++) {
    const kunci = normalisasiId(data[r][cId]);
    if (!kunci) continue;
    const valProg = (cProg >= 0 && data[r][cProg]) ? data[r][cProg].toString().trim().toUpperCase() : "BELUM ADA UPDATE";
    const valPek  = (cPekerjaan >= 0 && data[r][cPekerjaan]) ? data[r][cPekerjaan].toString().trim().toUpperCase() : "-";
    const valZona = (cZona >= 0 && data[r][cZona]) ? data[r][cZona].toString().trim().toUpperCase() : "-";
    const valUtil = (cUtil >= 0 && data[r][cUtil] !== undefined && data[r][cUtil] !== null) ? formatPersentaseUtilisasi(data[r][cUtil]) : "-";

    if (valProg !== "" || valPek !== "-" || valZona !== "-" || valUtil !== "-") {
      map[kunci] = { progres: valProg, pekerjaan: valPek, zona: valZona, utilisasi: valUtil };
    }
  }
  return map;
}

function formatHasilOrder(cells, tglTs, col, mapProgres, sekarang) {
  const ambil = (i) => {
    if (i === undefined || i < 0 || i >= cells.length) return "-";
    const s = (cells[i] === null || cells[i] === undefined ? "" : cells[i]).toString().trim();
    return s === "" ? "-" : s.toUpperCase();
  };

  const valNama         = ambil(col.nama);
  const valIdOrder      = ambil(col.idOrder);
  const valNoTiket      = ambil(col.noTiket);
  const valNoHp         = ambil(col.nohp);
  const valJenisLayanan = ambil(col.jenisLayanan);
  const valKategori     = ambil(col.kategori);
  const valPaketBaru    = ambil(col.paketBaru);
  const valPaketLama    = ambil(col.paketLama);

  let paketText = "-";
  if (valPaketLama !== "-" && valPaketBaru !== "-" && valPaketLama !== valPaketBaru) paketText = valPaketLama + " UNIT MENJADI " + valPaketBaru + " UNIT";
  else if (valPaketBaru !== "-") paketText = valPaketBaru + " UNIT";
  else if (valPaketLama !== "-") paketText = valPaketLama + " UNIT";

  let valTglBayarTeks = "-";
  let durasiInt = 0;
  if (tglTs !== null && tglTs !== undefined) {
    const rawTgl = new Date(tglTs);
    valTglBayarTeks = Utilities.formatDate(rawTgl, ZONA_WAKTU, "dd MMM yyyy").toUpperCase();
    durasiInt = hitungHariKerja(rawTgl, sekarang);
  } else {
    valTglBayarTeks = ambil(col.tglBayar);
  }

  let statusProgress = "BELUM ADA UPDATE", statusPekerjaan = "-", statusZona = "-", statusUtilisasi = "-";
  if (mapProgres && valIdOrder !== "-") {
    const kunci = normalisasiId(valIdOrder);
    if (kunci && mapProgres[kunci]) {
      const pData = mapProgres[kunci];
      statusProgress  = pData.progres   || "BELUM ADA UPDATE";
      statusPekerjaan = pData.pekerjaan || "-";
      statusZona      = pData.zona      || "-";
      statusUtilisasi = pData.utilisasi || "-";
    }
  }

  if (statusUtilisasi === "-" && col.utilisasiZona >= 0) statusUtilisasi = formatPersentaseUtilisasi(cells[col.utilisasiZona]);
  if (statusZona === "-" && col.zonaArea >= 0) statusZona = ambil(col.zonaArea);

  const teks = [
    "DATA STATUS ORDER & ANTREAN",
    "---------------------------",
    "NAMA: "              + valNama,
    "ID ORDER: "          + valIdOrder,
    "NO TIKET: "          + valNoTiket,
    "NO HP: "             + valNoHp,
    "JENIS LAYANAN: "     + valJenisLayanan,
    "KAPASITAS PAKET: "   + paketText,
    "KATEGORI: "          + valKategori,
    "TANGGAL BAYAR: "     + valTglBayarTeks,
    "DURASI HARI KERJA: " + durasiInt + " HARI",
    "PEKERJAAN: "         + statusPekerjaan,
    "ZONA AREA: "         + statusZona,
    "UTILISASI ZONA: "    + statusUtilisasi,
    "PROGRES: "           + statusProgress
  ].join("\n");

  return {
    teks      : teks,
    teksFilter: paketText + " " + valTglBayarTeks + " " + statusProgress + " " + statusPekerjaan + " " + statusZona + " " + statusUtilisasi
  };
}

function cocokTepat(searchText, searchTerms) {
  for (let t = 0; t < searchTerms.length; t++) {
    const term = searchTerms[t];
    if (term.length < 4 || /[0-9]/.test(term)) {
      if (!new RegExp('\\b' + term + '\\b').test(searchText)) return false;
    } else {
      if (searchText.indexOf(term) === -1) return false;
    }
  }
  return true;
}

function cocokMirip(cells, col, searchTerms) {
  const namaNama  = (cells[col.nama] || "").toString().toLowerCase();
  const nmPemohon = (col.namaPemohon >= 0 && cells[col.namaPemohon]) ? cells[col.namaPemohon].toString().toLowerCase() : "";
  const gabungan  = (namaNama + " " + nmPemohon).trim();
  const kataNama  = gabungan.split(/\s+/).filter(w => w.length > 2);
  if (kataNama.length === 0) return false;

  let adaPencarianFuzzy = false;
  for (let t = 0; t < searchTerms.length; t++) {
    const term = searchTerms[t];
    if (term.length < 4 || /[0-9]/.test(term)) {
      if (!new RegExp('\\b' + term + '\\b').test(gabungan)) return false;
      continue;
    }
    adaPencarianFuzzy = true;
    const toleransi = term.length <= 5 ? 1 : 2;
    let ketemu = false;
    for (let k = 0; k < kataNama.length; k++) {
      if (jarakLevenshtein(kataNama[k], term, toleransi) <= toleransi) { ketemu = true; break; }
    }
    if (!ketemu) return false;
  }
  return adaPencarianFuzzy;
}

function cariOrder(searchTerms, filters, offset) {
  let t0 = new Date().getTime();
  offset = offset || 0;
  if (!cfg().sheetIdOrder || cfg().sheetIdOrder === "YOUR_ORDER_SPREADSHEET_ID") {
    return { hasil: [], total: 0, mirip: false, error: "ORDER_SHEET_ID BELUM DIISI DI SCRIPT PROPERTIES." };
  }

  let tabel = bacaDariCache("tbl_" + cfg().sheetIdOrder);
  let ss    = null;

  if (!tabel) {
    try { ss = SpreadsheetApp.openById(cfg().sheetIdOrder); }
    catch (err) { return { hasil: [], total: 0, mirip: false, error: "ORDER_SHEET_ID TIDAK VALID." }; }
    tabel = muatTabel(ss);
    if (!tabel || tabel.length === 0) return { hasil: [], total: 0, mirip: false, error: "TAB DATA KOSONG." };
  }

  let _progresLoaded = false;
  let _progresMap    = null;
  const mapProgres = () => {
    if (_progresLoaded) return _progresMap;
    _progresLoaded = true;
    _progresMap = bacaDariCache("prog_" + cfg().sheetIdOrder);
    if (_progresMap) return _progresMap;
    if (!ss) { try { ss = SpreadsheetApp.openById(cfg().sheetIdOrder); } catch (e) { return null; } }
    _progresMap = buatMapProgres(ss);
    if (_progresMap) simpanKeCache("prog_" + cfg().sheetIdOrder, _progresMap, CACHE_DATA_TTL);
    return _progresMap;
  };

  const sekarang = new Date();
  const jalankan = (pakaiMirip, batasOffset) => {
    const cocok = [];
    for (let t = 0; t < tabel.length; t++) {
      const tab = tabel[t], rows = tab.rows, col = tab.col;
      for (let r = 0; r < rows.length; r++) {
        const baris = rows[r];
        const lolos = pakaiMirip ? cocokMirip(baris.c, col, searchTerms) : cocokTepat(baris.s, searchTerms);
        if (!lolos) continue;
        const item = formatHasilOrder(baris.c, baris.t, col, mapProgres(), sekarang);

        if (filters.length > 0) {
          const teksCek = (baris.s + " " + item.teksFilter).toLowerCase();
          let lolosFilter = true;
          for (let f = 0; f < filters.length; f++) {
            if (teksCek.indexOf(filters[f]) === -1) { lolosFilter = false; break; }
          }
          if (!lolosFilter) continue;
        }

        let kunci = URUTAN_HASIL === "tanggal" ? (baris.t || -1) : 0;
        cocok.push({ teks: item.teks, kunci: kunci });
      }
    }
    if (URUTAN_HASIL === "tanggal") cocok.sort((a, b) => b.kunci - a.kunci);
    return { hasil: cocok.slice(batasOffset, batasOffset + MAKS_HASIL).map(c => c.teks), total: cocok.length };
  };

  const tahap1 = jalankan(false, offset);
  if (tahap1.total > 0) {
    let durasiMs = new Date().getTime() - t0;
    console.log("LOG_KOMPUTASI: Kueri='" + searchTerms.join(" ") + "' | Tahap=1 (Eksak) | Durasi=" + durasiMs + " ms");
    return { hasil: tahap1.hasil, total: tahap1.total, mirip: false, error: null };
  }
  if (!AKTIFKAN_TYPO) return { hasil: [], total: 0, mirip: false, error: null };
  const tahap2 = jalankan(true, offset);
  let durasiMs = new Date().getTime() - t0;
  console.log("LOG_KOMPUTASI: Kueri='" + searchTerms.join(" ") + "' | Tahap=2 (Fuzzy) | Durasi=" + durasiMs + " ms");
  return { hasil: tahap2.hasil, total: tahap2.total, mirip: true, error: null };
}

// ============================================================
//  KOMUNIKASI WA & LOG
// ============================================================

function simpanJejak(teks) {
  if (!MODE_DEBUG) return;
  try {
    const cap    = Utilities.formatDate(new Date(), ZONA_WAKTU, "HH:mm:ss");
    const cache  = CacheService.getScriptCache();
    const lama   = cache.get("jejak") || "";
    cache.put("jejak", (cap + "\n" + teks + "\n\n---\n\n" + lama).substring(0, 8000), 21600);
  } catch (err) {}
}

function ambilAlamat(parsed) {
  const teks = v => (v === null || v === undefined) ? "" : v.toString().trim();
  const tujuan = teks(parsed.sender);
  const diGrup = tujuan.indexOf("@g.us") !== -1;
  let pelaku = diGrup ? teks(parsed.member) : tujuan;
  if (!pelaku) pelaku = tujuan;
  return { tujuan: tujuan, pelaku: pelaku, nama: teks(parsed.name) };
}

function balas(tujuan, pesan) {
  try {
    Utilities.sleep(Math.floor(Math.random() * 500) + 400);
    UrlFetchApp.fetch(URL_KIRIM, {
      method            : 'post',
      headers           : { 'Authorization': cfg().token },
      payload           : { 'target': tujuan, 'message': pesan },
      muteHttpExceptions: true
    });
  } catch (err) {
    if (MODE_DEBUG) simpanJejak("balas() GAGAL: " + err);
  }
  return diam();
}

function diam() {
  return ContentService.createTextOutput("OK").setMimeType(ContentService.MimeType.TEXT);
}

function doGet(e) {
  return ContentService.createTextOutput("WhatsApp Order Lookup Bot Aktif. " + new Date()).setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  let req = "", tujuan = "", pelaku = "";
  if (!e || !e.postData || !e.postData.contents) return diam();

  try {
    const parsed = JSON.parse(e.postData.contents);
    if (!parsed || typeof parsed.sender !== "string") return diam();
    req = parsed.message || "";
    const alamat = ambilAlamat(parsed);
    tujuan = alamat.tujuan;
    pelaku = alamat.pelaku;
  } catch (err) { return diam(); }

  if (!tujuan) return diam();
  req = req.toString().trim().replace(/^@\d+\s*/, "");
  if (!req) return diam();

  const reqLower = req.toLowerCase();
  const isGrup   = tujuan.indexOf("@g.us") !== -1;

  // JALUR: PENCARIAN ORDER & ANTREAN LAYANAN (AWALAN /)
  const isCommand = reqLower.charAt(0) === "/";
  const isPanduan = ["cek order", "cekorder", "/menu", "/bantuan", "/panduan", "/help"].indexOf(reqLower) !== -1;

  if (!isCommand && !isPanduan) return diam();
  if (isGrup && GRUP_DIIZINKAN.length > 0 && GRUP_DIIZINKAN.indexOf(tujuan) === -1) return diam();

  if (reqLower === "/idgrup") return balas(tujuan, "INFORMASI SISTEM\nID GRUP: " + tujuan);

  if (isPanduan) {
    return balas(tujuan,
      "SISTEM PENCARIAN STATUS ORDER & ANTREAN\n" +
      "----------------------------------------\n\n" +
      "1. PENCARIAN STANDAR\n" +
      "FORMAT: /[KATA KUNCI]\n" +
      "CONTOH: /[NAMA KLIEN]\n\n" +
      "2. PENCARIAN MENGGUNAKAN FILTER\n" +
      "CONTOH: /[NAMA], [BULAN BAYAR]\n\n" +
      "3. HALAMAN BERIKUTNYA\n" +
      "CONTOH: /[NAMA] #2");
  }

  const kunciPelaku = pelaku.split('@')[0];
  const cache       = CacheService.getScriptCache();
  const lockKey     = "lock_" + kunciPelaku;
  if (cache.get(lockKey)) return diam();
  cache.put(lockKey, "1", JEDA_MIN_DETIK);

  let rawKeyword = req.substring(1).toLowerCase().trim();
  let halaman = 1;
  const polaHalaman = /#\s*(\d+)\s*$/;
  const cocokHal = rawKeyword.match(polaHalaman);
  if (cocokHal) {
    halaman = Math.max(1, parseInt(cocokHal[1], 10));
    rawKeyword = rawKeyword.replace(polaHalaman, "").trim();
  }
  const offset = (halaman - 1) * MAKS_HASIL;

  const parts        = rawKeyword.split(",");
  const searchString = parts[0].replace(/[-/]/g, " ").trim();
  const searchTerms  = searchString.split(/\s+/).filter(t => t !== "");

  if (searchTerms.length === 0) return balas(tujuan, "KATA KUNCI PENCARIAN TIDAK BOLEH KOSONG.");

  const filters = [];
  for (let i = 1; i < parts.length; i++) {
    const f = parts[i].trim();
    if (f !== "") filters.push(f);
  }

  let out;
  try { out = cariOrder(searchTerms, filters, offset); }
  catch (err) { return balas(tujuan, "TERJADI GANGGUAN PADA SISTEM."); }

  const kataKunci     = searchString.toUpperCase();
  const teksFilter    = filters.length > 0 ? filters.join(", ").toUpperCase() : "";
  const perintahDasar = "/" + kataKunci + (teksFilter ? ", " + teksFilter : "");

  if (out.error) return balas(tujuan, "SISTEM BELUM DAPAT MENGAKSES SUMBER DATA.\nKETERANGAN: " + out.error);
  if (out.hasil.length === 0 && out.total > 0 && offset >= out.total) {
    return balas(tujuan, "HALAMAN " + halaman + " TIDAK TERSEDIA.\nTOTAL DATA: " + out.total);
  }
  if (out.hasil.length === 0) {
    return balas(tujuan, "MOHON MAAF, DATA TIDAK DITEMUKAN.\nKATA KUNCI: " + kataKunci);
  }

  const dari = out.mirip ? 1 : offset + 1;
  const ke   = out.mirip ? out.hasil.length : offset + out.hasil.length;

  let footer = "";
  if (TAMPILKAN_KATAKUNCI) footer += "\n\nKATA KUNCI: " + kataKunci + (teksFilter ? "\nFILTER: " + teksFilter : "");
  if (TAMPILKAN_TOTAL && out.total > MAKS_HASIL) {
    footer += "\n\nMENAMPILKAN DATA " + dari + "-" + ke + " DARI " + out.total + ".";
    if (!out.mirip && ke < out.total) footer += "\nKETIK " + perintahDasar + " #" + (halaman + 1) + " UNTUK DATA BERIKUTNYA.";
  }

  const sapaan = out.mirip ? "DATA KATA KUNCI TIDAK DITEMUKAN. BERIKUT DATA SERUPA:\n\n" : "BERIKUT HASIL PENCARIAN ORDER:\n\n";
  return balas(tujuan, sapaan + out.hasil.join("\n\n====================\n\n") + footer);
}

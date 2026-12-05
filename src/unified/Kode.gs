/**
 * ==========================================================
 * WHATSAPP OPS BOT SUITE - UNIFIED ROUTER (3-IN-1)
 * Modules:
 * 1. Queue / Order Lookup (Prefix /)
 * 2. Incident Auto-Recap Logger (Private Chat Only -> Google Sheets)
 * 3. Weekly Rotating Shift & Roster Lookup (Prefix !)
 * Gateway: FONNTE (https://fonnte.com)
 * ==========================================================
 */

// ============================================================
//  KONFIGURASI SISTEM & SCRIPT PROPERTIES
// ============================================================

let _cfg = null;
function cfg() {
  if (_cfg) return _cfg;
  let p = {};
  try { p = PropertiesService.getScriptProperties().getProperties() || {}; } catch (err) { console.error("Gagal baca properti: " + err); }
  _cfg = {
    token            : (p.FONNTE_TOKEN       || "").toString().trim(),
    sheetIdOrder     : (p.ORDER_SHEET_ID     || "").toString().trim(),
    tabOrderData     : (p.ORDER_DATA_TABS    || "Orders").toString().trim(),
    sheetIdIncident  : (p.INCIDENT_SHEET_ID  || "").toString().trim(),
    sheetIdSchedule  : (p.SCHEDULE_SHEET_ID  || "").toString().trim(),
    sheetIdRoster    : (p.ROSTER_SHEET_ID    || "").toString().trim(),
    tabScheduleGroup : (p.SCHEDULE_GROUP_TAB || "TEAM_GROUPS").toString().trim(),
    tabScheduleMatrix: (p.SCHEDULE_MATRIX_TAB || "WEEKLY_SCHEDULE").toString().trim(),
    tabRoster        : (p.ROSTER_TAB         || "Sheet1").toString().trim(),
    teamGroupNo      : parseInt(p.TEAM_GROUP_NO || "1", 10) || 1,
    teamGroupName    : (p.TEAM_GROUP_NAME    || "TIM OPERASIONAL A").toString().trim(),
    defaultUnit      : (p.DEFAULT_UNIT_NAME  || "Tim Operasional").toString().trim()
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

const HEADERS_INSIDEN = [
  'ID_ROW', 'TIMESTAMP', 'ZONA_LAYANAN', 'TIPE_ASET', 'KODE_ASET',
  'TANGGAL_MULAI', 'JAM_MULAI', 'TANGGAL_SELESAI', 'JAM_SELESAI', 'DURASI_DOWNTIME', 'TINGKAT_DAMPAK',
  'LOKASI_DETAIL', 'KETERANGAN', 'INFORMASI_TAMBAHAN', 'KATEGORI_PENYEBAB', 'UNIT_TIM',
  'TINDAK_LANJUT', 'KOORDINAT', 'FOTO'
];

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

// Fungsi baca data tabel (100% Read-Only, mendukung export CSV & GViz)
function ambilDataTabel(id, sheetName, gid) {
  try {
    let url = "";
    if (gid !== undefined && gid !== null && gid !== "") {
      url = "https://docs.google.com/spreadsheets/d/" + id + "/export?format=csv&gid=" + gid;
    } else if (sheetName) {
      url = "https://docs.google.com/spreadsheets/d/" + id + "/gviz/tq?tqx=out:csv&sheet=" + encodeURIComponent(sheetName);
    }
    if (url) {
      const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      if (res.getResponseCode() === 200) {
        return Utilities.parseCsv(res.getContentText());
      }
    }
  } catch (err) {
    if (MODE_DEBUG) console.error("UrlFetch CSV gagal: " + err);
  }

  if (sheetName) {
    try {
      const urlGviz = "https://docs.google.com/spreadsheets/d/" + id + "/gviz/tq?tqx=out:csv&sheet=" + encodeURIComponent(sheetName);
      const res = UrlFetchApp.fetch(urlGviz, { muteHttpExceptions: true });
      if (res.getResponseCode() === 200) {
        return Utilities.parseCsv(res.getContentText());
      }
    } catch (e) {}
  }

  const ss = SpreadsheetApp.openById(id);
  const sh = sheetName ? ss.getSheetByName(sheetName) : ss.getSheets()[0];
  return sh.getDataRange().getValues();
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
//  FITUR: AUTO-REKAP INSIDEN (TERINTEGRASI DENGAN OPSGUARD)
// ============================================================

function ekstrakTipeAset(nama) {
  if (!nama) return '';
  let n = nama.toUpperCase().trim();
  if (n.startsWith('SRV')) return 'SERVER';
  if (n.startsWith('RTR')) return 'ROUTER';
  if (n.startsWith('SW')) return 'SWITCH';
  if (n.startsWith('HVAC')) return 'HVAC';
  if (n.startsWith('UPS')) return 'UPS';
  if (n.startsWith('CAM')) return 'CCTV';
  if (n.startsWith('NODE')) return 'NODE';
  return nama.split(' ')[0];
}

function hitungDurasiDowntime(tglMulai, jamMulai, tglSelesai, jamSelesai) {
  if (!tglMulai || !jamMulai || !tglSelesai || !jamSelesai) return '-';
  try {
    let diff = new Date(tglSelesai + 'T' + jamSelesai + ':00') - new Date(tglMulai + 'T' + jamMulai + ':00');
    if (isNaN(diff)) return '-';
    if (diff < 0) return 'Invalid';
    let hours = Math.floor(diff / 3600000);
    let mins  = Math.floor((diff % 3600000) / 60000);
    if (hours === 0 && mins === 0) return 'Auto-Recover / Sesaat';
    return hours === 0 ? mins + ' Menit' : hours + ' Jam ' + mins + ' Menit';
  } catch (e) { return '-'; }
}

function mapKategoriInsidenBot(text) {
  let t = (text || '').toLowerCase();
  if (t.includes('jaringan') || t.includes('network') || t.includes('fiber') || t.includes('link')) return 'Gangguan Jaringan';
  if (t.includes('rusak') || t.includes('modul') || t.includes('hardware')) return 'Kerusakan Perangkat';
  if (t.includes('bug') || t.includes('software') || t.includes('os') || t.includes('app')) return 'Kendala Software';
  if (t.includes('hujan') || t.includes('petir') || t.includes('cuaca')) return 'Faktor Cuaca';
  if (t.includes('human') || t.includes('salah')) return 'Human Error';
  if (t.includes('vendor') || t.includes('eksternal') || t.includes('pihak')) return 'Pihak Ketiga';
  if (t.includes('maint') || t.includes('jadwal')) return 'Pemeliharaan Terjadwal';
  if (t.includes('overload') || t.includes('cpu') || t.includes('penuh')) return 'Overload Sistem';
  if (t.includes('catu') || t.includes('baterai') || t.includes('ups') || t.includes('power')) return 'Kendala Power / UPS';
  if (t.includes('investigasi') || t.includes('belum')) return 'Belum Ditemukan';
  return text ? 'Lainnya' : '';
}

function isLaporanInsidenAsli(req) {
  const reqLower = req.toLowerCase();
  if (/^[#/!](insiden|lapor|rekap)\b/i.test(req)) return true;

  const baris = req.split('\n');
  for (let i = 0; i < baris.length; i++) {
    let b = baris[i].replace(/[*_~`]/g, '').trim();
    if (/^\d+\.\s*\d{2}[\/\-.]\d{2}[\/\-.]\d{4}/.test(b) && b.split('/').length >= 5) {
      return true;
    }
  }

  const adaTanggal = /\b\d{2}[-/.]\d{2}[-/.]\d{4}\b/.test(req);
  const adaZona    = reqLower.includes("zona ") || reqLower.includes("area ") || reqLower.includes("info insiden");
  const adaStatus  = reqLower.includes("down") || reqLower.includes("offline") || reqLower.includes("auto-recover") || reqLower.includes("dampak");

  if (adaTanggal && adaZona && adaStatus) return true;
  return false;
}

function parseLaporanInsiden(rawText) {
  let lines = rawText.split('\n');
  let dataArray = [];

  if (rawText.toLowerCase().includes('info insiden') || (rawText.toLowerCase().includes('zona') && rawText.toLowerCase().includes('dampak'))) {
    let fd = {};
    let ketPenyebab = "";
    let durasiTeksManual = "";

    for (let i = 0; i < lines.length; i++) {
      let line = lines[i].replace(/[*_~`]/g, '').trim();
      let lineLower = line.toLowerCase();

      if (/^tgl/i.test(lineLower)) {
        let m = line.match(/(\d{2})[-/. ](\d{2})[-/. ](\d{4})/);
        if (m) fd.TANGGAL_MULAI = `${m[3]}-${m[2]}-${m[1]}`;
      }

      if (lineLower.startsWith('zona')) {
        let valArr = line.split(':');
        if (valArr.length > 1) fd.ZONA_LAYANAN = valArr.slice(1).join(':').trim();
      } else if (line.startsWith('(') && line.endsWith(')')) {
        let parts = line.replace(/[()]/g, '').split('-');
        for (let p of parts) {
          let pt = p.trim().toLowerCase();
          if (pt.startsWith('zona ')) fd.ZONA_LAYANAN = p.trim().substring(5).trim();
          if (pt.startsWith('tim ')) fd.UNIT_TIM = p.trim();
        }
      }

      if (lineLower.startsWith('jam')) {
        let m = line.match(/jam\s*:\s*(\d{2})[.:](\d{2})\s+(.*?)\s+(down|offline|auto-recover|insiden)/i);
        if (m) {
          fd.JAM_MULAI = `${m[1]}:${m[2]}`;
          fd.KODE_ASET = m[3].trim();
          fd.TIPE_ASET = ekstrakTipeAset(fd.KODE_ASET);
          if (m[4].toLowerCase() === 'auto-recover') {
            fd.TANGGAL_SELESAI = fd.TANGGAL_MULAI;
            fd.JAM_SELESAI = fd.JAM_MULAI;
          }
        } else {
          let mJam = line.match(/(\d{2})[.:](\d{2})/);
          if (mJam && !fd.JAM_MULAI) fd.JAM_MULAI = `${mJam[1]}:${mJam[2]}`;
        }
      }

      if (lineLower.startsWith('tingkat dampak') || lineLower.startsWith('dampak')) {
        let valArr = line.split(':');
        if (valArr.length > 1) fd.TINGKAT_DAMPAK = valArr.slice(1).join(':').trim();
      }

      if (lineLower.startsWith('durasi')) {
        let valArr = line.split(':');
        if (valArr.length > 1) {
          let dVal = valArr.slice(1).join(':').trim();
          if (dVal && dVal !== '-') durasiTeksManual = dVal;
        }
      }

      if (lineLower.startsWith('temuan') || lineLower.startsWith('penyebab')) {
        let valArr = line.split(':');
        if (valArr.length > 1) {
          let text = valArr.slice(1).join(':').trim();
          if (text && text !== '-') { ketPenyebab = text; if (!fd.KETERANGAN) fd.KETERANGAN = ketPenyebab; }
        }
      }

      if (lineLower.startsWith('titik koordinat') || lineLower.startsWith('koordinat')) {
        let valArr = line.split(':');
        if (valArr.length > 1) {
          let kVal = valArr.slice(1).join(':').trim();
          if (kVal && kVal !== '-') fd.KOORDINAT = kVal;
        }
      }

      if (lineLower.startsWith('tindak lanjut') || lineLower.startsWith('keterangan')) {
        let valArr = line.split(':');
        if (valArr.length > 1) {
          let tVal = valArr.slice(1).join(':').trim();
          if (tVal && tVal !== '-') fd.TINDAK_LANJUT = tVal;
        }
      }
    }

    if (ketPenyebab) fd.KATEGORI_PENYEBAB = mapKategoriInsidenBot(ketPenyebab);
    if (!fd.UNIT_TIM) fd.UNIT_TIM = cfg().defaultUnit;

    let durasiHitung = hitungDurasiDowntime(fd.TANGGAL_MULAI, fd.JAM_MULAI, fd.TANGGAL_SELESAI, fd.JAM_SELESAI);
    fd.DURASI_DOWNTIME = (durasiHitung !== '-' && durasiHitung !== 'Invalid') ? durasiHitung : (durasiTeksManual || '-');

    if (fd.ZONA_LAYANAN || fd.KODE_ASET) dataArray.push(fd);

  } else {
    for (let i = 0; i < lines.length; i++) {
      let line = lines[i].replace(/[*_~`]/g, '').trim();
      if (!line || !/^\d+\.\s/.test(line)) continue;
      let parts = line.split('/');
      if (parts.length < 6) continue;
      let fd = {};
      try {
        let dayStr   = parts[0].replace(/^.*?\.\s*/, '').trim();
        let monthStr = parts[1].trim();
        let yearStr  = parts[2].trim();
        if (dayStr.length === 2 && monthStr.length === 2 && yearStr.length === 4) {
          fd.TANGGAL_MULAI = `${yearStr}-${monthStr}-${dayStr}`;
        }
        let jamMatch = parts[3].match(/(\d{2})[:\.](\d{2})/);
        if (jamMatch) fd.JAM_MULAI = `${jamMatch[1]}:${jamMatch[2]}`;

        let asetStr = parts[4] || '';
        let zonaMatch = asetStr.match(/\((.*?)\)/);
        if (zonaMatch) {
          fd.ZONA_LAYANAN = zonaMatch[1].trim();
          fd.KODE_ASET = asetStr.split('(')[0].trim();
        } else {
          fd.KODE_ASET = asetStr.trim();
        }
        fd.TIPE_ASET = ekstrakTipeAset(fd.KODE_ASET);

        if (asetStr.toLowerCase().includes('auto-recover')) {
          fd.TANGGAL_SELESAI = fd.TANGGAL_MULAI;
          fd.JAM_SELESAI = fd.JAM_MULAI;
        } else {
          let textSelesai = parts.slice(7).join(' / ');
          let tglMatch = textSelesai.match(/(\d{2})[-/. ](\d{2})[-/. ](\d{4})/);
          if (tglMatch) fd.TANGGAL_SELESAI = `${tglMatch[3]}-${tglMatch[2]}-${tglMatch[1]}`;
          let jamSelesaiMatch = textSelesai.match(/(?:Jam|Pkl|pkl)\s*(\d{2})[:\.](\d{2})/i) || textSelesai.match(/(\d{2})[:\.](\d{2})/);
          if (jamSelesaiMatch && textSelesai.toLowerCase().includes('tgl')) fd.JAM_SELESAI = `${jamSelesaiMatch[1]}:${jamSelesaiMatch[2]}`;
        }

        let unitPart = (parts[5] || '').trim();
        fd.UNIT_TIM = unitPart || cfg().defaultUnit;

        let ket = (parts[6] || '').trim();
        fd.KETERANGAN = ket;
        fd.KATEGORI_PENYEBAB = mapKategoriInsidenBot(ket) || "Lainnya";

        if (parts.length > 7) {
          let koor = parts[7].trim().replace(/^['"]/, '').replace(/['"]$/, '');
          if (koor && !koor.toLowerCase().includes('tgl') && koor !== '-') fd.KOORDINAT = koor;
        }

        fd.DURASI_DOWNTIME = hitungDurasiDowntime(fd.TANGGAL_MULAI, fd.JAM_MULAI, fd.TANGGAL_SELESAI, fd.JAM_SELESAI);
        dataArray.push(fd);
      } catch (e) {}
    }
  }

  return dataArray;
}

function simpanInsidenKeSpreadsheet(dataArray) {
  const targetId = cfg().sheetIdIncident;
  if (!targetId || targetId === "YOUR_INCIDENT_SPREADSHEET_ID") {
    throw new Error("INCIDENT_SHEET_ID BELUM DIISI DI SCRIPT PROPERTIES.");
  }

  const ss = SpreadsheetApp.openById(targetId);
  const now = new Date();
  const timeFormatted = Utilities.formatDate(now, ZONA_WAKTU, "yyyy-MM-dd HH:mm:ss");

  const dataPerTahun = {};
  for (let i = 0; i < dataArray.length; i++) {
    let item = dataArray[i];
    let thn = Utilities.formatDate(now, ZONA_WAKTU, "yyyy");
    if (item.TANGGAL_MULAI && item.TANGGAL_MULAI.length >= 4) {
      thn = item.TANGGAL_MULAI.substring(0, 4);
    }
    if (!dataPerTahun[thn]) dataPerTahun[thn] = [];
    dataPerTahun[thn].push(item);
  }

  let totalDisimpan = 0;

  for (let thn in dataPerTahun) {
    let sheetName = "DATA_INSIDEN_" + thn;
    let sheet = ss.getSheetByName(sheetName);
    if (!sheet) sheet = ss.insertSheet(sheetName);

    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, HEADERS_INSIDEN.length).setValues([HEADERS_INSIDEN]);
      sheet.setFrozenRows(1);
    }

    const headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), HEADERS_INSIDEN.length)).getValues()[0];
    const hMap = {};
    for (let c = 0; c < headers.length; c++) {
      hMap[normalisasiHeader(headers[c])] = c;
    }

    const list = dataPerTahun[thn];
    const rowsToAdd = [];

    for (let i = 0; i < list.length; i++) {
      let item = list[i];
      let rowVals = new Array(headers.length).fill("");

      const setVal = (key, val) => {
        let norm = normalisasiHeader(key);
        if (hMap[norm] !== undefined) rowVals[hMap[norm]] = val;
      };

      setVal("idrow", "ROW-" + Date.now() + "-" + (totalDisimpan + 1));
      setVal("timestamp", timeFormatted);
      setVal("zonalayanan", item.ZONA_LAYANAN || "");
      setVal("tipeaset", item.TIPE_ASET || "");
      setVal("kodeaset", item.KODE_ASET || "");
      setVal("tanggalmulai", item.TANGGAL_MULAI || "");
      setVal("jammulai", item.JAM_MULAI || "");
      setVal("tanggalselesai", item.TANGGAL_SELESAI || "");
      setVal("jamselesai", item.JAM_SELESAI || "");
      setVal("durasidowntime", item.DURASI_DOWNTIME || "-");
      setVal("tingkatdampak", item.TINGKAT_DAMPAK || "");
      setVal("lokasidetail", item.LOKASI_DETAIL || "");
      setVal("keterangan", item.KETERANGAN || "");
      setVal("informasitambahan", item.INFORMASI_TAMBAHAN || "");
      setVal("kategoripenyebab", item.KATEGORI_PENYEBAB || "");
      setVal("unittim", item.UNIT_TIM || cfg().defaultUnit);
      setVal("tindaklanjut", item.TINDAK_LANJUT || "");
      setVal("koordinat", item.KOORDINAT || "");
      setVal("foto", item.FOTO || "");

      rowsToAdd.push(rowVals);
      totalDisimpan++;
    }

    if (rowsToAdd.length > 0) {
      sheet.getRange(sheet.getLastRow() + 1, 1, rowsToAdd.length, headers.length).setValues(rowsToAdd);
    }
  }

  return totalDisimpan;
}

// ============================================================
//  FITUR: JADWAL ROTASI SHIFT MINGGUAN & DAFTAR ANGGOTA
// ============================================================

function isPermintaanJadwal(req, isGrup) {
  const reqLower = req.toLowerCase().trim();
  if (reqLower.startsWith('!')) return true;

  if (!isGrup) {
    if (reqLower.startsWith('jadwal') || reqLower.startsWith('piket') || /^shift\s*\d+\b/i.test(reqLower)) return true;
  }
  return false;
}

function ambilNamaTimJadwal(noGrup) {
  const c = cfg();
  if (!c.sheetIdSchedule) return c.teamGroupName;
  const cacheKey = "sched_unit_name_" + noGrup;
  try {
    const cached = CacheService.getScriptCache().get(cacheKey);
    if (cached) return cached;
  } catch (e) {}

  try {
    const rowsGrup = ambilDataTabel(c.sheetIdSchedule, c.tabScheduleGroup);
    for (let r = 0; r < rowsGrup.length; r++) {
      const colNo = (rowsGrup[r][0] || "").toString().trim();
      const colNama = (rowsGrup[r][1] || "").toString().trim();
      if (colNo === String(noGrup) && colNama !== "") {
        try { CacheService.getScriptCache().put(cacheKey, colNama, 21600); } catch (e) {}
        return colNama;
      }
    }
  } catch (err) {
    if (MODE_DEBUG) console.error("Gagal baca tab TEAM_GROUPS: " + err);
  }
  return c.teamGroupName;
}

function muatJadwalMingguan() {
  const c = cfg();
  const cacheKey = "sched_meta_matrix_v1_" + c.sheetIdSchedule;
  try {
    const cached = CacheService.getScriptCache().get(cacheKey);
    if (cached) return JSON.parse(cached);
  } catch (e) {}

  const rowsMatrix = ambilDataTabel(c.sheetIdSchedule, c.tabScheduleMatrix);

  let dateRowIdx = -1;
  for (let r = 0; r < rowsMatrix.length; r++) {
    let hitungTgl = 0;
    for (let col = 0; col < rowsMatrix[r].length; col++) {
      const cellVal = rowsMatrix[r][col];
      if (cellVal instanceof Date && !isNaN(cellVal)) {
        hitungTgl++;
      } else {
        const s = (cellVal || "").toString().toLowerCase();
        if ((s.indexOf("kamis") !== -1 || s.indexOf("thursday") !== -1 || /\b\d{1,2}[\/\-]\d{1,2}\b/.test(s)) && /\d/.test(s)) {
          hitungTgl++;
        }
      }
    }
    if (hitungTgl >= 2) {
      dateRowIdx = r;
      break;
    }
  }

  if (dateRowIdx === -1) dateRowIdx = 0;
  const dateRow = rowsMatrix[dateRowIdx];

  const dateCols = [];
  for (let col = 0; col < dateRow.length; col++) {
    const cellVal = dateRow[col];
    if (cellVal instanceof Date && !isNaN(cellVal)) {
      dateCols.push({
        col: col,
        rawText: Utilities.formatDate(cellVal, ZONA_WAKTU, "dd/MM/yyyy"),
        day: cellVal.getDate(),
        month: cellVal.getMonth() + 1,
        year: cellVal.getFullYear()
      });
    } else {
      const s = (cellVal || "").toString().trim();
      const m = s.match(/(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/);
      if (m) {
        const d = parseInt(m[1], 10);
        const mo = parseInt(m[2], 10);
        let y = m[3] ? parseInt(m[3], 10) : 2026;
        if (y < 100) y += 2000;
        dateCols.push({ col: col, rawText: s, day: d, month: mo, year: y });
      }
    }
  }

  const scheduleMatrix = [];
  for (let r = dateRowIdx + 1; r < rowsMatrix.length; r++) {
    const slotName = (rowsMatrix[r][0] || "").toString().trim();
    if (!/^(?:shift|slot)\s*\d+/i.test(slotName)) continue;
    const rowAssignments = [];
    for (let i = 0; i < dateCols.length; i++) {
      const dc = dateCols[i];
      const assignedGroups = [];
      for (let col = dc.col; col <= dc.col + 4 && col < rowsMatrix[r].length; col++) {
        const val = (rowsMatrix[r][col] || "").toString().trim();
        if (val && /^\d+$/.test(val)) {
          assignedGroups.push(parseInt(val, 10));
        }
      }
      rowAssignments.push({ colIdx: i, groups: assignedGroups });
    }
    scheduleMatrix.push({ slotName: slotName, rowAssignments: rowAssignments });
  }

  const metaData = { dateCols: dateCols, scheduleMatrix: scheduleMatrix };
  try {
    CacheService.getScriptCache().put(cacheKey, JSON.stringify(metaData), 21600);
  } catch (e) {}
  return metaData;
}

function ambilListAnggotaShift(foundSlotNumber) {
  const c = cfg();
  const cacheKey = "sched_slot_members_" + foundSlotNumber;
  try {
    const cached = CacheService.getScriptCache().get(cacheKey);
    if (cached) return JSON.parse(cached);
  } catch (e) {}

  const rowsS2 = ambilDataTabel(c.sheetIdRoster, c.tabRoster, "0");
  const targetRegex = new RegExp("^(?:shift|slot)\\s*" + foundSlotNumber + "\\b", "i");
  let jRow = -1, jCol = -1;

  for (let r = 0; r < rowsS2.length; r++) {
    for (let col = 0; col < rowsS2[r].length; col++) {
      const val = (rowsS2[r][col] || "").toString().trim();
      if (targetRegex.test(val)) {
        jRow = r;
        jCol = col;
        break;
      }
    }
    if (jRow !== -1) break;
  }

  const listItems = [];
  if (jRow !== -1) {
    for (let r = jRow + 1; r < rowsS2.length; r++) {
      const no = (rowsS2[r][jCol] || "").toString().trim();
      if (/^(?:shift|slot)\s*\d+/i.test(no)) break;
      const nama = (rowsS2[r][jCol + 1] || "").toString().trim();
      const tugas = (rowsS2[r][jCol + 2] || "").toString().trim();
      if (no && /^\d+$/.test(no) && nama) {
        listItems.push(no + ". " + nama + (tugas ? " : " + tugas : ""));
      }
    }
  }

  if (listItems.length > 0) {
    try { CacheService.getScriptCache().put(cacheKey, JSON.stringify(listItems), 21600); } catch (e) {}
  }
  return listItems;
}

function formatOutputJadwal(namaUnit, slotNumber, slotLabel, formattedDate) {
  const listItems = ambilListAnggotaShift(slotNumber);
  if (listItems.length === 0) {
    return "Daftar penugasan anggota untuk " + slotLabel + " tidak ditemukan di lembar data.";
  }

  const lines = ["JADWAL ROTASI MINGGUAN"];
  if (formattedDate) lines.push(formattedDate);
  lines.push(namaUnit + " (" + slotLabel.toUpperCase() + ")");
  lines.push("");
  lines.push(listItems.join("\n"));
  return lines.join("\n");
}

function prosesJadwal(query) {
  const c = cfg();
  if (!c.sheetIdSchedule || !c.sheetIdRoster) {
    return "Konfigurasi SCHEDULE_SHEET_ID atau ROSTER_SHEET_ID belum diisi di Script Properties.";
  }
  const namaUnit = ambilNamaTimJadwal(c.teamGroupNo);
  const rawTrim = query.trim();

  const directSlotMatch = rawTrim.match(/^[!#]*(?:(?:jadwal|piket)\s+)?(?:shift|slot)\s*(\d+)\s*$/i);
  if (directSlotMatch) {
    const reqSlotNum = parseInt(directSlotMatch[1], 10);
    if (isNaN(reqSlotNum) || reqSlotNum < 1 || reqSlotNum > 30) {
      return "Nomor Shift tidak valid. Masukkan angka Shift 1 sampai 30 (contoh: !shift 2).";
    }
    return formatOutputJadwal(namaUnit, reqSlotNum, "SHIFT " + reqSlotNum, null);
  }

  const meta = muatJadwalMingguan();
  const dateCols = meta.dateCols;
  const scheduleMatrix = meta.scheduleMatrix;

  const qLower = query.toLowerCase()
    .replace(/^[!#]*(jadwal|piket|shift|slot)?\b/i, "")
    .replace(/^!+/, "")
    .trim();

  const monthMap = {
    'januari': 1, 'jan': 1, 'februari': 2, 'feb': 2, 'maret': 3, 'mar': 3,
    'april': 4, 'apr': 4, 'mei': 5, 'may': 5, 'juni': 6, 'jun': 6,
    'juli': 7, 'jul': 7, 'agustus': 8, 'agu': 8, 'agt': 8,
    'september': 9, 'sep': 9, 'oktober': 10, 'okt': 10, 'oct': 10,
    'november': 11, 'nov': 11, 'desember': 12, 'des': 12, 'dec': 12
  };

  let targetDateCol = null;

  const slashDateMatch = qLower.match(/\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\b/);
  if (slashDateMatch) {
    const d = parseInt(slashDateMatch[1], 10);
    const mo = parseInt(slashDateMatch[2], 10);
    targetDateCol = dateCols.find(dc => dc.day === d && dc.month === mo);
  }

  if (!targetDateCol) {
    for (const [mName, mNum] of Object.entries(monthMap)) {
      if (qLower.includes(mName)) {
        const regexDayBefore = new RegExp("\\b(\\d{1,2})\\s*" + mName + "\\b");
        const regexDayAfter  = new RegExp("\\b" + mName + "\\s*(\\d{1,2})\\b");
        const mBefore = qLower.match(regexDayBefore);
        const mAfter  = qLower.match(regexDayAfter);
        const day = mBefore ? parseInt(mBefore[1], 10) : (mAfter ? parseInt(mAfter[1], 10) : null);
        if (day) {
          targetDateCol = dateCols.find(dc => dc.day === day && dc.month === mNum);
          if (targetDateCol) break;
        }
      }
    }
  }

  if (!targetDateCol && dateCols.length > 0) {
    const sekarang = new Date();
    const tglHariIni = new Date(sekarang.getFullYear(), sekarang.getMonth(), sekarang.getDate());
    for (let i = 0; i < dateCols.length; i++) {
      const dt = new Date(dateCols[i].year, dateCols[i].month - 1, dateCols[i].day);
      if (dt >= tglHariIni) {
        targetDateCol = dateCols[i];
        break;
      }
    }
    if (!targetDateCol) targetDateCol = dateCols[dateCols.length - 1];
  }

  const indonesianMonths = [
    "", "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember"
  ];

  if (!targetDateCol) {
    return "Data jadwal mingguan belum tersedia di spreadsheet.";
  }

  const formattedDate = "Kamis, " + targetDateCol.day + " " + indonesianMonths[targetDateCol.month] + " " + targetDateCol.year;
  const dateColIdx = dateCols.indexOf(targetDateCol);
  let foundSlotNumber = null;
  let foundSlotName = null;

  for (let r = 0; r < scheduleMatrix.length; r++) {
    const item = scheduleMatrix[r];
    const assignment = item.rowAssignments.find(a => a.colIdx === dateColIdx);
    if (assignment && assignment.groups.includes(c.teamGroupNo)) {
      foundSlotName = item.slotName;
      const jm = foundSlotName.match(/\d+/);
      if (jm) foundSlotNumber = parseInt(jm[0], 10);
      break;
    }
  }

  if (!foundSlotNumber) {
    return "Data jadwal untuk " + namaUnit + " pada tanggal " + formattedDate + " tidak ditemukan di spreadsheet.";
  }

  return formatOutputJadwal(namaUnit, foundSlotNumber, foundSlotName, formattedDate);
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
  return ContentService.createTextOutput("WhatsApp Ops Bot Suite (Unified) Aktif. " + new Date()).setMimeType(ContentService.MimeType.TEXT);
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

  // JALUR 1: DETEKSI INSIDEN (KHUSUS CHAT PRIBADI / JAPRI)
  if (isLaporanInsidenAsli(req)) {
    if (isGrup) {
      return diam();
    }

    simpanJejak("[INSIDEN MASUK JAPRI] Dari: " + tujuan);
    let isiLaporan = req.replace(/^[#/!](insiden|lapor|rekap)\b/i, "").trim();

    try {
      let dataInsiden = parseLaporanInsiden(isiLaporan || req);
      if (dataInsiden.length === 0) return diam();

      let totalTersimpan = simpanInsidenKeSpreadsheet(dataInsiden);

      let ringkasan = dataInsiden.slice(0, 3).map((d, idx) => {
        return (idx + 1) + ". " + (d.ZONA_LAYANAN || "Umum") + " (" + (d.KODE_ASET || "-") + ")\n" +
               "   • Tgl/Jam: " + (d.TANGGAL_MULAI || "-") + " " + (d.JAM_MULAI || "") + "\n" +
               "   • Kategori: " + (d.KATEGORI_PENYEBAB || "-") + "\n" +
               "   • Durasi: " + (d.DURASI_DOWNTIME || "-");
      }).join("\n\n");

      if (dataInsiden.length > 3) {
        ringkasan += "\n\n... dan " + (dataInsiden.length - 3) + " laporan lainnya.";
      }

      let balasanSukses = [
        "✅ *LAPORAN INSIDEN BERHASIL DISIMPAN*",
        "----------------------------------------",
        "Total: " + totalTersimpan + " Laporan Masuk",
        "",
        ringkasan,
        "----------------------------------------",
        "🌐 *Data otomatis tampil di Dashboard Monitoring.*"
      ].join("\n");

      return balas(tujuan, balasanSukses);
    } catch (err) {
      simpanJejak("Gagal simpan insiden: " + err);
      return balas(tujuan, "❌ GAGAL MENYIMPAN LAPORAN INSIDEN:\n" + err.message);
    }
  }

  if (["cara insiden", "cara lapor", "cara rekap", "cara monitor"].indexOf(reqLower) !== -1) {
    return balas(tujuan,
      "PANDUAN REKAP MONITORING INSIDEN\n" +
      "----------------------------------------\n\n" +
      "• KHUSUS CHAT PRIBADI (JAPRI):\n" +
      "Fitur auto-rekap insiden diabaikan di grup agar data internal tidak bocor.\n\n" +
      "• CARA PENGGUNAAN:\n" +
      "Kirim pesan teks format INFO INSIDEN atau daftar bernomor langsung ke chat pribadi bot ini. Data otomatis dicatat ke tab tahunan DATA_INSIDEN.");
  }

  if (["cara jadwal", "cara piket", "!menu", "!panduan", "!help", "!bantuan"].indexOf(reqLower) !== -1) {
    return balas(tujuan,
      "PANDUAN JADWAL ROTASI SHIFT MINGGUAN\n" +
      "----------------------------------------\n\n" +
      "1. CEK JADWAL MINGGU INI:\n" +
      "FORMAT: !jadwal  (atau cukup ketik: !)\n\n" +
      "2. CEK JADWAL TANGGAL TERTENTU:\n" +
      "FORMAT: ![TANGGAL]\n" +
      "CONTOH: !12 november | !3 des 2026 | !12/11\n\n" +
      "3. AMBIL DAFTAR ANGGOTA PER SHIFT:\n" +
      "FORMAT: !shift [NOMOR]\n" +
      "CONTOH: !shift 1");
  }

  // JALUR: JADWAL ROTASI SHIFT (AWALAN !)
  if (isPermintaanJadwal(req, isGrup)) {
    if (isGrup && GRUP_DIIZINKAN.length > 0 && GRUP_DIIZINKAN.indexOf(tujuan) === -1) return diam();

    const kunciPelaku = pelaku.split('@')[0];
    const cache       = CacheService.getScriptCache();
    const lockKey     = "lock_" + kunciPelaku;
    if (cache.get(lockKey)) return diam();
    cache.put(lockKey, "1", JEDA_MIN_DETIK);

    try {
      const hasilJadwal = prosesJadwal(req);
      return balas(tujuan, hasilJadwal);
    } catch (err) {
      simpanJejak("Gagal proses Jadwal: " + err);
      return balas(tujuan, "⚠️ Terjadi kendala saat membaca jadwal: " + err.message);
    }
  }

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

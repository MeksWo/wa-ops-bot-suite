/**
 * ==========================================================
 * WHATSAPP OPS BOT - STANDALONE MODULE 2: INCIDENT AUTO-RECAP
 * Private-Chat Incident Parser -> Yearly Spreadsheet Logger
 * Gateway: FONNTE (https://fonnte.com)
 * ==========================================================
 */

let _cfg = null;
function cfg() {
  if (_cfg) return _cfg;
  let p = {};
  try { p = PropertiesService.getScriptProperties().getProperties() || {}; } catch (err) { console.error("Gagal baca properti: " + err); }
  _cfg = {
    token          : (p.FONNTE_TOKEN      || "").toString().trim(),
    sheetIdIncident: (p.INCIDENT_SHEET_ID || "").toString().trim(),
    defaultUnit    : (p.DEFAULT_UNIT_NAME || "Tim Operasional").toString().trim()
  };
  return _cfg;
}

const URL_KIRIM      = "https://api.fonnte.com/send";
const ZONA_WAKTU     = "Asia/Jakarta";
const MODE_DEBUG     = true;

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
  return ContentService.createTextOutput("WhatsApp Incident Auto-Recap Bot Aktif. " + new Date()).setMimeType(ContentService.MimeType.TEXT);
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

  if (reqLower === "/idgrup") return balas(tujuan, "INFORMASI SISTEM\nID GRUP: " + tujuan);

  return diam();
}

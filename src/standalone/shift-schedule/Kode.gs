/**
 * ==========================================================
 * WHATSAPP OPS BOT - STANDALONE MODULE 3: SHIFT SCHEDULE
 * Weekly Rotating Shift & Roster Reader (Prefix !)
 * Gateway: FONNTE (https://fonnte.com)
 * ==========================================================
 */

let _cfg = null;
function cfg() {
  if (_cfg) return _cfg;
  let p = {};
  try { p = PropertiesService.getScriptProperties().getProperties() || {}; } catch (err) { console.error("Gagal baca properti: " + err); }
  _cfg = {
    token            : (p.FONNTE_TOKEN        || "").toString().trim(),
    sheetIdSchedule  : (p.SCHEDULE_SHEET_ID   || "").toString().trim(),
    sheetIdRoster    : (p.ROSTER_SHEET_ID     || "").toString().trim(),
    tabScheduleGroup : (p.SCHEDULE_GROUP_TAB  || "TEAM_GROUPS").toString().trim(),
    tabScheduleMatrix: (p.SCHEDULE_MATRIX_TAB || "WEEKLY_SCHEDULE").toString().trim(),
    tabRoster        : (p.ROSTER_TAB          || "Sheet1").toString().trim(),
    teamGroupNo      : parseInt(p.TEAM_GROUP_NO || "1", 10) || 1,
    teamGroupName    : (p.TEAM_GROUP_NAME     || "TIM OPERASIONAL A").toString().trim()
  };
  return _cfg;
}

const GRUP_DIIZINKAN = [];
const URL_KIRIM      = "https://api.fonnte.com/send";
const ZONA_WAKTU     = "Asia/Jakarta";
const MODE_DEBUG     = true;
const JEDA_MIN_DETIK = 3;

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
  return ContentService.createTextOutput("WhatsApp Weekly Shift Schedule Bot Aktif. " + new Date()).setMimeType(ContentService.MimeType.TEXT);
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

  if (reqLower === "/idgrup") return balas(tujuan, "INFORMASI SISTEM\nID GRUP: " + tujuan);

  return diam();
}

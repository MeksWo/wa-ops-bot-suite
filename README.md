<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/header-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/header-light.svg" />
  <img src="assets/header-dark.svg" alt="WA Ops Bot Suite" width="100%" />
</picture>

<p align="center">
  <a href="#preview">Preview</a> &nbsp;·&nbsp;
  <a href="#modul--perintah">Modul</a> &nbsp;·&nbsp;
  <a href="#alur-webhook">Arsitektur</a> &nbsp;·&nbsp;
  <a href="#konfigurasi-script-properties">Konfigurasi</a> &nbsp;·&nbsp;
  <a href="#cara-deploy">Deploy</a>
</p>

Kumpulan bot webhook WhatsApp berbasis **Google Apps Script** dan **Fonnte**. Bisa dideploy sebagai satu **unified router** ([`src/unified/Kode.gs`](src/unified/Kode.gs)) di satu nomor WA, atau dijalankan terpisah lewat **3 modul standalone** ([`src/standalone/`](src/standalone/)).

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Unified 3-in-1 Router</strong><br />
      Satu endpoint <code>doPost(e)</code> dengan urutan prioritas (insiden → panduan → shift → order) dan rate limit 3 detik per nomor.
    </td>
    <td width="50%" valign="top">
      <strong>Order Lookup + Fuzzy Search</strong><br />
      Baca multi-tab Sheets lewat 20-chunk <code>CacheService</code>, gabung status <code>Progres</code>, hitung hari kerja (Senin–Jumat), dan koreksi typo dengan <em>banded Levenshtein</em>.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Private-Only Incident Recap</strong><br />
      Parser <code>INFO INSIDEN</code> menolak pesan grup (<code>@g.us</code>) dan menyimpan laporan chat pribadi langsung ke tab 19 kolom yang sinkron dengan <a href="https://github.com/MeksWo/opsguard-monitor">opsguard-monitor</a>.
    </td>
    <td width="50%" valign="top">
      <strong>Rotating Shift &amp; Roster</strong><br />
      Ambil jadwal mingguan via GViz CSV + fallback <code>SpreadsheetApp</code> dengan parser tanggal natural Bahasa Indonesia (<code>!3 des 2026</code>, <code>!jadwal</code>, <code>!shift 1</code>).
    </td>
  </tr>
</table>

## Preview

<p align="center">
  <img src="assets/preview.png" alt="WA Ops Bot Suite — 3-Module Simulator Preview" width="100%" />
</p>

## Modul & Perintah

| Modul | File | Trigger | Ringkasan |
| :--- | :--- | :--- | :--- |
| **Unified Router** | [`src/unified/Kode.gs`](src/unified/Kode.gs) | `/`, `!`, & `INFO INSIDEN` | Router gabungan ketiga modul dengan cooldown 3 detik/user |
| **Order Lookup** | [`src/standalone/order-lookup/Kode.gs`](src/standalone/order-lookup/Kode.gs) | `/keyword, filter #hal` | Cari order, join status `Progres`, hitung hari kerja & fuzzy match |
| **Incident Recap** | [`src/standalone/incident-recap/Kode.gs`](src/standalone/incident-recap/Kode.gs) | `INFO INSIDEN` (japri) | Blokir grup `@g.us`, simpan ke `DATA_INSIDEN_<YEAR>` (`opsguard-monitor`) |
| **Shift Schedule** | [`src/standalone/shift-schedule/Kode.gs`](src/standalone/shift-schedule/Kode.gs) | `!jadwal`, `!3 des`, `!shift 1` | Baca matriks rotasi mingguan dan daftar anggota per shift |

## Alur Webhook

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/flow-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="assets/flow-light.svg" />
  <img src="assets/flow-dark.svg" alt="Webhook Routing Flow" width="100%" />
</picture>

## Konfigurasi (`Script Properties`)

Simpan key berikut di **Project Settings → Script Properties** Google Apps Script:

| Key | Modul | Contoh / Default | Keterangan |
| :--- | :--- | :--- | :--- |
| `FONNTE_TOKEN` | Semua | `your_fonnte_token` | Token API aktif dari dashboard Fonnte |
| `ORDER_SHEET_ID` | Order Lookup | `1AbC...orderSheet` | ID Spreadsheet sumber data order & tab `Progres` |
| `ORDER_DATA_TABS` | Order Lookup | `Orders` | Nama tab order dipisah koma untuk perintah `/` |
| `INCIDENT_SHEET_ID` | Incident Recap | `1AbC...incidentSheet` | ID Spreadsheet tujuan (sama dengan `opsguard-monitor`) |
| `DEFAULT_UNIT_NAME` | Incident Recap | `Tim Operasional` | Nama unit default bila tidak ditulis di chat |
| `SCHEDULE_SHEET_ID` | Shift Schedule | `1AbC...schedSheet` | ID Spreadsheet jadwal (`TEAM_GROUPS` & `WEEKLY_SCHEDULE`) |
| `ROSTER_SHEET_ID` | Shift Schedule | `1AbC...rosterSheet` | ID Spreadsheet daftar anggota per shift |
| `SCHEDULE_GROUP_TAB` / `MATRIX_TAB` | Shift Schedule | `TEAM_GROUPS` / `WEEKLY_SCHEDULE` | Nama tab grup tim dan matriks tanggal |
| `TEAM_GROUP_NO` / `NAME` | Shift Schedule | `1` / `TIM OPERASIONAL A` | Grup default untuk perintah `!` |

<details>
<summary><strong>Struktur File &amp; Data Contoh (Dummy)</strong></summary>

```text
wa-ops-bot-suite/
├── assets/
├── sample-data/
│   ├── orders_sample.csv
│   ├── progress_sample.csv
│   ├── incidents_sample.csv        # Skema 19 kolom (cocok dengan opsguard-monitor)
│   ├── shift_schedule_sample.csv
│   └── team_roster_sample.csv
├── src/
│   ├── unified/Kode.gs
│   └── standalone/
│       ├── order-lookup/Kode.gs
│       ├── incident-recap/Kode.gs
│       └── shift-schedule/Kode.gs
└── appsscript.json
```

</details>

## Cara Deploy

1. Buka [script.google.com](https://script.google.com/) dan buat project baru.
2. Salin `src/unified/Kode.gs` (untuk router 3-in-1) atau salah satu file di `src/standalone/`, beserta `appsscript.json`.
3. Isi key yang dibutuhkan di **Project Settings → Script Properties**.
4. Klik **Deploy → New deployment → Web app** (*Execute as: Me*, *Who has access: Anyone*), lalu pasang URL hasil deploy ke pengaturan Webhook di Fonnte.

---

<p align="center">
  <sub><a href="LICENSE">MIT License</a> · <a href="https://github.com/MeksWo">github.com/MeksWo</a></sub>
</p>

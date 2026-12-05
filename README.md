# WA Ops Bot Suite

Kumpulan bot webhook WhatsApp berbasis **Google Apps Script** dan **Fonnte**. Tersedia dalam dua opsi deployment: satu **unified router** ([`src/unified/Kode.gs`](src/unified/Kode.gs)) untuk satu nomor WA, atau **3 modul standalone** ([`src/standalone/`](src/standalone/)) jika ingin dipisah per layanan.

![WA Ops Bot Suite](assets/preview.png)

## Modul & Perintah

| Modul | File | Trigger | Fungsi |
| :--- | :--- | :--- | :--- |
| **Unified 3-in-1 Router** | [`src/unified/Kode.gs`](src/unified/Kode.gs) | `/`, `!`, & `INFO INSIDEN` | Gabungan ketiga modul dengan urutan prioritas (insiden → panduan → shift → order) dan rate limit 3 detik/user |
| **Order Lookup** | [`src/standalone/order-lookup/Kode.gs`](src/standalone/order-lookup/Kode.gs) | `/keyword, filter #hal` | Cari data order lintas tab via `CacheService` (20 chunk), gabung status `Progres`, hitung hari kerja (Senin–Jumat), dan koreksi typo dengan *banded Levenshtein* |
| **Incident Auto-Recap** | [`src/standalone/incident-recap/Kode.gs`](src/standalone/incident-recap/Kode.gs) | `INFO INSIDEN` (chat pribadi) | Parse laporan gangguan lalu simpan ke tab 19 kolom `DATA_INSIDEN_<YEAR>` yang tersinkron dengan [`opsguard-monitor`](https://github.com/MeksWo/opsguard-monitor) |
| **Shift Schedule** | [`src/standalone/shift-schedule/Kode.gs`](src/standalone/shift-schedule/Kode.gs) | `!jadwal`, `!3 des`, `!shift 1` | Baca jadwal rotasi mingguan dan roster anggota (GViz CSV + fallback `SpreadsheetApp`) dengan parser tanggal Bahasa Indonesia |

> **Catatan privasi Incident Auto-Recap:** parser secara eksplisit mengabaikan pesan dari grup WhatsApp (`@g.us`) dan hanya memproses laporan `INFO INSIDEN` yang dikirim lewat chat pribadi (*japri*).

## Konfigurasi (`Script Properties`)

Setel key yang dibutuhkan di **Project Settings → Script Properties** Google Apps Script:

| Key | Modul | Contoh / Default | Keterangan |
| :--- | :--- | :--- | :--- |
| `FONNTE_TOKEN` | Semua | `your_fonnte_token` | Token API aktif dari dashboard Fonnte |
| `ORDER_SHEET_ID` | Order Lookup | `1AbC...orderSheet` | ID Spreadsheet sumber data order & tab `Progres` |
| `ORDER_DATA_TABS` | Order Lookup | `Orders` | Nama tab order dipisah koma untuk perintah `/` |
| `INCIDENT_SHEET_ID` | Incident Recap | `1AbC...incidentSheet` | ID Spreadsheet tujuan (sama dengan `opsguard-monitor`) |
| `DEFAULT_UNIT_NAME` | Incident Recap | `Tim Operasional` | Nama unit default bila tidak ditulis di pesan |
| `SCHEDULE_SHEET_ID` | Shift Schedule | `1AbC...schedSheet` | ID Spreadsheet jadwal (`TEAM_GROUPS` & `WEEKLY_SCHEDULE`) |
| `ROSTER_SHEET_ID` | Shift Schedule | `1AbC...rosterSheet` | ID Spreadsheet daftar anggota per shift |
| `SCHEDULE_GROUP_TAB` / `MATRIX_TAB` | Shift Schedule | `TEAM_GROUPS` / `WEEKLY_SCHEDULE` | Nama tab grup tim dan matriks tanggal |
| `TEAM_GROUP_NO` / `NAME` | Shift Schedule | `1` / `TIM OPERASIONAL A` | Grup default untuk perintah `!` |

## Struktur File & Data Contoh

```text
wa-ops-bot-suite/
├── assets/preview.png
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

Semua CSV di `sample-data/` menggunakan data dummy.

## Cara Deploy

1. Buka [script.google.com](https://script.google.com/) dan buat project baru.
2. Pilih salah satu: salin `src/unified/Kode.gs` untuk router gabungan, atau salah satu file di `src/standalone/` sesuai kebutuhan, lalu sesuaikan `appsscript.json`.
3. Isi key yang relevan di **Project Settings → Script Properties**.
4. Deploy sebagai **Web app** (*Execute as: Me*, *Who has access: Anyone*), lalu pasang URL Web App hasil deploy sebagai Webhook URL di Fonnte.

## License

[MIT](LICENSE)

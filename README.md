<div align="center">
  <img src="assets/banner.svg" alt="WA Ops Bot Suite Banner" width="100%" />
  <br /><br />
  <p>
    <img src="https://img.shields.io/badge/Platform-Google%20Apps%20Script-059669?style=for-the-badge" alt="Platform"/>
    <img src="https://img.shields.io/badge/Gateway-Fonnte%20Webhook-10b981?style=for-the-badge" alt="Fonnte"/>
    <img src="https://img.shields.io/badge/Architecture-Unified%20%2B%203%20Standalone-0284c7?style=for-the-badge" alt="Modular"/>
    <img src="https://img.shields.io/badge/License-MIT-slate?style=for-the-badge" alt="License"/>
  </p>
  <p><strong>Modular WhatsApp Automation Suite: Order Queue Lookup, Incident Auto-Recap &amp; Rotating Shift Bot</strong></p>
</div>

## Overview

**WA Ops Bot Suite** is a production-hardened webhook automation suite built on **Google Apps Script** and **Fonnte**. Deploy either the **all-in-one router** (`src/unified/Kode.gs`) behind a single WhatsApp device, or pick any of the **three standalone microservices** (`src/standalone/*/Kode.gs`) for isolated deployments.

## Included Modules

| Module | Path | Command Prefix | Core Technical Highlights |
| :--- | :--- | :---: | :--- |
| **Unified 3-in-1 Router** | [`src/unified/Kode.gs`](src/unified/Kode.gs) | All (`/` + `!` + text) | Single webhook routing incidents -> guides -> shift -> orders with rate limiting |
| **1. Order & Queue Lookup** | [`src/standalone/order-lookup/Kode.gs`](src/standalone/order-lookup/Kode.gs) | `/` (`/[name], [filter] #2`) | Read-only multi-tab reader, 20-chunk `CacheService`, Mon–Fri workday counter, dynamic `progres` join, & **banded Levenshtein fuzzy search** |
| **2. Incident Auto-Recap** | [`src/standalone/incident-recap/Kode.gs`](src/standalone/incident-recap/Kode.gs) | Narrative / numbered text | **Private-chat-only security gate** (drops `@g.us`), parses 2 text formats into 19 columns synced with [`opsguard-monitor`](https://github.com/MeksWo/opsguard-monitor) |
| **3. Rotating Shift & Roster** | [`src/standalone/shift-schedule/Kode.gs`](src/standalone/shift-schedule/Kode.gs) | `!` (`!jadwal`, `!3 des`, `!shift 1`) | Fast CSV/GViz table fetch with `SpreadsheetApp` fallback, Indonesian natural date parser, & upcoming-Thursday auto lookup |

## Visual Preview

<div align="center">
  <img src="assets/preview.png" alt="WA Ops Bot Suite 3-Panel Preview" width="95%" />
</div>

## Project Structure

```text
wa-ops-bot-suite/
├── assets/
│   ├── banner.svg                     # Custom vector hero banner
│   └── preview.png                    # 3-panel WhatsApp demo replies (dummy payloads)
├── sample-data/
│   ├── orders_sample.csv
│   ├── progress_sample.csv
│   ├── incidents_sample.csv
│   ├── shift_schedule_sample.csv
│   └── team_roster_sample.csv
├── src/
│   ├── unified/Kode.gs                # Combined 3-in-1 webhook router
│   └── standalone/
│       ├── order-lookup/Kode.gs       # Standalone queue lookup bot
│       ├── incident-recap/Kode.gs     # Standalone private incident logger
│       └── shift-schedule/Kode.gs     # Standalone rotating shift roster bot
├── appsscript.json
├── .gitignore
├── LICENSE
└── README.md
```

## Configuration (`Script Properties`)

Configure the following keys under **Project Settings → Script Properties** in Google Apps Script (zero secrets are committed to this repository):

| Property Key | Required For | Example / Default | Description |
| :--- | :--- | :--- | :--- |
| `FONNTE_TOKEN` | All Modules | `your_fonnte_device_token` | Active Fonnte API token for sending WhatsApp replies |
| `ORDER_SHEET_ID` | Order Lookup | `1AbC...orderSheet` | Read-only Spreadsheet ID for order/queue lookup |
| `ORDER_DATA_TABS` | Order Lookup | `Orders` | Comma-separated sheet names containing main order rows |
| `INCIDENT_SHEET_ID` | Incident Recap | `1AbC...incidentSheet` | Target Spreadsheet ID (syncs with `opsguard-monitor`!) |
| `DEFAULT_UNIT_NAME` | Incident Recap | `Tim Operasional` | Fallback unit label when omitted from chat text |
| `SCHEDULE_SHEET_ID` | Shift Schedule | `1AbC...schedSheet` | Spreadsheet holding `TEAM_GROUPS` & `WEEKLY_SCHEDULE` |
| `ROSTER_SHEET_ID` | Shift Schedule | `1AbC...rosterSheet` | Spreadsheet listing numbered member assignments per shift |
| `SCHEDULE_GROUP_TAB` | Shift Schedule | `TEAM_GROUPS` | Tab mapping group number -> team name |
| `SCHEDULE_MATRIX_TAB` | Shift Schedule | `WEEKLY_SCHEDULE` | Rotating weekly schedule matrix tab |
| `TEAM_GROUP_NO` | Shift Schedule | `1` | Fixed team/group ID tracked by this bot instance |
| `TEAM_GROUP_NAME` | Shift Schedule | `TIM OPERASIONAL A` | Fallback team display label |

## Sample Data

- [`sample-data/orders_sample.csv`](sample-data/orders_sample.csv) & [`progress_sample.csv`](sample-data/progress_sample.csv) — Order + joined progress tabs
- [`sample-data/incidents_sample.csv`](sample-data/incidents_sample.csv) — 19-column incident target schema (compatible with `opsguard-monitor`)
- [`sample-data/shift_schedule_sample.csv`](sample-data/shift_schedule_sample.csv) & [`team_roster_sample.csv`](sample-data/team_roster_sample.csv) — Rotating schedule & team roster

## Architecture

```mermaid
flowchart TB
    WA["WhatsApp Users / Groups"] -->|"Webhook POST JSON"| FN["Fonnte Gateway"]
    FN -->|"doPost(e)"| UNI["src/unified/Kode.gs (Or Standalone Modules)"]
    UNI -->|"Private Report (INFO INSIDEN / Numbered)"| M2["Module 2: Incident Auto-Recap"]
    UNI -->|"!jadwal / !12 nov / !shift N"| M3["Module 3: Rotating Shift Reader"]
    UNI -->|"/keyword, filter #page"| M1["Module 1: Order Lookup + Fuzzy Match"]
    M1 -->|"Chunked Cache (20x95KB) + Progress Join"| S1["Google Sheets (Orders + Progres)"]
    M2 -->|"19-Col Append -> DATA_INSIDEN_YYYY"| S2["Google Sheets (OpsGuard Monitor)"]
    M3 -->|"CSV / GViz Fetch + App Fallback"| S3["Google Sheets (Schedule + Roster)"]
```

## Deployment Guide

### Option A — Google Apps Script Editor
1. Create a new Google Spreadsheet (optional for client-side tools) and note its ID/URL.
2. Open [script.google.com](https://script.google.com/) and create a **New Project**.
3. Copy the source files from `src/` into matching files (`Kode.gs` / `.html`) and replace `appsscript.json` if needed (View → Show manifest file).
4. Add required keys under **Project Settings → Script Properties**.
5. Run an initialization/check function once to authorize Google Workspace permissions.
6. Click **Deploy → New deployment → Web app** (*Execute as: Me*, *Who has access: Anyone* or organization users).

### Option B — Using `clasp` CLI
```bash
git clone https://github.com/MeksWo/wa-ops-bot-suite.git
cd wa-ops-bot-suite
npm install -g @google/clasp
clasp login
clasp create --type webapp --title "WA Ops Bot Suite" --rootDir src
clasp push
clasp deploy
```

## Security & Privacy Notice

- This repository is a **clean, white-labeled portfolio template**.
- No real Spreadsheet IDs, API tokens, coordinates, staff records, or customer PII are stored in the codebase.
- All runtime secrets and environment settings live exclusively inside `PropertiesService.getScriptProperties()`.
- All datasets inside `sample-data/` are **100% synthetic** demo records.

## License

Released under the [MIT License](LICENSE) · Copyright © 2026 **Apmaus** ([github.com/MeksWo](https://github.com/MeksWo)).

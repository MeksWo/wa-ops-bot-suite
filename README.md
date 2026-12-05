<div align="center">
  <img src="assets/banner.svg" alt="WA Ops Bot Suite Banner" width="100%" />
  <br /><br />
  <p>
    <img src="https://img.shields.io/badge/Google%20Apps%20Script-059669?style=for-the-badge&logo=google&logoColor=white" alt="Apps Script"/>
    <img src="https://img.shields.io/badge/WhatsApp%20%2B%20Fonnte-10b981?style=for-the-badge&logo=whatsapp&logoColor=white" alt="WhatsApp"/>
    <img src="https://img.shields.io/badge/Unified%20%2B%203%20Standalone-0284c7?style=for-the-badge" alt="Modular"/>
    <img src="https://img.shields.io/github/v/release/MeksWo/wa-ops-bot-suite?style=for-the-badge&color=34d399&label=Release" alt="Release"/>
    <img src="https://img.shields.io/github/license/MeksWo/wa-ops-bot-suite?style=for-the-badge&color=475569&label=License" alt="License"/>
  </p>
  <p><strong>Modular WhatsApp Automation Suite: Order Queue Lookup, Private Incident Auto-Recap &amp; Rotating Shift Bot</strong></p>
</div>

<p align="center">
  [Overview](#overview) &nbsp;&bull;&nbsp;
  [Features](#key-features) &nbsp;&bull;&nbsp;
  [Preview](#visual-preview) &nbsp;&bull;&nbsp;
  [Modules](#included-modules) &nbsp;&bull;&nbsp;
  [Architecture](#architecture) &nbsp;&bull;&nbsp;
  [Configuration](#configuration) &nbsp;&bull;&nbsp;
  [Deployment](#deployment-guide) &nbsp;&bull;&nbsp;
  [More Projects](#more-projects)
</p>

---

## Overview

**WA Ops Bot Suite** is a production-hardened webhook automation suite built on **Google Apps Script** and **Fonnte**. Deploy the **all-in-one router** ([`src/unified/Kode.gs`](src/unified/Kode.gs)) behind one WhatsApp number, or deploy any of the **three standalone microservices** ([`src/standalone/`](src/standalone)) independently—both share differentially verified parity.

> [!IMPORTANT]
> **Privacy Gate on Group Chats:** The Incident Auto-Recap parser strictly ignores WhatsApp group messages (`@g.us`) and only saves structured `INFO INSIDEN` reports sent via private chat (*japri*), preventing accidental leakage into shared channels.

## Key Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h4>🔀 Unified 3-in-1 Webhook Router</h4>
      <p>Single Apps Script webhook (`src/unified/Kode.gs`) prioritizing private incident logs, help guides, rotating `!` shift commands, and `/` order lookups with per-user cooldown rate limiting.</p>
    </td>
    <td width="50%" valign="top">
      <h4>🔎 Order Lookup + Fuzzy Search</h4>
      <p>Reads multi-tab Sheets via 20-chunk `CacheService`, joins live `progres` statuses, counts Mon–Fri business days, and recovers typos using **banded Levenshtein distance**.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>🔒 Private-Only Incident Auto-Recap</h4>
      <p>Security-gated parser that drops group `@g.us` messages automatically and saves parsed private chat incidents straight into `DATA_INSIDEN_<YEAR>` shared with [`opsguard-monitor`](https://github.com/MeksWo/opsguard-monitor).</p>
    </td>
    <td width="50%" valign="top">
      <h4>📅 Weekly Rotating Shift & Roster</h4>
      <p>Combines fast CSV/GViz fetches (`UrlFetchApp`) with `SpreadsheetApp` fallback and parses Indonesian natural date queries (`!3 des 2026`, `!jadwal`, `!shift 1`).</p>
    </td>
  </tr>
</table>

## Included Modules

| Module | File Path | Trigger Syntax | Core Engineering Highlights |
| :--- | :--- | :---: | :--- |
| **Unified 3-in-1 Router** | [`src/unified/Kode.gs`](src/unified/Kode.gs) | All (`/` + `!` + text) | Priority dispatcher (incidents → guides → shift → orders) with 3s rate limit |
| **1. Order Lookup Bot** | [`src/standalone/order-lookup/Kode.gs`](src/standalone/order-lookup/Kode.gs) | `/query, filter #page` | 20-chunk `CacheService`, Mon–Fri workday counter, dynamic join & Levenshtein match |
| **2. Incident Auto-Recap** | [`src/standalone/incident-recap/Kode.gs`](src/standalone/incident-recap/Kode.gs) | Private narrative / list | `@g.us` group drop guard + 19-col sync into [`opsguard-monitor`](https://github.com/MeksWo/opsguard-monitor) |
| **3. Rotating Shift Bot** | [`src/standalone/shift-schedule/Kode.gs`](src/standalone/shift-schedule/Kode.gs) | `!jadwal`, `!3 des`, `!shift 1` | GViz CSV reader + `SpreadsheetApp` fallback & Indonesian natural date parser |

## Visual Preview

<div align="center">
  <img src="assets/preview.png" alt="WA Ops Bot Suite Studio Preview" width="96%" />
  <br />
  <sub><em>Simulated Fonnte webhook replies across all three bot modules rendered inside a unified dark studio showcase.</em></sub>
</div>

## Architecture

```mermaid
flowchart TB
    classDef wa fill:#022c22,stroke:#34d399,color:#ecfdf5,stroke-width:1.5px;
    classDef router fill:#0f172a,stroke:#38bdf8,color:#f8fafc,stroke-width:1.5px;
    classDef mod fill:#1e293b,stroke:#fbbf24,color:#fef3c7,stroke-width:1.5px;
    classDef sheet fill:#1e1b4b,stroke:#818cf8,color:#e0e7ff,stroke-width:1.5px;

    WA["WhatsApp Users / Groups"]:::wa -->|"POST Webhook JSON"| FN["Fonnte API Gateway"]:::router
    FN -->|"doPost(e)"| UNI["unified/Kode.gs (or Standalone)"]:::router
    UNI -->|"Private Only (Drops @g.us)"| M2["Module 2: Incident Auto-Recap"]:::mod
    UNI -->|"!jadwal / !3 des / !shift 1"| M3["Module 3: Shift & Roster Reader"]:::mod
    UNI -->|"/keyword, filter #page"| M1["Module 1: Order Lookup + Fuzzy"]:::mod
    M1 -->|"Chunked Cache + Progress Join"| S1["Orders Spreadsheet"]:::sheet
    M2 -->|"19-Col Sync -> DATA_INSIDEN_YYYY"| S2["OpsGuard Monitor Sheet"]:::sheet
    M3 -->|"CSV / GViz + Sheet Fallback"| S3["Schedule & Roster Sheets"]:::sheet
```

## Configuration

Configure the following keys under **Project Settings → Script Properties** in Google Apps Script (zero secrets or credentials are committed to this repository):

| Property Key | Module | Example / Default | Description |
| :--- | :--- | :--- | :--- |
| `FONNTE_TOKEN` | All | `your_fonnte_token` | Active Fonnte API token stored safely in `Script Properties` |
| `ORDER_SHEET_ID` | Order Lookup | `1AbC...orderSheet` | Read-only Spreadsheet ID containing orders & `Progres` tabs |
| `ORDER_DATA_TABS` | Order Lookup | `Orders` | Comma-separated sheet names searched on `/` commands |
| `INCIDENT_SHEET_ID` | Incident Recap | `1AbC...incidentSheet` | Target Spreadsheet ID (syncs with `opsguard-monitor`!) |
| `DEFAULT_UNIT_NAME` | Incident Recap | `Tim Operasional` | Fallback team unit name when omitted in chat text |
| `SCHEDULE_SHEET_ID` | Shift Schedule | `1AbC...schedSheet` | Spreadsheet holding `TEAM_GROUPS` & `WEEKLY_SCHEDULE` |
| `ROSTER_SHEET_ID` | Shift Schedule | `1AbC...rosterSheet` | Spreadsheet listing numbered member assignments per shift |
| `SCHEDULE_GROUP_TAB` / `MATRIX_TAB` | Shift Schedule | `TEAM_GROUPS` / `WEEKLY_SCHEDULE` | Tab names for team lookup & date columns |
| `TEAM_GROUP_NO` / `NAME` | Shift Schedule | `1` / `TIM OPERASIONAL A` | Default team tracked by `!` commands |

## Project Files & Sample Data

<details>
<summary><strong>Project Directory Structure</strong></summary>

```text
wa-ops-bot-suite/
├── assets/
│   ├── banner.svg                     # Animated dark-glassmorphism hero banner
│   └── preview.png                    # Studio-framed 3-panel WhatsApp simulator
├── sample-data/
│   ├── orders_sample.csv
│   ├── progress_sample.csv
│   ├── incidents_sample.csv
│   ├── shift_schedule_sample.csv
│   └── team_roster_sample.csv
├── src/
│   ├── unified/Kode.gs                # Combined 3-in-1 webhook router (differential tested)
│   └── standalone/
│       ├── order-lookup/Kode.gs       # Standalone order lookup bot
│       ├── incident-recap/Kode.gs     # Standalone private-only incident logger
│       └── shift-schedule/Kode.gs     # Standalone rotating shift roster bot
├── appsscript.json
├── .gitignore
├── LICENSE
└── README.md
```

</details>

<details>
<summary><strong>Sample Data Preview (100% Synthetic)</strong></summary>

- [`sample-data/orders_sample.csv`](sample-data/orders_sample.csv) & [`progress_sample.csv`](sample-data/progress_sample.csv) — Order + live progress join tabs
- [`sample-data/incidents_sample.csv`](sample-data/incidents_sample.csv) — 19-column incident target schema (compatible with `opsguard-monitor`)
- [`sample-data/shift_schedule_sample.csv`](sample-data/shift_schedule_sample.csv) & [`team_roster_sample.csv`](sample-data/team_roster_sample.csv) — Weekly rotation matrix & shift roster

| Module | Source File | Sample Trigger | Expected Result |
| :--- | :--- | :--- | :--- |
| Order Lookup | [`src/standalone/order-lookup/Kode.gs`](src/standalone/order-lookup/Kode.gs) | `/nusantara, instalasi #1` | Formatted order details + business-day age + progress status |
| Incident Auto-Recap | [`src/standalone/incident-recap/Kode.gs`](src/standalone/incident-recap/Kode.gs) | `INFO INSIDEN` (Private Chat) | Appends 19-col row to `DATA_INSIDEN_2026` + WhatsApp confirmation |
| Shift Schedule | [`src/standalone/shift-schedule/Kode.gs`](src/standalone/shift-schedule/Kode.gs) | `!3 des 2026` | Rotating shift slot & numbered member assignments |

</details>

## Deployment Guide

<details>
<summary><strong>Option A — Google Apps Script Editor (No CLI Required)</strong></summary>

1. Create a new Google Spreadsheet (optional for purely client-side apps) and copy its Sheet ID / URL.
2. Open [script.google.com](https://script.google.com/) and create a **New Project**.
3. Copy the source files from `src/` into matching files (`Kode.gs` / `.html`), and replace `appsscript.json` if needed (*Project Settings → Show "appsscript.json" manifest file*).
4. Add required runtime configuration keys under **Project Settings → Script Properties**.
5. Run an initialization check function once to grant Google Workspace permissions.
6. Click **Deploy → New deployment → Web app** (*Execute as: Me*, *Who has access: Anyone* or organization users).

</details>

<details>
<summary><strong>Option B — Deploying via <code>clasp</code> CLI</strong></summary>

```bash
git clone https://github.com/MeksWo/wa-ops-bot-suite.git
cd wa-ops-bot-suite
npm install -g @google/clasp
clasp login
clasp create --type webapp --title "WA Ops Bot Suite" --rootDir src
clasp push
clasp deploy
```

</details>

> [!NOTE]
> **Security & Privacy Guarantee:** Every repository in this portfolio is a sanitized, white-labeled open-source template containing **zero** internal company names, production Spreadsheet IDs, private tokens, employee records, or PII. All `sample-data/` datasets are 100% synthetic.

## More Projects

Part of the **Operations & Automation Portfolio** engineered by **[Apmaus](https://github.com/MeksWo)**:

| Repository | Overview | Core Stack |
| :--- | :--- | :--- |
| [**AttendGeo**](https://github.com/MeksWo/attendgeo) | Geofenced attendance portal with live selfie capture & fail-closed RBAC | `Apps Script · Haversine · Tailwind` |
| [**OpsGuard Monitor**](https://github.com/MeksWo/opsguard-monitor) | 19-column operational incident logbook, downtime analytics & GIS map | `Apps Script · Chart.js · Leaflet` |
| [**InspectDoc BA**](https://github.com/MeksWo/inspectdoc-ba) | Facility inspection checklists, 3x canvas signatures & 2-page A4 PDF engine | `Apps Script · Drive · A4 PDF` |
| [**SheetPulse Analytics**](https://github.com/MeksWo/sheetpulse-analytics) | 100% browser-side Excel/CSV classification & automatic kit BOM calculator | `SheetJS · Chart.js · Vanilla JS` |
| **WA Ops Bot Suite** *(Current)* | Modular WhatsApp webhook router (Order lookup, Incident recap & Shift roster) | `Apps Script · Fonnte · NLP` |

---

<div align="center">
  <sub>Released under the <a href="LICENSE">MIT License</a> &middot; Engineered by <a href="https://github.com/MeksWo"><strong>Apmaus</strong></a></sub>
</div>

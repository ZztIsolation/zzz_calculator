# ZZZ Calculator

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Live Site](https://img.shields.io/badge/Live-zzzcaculator.top-2563eb.svg)](https://zzzcaculator.top)
[![Companion Scanner](https://img.shields.io/badge/Scanner-2.0.1%20%7C%20Helper%201.4.0-059669.svg)](https://github.com/ZztIsolation/ZZZ-Scanner.Next)

Open-source web workbench for *Zenless Zone Zero* agent panels, whitebox damage breakdowns, and Drive Disc build optimization. All calculation and optimization run locally in your browser; no account or inventory data is uploaded to a server.

**[Try online at zzzcaculator.top](https://zzzcaculator.top)** · **[简体中文](README.zh-CN.md)** · **[ZZZ Scanner Next](https://github.com/ZztIsolation/ZZZ-Scanner.Next)**

## Highlights

- **Local-first calculation and privacy**: Panel math and multi-threaded (Web Worker) Drive Disc optimization run entirely in the browser. Accounts, Drive Discs, and loadouts stay in local IndexedDB (`zzz-calculator-user-store`) with localStorage fallback.
- **Detailed combat modeling with whitebox breakdown**: Covers 33 playable agents with skill rotations, Mindscape Cinema, Potential Vision, in-combat stat conversions, teammate buffs, and per-multiplier damage inspection — backed by automated regression suites.
- **Three game data import paths**: Import via **Enka.Network showcase UID**, **native packet capture** (Helper `1.4.0` + capture engine `1.0.3`, zero game injection), or **high-speed local OCR scanning** (Scanner `2.0.1`, ~5 discs/s at 1080p DXGI).
- **Multi-account isolation and safe imports**: Separate inventories per account, non-destructive partial or canceled scans that keep unscanned Drive Discs intact, and undo/recovery support on import.

## Interface preview

### Workbench, optimizer results, and damage whitebox

![ZZZ Calculator Workbench Preview](docs/assets/workbench-preview.png)

### Unified Drive Disc optimization constraints

![ZZZ Calculator Optimizer Conditions Preview](docs/assets/optimizer-conditions-preview.png)

## Quick start (players)

1. Open **[zzzcaculator.top](https://zzzcaculator.top)** in a desktop or mobile browser.
2. Import your Drive Discs and builds via **Showcase (`/import`)** with your UID, or open **Drive Discs (`/discs`)** to import from the game using **[ZZZ Scanner Next](https://github.com/ZztIsolation/ZZZ-Scanner.Next)** (packet capture or OCR) or JSON files.
3. Choose an agent, W-Engine, teammates, and rotation on the **Workbench (`/`)**, set main-stat/minimum-stat/4-piece filters in **Optimization Settings**, and run the optimizer.

## Recent updates

- **2026-12-26 — Scanner 2.0.1**  Scans spend less time waiting for Drive Disc details and scroll less often. These speed improvements apply to the local game client at 1920×1080 with 100% display scaling and DXGI capture.
- **2026-12-23 — Account switching, scans, and optimizer results**  Switching accounts clears the previous account’s damage and stats from the workbench. Incomplete scans keep unscanned Drive Discs. If an import succeeds but the page fails to refresh, select “重新加载” (Reload) to refresh without importing again. Fixed a rounding issue that could show a saved optimal build as 99.9% of the best score.
- **2026-12-20 to 2026-12-21 — Drive Disc optimization settings**  Adjust main stats, minimum out-of-combat stats, and 4-piece set effects in one window. Builds that meet a minimum exactly now pass that filter. Switching 4-piece effects to manual mode no longer activates old settings. Soldier 0 - Anby and Grace Howard now allow any additional 2-piece set by default.
- **2026-12-20 — Soldier 0 - Anby and Grace Howard with v3.4 Potential Vision and fixed Pulse Abloom**  Soldier 0 - Anby (Electric Attack, in-combat CRIT DMG to Aftershock CRIT DMG conversion, P1–P6 Potential Vision, and Severed Innocence binding) and Grace Howard (Electric Anomaly, P1–P6 Potential Vision, Shock DMG bonus, and fixed 357% Pulse Grenade Abloom) are now available for calculation and Drive Disc optimization (33 visible agents), with teammate buffs and Enka import mappings.
- **2026-12-20 — Teammate buffs scale with Mindscape Cinema**  Robin, Lucia, Astra Yao, and Remielle now use the maximum skill level for their Mindscape, including on imported builds. M0–2 use level 12, M3–4 use level 14, and M5–6 use level 16. Robin’s M6 DEF bonus now caps at 920, or 1,150 with her 25% boost active. If you added a custom DEF buff to make up the difference, remove it to avoid counting it twice.

Older release and implementation history is in the [archived summaries](docs/archive) and the [current changelog](docs/changelog.md).

## Architecture

- `core/`: portable calculation, normalization, validation and optimizer logic.
- `webapp/`: Vue 3 UI, browser stores, Worker adapters and local import/maintenance flows.
- `backend/`: catalog/API/static serving, local maintenance, Enka proxy and operational endpoints.
- `data/`: authored catalogs and source fixtures. Browser-owned accounts, Drive Discs, loadouts and calculation selections use IndexedDB `zzz-calculator-user-store` with the existing localStorage fallback.
- `webapp/public/`: committed images and generated thumbnails; production serves them without runtime image processing.

The authoritative model rules live in [docs/modeling.md](docs/modeling.md). New agent work follows [docs/character-authoring-guide.md](docs/character-authoring-guide.md), and durable acceptance behavior lives in [docs/regression-contract.md](docs/regression-contract.md).

## Requirements and installation

- Node.js 20 or newer.
- Install root dependencies and WebApp dependencies as required by the checked-in lockfiles:

```bash
npm install
npm --prefix webapp ci
```

## Run locally

```bash
npm run build:webapp
PORT=8787 npm run serve
```

On Windows PowerShell use `$env:PORT='8787'; npm run serve`. Readiness is the listener followed by HTTP 200 for `/` and `/api/health` with `ok: true` and service `zzz_calculator`.

## Routes and data boundaries

- `/` is the Workbench; `/discs`, `/accounts`, `/import` and `/settings` are Vue routes.
- `/maintenance` is available only when maintenance is enabled. `/internal/scans` is a protected operational route.
- `/api/health`, `/api/meta`, `/api/catalog` and `/api/app-config` are normal service/catalog endpoints.
- `/api/calculate/*`, `/api/analysis/*` and `/api/optimize/*` are development/verification interfaces and return 403 in production; calculation runs in the browser.
- Retired `/api/accounts*` and `/api/user-drive-discs*` routes return 410; user data is browser-local. Enka showcase access is separately runtime-gated.

Deployments preserve the public origin `https://zzzcaculator.top`, browser storage keys and stores. Local maintenance edits authored JSON and does not itself commit or deploy a catalog.

## Tests and builds

```bash
npm test
npm run test:webapp
npm run test:layout
npm run build:webapp
npm run build:server
npm run build:pages
```

Run focused character, formula, maintenance or optimizer scripts from `package.json` when only one behavior changes. `npm run test:layout` includes a build and checks desktop, zoomed desktop and mobile containers with Chromium.

## Production deployment

`main` CI verifies and publishes an immutable exact-SHA artifact. Production is promoted only by the owner-dispatched **Promote deploy** workflow with `force=false`; it is never deployed by a normal push to `main`. Use [the production runbook](docs/production-deployment-runbook.md), [the control-plane documentation](deploy/production/README.md) and [the recovery guide](deploy/production/RECOVERY.md). Legacy Pages is a manual fallback via `npm run build:pages` and `.github/workflows/pages.yml`.

## Scanner integration

The current published line is ZZZ Scanner Next `2.0.1`, Helper `1.4.0` (protocol v5, supporting native PktMon packet capture engine `1.0.3` and OCR scanning; both OCR and capture require Helper `1.4.0`+, while legacy Helper `1.3.1` keeps the protocol v4 upgrade path), with schema-v3 scanner manifests and schema-v1 helper/capture manifests. Other display or capture settings retain the 1.0.54 scan path. The browser keeps calculator data local; Helper handles the `zzz-scanner://` bridge and package lifecycle. Current support, hashes, download URLs and compatibility come from `config/scanner-manifest.json`, `config/helper-manifest.json`, `config/capture-manifest.json` and the [ZZZ-Scanner.Next repository](https://github.com/ZztIsolation/ZZZ-Scanner.Next). The [1.0.43 evidence](docs/archive/scanner-integration-1.0.43.md) is historical only.

## Third-party services and acknowledgements

Showcase Data Import uses the public Zenless Zone Zero Character Showcase API provided by [Enka.Network](https://enka.network/). We acknowledge the [Enka Network API documentation](https://github.com/EnkaNetwork/API-docs/blob/master/docs/zzz/api.md) and its [upstream repository](https://github.com/EnkaNetwork/API-docs). The generated local mapping records its source revision in `data/enka_zzz_mapping.json`.

ZZZ Calculator is independent and is not affiliated with or endorsed by Enka.Network or HoYoverse. Public upstream access does not by itself grant redistribution rights; confirm the API-docs-derived mapping's terms before production use.

## Documentation

- [Documentation index](docs/README.md): task-oriented index of all current specifications, character notes, deployment guides, and archived evidence.

All calculator models, public data, frontend/backend code, examples, tests and release scripts are maintained in this repository. See [AGENTS.md](AGENTS.md) for the project entry point used by coding assistants.

## License

The original source code in this repository is licensed under the [MIT License](LICENSE).

Game assets included in this repository (such as images and icons under `webapp/public/assets/`), character/item names, and original game data remain the property of HoYoverse / miHoYo and are not covered by the MIT License. See [Third-party services and acknowledgements](#third-party-services-and-acknowledgements) above for Enka.Network upstream mapping and third-party redistribution boundaries.

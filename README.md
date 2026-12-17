# ZZZ Calculator

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

ZZZ Calculator is a Vue 3 and shared-core tool for Zenless Zone Zero agent panels, damage snapshots, Drive Disc optimization, local inventory and Scanner imports. Calculation and optimization run in the browser; the Node service provides catalogs, static assets, local maintenance and bounded integrations.

Language: [简体中文](README.zh-CN.md)

## Upload Update Summaries

- **2026-12-16 — Site-wide v3.1 UI/UX unification, 3-column workbench & 4-step modal redesign, default dual-mode packet capture, and cross-account isolation**: upgraded the Workbench to a `1580px` zero-jump 3-column layout with viewport-adaptive vertical breathing (including inline pure-Luminescence Step 4 controls and manual-disc swap indicators), redesigned the 4-step relay modals (avatar-grid agent selector, official specialty-icon W-Engine popover, 3-column simultaneous team editor, 3-card master-detail Environment Buffs, embedded Chinese skill catalog, and full-width custom rotation table), unified all user-facing Buff and 4pc coverage inputs to `0%–100%` (keeping `0–1` storage), and established light/dark semantic tokens with global `tabular-nums`; calibrated 1-decimal enemy defense (`952.8 / 476.4 / 1588`) with automatic Boss target linking, upgraded the `1–12` gap-free damage white-box grid with floating popovers, `1:1` portraits, and 32 circular Drive Disc icons; enabled `packetCaptureUiEnabled` dual-mode game import by default across environments, added the topbar quick account switcher, redesigned `/discs` (top segmented single-scroll, multi-set filtering, `?open=import` modal auto-open), `/import` (explicit Enka showcase limitation notice routing full-inventory reading to `/discs?open=import`, avatar-rich previews, race-proof single-account JSON panel, dual undo strip, and collapsible merged synced-agent summary), `/accounts` (inline rename and 0-disc `/discs` routing), and `/settings` (theme segmented control, unified backup card, cached/default scanner storage path with copy button, and wrong-entry JSON classification guidance), hardened cross-tab account/optimizer isolation and empty-disc snapshot overwrite guards, and modularized heavy modals with on-demand lazy loading plus CDN-first SHA-256 cached `build:pages`.
- **2026-12-11 — Native packet-capture import, teammate Buff sync, compact Drive Disc presets, and hardening**: dark-launched Windows native PktMon packet-capture dual-mode import with Helper 1.4.0 protocol v5 (kept behind `PACKET_CAPTURE_UI_ENABLED` with OCR as default), adding capture-integrity overwrite locking, unified `datamine` + `nap` hot-updates, multi-tab task isolation, unequipped-disc loadout cleanup, and `localStorage` fallback quota compaction; guarded game-ID mappings across all 34 visible teammates (including `1621 -> roxy`), auto-synced teammate Buffs in the workbench, enabled lossless Class-A teammate snapshot round-trips, redesigned `/discs` presets with collapsible summary rows and filters, polished `/import`'s snapshot panel, and refreshed `webapp/package-lock.json` with complete cross-platform optional dependencies for npm 11 `npm ci`.
- **2026-12-11 — Unhide v3.4 Phase 1 Defense Battle Field Buffs as default display**: removed `hidden: true` from the three v3.4 Phase 1 Shiyu Defense Field Buffs (`熔锋焚胄`, `燎火连环`, `罡风破阵`) in `data/combat_buffs.json` (visible Field Buffs 63→66 while keeping the 12 upcoming v3.4 Phase 2/3 entries hidden), making Defense Battle 3.4 Phase 1 the default Field Buff period in the picker while keeping Critical Assault 3.4 Phase 1 selectable right below it.
- **2026-12-09 — Full catalog audit fixes (Koleda potential, teammates, W-Engines, Drive Discs, Field Buffs & Bosses)**: fixed Koleda potential `lacerationDmg`, Liuyin double-counted stun vulnerability, Youye `15%` typo, Orphie/Velina energy floor precision, W-Engine buildup/energy/target/selfBuff errors, 4pc `outOfCombatAtk` basis on 4 legacy sets, Swing Jazz team Buff, Yunkui Tales 3-stack threshold, and Field/Boss encounter discrepancies (Shana, Typhon stacks, Phaethon 3.0, Girtablullu 3.1, Ye Shiyuan stun guard).
- **2026-12-09 — All-agent Drive Disc optimizer correctness, safety, and speedup**: fixed Burnice skill-targeted dynamic damage double-counting, Velina C1+ release inherited modifier parity, backtracking floating-point drift, minimum-panel pruning failures, and non-monotonic pruning safety guards; enabled compiled scalar kernels for all 23 agents and eliminated false suffix pruning, bringing 234k-combination single-threaded optimization to 0.07–0.53s (up to 500x+ faster) with exact brute-force Top-10 parity.

Older release and implementation history is in the [archived summaries](docs/archive) and the [current changelog](docs/changelog.md).

## Architecture

- `core/`: portable calculation, normalization, validation and optimizer logic.
- `webapp/`: Vue UI, browser stores, Worker adapters and local import/maintenance flows.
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

The current published line is ZZZ Scanner Next `1.0.53`, Helper `1.4.0` (protocol v5, supporting native PktMon packet capture engine `1.0.3` and OCR scanning; OCR minimum Helper remains `1.3.1`), with schema-v3 scanner manifests and schema-v1 helper/capture manifests. Scanner 1.0.53 adds the Version 3.4 Drive Disc set names (Monument of the Star and Bloodwing Nocturne) on top of 1.0.52's selection-anchor baseline confirmation. The browser keeps calculator data local; Helper handles the `zzz-scanner://` bridge and package lifecycle. Current support, hashes, download URLs and compatibility come from `config/scanner-manifest.json`, `config/helper-manifest.json`, `config/capture-manifest.json` and the [ZZZ-Scanner.Next repository](https://github.com/ZztIsolation/ZZZ-Scanner.Next). The [1.0.43 evidence](docs/archive/scanner-integration-1.0.43.md) is historical only.

## Third-party services and acknowledgements

Showcase Data Import uses the public Zenless Zone Zero Character Showcase API provided by [Enka.Network](https://enka.network/). We acknowledge the [Enka Network API documentation](https://github.com/EnkaNetwork/API-docs/blob/master/docs/zzz/api.md) and its [upstream repository](https://github.com/EnkaNetwork/API-docs). The generated local mapping records its source revision in `data/enka_zzz_mapping.json`.

ZZZ Calculator is independent and is not affiliated with or endorsed by Enka.Network or HoYoverse. Public upstream access does not by itself grant redistribution rights; confirm the API-docs-derived mapping's terms before production use.

## Documentation

- [Documentation index](docs/README.md): task-oriented index of all current specifications, character notes, deployment guides, and archived evidence.

All calculator models, public data, frontend/backend code, examples, tests and release scripts are maintained in this repository. See [AGENTS.md](AGENTS.md) for the project entry point used by coding assistants.

## License

The original source code in this repository is licensed under the [MIT License](LICENSE).

Game assets included in this repository (such as images and icons under `webapp/public/assets/`), character/item names, and original game data remain the property of HoYoverse / miHoYo and are not covered by the MIT License. See [Third-party services and acknowledgements](#third-party-services-and-acknowledgements) above for Enka.Network upstream mapping and third-party redistribution boundaries.

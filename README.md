# ZZZ Calculator

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

ZZZ Calculator is a Vue 3 and shared-core tool for Zenless Zone Zero agent panels, damage snapshots, Drive Disc optimization, local inventory and Scanner imports. Calculation and optimization run in the browser; the Node service provides catalogs, static assets, local maintenance and bounded integrations.

Live site: [zzzcaculator.top](https://zzzcaculator.top) · Language: [简体中文](README.zh-CN.md)

## Recent updates

- **2026-12-25 — Rina, Kafka, and Nicole shared support mechanics (pending release)** Eight teammate buffs now reference shared definitions. Rina’s potential penetration and ATK/DEF conversion use the same effective coverage. Kafka’s teammate Shock extension starts disabled and lets users declare its source while retaining saved selections.
- **2026-12-25 — Qianxia and Youye shared support mechanics (pending release)** Their 11 teammate Buffs now consume main-agent shared definitions. Qianxia’s M6 guaranteed CRIT stays event-targeted and off the global panel; Youye’s team scaling keeps its current out-of-combat Anomaly Proficiency boundary.
- **2026-12-25 — More shared support mechanics (pending release)** Soukaku, Pan Yinhu, and Caesar now reference shared main-agent and teammate definitions. Pan Yinhu’s M1 follows Stupefaction uptime; Soukaku’s Ice damage remains independent of Vortex ATK.
- **2026-12-24 — Support buffs (pending release)** Robin and Astra Yao now use their selected Special Attack level when built as the main agent. Astra Yao’s M2 shares the Core Passive’s ATK input and uptime. Zhao’s M2 grants 20% ATK to herself and 15% to other agents.
- **2026-12-23 — Thirteen more main agents, including Rina and Kafka (pending release)**  Calculate damage and optimize Drive Discs for Nicole, Soukaku, Lucy, Pan Yinhu, Zhao, Caesar, Robin, Lucia, Qianxia, Astra Yao, Yuzuha, Rina and Kafka; each defaults to one stunned Ultimate. Their teammate buffs still work and no longer double-count when the same agent is the main agent. Lucy's teammate Cheer On can follow her initial ATK (default still +600). Pan Yinhu's signature W-Engine now boosts only EX Special Attacks and Ultimates. Kafka is also new as a teammate, including her Disorder stun vulnerability; as the main agent, her default damage includes the Polarized Disorder triggered by her Ultimate.
- **2026-12-23 — Account switching, scans, and optimizer results**  Switching accounts clears the previous account’s damage and stats from the workbench. Incomplete scans keep unscanned Drive Discs. If an import succeeds but the page fails to refresh, select “重新加载” (Reload) to refresh without importing again. Fixed a rounding issue that could show a saved optimal build as 99.9% of the best score.
- **2026-12-20 to 2026-12-21 — Drive Disc optimization settings**  Adjust main stats, minimum out-of-combat stats, and 4-piece set effects in one window. Builds that meet a minimum exactly now pass that filter. Switching 4-piece effects to manual mode no longer activates old settings. Soldier 0 - Anby and Grace Howard now allow any additional 2-piece set by default.
- **2026-12-20 — Soldier 0 - Anby and Grace Howard with v3.4 Potential Vision and fixed Pulse Abloom**  Soldier 0 - Anby (Electric Attack, in-combat CRIT DMG to Aftershock CRIT DMG conversion, P1–P6 Potential Vision, and Severed Innocence binding) and Grace Howard (Electric Anomaly, P1–P6 Potential Vision, Shock DMG bonus, and fixed 357% Pulse Grenade Abloom) are now available for calculation and Drive Disc optimization (33 visible agents), with teammate buffs and Enka import mappings.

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

The current published line is ZZZ Scanner Next `1.0.54`, Helper `1.4.0` (protocol v5, supporting native PktMon packet capture engine `1.0.3` and OCR scanning; both OCR and capture require Helper `1.4.0`+, while legacy Helper `1.3.1` keeps the protocol v4 upgrade path), with schema-v3 scanner manifests and schema-v1 helper/capture manifests. Scanner 1.0.54 strengthens OCR numeric/slot/substat verification, viewport continuity, top-return and delayed-panel confirmation, named input-mutex concurrency protection, and decoupled warehouse-coverage flags paired with calculator receiver validation. The browser keeps calculator data local; Helper handles the `zzz-scanner://` bridge and package lifecycle. Current support, hashes, download URLs and compatibility come from `config/scanner-manifest.json`, `config/helper-manifest.json`, `config/capture-manifest.json` and the [ZZZ-Scanner.Next repository](https://github.com/ZztIsolation/ZZZ-Scanner.Next). The [1.0.43 evidence](docs/archive/scanner-integration-1.0.43.md) is historical only.

## Third-party services and acknowledgements

Showcase Data Import uses the public Zenless Zone Zero Character Showcase API provided by [Enka.Network](https://enka.network/). We acknowledge the [Enka Network API documentation](https://github.com/EnkaNetwork/API-docs/blob/master/docs/zzz/api.md) and its [upstream repository](https://github.com/EnkaNetwork/API-docs). The generated local mapping records its source revision in `data/enka_zzz_mapping.json`.

ZZZ Calculator is independent and is not affiliated with or endorsed by Enka.Network or HoYoverse. Public upstream access does not by itself grant redistribution rights; confirm the API-docs-derived mapping's terms before production use.

## Documentation

- [Documentation index](docs/README.md): task-oriented index of all current specifications, character notes, deployment guides, and archived evidence.

All calculator models, public data, frontend/backend code, examples, tests and release scripts are maintained in this repository. See [AGENTS.md](AGENTS.md) for the project entry point used by coding assistants.

## License

The original source code in this repository is licensed under the [MIT License](LICENSE).

Game assets included in this repository (such as images and icons under `webapp/public/assets/`), character/item names, and original game data remain the property of HoYoverse / miHoYo and are not covered by the MIT License. See [Third-party services and acknowledgements](#third-party-services-and-acknowledgements) above for Enka.Network upstream mapping and third-party redistribution boundaries.

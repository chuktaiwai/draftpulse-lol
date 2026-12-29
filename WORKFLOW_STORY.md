# AI-Powered Workflow Story: Building DraftPulse LoL with JetBrains Tooling

Target Bonus Prize: **Best AI-Powered Workflow Story** ($1,000 USD cash) at Cloud9 x JetBrains: Sky's The Limit Hackathon 2026.

## The Challenge

League of Legends coaches adapting to Riot's 2025-2026 **Fearless Draft** rules face a combinatorial state problem: by Game 5 of a BO5 series, 40 champions are permanently locked out across both teams, and standard single-game draft tools break down. We wanted to ship a live, zero-crash, mathematically transparent draft simulator backed by real Riot Data Dragon Patch 16.24.1 data (173 champions) within a tight hackathon sprint.

## How JetBrains Tooling + AI Accelerated the Build

### 1. Shared Isomorphic Architecture Designed for JetBrains Inspection
Instead of splitting backend Python logic and frontend JavaScript, we structured `src/engine.mjs` as a pure zero-dependency ES module that runs identically inside the browser and inside Node.js native tests (`node --test`). We committed `.idea/inspectionProfiles/Project_Default.xml` with strict ES6 unused-import, unresolved-reference, and coercion-equality inspections so every AI-generated refactor was immediately checked by JetBrains static analysis.

### 2. Automated Run Configurations for Tight Red-Green-Refactor Loops
We wired two JetBrains Run Configurations directly into `.idea/runConfigurations/`:
- **Run Unit Tests (`Run_Unit_Tests.xml`):** Executes `npm test` across all 7 deterministic unit test suites in under 100 milliseconds.
- **Serve DraftPulse Local (`Serve_DraftPulse_Local.xml`):** Launches the local ES-module static server on port 4173 for instant live UI testing.

Whenever our AI coding workflow proposed a change to the Fearless lock engine, role-depletion counter, or 5-factor recommendation weights, running `Run Unit Tests` inside the IDE immediately verified all invariants:
1. All 173 Riot Data Dragon 16.24.1 champions load with valid role and damage-split schemas.
2. Fearless locks across BO5 Games 1-2 reject previously picked champions with `FEARLESS_LOCKED` and release them when Fearless Mode is toggled off.
3. Active-game duplicate bans/picks and 5-slot caps enforce strict tournament legality.
4. All-AD zero-frontline compositions trigger exact structural risk flags while balanced compositions score 70+ synergy.
5. Top-5 counter/flex recommendations never suggest a Fearless-locked champion and remain strictly descending by transparent total score.
6. Advancing from Game 3 to Game 4 locks all 10 Game 3 picks (raising total Fearless locks from 20 to 30) and updates per-role depletion counts.
7. Series JSON export/import and Coaching Brief Markdown generation round-trip cleanly and reject malformed payloads.

### 3. Eliminating Hallucinated Analytics via Deterministic Data Pipelines
A common failure mode of AI esports projects is hallucinating fake champion winrates. Our workflow deliberately separated data ingestion from UI generation: we fetched the official live Riot Data Dragon `16.24.1` JSON, transformed all 173 champions deterministically into `data/champions.json`, and exposed the exact 5-weight scoring formula (`28 + 22 + 20 + 18 + 12 = 100`) right inside every recommendation card.

## Measurable Impact

- **0 runtime npm dependencies** (instant load on GitHub Pages, zero backend crash surface).
- **173 real Patch 16.24.1 champions** validated by automated schema assertions.
- **7/7 unit tests passing** in <100ms via JetBrains Run Configurations and CI-ready `npm test`.
- **End-to-end live deployment** on GitHub Pages with shareable URL hash state and Markdown Coaching Brief export.

# DraftPulse LoL: Pro Fearless Draft Simulator & Synergy Assistant

Built for **Cloud9 x JetBrains: Sky's The Limit Hackathon 2026** (Category 2: League of Legends Macro Scouting & Draft Management System + Bonus Prize: Best AI-Powered Workflow Story).

- **Live Demo (GitHub Pages):** https://chuktaiwai.github.io/draftpulse-lol/
- **JetBrains AI Workflow Story:** [WORKFLOW_STORY.md](./WORKFLOW_STORY.md)
- **License:** MIT Open Source

## What DraftPulse LoL Does

Under Riot's 2025-2026 competitive **Fearless Draft** format, any champion picked by either team in a completed BO3 or BO5 game is permanently locked out for the remainder of the series. Coaching staffs have 30 seconds per turn to track up to 40 locked champions by Game 5 while balancing damage profiles, frontline durability, engage/peel tools, and flex-pick value.

**DraftPulse LoL** is a zero-backend, offline-ready web application and deterministic ES module analytics engine powered by official **Riot Data Dragon Patch 16.24.1** data (all 173 champions cached locally, zero API keys required).

### Core Pro-Coaching Features

1. **BO3 / BO5 Fearless Draft Lock Engine:** Automatically tracks every champion picked across completed games, locks them out of the draft pool with game/side provenance tags (`G1 B`, `G2 R`), and displays real-time per-role champion pool depletion.
2. **Real-Time Team Composition Analytics:** Computes AD / AP / True Damage splits, a 5-axis Composition Radar (Engage, Peel, Scaling, Waveclear, Mobility), frontline counts, flex counts, and automated structural risk flags (heavy AD/AP skew, zero melee frontline, low engage, low waveclear, low peel).
3. **Explainable Top-5 Counter & Flex Recommendations:** Ranks every legal champion out of 100 using transparent mathematical weights with zero fabricated winrates:
   - **Role Fill (28 pts):** Prioritizes open roles inferred from current team picks.
   - **Damage Balance (22 pts):** Rewards filling scarce AD, AP, or True Damage profiles.
   - **Team Synergy (20 pts):** Patches missing engage, peel, waveclear, scaling, or melee frontline.
   - **Counter Edge (18 pts):** Scores disengage vs. enemy hard-engage, skirmish/engage vs. enemy hyper-scaling, zone control vs. dive/mobility, and tank-shredding vs. multi-frontline.
   - **Flex Value (12 pts):** Rewards multi-role champions that conceal lane assignments early in draft.
4. **Coaching Workflow Tools:** One-click sample Cloud9 BO5 Game 3 Fearless Scrim loader, full Series JSON export/import, URL hash state sharing (`#state=...`), and formatted Coaching Brief Markdown export.

## Quick Start (Zero Dependencies)

```bash
git clone https://github.com/chuktaiwai/draftpulse-lol.git
cd draftpulse-lol
npm test
npm run serve
```

Open `http://127.0.0.1:4173/` in your browser (or open the project in **JetBrains WebStorm / IntelliJ IDEA** and click the preconfigured `.idea/runConfigurations/` targets: `Run Unit Tests (npm test)` and `Serve DraftPulse Local`).

## Architecture

- `data/champions.json`: All 173 champions from official Riot Data Dragon `16.24.1` with deterministic role/archetype/damage metadata.
- `data/sample_scrim_series.json`: Ready-to-inspect Cloud9 BO5 Game 3 Fearless Draft scrim state (20 locked champions from Games 1-2).
- `src/engine.mjs`: Pure ES module shared identically by Node.js unit tests and the browser UI.
- `src/app.mjs`, `index.html`, `styles.css`: Responsive dark-mode esports draft desk with zero external runtime dependencies.
- `test/engine.test.mjs`: 7 automated unit tests using native `node:test` covering Fearless locks, slot/duplicate validation, risk flags, Top-5 counter ranking, game advancement, JSON round-trip, and Markdown brief generation.
- `.idea/`: JetBrains Run Configurations and JavaScript Inspection Profile.

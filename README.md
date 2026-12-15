# Inventory Tracker

**An operations system for office purchasing.** It replaces a weekly Excel routine with automatic totals, receipt tracking, Excel import, analytics, and a quarterly optimization plan that uses live market prices and recommendations written by Claude to spend less every quarter.

Free to use. AI features are optional: add your own Anthropic API key to switch them on ([docs/AI_SETUP.md](docs/AI_SETUP.md)).

![Weeks view](docs/screenshot.png)

## What it does

| Area | Functions |
|---|---|
| **Data storage** | **F1** SQLite database · **F2** receipt storage · **F3** one-file backup · **F4** restore |
| **Daily work** | **F5** weekly items with automatic totals · **F6** payment proof per week · **F7** payments ledger with automatic categories and petty cash on hand |
| **Files in, analytics out** | **F8** import Excel/CSV, including messy real-world sheets · **F9** quick analysis of any file without saving · **F10** analytics with plain-language findings · **F11** Excel export |
| **Optimization** | **F12** quarterly optimization plan, with a target below last quarter, plan-vs-actual tracking and recommendations · **F13** market watch: Carrefour and Talabat prices and price news via Claude + web search · **F14** price alerts |

Every function is specified in **[docs/FUNCTIONS.md](docs/FUNCTIONS.md)** and tested by **[docs/TEST_PLAN.md](docs/TEST_PLAN.md)** (33 test cases, run with `npm test`).

![Analytics view](docs/analytics.png)

![Plan view](docs/plan.png)

## Quick start

**Requirements:** [Node.js](https://nodejs.org) 22.13 or newer. Alternatively, use GitHub Codespaces, which needs no installation.

```bash
git clone https://github.com/<your-username>/inventory-tracker.git
cd inventory-tracker
npm install
npm start            # → http://localhost:3000
```

| Command | What it does |
|---|---|
| `npm start` | Runs the app with your data in `data/` and `uploads/` |
| `npm run demo` | Runs the app with made-up data in a separate folder |
| `npm run sample` | Rebuilds the public test files in `samples/` |
| `npm test` | Runs the automated tests |

**GitHub Codespaces:** **Code → Codespaces → Create codespace on main**. The app installs and starts by itself. See the [user guide](docs/USER_GUIDE.md#1-start-the-app).

### Optional: AI features
Put your key in `.env` (copy `.env.example`), or in a Codespaces secret:
```
ANTHROPIC_API_KEY=sk-ant-…
```
**Left empty in this repository on purpose:** each user brings their own key. Without a key, everything works except market watch and written recommendations, and the plan still shows calculated numbers and rule-based recommendations. Costs, privacy and settings are in [docs/AI_SETUP.md](docs/AI_SETUP.md).

## Documentation

| Document | For |
|---|---|
| [User guide](docs/USER_GUIDE.md) | Using the app day to day: weekly and quarterly routines, backups, troubleshooting |
| [Functions](docs/FUNCTIONS.md) | Exactly what each function does, with every formula |
| [Test plan](docs/TEST_PLAN.md) | 33 test cases with steps and expected results, using the public sample files |
| [AI setup](docs/AI_SETUP.md) | Adding an Anthropic API key: cost, privacy and options |
| [Architecture](docs/ARCHITECTURE.md) | How it's built: data model, API reference, design decisions |
| [Case study](docs/CASE_STUDY.md) | How this project changed an office administration role into digital & operations |

## Tech stack

Node.js · Express · SQLite (`node:sqlite`) · ExcelJS · Anthropic Messages API with web search (optional) · plain HTML/CSS/JS · Node test runner · GitHub Codespaces

## Privacy

Your data stays in `data/` and `uploads/`, which are excluded from Git. The screenshots and sample files use made-up figures. With AI switched on, only item names, prices and category totals are sent to Anthropic, never receipts or payment descriptions ([details](docs/AI_SETUP.md#privacy-what-is-sent)).

## License

MIT

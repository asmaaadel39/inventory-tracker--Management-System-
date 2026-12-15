# Case study: from office administration to digital & operations

This project began as one person's weekly Excel routine. It became an operations system that calculates, checks and explains office spending, and plans how to reduce it every quarter. This page describes that change: what the work looked like before, what was automated, and how the role changed.

## Before: administration by hand

Office purchasing was kept in one workbook with four sheets:

| Sheet | Weekly manual work |
|---|---|
| Items purchased | Every order typed line by line; formulas copied row by row; weekly and monthly totals worked out by hand |
| Card receipts | Each payment's receipt number, company and total typed again |
| Petty cash | Cash in, cash out and a running balance carried from month to month |
| Water deliveries | Bottles delivered against a prepaid balance |

Payment proofs were saved separately from the numbers. The sheet layout changed partway through the year. Amounts sometimes ended up in the wrong column, and order totals that didn't add up went unnoticed.

## After: automation, integration and optimization

| Manual task | Now | Function |
|---|---|---|
| Calculating line, week and month totals | Automatic as you type | F5 |
| Matching receipts to payments | Receipts attached to each week; missing proof flagged | F6 |
| Filling in categories | Vendor and category assigned automatically | F7 |
| Keeping the petty cash balance | Calculated continuously; every cash count compared with it | F7, F10 |
| Checking order totals | Every written total compared with its items on import | F8 |
| Combining sheets for a report | One-click Excel report | F11 |
| Monthly figures and trends | Analytics with plain-language findings | F10 |
| Noticing price rises | Alerts while typing and in Analytics | F14 |
| Comparing prices with the market | Market watch: live prices with sources (API integration) | F13 |
| Planning next quarter's budget | Quarterly optimization plan with a target below last quarter, and recommendations written by Claude | F12 |
| Keeping records safe | One-file backup and restore | F3, F4 |

## How AI was used

1. **To build the system.** The routine was described in plain language, and AI-assisted development turned it into a working app. Every result was checked against real data, and the next step decided from there.
2. **Inside the system.** With an API key, the app uses Claude with live web search to research market prices and write savings recommendations. Claude's output is checked: every price needs a real source link, and the plan's numbers always come from documented formulas.

## How the role changed

| Area | Office administration | Digital & operations |
|---|---|---|
| Data | Entering figures into sheets | Designing how data is captured, checked and reported |
| Tools | Using the tools provided | Building tools with AI-assisted development and API integration |
| Controls | Recalculating totals by hand | Automatic checks for mismatches, missing proof and price rises |
| Reporting | Monthly totals when asked | Trends, vendors and price changes on demand |
| Cost | Recording what was spent | Planning each quarter to spend less, based on market data |

## Results from one year of real data

These counts come from importing the real 2026 workbook. No amounts or names are published.

- 4 separate sheets combined into **1** connected system
- **1,013** item lines from **104** orders imported in one step
- **197** card and petty cash entries brought into one ledger
- **3** cash counts that didn't match the books, found automatically
- **35** orders whose items didn't add up to the written total, flagged for review
- Delivery and service fees made visible: **3.8%** on top of item costs

## Skills developed

**Digital:** AI-assisted development · writing clear requirements · reviewing AI output · API integration · Git and GitHub · GitHub Codespaces · automated testing · technical documentation

**Operations:** process mapping · data cleaning · Excel automation · reconciliation and cash control · spend analysis · market price research · quarterly budget optimization

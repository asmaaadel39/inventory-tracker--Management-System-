# Hand check: Q1 2027 plan from the sample workbook

This file works out the plan for **Q1 2027** by hand from `sample-purchases-2026.xlsx`, using the formulas in [docs/FUNCTIONS.md › F12](../docs/FUNCTIONS.md#f12-quarterly-optimization-plan). Use it for test cases **T25** and **T26**. Start from an empty app, import the sample, and don't run Market watch.

## Baseline: Q4 2026 (5 Oct – 28 Dec)

| | Value | How |
|---|---|---|
| Orders | **17** | 13 weekly orders + 4 mid-week top-up orders (15 Oct, 29 Oct, 19 Nov, 10 Dec) |
| Fees | **121.20** | Service fee 3.90 × 13 = 50.70 · Delivery 5.49 × 6 (alternate weeks) = 32.94 · Top-up orders (5.49 + 3.90) × 4 = 37.56 |
| Discounts | **−10.00** | One discount on 23 Nov |
| Item cost | **3,579.48** | Sum of item lines |
| **Baseline spend** | **3,690.68** | 3,579.48 + 121.20 − 10.00 |

## Expected spend for Q1 2027

There is no Q1 2026 data, so every season factor is 1 and planned quantity = Q4 2026 quantity. The current unit price is the price at the latest purchase.

| Item | Planned qty | × Unit price | = Expected |
|---|---:|---:|---:|
| Arabica coffee beans 1kg | 13 | 103.04 | 1,339.52 |
| Oat milk 1L | 45 | 14.50 | 652.50 |
| Sparkling water 6x330ml | 29 | 18.90 | 548.10 |
| Dark chocolate bar 40g | 78 | 4.50 | 351.00 |
| Bananas 1kg | 34 | 7.50 | 255.00 |
| Mixed nuts 300g | 6 | 34.56 | 207.36 |
| Kitchen towels 4 rolls | 10 | 14.95 | 149.50 |
| Green tea 25 bags | 6 | 12.75 | 76.50 |
| **Items** | | | **3,579.48** |
| Fees | | 121.20 × (3,579.48 ÷ 3,579.48) | **121.20** |
| **Expected spend** | | | **3,700.68** |

## Savings (T26)

| Saving | Calculation | Amount |
|---|---|---:|
| Combine orders | (17 orders − 13 weeks) × (121.20 ÷ 17 = 7.13 per order) | **28.52** |
| Cheaper market price | none: Market watch not run | 0.00 |
| **Identified savings** | | **28.52** |

## Target

| | |
|---|---|
| **Target budget** | 3,700.68 − 28.52 = **3,672.16** |
| Change vs baseline | (3,672.16 − 3,690.68) ÷ 3,690.68 = **−0.5%** |

## Items to watch (not counted as savings)

| Item | First price (Q3–Q4) | Now | Change |
|---|---:|---:|---:|
| Arabica coffee beans 1kg | 92.00 | 103.04 | +12% |
| Mixed nuts 300g | 32.00 | 34.56 | +8% |
| Sparkling water 6x330ml | 18.00 | 18.90 | +5% |

## Q4 2026 plan, for T30

For a plan for Q4 2026, the baseline is Q3 2026: 13 orders and a spend of 3,444.45. No item changed price within Q3, and 13 orders in 13 weeks means no "combine orders" saving, so the target is **3,444.45**. The actual Q4 spend is **3,690.68**, so Plan history shows *over target by 246.23*.

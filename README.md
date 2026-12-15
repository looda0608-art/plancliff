# PlanCliff — the health plan cost curve

A static, no-account web tool that puts up to three health plans on one cost curve from
$0 to $150,000 of annual care, solves the break-even points exactly, and adds the HSA/FSA
tax effect plus the 2027 ACA premium tax credit cliff.

Live: https://looda0608-art.github.io/plancliff/

## What it does

- **Employer mode** — compare HDHP + HSA against PPO plans. Each plan is premium, deductible,
  coinsurance and out-of-pocket maximum; the engine draws the full piecewise-linear cost curve,
  reports every crossover, the cheapest plan for each spending range, and the worst-case year
  (premium + OOP maximum). Employer HSA deposits and your own HSA/FSA contributions are netted
  against the year at your marginal rate, with FSA forfeiture after the $680 carryover.
- **ACA mode** — household size and MAGI against the 2027 applicable percentage table
  (Rev. Proc. 2026-26), the benchmark silver credit, silver vs bronze at your expected spend,
  and the 400% FPL cliff: the credit one dollar below the line versus zero one dollar above it.

## Files

```
index.html              calculator + article + FAQ + JSON-LD + GA4
policy/index.html       privacy, terms, disclaimer
assets/plan-engine.js   all math (no DOM) — runs in Node/QuickJS for the tests
assets/chart.js         dependency-free canvas line chart
assets/app.js           state, rendering, share links, PNG card
assets/style.css        dark dashboard UI
tests/plan-engine.test.js   121 assertions
run_tests.py            runs the suite through QuickJS
check_static.py         JS syntax, DOM ids, links, JSON-LD, FAQ parity
```

## Verify

```bash
python3 run_tests.py      # 121 passed, 0 failed
python3 check_static.py   # static checks
```

## Constants and their sources

| Item | Value | Source |
|---|---|---|
| HSA 2026 limit | $4,400 self / $8,750 family, +$1,000 at 55+ | IRS Rev. Proc. 2025-19 §2.01 |
| HDHP definition 2026 | min deductible $1,700 / $3,400, OOP max $8,500 / $17,000 | same |
| Health FSA 2026 | $3,400, $680 carryover | IRS Notice 2025-67 / Rev. Proc. 2025-32 |
| 2027 applicable percentage | 2.15% – 10.22%, bands at 133/150/200/250/300% FPL | IRS Rev. Proc. 2026-26 §3.01 |
| Poverty guidelines (2027 coverage) | $15,960 + $5,680 per person | HHS ASPE 2026 |
| 400% FPL cliff | $63,840 (1), $86,560 (2), $109,280 (3), $132,000 (4) | IRC §36B; CRS R44425 (2026-12-10) |

## Not modeled

Copays and drug tiers, out-of-network care, cost-sharing reductions, HRA reimbursement of
premiums, the self-employed health insurance deduction, state premium credits, Medicaid/CHIP.
The page says so in the disclaimer and in the "what this model leaves out" section.

## Deploy

GitHub Pages serves `main` from the repository root; `.nojekyll` keeps the asset paths literal.

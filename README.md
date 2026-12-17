# PlanCliff — the health plan cost curve

A static, no-account web tool that puts up to three health plans on one cost curve from
$0 to $150,000 of annual care, solves the break-even points exactly, and adds the HSA/FSA
tax effect plus the 2027 ACA premium tax credit cliff.

Live: https://loodatools.com/plancliff/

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

`deploy_api.py "message"` publishes this folder over the REST API (the sandbox's git-over-HTTPS
credential path is refused for this repository, the API is not). GitHub Pages caches the HTML and
assets for 10 minutes, so **bump the `?v=` query on `style.css` and the three scripts in
`index.html` with every deploy** — otherwise a browser keeps the previous document.

```bash
sed -i 's/?v=20261215h/?v=20261216a/g' index.html
python3 check_static.py && python3 deploy_api.py "what changed"
```

## Screenshots

| File | What it shows |
|---|---|
| `shots/01-employer-verdict.png` | employer mode, $20,000 of care, verdict + numbers |
| `shots/02-employer-chart.png` | the cost curve with break-even markers |
| `shots/03-aca-panel.png` | ACA mode inputs and premium tax credit verdict |
| `shots/04-aca-subsidy-curve.png` | the 400% FPL cliff as a vertical jump |
| `shots/05-share-card-employer.png` | downloaded PNG summary card (plans) |
| `shots/06-share-card-aca.png` | downloaded PNG summary card (ACA) |

---

## Live tool & hubs

**https://loodatools.com/plancliff/** — free, no sign-up. The cost curve is drawn entirely in the page: premiums and expected spending are never uploaded or stored on a server.

Part of [LoodaTools](https://loodatools.com/) — free, browser-local calculators and file tools. [English hub](https://loodatools.com/en/) · [한국어 허브](https://loodatools.com/) · [About](https://loodatools.com/about.html) · [Privacy](https://loodatools.com/privacy.html) · [Privacy & terms](https://loodatools.com/plancliff/policy/)

## Related calculators

| Calculator | Live | What it pairs with |
|---|---|---|
| ACA MAGI & 400% FPL cliff | https://loodatools.com/aca-magi-cliff/ | builds the MAGI this tool then puts on the subsidy curve |
| Roth conversion + IRMAA optimizer | https://loodatools.com/roth-irmaa-optimizer/ | the Medicare premium version of the same cliff |
| CliffMap — every 2026 federal tax cliff | https://loodatools.com/cliffmap/ | the tax cliffs around the premium decision |
| Tax-loss harvesting | https://loodatools.com/tax-harvest/ | keep realized gain from pushing MAGI over the line |
| 529 K-12 + §25F credit | https://loodatools.com/529-sgo-checker/ | another MAGI-tested credit for the same household |

## Keywords

**English:** HDHP vs PPO calculator, HSA vs FSA comparison, health plan cost curve, break-even health insurance plan, ACA premium tax credit calculator, 400% FPL subsidy cliff 2027, out-of-pocket maximum comparison, employer HSA contribution, FSA carryover $680, no sign-up calculator

**한국어:** HDHP PPO 비교, HSA FSA 계산, 건강보험 비용 곡선, 손익분기 보험료, ACA 보조금 계산기, 2027 보조금 절벽, 본인부담 상한 비교, 무가입 계산기

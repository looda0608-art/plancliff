/*
 * PlanCliff engine acceptance tests.
 * Runs unchanged in Node (`node tests/plan-engine.test.js`) and in the QuickJS
 * harness used by CI-less sandboxes (`python3 run_tests.py`).
 *
 * Each case recomputes the expected value from the statutory rule by hand, so the
 * suite checks the engine against the law, not against itself.
 */
(function () {
  'use strict';

  var T = (typeof window !== 'undefined' && window.PlanCliff)
    ? window.PlanCliff
    : (typeof module !== 'undefined' ? require('../assets/plan-engine.js') : null);

  if (!T) throw new Error('PlanCliff engine not loaded');

  var results = { pass: 0, fail: 0, failures: [] };

  function ok(name, cond, detail) {
    if (cond) { results.pass++; }
    else { results.fail++; results.failures.push(name + (detail ? '  [' + detail + ']' : '')); }
  }
  function eq(name, actual, expected, tol) {
    var t = tol === undefined ? 0.005 : tol;
    var good = Math.abs(actual - expected) <= t;
    ok(name, good, 'got ' + actual + ' want ' + expected);
  }
  function near(name, actual, expected, pct) {
    ok(name, Math.abs(actual - expected) <= Math.abs(expected) * (pct || 0.001) + 0.01,
      'got ' + actual + ' want ~' + expected);
  }

  /* ---------------- default fixtures ---------------- */
  var HDHP = { name: 'A', premiumMonthly: 180, deductible: 4000, coinsurance: 0.20, oopMax: 6500, hsaEligible: true, employerHsa: 0 };
  var SILVER = { name: 'B', premiumMonthly: 300, deductible: 1500, coinsurance: 0.20, oopMax: 9000 };
  var GOLD = { name: 'C', premiumMonthly: 470, deductible: 500, coinsurance: 0.10, oopMax: 4500 };
  var PLANS = [HDHP, SILVER, GOLD];
  var OPTS = { marginalRate: 0.22 };

  /* ================================================================ *
   * 1. The waterfall: deductible, coinsurance, out-of-pocket maximum
   * ================================================================ */
  {
    // Nothing spent: you still pay the premium, nothing else.
    eq('$0 of care costs exactly the annual premium', T.netCost(SILVER, 0, OPTS), 3600);
    eq('$0 of care on the HDHP (no employer deposit)', T.netCost(HDHP, 0, OPTS), 2160);

    // $1,000 of care on the silver plan: inside the $1,500 deductible, 1:1.
    eq('Inside the deductible the member pays dollar for dollar', T.memberOOP(SILVER, 1000).oop, 1000);

    // $5,000 of care: $1,500 deductible + 20% of the remaining $3,500 = $700 => $2,200.
    eq('Deductible + coinsurance after it', T.memberOOP(SILVER, 5000).oop, 2200);
    eq('Deductible portion is split out', T.memberOOP(SILVER, 5000).deductiblePaid, 1500);
    eq('Coinsurance portion is split out', T.memberOOP(SILVER, 5000).coinsurancePaid, 700);
    eq('Plan pays the rest of the allowed amount', T.memberOOP(SILVER, 5000).planPays, 2800);

    // The out-of-pocket maximum: 1500 + 0.20*(x-1500) = 9000 at x = 39,000.
    eq('OOP max is reached at the right spend level', T.oopMaxSpend(SILVER), 39000);
    eq('At the OOP-max spend the member pays exactly the cap', T.memberOOP(SILVER, 39000).oop, 9000);
    eq('Past the cap the member pays no more', T.memberOOP(SILVER, 150000).oop, 9000);
    ok('Cap is flagged', T.memberOOP(SILVER, 150000).capped === true);
    eq('A catastrophic year costs premium + OOP max', T.netCost(SILVER, 150000, OPTS), 3600 + 9000);

    // A plan with no deductible and no coinsurance is free at the point of care.
    var full = { premiumMonthly: 700, deductible: 0, coinsurance: 0, oopMax: 2000 };
    eq('Zero deductible / zero coinsurance never charges the member', T.memberOOP(full, 90000).oop, 0);
    eq('...so its cost is just the premium', T.netCost(full, 90000, OPTS), 8400);

    // An invalid cap below the deductible is honoured as a cap, not ignored.
    var odd = { premiumMonthly: 100, deductible: 3000, coinsurance: 0.3, oopMax: 1000 };
    eq('OOP max below the deductible still caps the member', T.memberOOP(odd, 20000).oop, 1000);

    // spendForOOP must invert memberOOP at every kink.
    [0, 500, 1500, 2500, 5000, 20000, 39000, 120000].forEach(function (s) {
      var oop = T.memberOOP(SILVER, s).oop;
      near('spendForOOP inverts memberOOP at $' + s, T.memberOOP(SILVER, T.spendForOOP(SILVER, oop)).oop, oop, 0.002);
    });
  }

  /* ================================================================ *
   * 2. HSA and FSA (2026 limits)
   * ================================================================ */
  {
    eq('Self-only HSA limit is $4,400', T.LIMITS.hsa.self, 4400);
    eq('Family HSA limit is $8,750', T.LIMITS.hsa.family, 8750);
    eq('Age-55 catch-up is $1,000', T.LIMITS.hsa.catchUp, 1000);
    eq('Health FSA limit is $3,400', T.LIMITS.fsa.max, 3400);
    eq('FSA carryover is $680', T.LIMITS.fsa.carryover, 680);

    // $4,400 contributed at a 22% federal rate saves 968.
    var hsa22 = T.planCost(HDHP, 0, { marginalRate: 0.22, hsaContribution: 4400 });
    eq('HSA contribution saves federal tax at the marginal rate', hsa22.hsa.savings, 968);
    eq('Net cost at $0 falls by exactly the tax saved', hsa22.net, 2160 - 968);

    // With a payroll deduction the 7.65% FICA saving is real money too.
    var hsaPayroll = T.planCost(HDHP, 0, { marginalRate: 0.22, payroll: true, hsaContribution: 4400 });
    eq('Payroll HSA also avoids 7.65% FICA', hsaPayroll.hsa.savings, 4400 * (0.22 + 0.0765));

    // State tax stacks on top.
    var hsaState = T.planCost(HDHP, 0, { marginalRate: 0.22, stateRate: 0.05, hsaContribution: 4400 });
    eq('State income tax stacks on the federal rate', hsaState.hsa.savings, 4400 * 0.27);

    // Contribution is clamped to the limit.
    var over = T.planCost(HDHP, 0, { marginalRate: 0.22, hsaContribution: 99999 });
    eq('HSA contribution is clamped to the limit', over.hsa.own, 4400);
    var fam = T.planCost(HDHP, 0, { marginalRate: 0.22, coverage: 'family', hsaContribution: 99999 });
    eq('Family coverage gets the family limit', fam.hsa.own, 8750);
    var old = T.planCost(HDHP, 0, { marginalRate: 0.22, coverage: 'family', age55: true, hsaContribution: 99999 });
    eq('Age 55+ adds the $1,000 catch-up', old.hsa.own, 9750);

    // Employer deposits consume the room but are also free money.
    var emp = T.planCost({ name: 'A', premiumMonthly: 180, deductible: 4000, coinsurance: 0.2, oopMax: 6500, hsaEligible: true, employerHsa: 1000 }, 0, { marginalRate: 0.22, hsaContribution: 99999 });
    eq('Employer HSA deposit counts against the limit', emp.hsa.own, 3400);
    eq('Employer HSA deposit is money in your pocket', emp.net, 2160 - 1000 - 3400 * 0.22);

    // A non-HDHP cannot use an HSA.
    var noHsa = T.planCost(SILVER, 0, { marginalRate: 0.22, hsaContribution: 4400 });
    eq('HSA contribution is ignored on a non-HDHP', noHsa.hsa.own, 0);
    eq('...and it changes nothing', noHsa.net, 3600);

    // FSA: usable only against your own share; $680 of the rest carries over.
    var fsa = T.planCost(SILVER, 500, { marginalRate: 0.22, fsaContribution: 3400 });
    eq('FSA usable amount is capped by your own share', fsa.fsa.usable, 500);
    eq('$680 of the unused balance carries over', fsa.fsa.carried, 680);
    eq('The rest of an oversized FSA is forfeited', fsa.fsa.forfeited, 3400 - 500 - 680);
    eq('FSA saves tax on the contribution, forfeiture is added back',
      fsa.net, 3600 + 500 - 3400 * 0.22 + 2220);

    // FSA sized to the spend is a clean tax win: at $12,000 the member's own share is
    // $1,500 + 20% x $10,500 = $3,600, enough to absorb the whole $3,400.
    var fsaTight = T.planCost(SILVER, 12000, { marginalRate: 0.22, fsaContribution: 3400 });
    eq('At $12,000 of care the full FSA is usable', fsaTight.fsa.usable, 3400);
    eq('A well-sized FSA leaves nothing on the table', fsaTight.fsa.forfeited, 0);
    eq('...and saves the full contribution times the rate', fsaTight.fsa.savings, 748);
    eq('...so the net is premium + OOP - tax saved', fsaTight.net, 3600 + 3600 - 748);
    var fsaTiny = T.planCost(SILVER, 5000, { marginalRate: 0.22, fsaContribution: 3400 });
    eq('An FSA larger than your own share is partly wasted', fsaTiny.fsa.forfeited, 520);

    // FSA and HSA do not mix on the same plan.
    var mix = T.planCost(HDHP, 5000, { marginalRate: 0.22, hsaContribution: 1000, fsaContribution: 3400 });
    eq('A general FSA is not modelled on an HSA plan', mix.fsa.contribution, 0);
  }

  /* ================================================================ *
   * 3. Crossovers, optimal plan, worst case
   * ================================================================ */
  {
    var ab = T.crossovers(HDHP, SILVER, OPTS, T.SPEND_MAX);
    eq('HDHP vs silver: two crossovers', ab.length, 2);
    near('...the first at $3,300 of care', ab[0], 3300, 0.001);
    near('...the second at $19,300 (where the HDHP cap wins back)', ab[1], 19300, 0.001);
    eq('Costs are equal at the first crossover', T.netCost(HDHP, ab[0], OPTS), T.netCost(SILVER, ab[0], OPTS), 1);
    eq('Costs are equal at the second crossover', T.netCost(HDHP, ab[1], OPTS), T.netCost(SILVER, ab[1], OPTS), 1);

    var bc = T.crossovers(SILVER, GOLD, OPTS, T.SPEND_MAX);
    eq('Silver vs gold: one crossover', bc.length, 1);
    near('...at $12,900 of care', bc[0], 12900, 0.001);

    var ac = T.crossovers(HDHP, GOLD, OPTS, T.SPEND_MAX);
    eq('HDHP vs gold: two crossovers', ac.length, 2);
    near('...at $7,300', ac[0], 7300, 0.001);
    near('...at $25,700', ac[1], 25700, 0.001);

    // Verdict at a point
    eq('At $0 the HDHP wins', T.bestIndexAt(PLANS, 0, OPTS), 0);
    eq('At $2,000 the HDHP still wins', T.bestIndexAt(PLANS, 2000, OPTS), 0);
    eq('At $10,000 the silver PPO wins', T.bestIndexAt(PLANS, 10000, OPTS), 1);
    eq('At $20,000 the gold PPO wins', T.bestIndexAt(PLANS, 20000, OPTS), 2);
    eq('At $60,000 the HDHP wins again, on its lower OOP max', T.bestIndexAt(PLANS, 60000, OPTS), 0);

    // Ranges
    var ranges = T.bestRanges(PLANS, OPTS, T.SPEND_MAX);
    eq('Four winning ranges across $0-$150k', ranges.length, 4);
    eq('Range 1 is the HDHP', ranges[0].index, 0);
    eq('Range 2 is silver', ranges[1].index, 1);
    eq('Range 3 is gold', ranges[2].index, 2);
    eq('Range 4 is the HDHP again', ranges[3].index, 0);
    eq('Ranges are contiguous and cover the full axis', ranges[0].from, 0);
    eq('Ranges end at the axis end', ranges[3].to, T.SPEND_MAX);

    // Worst case
    var w = T.worstCase(SILVER, OPTS);
    eq('Worst case is premium + OOP max', w.net, 12600);
    eq('...and it is capped', w.capped, true);
    var wh = T.worstCase(HDHP, OPTS);
    eq('The HDHP worst case is lower than silver', wh.net < w.net, true);
    eq('HDHP worst case = 2160 + 6500', wh.net, 8660);

    // Sanity properties over a fine sweep
    var prev = -Infinity, monotone = true, bounded = true;
    for (var s = 0; s <= T.SPEND_MAX; s += 250) {
      var c = T.netCost(SILVER, s, OPTS);
      if (c < prev - 1e-6) monotone = false;
      if (c > 3600 + 9000 + 1e-6) bounded = false;
      prev = c;
    }
    ok('Cost never falls as spending rises', monotone);
    ok('Cost never exceeds premium + OOP max', bounded);

    // Curve shape
    var cv = T.curve(PLANS, OPTS, T.SPEND_MAX, 100);
    eq('Curve returns steps+1 points', cv.length, 101);
    eq('Curve starts at $0', cv[0].spend, 0);
    eq('Curve ends at $150k', cv[100].spend, T.SPEND_MAX);
    ok('Every curve point carries one value per plan', cv[50].net.length === 3);
  }

  /* ================================================================ *
   * 4. ACA marketplace (2027 coverage year)
   * ================================================================ */
  {
    eq('Poverty guideline, 1 person: $15,960', T.povertyLine(1), 15960);
    eq('Poverty guideline, 2 people: $21,640', T.povertyLine(2), 21640);
    eq('Poverty guideline, 4 people: $33,000', T.povertyLine(4), 33000);
    eq('400% FPL cliff, 1 person: $63,840', T.cliffIncome(1), 63840);
    eq('400% FPL cliff, 4 people: $132,000', T.cliffIncome(4), 132000);

    eq('Applicable % below 133% FPL is 2.15%', T.applicablePct(1.2), 0.0215);
    near('Applicable % at 140% FPL is interpolated up from 3.23%', T.applicablePct(1.4), 0.036706, 0.0001);
    near('Applicable % at 188% FPL is interpolated between 4.30% and 6.78%', T.applicablePct(1.88), 0.061848, 0.0001);
    eq('Applicable % at 350% FPL is the 10.22% top rate', T.applicablePct(3.5), 0.1022);
    eq('Applicable % at exactly 400% FPL is still 10.22%', T.applicablePct(4.0), 0.1022);
    eq('Above 400% FPL there is no applicable percentage', T.applicablePct(4.0001), 0);

    // Benchmark silver $850/mo = $10,200 a year, single, MAGI exactly at the cliff.
    var atLine = T.acaCredit({ householdSize: 1, magi: 63840, benchmarkMonthly: 850 });
    eq('At the cliff line the credit still exists', atLine.credit, 10200 - 63840 * 0.1022, 0.01);
    eq('...worth about $3,675', Math.round(atLine.credit), 3676);
    var overLine = T.acaCredit({ householdSize: 1, magi: 63841, benchmarkMonthly: 850 });
    eq('One dollar over the cliff erases the credit', overLine.credit, 0);

    // A mid-income household
    var mid = T.acaCredit({ householdSize: 2, magi: 40000, benchmarkMonthly: 1400 });
    eq('Household of 2 at $40,000 is at 185% FPL', Math.round(mid.ratio * 1000) / 10, 184.8, 0.2);
    ok('Credit is positive there', mid.credit > 0);
    eq('Credit = benchmark premium - required contribution',
      mid.credit, mid.benchmarkAnnual - mid.requiredContribution, 0.01);

    // Below 100% FPL there is no marketplace credit in this model.
    var poor = T.acaCredit({ householdSize: 1, magi: 10000, benchmarkMonthly: 850 });
    eq('Below 100% FPL the model gives no credit', poor.credit, 0);
    ok('...and says so', poor.belowMedicaid === true);

    // The cliff loss in dollars
    var sc = T.acaScenario({
      householdSize: 1, magi: 60000, benchmarkMonthly: 850, silverMonthly: 850, bronzeMonthly: 420,
      expectedSpend: 3000,
      silverDeductible: 5500, silverCoinsurance: 0.30, silverOopMax: 9200,
      bronzeDeductible: 7500, bronzeCoinsurance: 0.40, bronzeOopMax: 10500
    });
    ok('The cliff is worth thousands of dollars a year', sc.cliffLoss > 3600 && sc.cliffLoss < 3700,
      'cliffLoss=' + sc.cliffLoss);
    eq('Just above the cliff there is no credit at all', sc.cliffCreditAbove, 0);
    ok('Credit at the line is the size of the loss', Math.abs(sc.cliffCreditAtLine - sc.cliffLoss) < 5);

    // Subsidy curve: never increases with income, and falls to zero at the cliff.
    var cc = T.acaCurve({ householdSize: 1, silverMonthly: 850, bronzeMonthly: 420, benchmarkMonthly: 850 }, 5, 200);
    var mono = true, prevCredit = Infinity, zeroAfter = true;
    for (var i = 0; i < cc.length; i++) {
      if (cc[i].credit > prevCredit + 0.01) mono = false;
      prevCredit = cc[i].credit;
      if (cc[i].ratio > 4.0 && cc[i].credit > 0.01) zeroAfter = false;
    }
    ok('Credit never rises with income', mono);
    ok('Credit is zero everywhere above 400% FPL', zeroAfter);
    ok('The curve has a visible cliff', cc[cc.length - 1].silver > cc[0].silver + 3000);

    // Bronze vs silver at a high income: bronze premium is cheaper but its OOP is worse.
    var rich = T.acaScenario({
      householdSize: 1, magi: 90000, benchmarkMonthly: 850, silverMonthly: 850, bronzeMonthly: 420,
      expectedSpend: 0,
      silverDeductible: 5500, silverCoinsurance: 0.30, silverOopMax: 9200,
      bronzeDeductible: 7500, bronzeCoinsurance: 0.40, bronzeOopMax: 10500
    });
    eq('Above the cliff nobody is subsidised', rich.creditForPlan, 0);
    eq('...so silver costs its full premium', rich.netSilverPremium, 10200);
    eq('...and bronze is $5,160 cheaper on premium alone', rich.netBronzePremium, 5040);

    // IRC §36B(b)(2): the credit is measured on the benchmark silver but applied to the plan
    // enrolled in, and it can never exceed that plan's premium. A bronze plan priced under the
    // computed credit therefore costs $0 — the excess is not paid out as cash.
    var cheapBronze = T.acaScenario({
      householdSize: 1, magi: 45000, benchmarkMonthly: 850, silverMonthly: 850, bronzeMonthly: 480,
      expectedSpend: 3000,
      silverDeductible: 5800, silverCoinsurance: 0.30, silverOopMax: 9200,
      bronzeDeductible: 7600, bronzeCoinsurance: 0.40, bronzeOopMax: 10500
    });
    near('The credit itself is set by the benchmark silver', cheapBronze.credit.credit, 5854, 0.002);
    eq('Bronze credit is capped at the bronze premium', cheapBronze.creditForBronze, 5760);
    eq('...so the bronze premium is fully covered', cheapBronze.netBronzePremium, 0);
    eq('...and silver keeps the benchmark credit', Math.round(cheapBronze.netSilverPremium), 4346);
    ok('Bronze then wins on total cost at $3,000 of care', cheapBronze.cheaper === 'bronze', cheapBronze.cheaper);
    ok('Bronze total is its own premium only', Math.abs(cheapBronze.bronzeTotal - 3000) < 0.01,
      'bronzeTotal=' + cheapBronze.bronzeTotal);

    // A gold plan costs the benchmark credit plus its own premium gap — the credit is not capped
    // downward by the plan being more expensive than the benchmark.
    var goldGap = T.acaScenario({
      householdSize: 1, magi: 45000, benchmarkMonthly: 850, silverMonthly: 850, bronzeMonthly: 480,
      expectedSpend: 0, silverDeductible: 5800, silverCoinsurance: 0.30, silverOopMax: 9200,
      bronzeDeductible: 7600, bronzeCoinsurance: 0.40, bronzeOopMax: 10500
    });
    ok('The credit never exceeds the benchmark premium', goldGap.creditForPlan <= goldGap.credit.credit + 0.01);

    // HDHP qualification (Rev. Proc. 2025-19)
    eq('2026 HDHP floor, self-only', T.HDHP.minDeductible.self, 1700);
    ok('A $4,000 deductible HDHP qualifies', T.hsaCheck({ deductible: 4000, oopMax: 6500 }, 'self').ok);
    ok('A $1,000 deductible plan does not qualify', T.hsaCheck({ deductible: 1000, oopMax: 6000 }, 'self').ok === false);
    ok('A plan over the OOP cap does not qualify', T.hsaCheck({ deductible: 4000, oopMax: 9000 }, 'self').ok === false);
    ok('Family coverage uses the family floor', T.hsaCheck({ deductible: 3200, oopMax: 9000 }, 'family').ok === false);
  }

  /* ================================================================ *
   * 5. Hostile input
   * ================================================================ */
  {
    var junk = T.planCost({ premiumMonthly: 'abc', deductible: -500, coinsurance: 400, oopMax: null }, 1000, { marginalRate: 'x' });
    ok('Garbage input still returns a finite number', isFinite(junk.net));
    eq('Negative deductible becomes 0', junk.deductiblePaid, 0);
    eq('A coinsurance of 400 is read as 400% then clamped', T.normalizePlan({ coinsurance: 400 }).coinsurance, 1);
    eq('A coinsurance of 20 is read as 20%', T.normalizePlan({ coinsurance: 20 }).coinsurance, 0.2);
    eq('Negative spend is treated as $0', T.memberOOP(SILVER, -5000).oop, 0);
    eq('Empty plan does not charge anything', T.netCost({}, 50000, {}), 0);
    ok('version is reported', typeof T.ENGINE_VERSION === 'string' && T.ENGINE_VERSION.length > 0);
  }

  /* ------------------------------------------------------------------ */
  var summary = 'PlanCliff engine tests: ' + results.pass + ' passed, ' + results.fail + ' failed';

  if (typeof module !== 'undefined' && typeof process !== 'undefined' && process.exit) {
    console.log('\n' + summary);
    if (results.fail) {
      console.log('\nFailures:');
      results.failures.forEach(function (f) { console.log('  x ' + f); });
      process.exit(1);
    }
  } else {
    console.log('\n' + summary);
    if (results.fail) results.failures.forEach(function (f) { console.log('  x ' + f); });
    if (typeof window !== 'undefined') {
      window.__plancliffTests = results;
    }
  }
})();

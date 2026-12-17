/*!
 * PlanCliff engine — health plan net-cost curves (US, 2026 tax year / 2027 coverage year).
 * Zero dependencies. Runs in the browser (window.PlanCliff) and in Node/QuickJS (module.exports).
 *
 * Every constant below is a published statutory figure, with its source:
 *   IRS Rev. Proc. 2025-19 + Notice 2025-67  — 2026 HSA limits ($4,400 self / $8,750 family,
 *                                              $1,000 age-55 catch-up) and health FSA limit
 *                                              ($3,400, $680 carryover)
 *   IRC §223                                  — HSA eligibility requires a qualifying HDHP
 *   HHS ASPE 2026 poverty guidelines          — $15,960 (1 person), +$5,680 each additional,
 *                                               used for the 2027 coverage year (26 CFR 1.36B-1(h))
 *   Rev. Proc. 2026-26 §3.01                    — 2027 applicable percentage table, 2.15%–10.22%
 *   IRS Rev. Proc. 2025-19 / Pub. 969           — 2026 HDHP floor ($1,700 / $3,400) and cap
 *                                                ($8,500 / $17,000) the HSA label checks
 *   IRC §36B(c)(1)(A) / ARPA §9661 structure  — 400% FPL hard cliff restored for 2027
 *   CMS 2027 plan-year limits (HHS notice)    — OOP maximum caps referenced in the copy
 *
 * What is modelled: in-network allowed medical spending for one coverage year, the deductible /
 * coinsurance / out-of-pocket-maximum waterfall, employer HSA deposits, employee HSA and FSA
 * contributions with the tax benefit at a marginal rate, and the ACA premium tax credit.
 *
 * What is NOT modelled: copays and per-visit cost sharing, out-of-network care, prescription tiers,
 * HRA/FSA reimbursement of premiums, the self-employed health insurance deduction, state premium
 * tax credits, Medicaid/CHIP eligibility, CSR silver variants, and the Medicare/IRMAA side.
 * Results are estimates, not quotes.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PlanCliff = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ENGINE_VERSION = '2027.2';
  var SPEND_MAX = 150000;          // right edge of the cost curve, dollars of allowed care
  var FICA_RATE = 0.0765;          // 6.2% Social Security + 1.45% Medicare, employee share

  /* ------------------------------------------------------------------ *
   * 2026 account limits (used for the 2027 plan year: the IRS limits in
   * force when the enrollment decision is made)
   * ------------------------------------------------------------------ */
  var LIMITS = {
    hsa: { self: 4400, family: 8750, catchUp: 1000 },
    fsa: { max: 3400, carryover: 680 }
  };

  /* 2026 HDHP definition (Rev. Proc. 2025-19 §2.01(2)): a plan only counts as HSA-qualifying
   * if its deductible reaches the floor and its out-of-pocket maximum stays under the cap. */
  var HDHP = {
    minDeductible: { self: 1700, family: 3400 },
    maxOop: { self: 8500, family: 17000 }
  };
  function hsaCheck(plan, coverage) {
    var p = normalizePlan(plan);
    var cov = coverage === 'family' ? 'family' : 'self';
    var reasons = [];
    if (p.deductible < HDHP.minDeductible[cov]) reasons.push('deductible below the ' + HDHP.minDeductible[cov] + ' floor');
    if (p.oopMax > HDHP.maxOop[cov]) reasons.push('OOP max above the ' + HDHP.maxOop[cov] + ' cap');
    return { ok: reasons.length === 0, reasons: reasons };
  }

  /* ------------------------------------------------------------------ *
   * ACA marketplace constants for the 2027 coverage year
   * ------------------------------------------------------------------ */
  var ACA = {
    year: 2027,
    povertyBase: 15960,            // HHS 2026 guideline, 1 person
    povertyStep: 5680,             // each additional person
    cliffMultiple: 4,              // 400% FPL hard cliff
    minRatio: 1.0,                 // below 100% FPL this model assumes Medicaid, no credit
    // [low ratio, high ratio, starting applicable %, ending applicable %]
    // Rev. Proc. 2026-26 §3.01, applicable percentage table for taxable years beginning 2027:
    //   <133%  2.15 / 2.15 · 133-150% 3.23 / 4.30 · 150-200% 4.30 / 6.78
    //   200-250% 6.78 / 8.66 · 250-300% 8.66 / 10.22 · 300-400% 10.22 / 10.22
    table: [
      [1.00, 1.33, 0.0215, 0.0215],
      [1.33, 1.50, 0.0323, 0.0430],
      [1.50, 2.00, 0.0430, 0.0678],
      [2.00, 2.50, 0.0678, 0.0866],
      [2.50, 3.00, 0.0866, 0.1022],
      [3.00, 4.00, 0.1022, 0.1022]
    ],
    floorPct: 0.0215,
    topPct: 0.1022
  };

  /* ------------------------------------------------------------------ *
   * small helpers
   * ------------------------------------------------------------------ */
  function num(v, fallback) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    return isFinite(n) ? n : (fallback || 0);
  }
  function clamp(v, lo, hi) {
    v = num(v, 0);
    if (v < lo) return lo;
    if (v > hi) return hi;
    return v;
  }
  function round2(v) { return Math.round(v * 100) / 100; }
  function roundTo(v, step) { return Math.round(v / step) * step; }

  function normalizePlan(p) {
    p = p || {};
    var coins = num(p.coinsurance, 0);
    if (coins > 1) coins = coins / 100;          // accept 20 as well as 0.20
    return {
      name: String(p.name || 'Plan'),
      premiumMonthly: Math.max(0, num(p.premiumMonthly, 0)),
      deductible: Math.max(0, num(p.deductible, 0)),
      coinsurance: clamp(coins, 0, 1),
      oopMax: Math.max(0, num(p.oopMax, 0)),
      hsaEligible: !!p.hsaEligible,
      employerHsa: p.hsaEligible ? Math.max(0, num(p.employerHsa, 0)) : 0
    };
  }

  function normalizeOpts(o) {
    o = o || {};
    return {
      marginalRate: clamp(o.marginalRate, 0, 0.99),
      stateRate: clamp(o.stateRate, 0, 0.2),
      payroll: !!o.payroll,
      coverage: o.coverage === 'family' ? 'family' : 'self',
      age55: !!o.age55,
      hsaContribution: Math.max(0, num(o.hsaContribution, 0)),
      fsaContribution: Math.max(0, num(o.fsaContribution, 0)),
      otherEligible: Math.max(0, num(o.otherEligible, 0))
    };
  }

  /* ------------------------------------------------------------------ *
   * The cost waterfall: deductible → coinsurance → out-of-pocket maximum
   * ------------------------------------------------------------------ */
  function memberOOP(plan, spend) {
    var p = normalizePlan(plan);
    var s = Math.max(0, num(spend, 0));
    var afterDed = Math.max(0, s - p.deductible);
    var uncapped = Math.min(s, p.deductible) + p.coinsurance * afterDed;
    var oop = Math.min(uncapped, p.oopMax);
    var dedPaid = Math.min(Math.min(s, p.deductible), oop);
    return {
      allowed: s,
      oop: oop,
      deductiblePaid: dedPaid,
      coinsurancePaid: Math.max(0, oop - dedPaid),
      capped: uncapped >= p.oopMax - 1e-9,
      planPays: Math.max(0, s - oop)
    };
  }

  /* Dollars of allowed spending at which the out-of-pocket maximum is reached. */
  function oopMaxSpend(plan) {
    var p = normalizePlan(plan);
    if (p.oopMax <= 0) return 0;
    if (p.oopMax <= p.deductible) return p.oopMax;
    if (p.coinsurance <= 0) return Infinity;
    return p.deductible + (p.oopMax - p.deductible) / p.coinsurance;
  }

  /* Inverse of memberOOP: the spending level at which OOP equals a target amount. */
  function spendForOOP(plan, target) {
    var p = normalizePlan(plan);
    var t = Math.max(0, num(target, 0));
    if (t <= 0) return 0;
    if (t >= p.oopMax) return oopMaxSpend(p);
    if (t <= p.deductible) return t;
    if (p.coinsurance <= 0) return p.deductible;
    return p.deductible + (t - p.deductible) / p.coinsurance;
  }

  /* ------------------------------------------------------------------ *
   * Account room: HSA (own contributions) and FSA (use-it-or-lose-it)
   * ------------------------------------------------------------------ */
  function hsaRoom(plan, opts) {
    var p = normalizePlan(plan), o = normalizeOpts(opts);
    if (!p.hsaEligible) return { limit: 0, room: 0, employer: 0 };
    var limit = (o.coverage === 'family' ? LIMITS.hsa.family : LIMITS.hsa.self) +
                (o.age55 ? LIMITS.hsa.catchUp : 0);
    return {
      limit: limit,
      employer: Math.min(p.employerHsa, limit),
      room: Math.max(0, limit - Math.min(p.employerHsa, limit))
    };
  }

  /* ------------------------------------------------------------------ *
   * Net annual cost of one plan at one spending level
   * ------------------------------------------------------------------ */
  function planCost(plan, spend, opts) {
    var p = normalizePlan(plan);
    var o = normalizeOpts(opts);
    var oopInfo = memberOOP(p, spend);
    var premium = p.premiumMonthly * 12;
    var employerHsa = oopInfo ? p.employerHsa : 0;
    var taxRate = o.marginalRate + o.stateRate + (o.payroll ? FICA_RATE : 0);

    var hsa = { limit: 0, room: 0, employer: 0, own: 0, savings: 0, rate: taxRate };
    if (p.hsaEligible) {
      var hr = hsaRoom(p, o);
      var own = clamp(o.hsaContribution, 0, hr.room);
      hsa = {
        limit: hr.limit, room: hr.room, employer: hr.employer,
        own: own, savings: own * taxRate, rate: taxRate
      };
    }

    var fsa = { limit: 0, contribution: 0, usable: 0, carried: 0, forfeited: 0, savings: 0, rate: taxRate };
    if (!p.hsaEligible) {
      var contribution = clamp(o.fsaContribution, 0, LIMITS.fsa.max);
      var eligible = oopInfo.oop + o.otherEligible;
      var usable = Math.min(contribution, eligible);
      var unused = contribution - usable;
      var carried = Math.min(unused, LIMITS.fsa.carryover);
      fsa = {
        limit: LIMITS.fsa.max, contribution: contribution, usable: usable,
        carried: carried, forfeited: unused - carried,
        savings: contribution * taxRate, rate: taxRate
      };
    }

    var net = premium + oopInfo.oop - employerHsa - hsa.savings - fsa.savings + fsa.forfeited;

    return {
      plan: p.name,
      premium: premium,
      oop: oopInfo.oop,
      deductiblePaid: oopInfo.deductiblePaid,
      coinsurancePaid: oopInfo.coinsurancePaid,
      capped: oopInfo.capped,
      planPays: oopInfo.planPays,
      employerHsa: employerHsa,
      hsa: hsa,
      fsa: fsa,
      taxSavings: hsa.savings + fsa.savings,
      forfeited: fsa.forfeited,
      net: net,
      netPerMonth: net / 12
    };
  }

  function netCost(plan, spend, opts) {
    return planCost(plan, spend, opts).net;
  }

  /* The worst year the plan itself can produce: every dollar of OOP max spent. */
  function worstCase(plan, opts) {
    var p = normalizePlan(plan);
    var at = Math.max(SPEND_MAX, oopMaxSpend(p) + 1);
    var c = planCost(p, at, opts);
    return {
      spend: at,
      oop: c.oop,
      net: c.net,
      premium: c.premium,
      employerHsa: c.employerHsa,
      taxSavings: c.taxSavings,
      capped: c.capped
    };
  }

  /* ------------------------------------------------------------------ *
   * Curve + crossover machinery
   * ------------------------------------------------------------------ */
  function curve(plans, opts, maxSpend, steps) {
    var max = Math.max(1, num(maxSpend, SPEND_MAX));
    var n = Math.max(2, Math.round(num(steps, 300)));
    var out = [];
    for (var i = 0; i <= n; i++) {
      var x = (max * i) / n;
      var row = { spend: x, net: [] };
      for (var j = 0; j < plans.length; j++) row.net.push(netCost(plans[j], x, opts));
      out.push(row);
    }
    return out;
  }

  /* All spending levels at which one of the net-cost functions can change slope. */
  function breakpoints(plans, opts, maxSpend) {
    var o = normalizeOpts(opts);
    var set = [0, Math.max(1, num(maxSpend, SPEND_MAX))];
    for (var i = 0; i < plans.length; i++) {
      var p = normalizePlan(plans[i]);
      set.push(p.deductible);
      var cap = oopMaxSpend(p);
      if (isFinite(cap)) set.push(cap);
      if (!p.hsaEligible && o.fsaContribution > 0) {
        // FSA stops helping once the member's own share passes the contribution
        var target = o.fsaContribution - o.otherEligible;
        if (target > 0) set.push(spendForOOP(p, target));
      }
    }
    set = set.filter(function (x) { return isFinite(x) && x >= 0 && x <= num(maxSpend, SPEND_MAX); });
    set.sort(function (a, b) { return a - b; });
    var uniq = [];
    for (var k = 0; k < set.length; k++) {
      if (!uniq.length || Math.abs(set[k] - uniq[uniq.length - 1]) > 1e-6) uniq.push(set[k]);
    }
    return uniq;
  }

  /* Spending levels where two plans cost the same, solved exactly inside each linear segment. */
  function crossovers(a, b, opts, maxSpend) {
    var max = Math.max(1, num(maxSpend, SPEND_MAX));
    var pts = breakpoints([a, b], opts, max);
    var roots = [];
    for (var i = 0; i < pts.length - 1; i++) {
      var x0 = pts[i], x1 = pts[i + 1];
      var d0 = netCost(a, x0, opts) - netCost(b, x0, opts);
      var d1 = netCost(a, x1, opts) - netCost(b, x1, opts);
      if (Math.abs(d0) < 0.5) roots.push(x0);
      if (d0 * d1 < 0) {
        var root = x0 + (x1 - x0) * (Math.abs(d0) / (Math.abs(d0) + Math.abs(d1)));
        roots.push(root);
      }
    }
    roots = roots.filter(function (x) { return x > 0.5 && x < max - 0.5; });
    roots.sort(function (p, q) { return p - q; });
    var uniq = [];
    for (var k = 0; k < roots.length; k++) {
      if (!uniq.length || roots[k] - uniq[uniq.length - 1] > 1) uniq.push(roots[k]);
    }
    return uniq;
  }

  function bestIndexAt(plans, spend, opts) {
    var best = 0, bestVal = Infinity;
    for (var i = 0; i < plans.length; i++) {
      var v = netCost(plans[i], spend, opts);
      if (v < bestVal - 1e-9) { bestVal = v; best = i; }
    }
    return best;
  }

  /* "Plan B wins from $3,300 to $12,900" — the whole spend line, split by winner. */
  function bestRanges(plans, opts, maxSpend) {
    var max = Math.max(1, num(maxSpend, SPEND_MAX));
    if (!plans.length) return [];
    var pts = [0, max];
    for (var i = 0; i < plans.length; i++) {
      for (var j = i + 1; j < plans.length; j++) {
        var cs = crossovers(plans[i], plans[j], opts, max);
        for (var k = 0; k < cs.length; k++) pts.push(cs[k]);
      }
    }
    pts.sort(function (a, b) { return a - b; });
    var uniq = [];
    for (var u = 0; u < pts.length; u++) {
      if (!uniq.length || pts[u] - uniq[uniq.length - 1] > 1) uniq.push(pts[u]);
    }
    var ranges = [];
    for (var s = 0; s < uniq.length - 1; s++) {
      var from = uniq[s], to = uniq[s + 1];
      if (to - from < 1) continue;
      var winner = bestIndexAt(plans, (from + to) / 2, opts);
      var last = ranges[ranges.length - 1];
      if (last && last.index === winner) last.to = to;
      else ranges.push({ from: from, to: to, index: winner });
    }
    return ranges;
  }

  /* Every plan's cost at one spending level, cheapest first. */
  function compare(plans, spend, opts) {
    var rows = plans.map(function (p, i) {
      var c = planCost(p, spend, opts);
      c.index = i;
      return c;
    });
    rows.sort(function (a, b) { return a.net - b.net; });
    return rows;
  }

  /* ------------------------------------------------------------------ *
   * ACA marketplace (2027 coverage year)
   * ------------------------------------------------------------------ */
  function povertyLine(size) {
    var n = Math.max(1, Math.round(num(size, 1)));
    return ACA.povertyBase + (n - 1) * ACA.povertyStep;
  }
  function cliffIncome(size) { return povertyLine(size) * ACA.cliffMultiple; }

  /* Applicable percentage of household income owed for the benchmark silver plan. */
  function applicablePct(ratio) {
    var r = num(ratio, 0);
    if (r > ACA.cliffMultiple) return 0;          // above 400% FPL: no credit at all
    if (r <= 1.0) return ACA.floorPct;
    if (r < ACA.table[0][1]) return ACA.floorPct;
    for (var i = 0; i < ACA.table.length; i++) {
      var band = ACA.table[i];
      if (r >= band[0] && r <= band[1]) {
        if (band[1] === band[0]) return band[2];
        var t = (r - band[0]) / (band[1] - band[0]);
        return band[2] + t * (band[3] - band[2]);
      }
    }
    return ACA.topPct;
  }

  /* Premium tax credit for a given income. */
  function acaCredit(input) {
    var i = input || {};
    var size = Math.max(1, Math.round(num(i.householdSize, 1)));
    var magi = Math.max(0, num(i.magi, 0));
    var benchmarkAnnual = Math.max(0, num(i.benchmarkMonthly, 0)) * 12;
    var fpl = povertyLine(size);
    var cliff = fpl * ACA.cliffMultiple;
    var ratio = magi > 0 ? magi / fpl : 0;
    var pct = applicablePct(ratio);
    var required = magi * pct;
    var credit = 0;
    var eligible = magi >= fpl && magi <= cliff;
    if (eligible) credit = Math.max(0, Math.min(benchmarkAnnual, benchmarkAnnual - required));
    return {
      householdSize: size,
      magi: magi,
      fpl: fpl,
      cliff: cliff,
      ratio: ratio,
      pct: pct,
      requiredContribution: required,
      benchmarkAnnual: benchmarkAnnual,
      credit: credit,
      eligible: eligible,
      belowMedicaid: magi < fpl,
      overCliff: magi > cliff,
      roomsToCliff: cliff - magi
    };
  }

  /* Full marketplace picture: credit, net premiums, and total cost at the expected spend. */
  function acaScenario(input) {
    var i = input || {};
    var spend = Math.max(0, num(i.expectedSpend, 0));
    var base = acaCredit(i);
    var silverMonthly = Math.max(0, num(i.silverMonthly, num(i.benchmarkMonthly, 0)));
    var bronzeMonthly = Math.max(0, num(i.bronzeMonthly, 0));
    var silverAnnual = silverMonthly * 12;
    var bronzeAnnual = bronzeMonthly * 12;

    /* The credit is measured against the benchmark silver plan but applied to whichever
     * plan is enrolled in, and it can never exceed that plan's own premium
     * (IRC §36B(b)(2): the lesser of the enrollment premium or the benchmark excess).
     * A bronze plan priced below the calculated credit therefore costs $0, not its full
     * premium — the excess is not refunded as cash. */
    var creditForPlan = Math.min(base.credit, silverAnnual);
    var creditForBronze = Math.min(base.credit, bronzeAnnual);
    var netSilver = silverAnnual - creditForPlan;
    var netBronze = bronzeAnnual - creditForBronze;
    var silverPlan = { name: 'Silver', premiumMonthly: silverMonthly, deductible: i.silverDeductible,
      coinsurance: i.silverCoinsurance, oopMax: i.silverOopMax, hsaEligible: false };
    var bronzePlan = { name: 'Bronze', premiumMonthly: bronzeMonthly, deductible: i.bronzeDeductible,
      coinsurance: i.bronzeCoinsurance, oopMax: i.bronzeOopMax, hsaEligible: false };
    var silverOOP = memberOOP(silverPlan, spend).oop;
    var bronzeOOP = memberOOP(bronzePlan, spend).oop;

    // what the cliff costs if income rises by one dollar from just under the line
    var atCliff = acaCredit({ householdSize: base.householdSize, magi: base.cliff - 1, benchmarkMonthly: i.benchmarkMonthly });
    var above = acaCredit({ householdSize: base.householdSize, magi: base.cliff + 1, benchmarkMonthly: i.benchmarkMonthly });

    return {
      credit: base,
      silverAnnual: silverAnnual,
      bronzeAnnual: bronzeAnnual,
      creditForPlan: creditForPlan,
      creditForBronze: creditForBronze,
      netSilverPremium: netSilver,
      netBronzePremium: netBronze,
      silverOOP: silverOOP,
      bronzeOOP: bronzeOOP,
      silverTotal: netSilver + silverOOP,
      bronzeTotal: netBronze + bronzeOOP,
      cheaper: (netSilver + silverOOP) <= (netBronze + bronzeOOP) ? 'silver' : 'bronze',
      cliffCreditAtLine: atCliff.credit,
      cliffCreditAbove: above.credit,
      cliffLoss: Math.max(0, atCliff.credit - above.credit),
      aalp: base.eligible ? base.pct : 0
    };
  }

  /* Net annual premium across the income sweep, for the subsidy chart. */
  function acaCurve(input, maxRatio, steps) {
    var i = input || {};
    var top = Math.max(1, num(maxRatio, 5));
    var n = Math.max(20, Math.round(num(steps, 200)));
    var size = Math.max(1, Math.round(num(i.householdSize, 1)));
    var fpl = povertyLine(size);
    var silverAnnual = Math.max(0, num(i.silverMonthly, 0)) * 12;
    var bronzeAnnual = Math.max(0, num(i.bronzeMonthly, 0)) * 12;
    var out = [];
    for (var k = 0; k <= n; k++) {
      var ratio = 1 + ((top - 1) * k) / n;
      var magi = Math.round(fpl * ratio);
      var c = acaCredit({ householdSize: size, magi: magi, benchmarkMonthly: i.benchmarkMonthly });
      var credit = Math.min(c.credit, silverAnnual);
      out.push({
        ratio: ratio,
        magi: magi,
        credit: credit,
        silver: silverAnnual - credit,
        bronze: bronzeAnnual - Math.min(c.credit, bronzeAnnual)
      });
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  return {
    ENGINE_VERSION: ENGINE_VERSION,
    SPEND_MAX: SPEND_MAX,
    FICA_RATE: FICA_RATE,
    LIMITS: LIMITS,
    HDHP: HDHP,
    hsaCheck: hsaCheck,
    ACA: ACA,
    num: num,
    clamp: clamp,
    round2: round2,
    roundTo: roundTo,
    normalizePlan: normalizePlan,
    normalizeOpts: normalizeOpts,
    memberOOP: memberOOP,
    oopMaxSpend: oopMaxSpend,
    spendForOOP: spendForOOP,
    hsaRoom: hsaRoom,
    planCost: planCost,
    netCost: netCost,
    worstCase: worstCase,
    curve: curve,
    breakpoints: breakpoints,
    crossovers: crossovers,
    bestIndexAt: bestIndexAt,
    bestRanges: bestRanges,
    compare: compare,
    povertyLine: povertyLine,
    cliffIncome: cliffIncome,
    applicablePct: applicablePct,
    acaCredit: acaCredit,
    acaScenario: acaScenario,
    acaCurve: acaCurve
  };
});

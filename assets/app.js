/* PlanCliff app — state, rendering, sharing. */
(function () {
  'use strict';

  var E = window.PlanCliff;
  var C = window.PCChart;
  var COLORS = ['#5b93f7', '#2ee6a8', '#ffc861'];
  var LETTERS = ['A', 'B', 'C'];
  var SPEND_MAX = E.SPEND_MAX;

  var $ = function (id) { return document.getElementById(id); };
  function money(v, dec) {
    var n = Math.round(v * (dec ? 100 : 1)) / (dec ? 100 : 1);
    return '$' + n.toLocaleString('en-US', { maximumFractionDigits: dec ? 2 : 0, minimumFractionDigits: dec ? 2 : 0 });
  }
  function money0(v) { return '$' + Math.round(v).toLocaleString('en-US'); }
  function pct(v) { return (v * 100).toFixed(v * 100 % 1 === 0 ? 0 : 1) + '%'; }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* ------------------------------------------------------------------ *
   * Defaults
   * ------------------------------------------------------------------ */
  function defaults() {
    return {
      mode: 'employer',
      spend: 6000,
      planCount: 3,
      plans: [
        { name: 'HDHP + HSA', premiumMonthly: 180, deductible: 4000, coinsurance: 0.20, oopMax: 6500, hsaEligible: true, employerHsa: 0 },
        { name: 'PPO Silver', premiumMonthly: 300, deductible: 1500, coinsurance: 0.20, oopMax: 9000, hsaEligible: false, employerHsa: 0 },
        { name: 'PPO Gold', premiumMonthly: 470, deductible: 500, coinsurance: 0.10, oopMax: 4500, hsaEligible: false, employerHsa: 0 }
      ],
      tax: { marginalRate: 0.22, stateRate: 0, payroll: true, coverage: 'self', age55: false, hsaContribution: 0, fsaContribution: 0, otherEligible: 0 },
      aca: {
        householdSize: 1, magi: 45000,
        benchmarkMonthly: 850, silverMonthly: 850, bronzeMonthly: 480, spend: 3000,
        silverDeductible: 5800, silverCoinsurance: 0.30, silverOopMax: 9200,
        bronzeDeductible: 7600, bronzeCoinsurance: 0.40, bronzeOopMax: 10500
      }
    };
  }

  var state = defaults();

  /* ------------------------------------------------------------------ *
   * URL state
   * ------------------------------------------------------------------ */
  function b64enc(s) {
    var bytes = new TextEncoder().encode(s), bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64dec(s) {
    var pad = s.replace(/-/g, '+').replace(/_/g, '/');
    while (pad.length % 4) pad += '=';
    var bin = atob(pad), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function readHash() {
    var h = location.hash || '';
    var m = h.match(/[#&]s=([^&]+)/);
    if (!m) return null;
    try {
      var obj = JSON.parse(b64dec(m[1]));
      if (!obj || !obj.plans || !obj.plans.length) return null;
      return merge(defaults(), obj);
    } catch (e) { return null; }
  }
  function merge(base, over) {
    var out = {};
    Object.keys(base).forEach(function (k) {
      if (over[k] === undefined) out[k] = base[k];
      else if (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) out[k] = merge(base[k], over[k]);
      else out[k] = over[k];
    });
    return out;
  }
  var saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      var payload = b64enc(JSON.stringify(state));
      try { history.replaceState(null, '', '#s=' + payload); } catch (e) { /* ignore */ }
    }, 250);
  }
  function shareUrl() {
    return location.origin + location.pathname + '#s=' + b64enc(JSON.stringify(state));
  }

  /* ------------------------------------------------------------------ *
   * Slider mapping (fine near $0, coarse near $150k)
   * ------------------------------------------------------------------ */
  var SLIDER_POW = 2.8;
  function spendToSlider(v) {
    return Math.round(Math.pow(clamp(v, 0, SPEND_MAX) / SPEND_MAX, 1 / SLIDER_POW) * 1000);
  }
  function sliderToSpend(s) {
    return Math.round(Math.pow(clamp(s, 0, 1000) / 1000, SLIDER_POW) * SPEND_MAX / 50) * 50;
  }

  /* ------------------------------------------------------------------ *
   * Plan cards
   * ------------------------------------------------------------------ */
  function planField(pi, key, label, value, opts) {
    opts = opts || {};
    var pre = opts.pre === undefined ? '$' : opts.pre;
    var unit = opts.unit || '';
    return '' +
      '<div class="f"' + (opts.hidden ? ' hidden' : '') + ' data-field="' + key + '">' +
        '<label>' + label + '</label>' +
        '<div class="inp">' + (pre ? '<span class="pre">' + pre + '</span>' : '') +
          '<input type="number" inputmode="decimal" min="0" step="' + (opts.step || 1) + '" ' +
          'data-pi="' + pi + '" data-key="' + key + '" value="' + value + '">' +
          (unit ? '<span class="unit">' + unit + '</span>' : '') +
        '</div>' +
      '</div>';
  }

  function buildPlanCards() {
    var host = $('plan-list');
    var html = '';
    for (var i = 0; i < state.planCount; i++) {
      var p = state.plans[i] || {};
      html += '<div class="plan-card" data-card="' + i + '" style="--pc:' + COLORS[i] + '">' +
        '<div class="pc-head">' +
          '<span class="swatch"></span>' +
          '<input type="text" maxlength="24" data-pi="' + i + '" data-key="name" value="' + esc(p.name || '') + '" aria-label="Plan ' + LETTERS[i] + ' name">' +
          (state.planCount > 2 && i === state.planCount - 1 ? '<button type="button" data-remove="' + i + '">Remove</button>' : '') +
        '</div>' +
        '<div class="plan-grid">' +
          planField(i, 'premiumMonthly', 'Premium / month', p.premiumMonthly) +
          planField(i, 'deductible', 'Deductible', p.deductible) +
          planField(i, 'coinsurance', 'Coinsurance', Math.round((p.coinsurance || 0) * 100), { pre: '', unit: '%', step: 1 }) +
          planField(i, 'oopMax', 'Out-of-pocket max', p.oopMax) +
        '</div>' +
        '<div class="pc-foot">' +
          '<label class="chk"><input type="checkbox" data-pi="' + i + '" data-key="hsaEligible"' + (p.hsaEligible ? ' checked' : '') + '><span>HSA-eligible (HDHP)</span></label>' +
        '</div>' +
        '<div class="plan-grid" style="margin-top:8px">' +
          planField(i, 'employerHsa', 'Employer HSA deposit / yr', p.employerHsa || 0, { hidden: !p.hsaEligible }) +
        '</div>' +
      '</div>';
    }
    host.innerHTML = html;
    $('add-plan').hidden = state.planCount >= 3;
  }

  function activePlans() {
    return state.plans.slice(0, state.planCount).map(function (p) {
      return {
        name: p.name, premiumMonthly: p.premiumMonthly, deductible: p.deductible,
        coinsurance: p.coinsurance, oopMax: p.oopMax,
        hsaEligible: p.hsaEligible, employerHsa: p.employerHsa
      };
    });
  }

  /* ------------------------------------------------------------------ *
   * Employer mode render
   * ------------------------------------------------------------------ */
  var chartSpec = null;
  var hoverX = null;
  var xView = 150000;

  function renderEmployer() {
    var plans = activePlans();
    var opts = {
      marginalRate: state.tax.marginalRate, stateRate: state.tax.stateRate, payroll: state.tax.payroll,
      coverage: state.tax.coverage, age55: state.tax.age55,
      hsaContribution: state.tax.hsaContribution, fsaContribution: state.tax.fsaContribution,
      otherEligible: state.tax.otherEligible
    };
    var spend = state.spend;
    var rows = plans.map(function (p, i) {
      var c = E.planCost(p, spend, opts);
      var w = E.worstCase(p, opts);
      c.index = i;
      c.worst = w;
      return c;
    });
    var byNet = rows.slice().sort(function (a, b) { return a.net - b.net; });
    var best = byNet[0], worst = byNet[byNet.length - 1];
    var bestWorst = rows.slice().sort(function (a, b) { return a.worst.net - b.worst.net; })[0];
    var ranges = E.bestRanges(plans, opts, SPEND_MAX);
    var spread = worst.net - best.net;

    /* ---- verdict ---- */
    var verdict = '<div class="res-hero">' +
      '<div class="lbl">Cheapest year at ' + money0(spend) + ' of care</div>' +
      '<div class="big pos">' + money0(best.net) + '</div>' +
      '<div class="sub"><b>' + esc(best.plan) + '</b>' +
        (spread > 0.5 ? ' — ' + money0(spread) + ' less than ' + esc(worst.plan) + ' (' + money0(worst.net) + ')' : '') +
      '</div>' +
      '<div class="pill">' + (spread > 0.5 ? 'saves ' + money0(spread) + ' a year' : 'only one plan in play') + '</div>' +
    '</div>';

    /* ---- stats ---- */
    var stats = '<div class="stats">' +
      '<div class="stat accent"><div class="k">Your out-of-pocket at ' + money0(spend) + '</div>' +
        '<div class="v">' + money0(best.oop) + '<small>of ' + money0(spend) + ' allowed care</small></div></div>' +
      '<div class="stat accent-b"><div class="k">Worst case, best plan</div>' +
        '<div class="v">' + money0(bestWorst.worst.net) + '<small>' + esc(bestWorst.plan) + ' at its OOP max</small></div></div>' +
      '<div class="stat warn"><div class="k">Worst-case spread</div>' +
        '<div class="v">' + money0(Math.max.apply(null, rows.map(function (r) { return r.worst.net; })) - Math.min.apply(null, rows.map(function (r) { return r.worst.net; }))) +
        '<small>between the safest and riskiest plan</small></div></div>' +
      '<div class="stat"><div class="k">Cheapest premium</div>' +
        '<div class="v">' + money0(Math.min.apply(null, rows.map(function (r) { return r.premium; }))) + '<small>a year before any care</small></div></div>' +
    '</div>';

    /* ---- table ---- */
    var tbl = '<div class="tbl-wrap"><table class="tbl"><thead><tr>' +
      '<th>Plan</th><th>Premium/yr</th><th>OOP max</th>' +
      '<th>You pay at ' + money0(spend) + '</th><th>Total at ' + money0(spend) + '</th><th>Worst year</th>' +
      '</tr></thead><tbody>';
    rows.forEach(function (r) {
      tbl += '<tr' + (r.index === best.index ? ' class="win"' : '') + '>' +
        '<td><span class="dot" style="background:' + COLORS[r.index] + '"></span>' + esc(r.plan) +
          (r.hsa.own || r.employerHsa ? ' <span style="color:#7d90a8;font-size:10.5px">HSA</span>' : '') + '</td>' +
        '<td>' + money0(r.premium) + '</td>' +
        '<td>' + money0(E.normalizePlan(plans[r.index]).oopMax) + '</td>' +
        '<td>' + money0(r.oop) + '</td>' +
        '<td class="v">' + money0(r.net) + '</td>' +
        '<td>' + money0(r.worst.net) + '</td>' +
      '</tr>';
    });
    tbl += '</tbody></table></div>' +
      '<p class="tip">Deductible and coinsurance for each plan sit in the cards on the left; this table is what they add up to for the year.</p>';

    /* ---- ranges ---- */
    var total = ranges.length ? (ranges[ranges.length - 1].to - ranges[0].from) : 1;
    var bar = '<div class="range-bar">';
    var list = '<div class="ranges">';
    ranges.forEach(function (r, k) {
      var w = ((r.to - r.from) / total) * 100;
      bar += '<i style="width:' + w.toFixed(2) + '%;background:' + COLORS[r.index] + '"></i>';
      var label = (r.to >= SPEND_MAX ? money0(r.from) + ' +' : money0(r.from) + ' – ' + money0(r.to));
      list += '<div class="range-row">' +
        '<span class="n" style="background:' + COLORS[r.index] + '">' + LETTERS[r.index] + '</span>' +
        '<span class="amt">' + label + '</span>' +
        '<span class="lab">' + esc(plans[r.index].name) + ' is cheapest<small>' +
          (k === 0 ? 'from the first dollar of care' : 'of annual allowed spending') + '</small></span>' +
      '</div>';
    });
    bar += '</div>';
    list += '</div>';

    var rangesBlock = '<div class="sec">Where each plan wins</div>' + bar + list +
      '<p class="tip">Crossovers are solved exactly: the curves are piecewise linear, so each break-even is a precise dollar figure, not a guess.</p>';

    /* ---- notes ---- */
    var notes = '';
    // HSA room still unused
    var hsaIdx = -1;
    for (var i = 0; i < plans.length; i++) if (plans[i].hsaEligible) { hsaIdx = i; break; }
    if (hsaIdx >= 0) {
      var room = E.hsaRoom(plans[hsaIdx], opts);
      var own = Math.min(state.tax.hsaContribution, room.room);
      if (room.room > own + 1) {
        var rate = state.tax.marginalRate + state.tax.stateRate + (state.tax.payroll ? E.FICA_RATE : 0);
        var extra = (room.room - own) * rate;
        var after = E.planCost(plans[hsaIdx], spend, Object.assign({}, opts, { hsaContribution: room.room }));
        var rival = best.index === hsaIdx ? (byNet[1] || null) : best;
        var rivalIdx = rival ? rival.index : null;
        var cross = rivalIdx === null ? null : E.crossovers(plans[hsaIdx], plans[rivalIdx], Object.assign({}, opts, { hsaContribution: room.room }), SPEND_MAX);
        notes += '<div class="note good"><h4>HSA room still open: ' + money0(room.room - own) + ' a year</h4>' +
          'Filling it to the ' + (state.tax.coverage === 'family' ? '$8,750 family' : '$4,400 self-only') + ' limit' +
          (state.tax.age55 ? ' plus the $1,000 catch-up' : '') +
          ' saves <b>' + money0(extra) + '</b> at your marginal rate' +
          (state.tax.payroll ? ' (income tax plus 7.65% payroll tax)' : '') +
          (rival ? '. That drops ' + esc(plans[hsaIdx].name) + ' to <b>' + money0(after.net) + '</b> at ' + money0(spend) + ' of care' +
            (cross && cross.length ? ', moving its first break-even with ' + esc(plans[rivalIdx].name) + ' to <b>' + money0(cross[0]) + '</b>' : '') : '') +
          '. HSA dollars roll over, so the tax saving is yours even in a year you barely use care.</div>';
      }
    }
    // FSA forfeiture
    rows.forEach(function (r) {
      if (r.forfeited > 0.5) {
        notes += '<div class="note bad"><h4>Your FSA is overfunded by ' + money0(r.forfeited) + '</h4>' +
          'At ' + money0(spend) + ' of care your own share on ' + esc(r.plan) + ' is ' + money0(r.oop) +
          ', so only ' + money0(r.fsa.usable) + ' of the ' + money0(r.fsa.contribution) + ' FSA can be used. ' +
          '$680 carries over; the rest is forfeited. Size the FSA to your expected out-of-pocket, not to the limit.</div>';
      }
    });
    // worst case note
    var caps = rows.map(function (r) { return { name: r.plan, v: r.worst.net }; }).sort(function (a, b) { return a.v - b.v; });
    notes += '<div class="note ' + (caps[caps.length - 1].v - caps[0].v > 3000 ? 'warn' : '') + '"><h4>A catastrophic year: ' + money0(caps[0].v) + ' vs ' + money0(caps[caps.length - 1].v) + '</h4>' +
      'Once the out-of-pocket maximum is reached the plan cannot cost more than premium plus cap, so ' +
      '<b>' + esc(caps[0].name) + '</b> tops out at ' + money0(caps[0].v) + ' and <b>' + esc(caps[caps.length - 1].name) + '</b> at ' + money0(caps[caps.length - 1].v) + '. ' +
      (best.index === byNet[byNet.length - 1].index ? 'Your cheapest year today is also the most expensive one if something goes badly wrong — that is the premium you are really paying.' : 'That ceiling, not the premium, is the number to look at if you have a bad-year risk.') +
      '</div>';

    /* ---- paint ---- */
    $('emp-verdict').innerHTML = verdict;
    $('emp-stats').innerHTML = stats;
    $('emp-table').innerHTML = tbl;
    $('emp-ranges').innerHTML = rangesBlock;
    $('emp-notes').innerHTML = notes;

    drawEmployerChart(plans, opts);
  }

  function drawEmployerChart(plans, opts) {
    var canvas = $('emp-chart');
    if (!canvas) return;
    var max = Math.min(xView, SPEND_MAX);
    var data = E.curve(plans, opts, max, 220);
    var series = plans.map(function (p, i) {
      return {
        name: p.name, color: COLORS[i], width: 2.4,
        points: data.map(function (row) { return [row.spend, row.net[i]]; })
      };
    });
    var markers = [];
    for (var i = 0; i < plans.length; i++) {
      for (var j = i + 1; j < plans.length; j++) {
        E.crossovers(plans[i], plans[j], opts, max).forEach(function (x) {
          markers.push({ x: x, label: money0(x), color: 'rgba(148,170,196,.5)' });
        });
      }
    }
    markers.sort(function (a, b) { return a.x - b.x; });
    var yMax = Math.max.apply(null, data.map(function (r) { return Math.max.apply(null, r.net); })) * 1.06;
    chartSpec = {
      series: series, xMin: 0, xMax: max, yMin: 0, yMax: yMax,
      markers: markers.slice(0, 5),
      vline: { x: state.spend },
      hover: hoverX,
      fill: 'rgba(91,147,247,.10)',
      xLabel: 'annual allowed medical spending',
      xFormat: function (v) { return C.fmtMoney(v, true); },
      padding: { l: 58, r: 18, t: 22, b: 34 }
    };
    C.draw(canvas, chartSpec);

    var legend = '';
    plans.forEach(function (p, i) {
      legend += '<span><i style="background:' + COLORS[i] + '"></i>' + esc(p.name) + '</span>';
    });
    legend += '<span><i class="dash"></i>break-even, white line = your spend</span>';
    $('emp-legend').innerHTML = legend;

    updateEmpReadout(plans, opts, hoverX === null ? state.spend : hoverX);
  }

  function updateEmpReadout(plans, opts, x) {
    var parts = plans.map(function (p, i) {
      return '<span style="color:' + COLORS[i] + '">■</span> ' + money0(E.netCost(p, x, opts));
    }).join(' &nbsp; ');
    $('emp-readout').innerHTML = 'At <b>' + money0(x) + '</b> of care: ' + parts;
  }

  /* ------------------------------------------------------------------ *
   * ACA mode render
   * ------------------------------------------------------------------ */
  function acaInputs() {
    var a = state.aca;
    return {
      householdSize: a.householdSize,
      magi: a.magi,
      benchmarkMonthly: a.benchmarkMonthly,
      silverMonthly: a.silverMonthly,
      bronzeMonthly: a.bronzeMonthly,
      expectedSpend: a.spend,
      silverDeductible: a.silverDeductible,
      silverCoinsurance: a.silverCoinsurance,
      silverOopMax: a.silverOopMax,
      bronzeDeductible: a.bronzeDeductible,
      bronzeCoinsurance: a.bronzeCoinsurance,
      bronzeOopMax: a.bronzeOopMax
    };
  }

  function renderAca() {
    var input = acaInputs();
    var sc = E.acaScenario(input);
    var base = sc.credit;
    var spend = state.aca.spend;
    var ratioPct = base.ratio * 100;

    var status = base.overCliff ? 'over the cliff' : base.belowMedicaid ? 'below 100% FPL' : money0(base.roomsToCliff) + ' of room';
    var pillClass = base.overCliff ? 'bad' : base.belowMedicaid ? 'warn' : '';

    var verdict = '<div class="res-hero">' +
      '<div class="lbl">Your 2027 premium tax credit</div>' +
      '<div class="big ' + (base.eligible ? 'pos' : 'neutral') + '">' + money0(base.credit) + '</div>' +
      '<div class="sub">on a ' + money0(base.benchmarkAnnual) + ' benchmark silver plan, at ' +
        money0(base.magi) + ' of income (' + ratioPct.toFixed(1) + '% FPL)</div>' +
      '<div class="pill ' + pillClass + '">' + (base.eligible ? 'your share is ' + pct(base.pct) + ' of income' : status) + '</div>' +
    '</div>';

    var stats = '<div class="stats">' +
      '<div class="stat accent"><div class="k">Silver plan, net premium</div>' +
        '<div class="v">' + money0(sc.netSilverPremium) + '<small>' + money0(sc.silverAnnual) + ' minus the credit</small></div></div>' +
      '<div class="stat accent-b"><div class="k">Your total at ' + money0(spend) + ' of care</div>' +
        '<div class="v">' + money0(Math.min(sc.silverTotal, sc.bronzeTotal)) +
        '<small>' + (sc.cheaper === 'silver' ? 'silver' : 'bronze') + ' wins by ' + money0(Math.abs(sc.silverTotal - sc.bronzeTotal)) + '</small></div></div>' +
      '<div class="stat ' + (base.overCliff ? 'bad' : '') + '"><div class="k">Distance to the 400% cliff</div>' +
        '<div class="v">' + (base.overCliff ? 'past it' : money0(base.roomsToCliff)) +
        '<small>cliff at ' + money0(base.cliff) + ' of MAGI</small></div></div>' +
      '<div class="stat warn"><div class="k">What one dollar costs there</div>' +
        '<div class="v">' + money0(sc.cliffLoss) + '<small>the credit you lose crossing the line</small></div></div>' +
    '</div>';

    var tbl = '<div class="tbl-wrap"><table class="tbl"><thead><tr>' +
      '<th>Plan</th><th>Premium/yr</th><th>Credit</th><th>Net premium</th>' +
      '<th>Your share</th><th>Total</th></tr></thead><tbody>' +
      '<tr' + (sc.cheaper === 'silver' ? ' class="win"' : '') + '>' +
        '<td><span class="dot" style="background:#5b93f7"></span>Silver</td>' +
        '<td>' + money0(sc.silverAnnual) + '</td><td>' + money0(sc.creditForPlan) + '</td>' +
        '<td>' + money0(sc.netSilverPremium) + '</td>' +
        '<td>' + money0(sc.silverOOP) + '</td><td class="v">' + money0(sc.silverTotal) + '</td></tr>' +
      '<tr' + (sc.cheaper === 'bronze' ? ' class="win"' : '') + '>' +
        '<td><span class="dot" style="background:#2ee6a8"></span>Bronze</td>' +
        '<td>' + money0(sc.bronzeAnnual) + '</td><td>' + money0(sc.creditForBronze) + '</td>' +
        '<td>' + money0(sc.netBronzePremium) + '</td>' +
        '<td>' + money0(sc.bronzeOOP) + '</td><td class="v">' + money0(sc.bronzeTotal) + '</td></tr>' +
      '</tbody></table></div>' +
      '<p class="tip">Your share is what you pay of the ' + money0(spend) + ' of care; deductible ' + money0(state.aca.silverDeductible) +
      ' on silver, ' + money0(state.aca.bronzeDeductible) + ' on bronze. ' +
      'The credit is the same dollar amount on any metal level, but it can never exceed the plan\u2019s own premium: ' +
      'a bronze plan cheaper than your credit costs $0 (the excess is not paid out), and a gold plan simply pays the difference. ' +
      'What bronze gives up is the silver cost-sharing reduction, which the deductible above does not model.</p>';

    var cliff = '<div class="sec">The 400% FPL cliff</div>' +
      '<div class="cliff-grid">' +
        '<div class="stat"><div class="k">Cliff income, ' + base.householdSize + ' ' + (base.householdSize > 1 ? 'people' : 'person') + '</div>' +
          '<div class="v">' + money0(base.cliff) + '<small>4 x ' + money0(base.fpl) + ' poverty line</small></div></div>' +
        '<div class="stat bad"><div class="k">Credit just under the line</div>' +
          '<div class="v">' + money0(sc.cliffCreditAtLine) + '<small>and $0 one dollar over it</small></div></div>' +
      '</div>' +
      '<div class="note ' + (base.overCliff ? 'bad' : 'warn') + '"><h4>' +
        (base.overCliff ? 'You are above the cliff' : 'You are ' + money0(base.roomsToCliff) + ' away from losing everything') + '</h4>' +
        (base.overCliff
          ? 'At ' + money0(base.magi) + ' of MAGI this household gets no premium tax credit for 2027: the full ' + money0(sc.silverAnnual) + ' silver premium is on you. ' +
            'If income can be moved below ' + money0(base.cliff) + ' (an HSA contribution, a retirement contribution, a business deduction), the credit comes back at ' + money0(sc.cliffCreditAtLine) + ' a year. ' +
            'Those moves have to happen in the tax year the marketplace looks at.'
          : 'Earning one dollar more than ' + money0(base.cliff) + ' of MAGI erases the entire credit. At the line it is worth <b>' + money0(sc.cliffCreditAtLine) +
            '</b>, so a raise or a bonus that lands you there can cost far more than it pays. An HSA or traditional IRA contribution lowers MAGI dollar for dollar.') +
      '</div>';

    $('aca-verdict').innerHTML = verdict;
    $('aca-stats').innerHTML = stats;
    $('aca-table').innerHTML = tbl;
    $('aca-cliff').innerHTML = cliff;

    drawAcaChart(input, sc);
  }

  function drawAcaChart(input, sc) {
    var canvas = $('aca-chart');
    if (!canvas) return;
    var fpl = E.povertyLine(state.aca.householdSize);
    var top = fpl * 5;
    var data = E.acaCurve({
      householdSize: state.aca.householdSize,
      silverMonthly: state.aca.silverMonthly,
      bronzeMonthly: state.aca.bronzeMonthly,
      benchmarkMonthly: state.aca.benchmarkMonthly
    }, 5, 240);
    var series = [
      { name: 'Silver, after credit', color: '#5b93f7', width: 2.5, points: data.map(function (d) { return [d.magi, d.silver]; }) },
      { name: 'Bronze, after credit', color: '#2ee6a8', width: 2.2, points: data.map(function (d) { return [d.magi, d.bronze]; }) }
    ];
    var yMax = Math.max(state.aca.silverMonthly, state.aca.bronzeMonthly) * 12 * 1.08;
    chartSpec = {
      series: series, xMin: fpl, xMax: top, yMin: 0, yMax: yMax,
      bands: [{ from: E.cliffIncome(state.aca.householdSize), to: top, color: 'rgba(255,114,133,.07)' }],
      markers: [{ x: E.cliffIncome(state.aca.householdSize), label: '400% cliff ' + money0(E.cliffIncome(state.aca.householdSize)), color: 'rgba(255,114,133,.65)' }],
      vline: { x: state.aca.magi },
      hover: hoverX,
      fill: 'rgba(91,147,247,.08)',
      xLabel: 'household MAGI',
      xFormat: function (v) { return C.fmtMoney(v, true); },
      padding: { l: 58, r: 18, t: 22, b: 34 }
    };
    C.draw(canvas, chartSpec);
    $('aca-legend').innerHTML =
      '<span><i style="background:#5b93f7"></i>Silver net premium</span>' +
      '<span><i style="background:#2ee6a8"></i>Bronze net premium</span>' +
      '<span><i class="dash"></i>400% FPL cliff</span>';
    updateAcaReadout(input);
  }

  function updateAcaReadout(input) {
    var x = hoverX === null ? state.aca.magi : hoverX;
    var c = E.acaCredit({ householdSize: state.aca.householdSize, magi: x, benchmarkMonthly: state.aca.benchmarkMonthly });
    var silver = Math.max(0, state.aca.silverMonthly * 12 - Math.min(c.credit, state.aca.silverMonthly * 12));
    var bronze = Math.max(0, state.aca.bronzeMonthly * 12 - Math.min(c.credit, state.aca.bronzeMonthly * 12));
    $('aca-readout').innerHTML = 'At <b>' + money0(x) + '</b> MAGI (' + (c.ratio * 100).toFixed(0) + '% FPL): credit <b>' +
      money0(c.credit) + '</b> · silver ' + money0(silver) + ' · bronze ' + money0(bronze);
  }

  /* ------------------------------------------------------------------ *
   * PNG summary card
   * ------------------------------------------------------------------ */
  function downloadCard() {
    var W = 1200, H = 630;
    var cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    var g = cv.getContext('2d');
    var bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#0b1320'); bg.addColorStop(1, '#060a11');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    var glow = g.createRadialGradient(140, -60, 20, 140, -60, 620);
    glow.addColorStop(0, 'rgba(91,147,247,.30)'); glow.addColorStop(1, 'rgba(91,147,247,0)');
    g.fillStyle = glow; g.fillRect(0, 0, W, H);

    g.fillStyle = '#2ee6a8'; g.font = 'bold 15px -apple-system,Segoe UI,Roboto,sans-serif';
    g.fillText('PLANCLIFF', 56, 64);
    g.fillStyle = '#8497ac'; g.font = '15px -apple-system,Segoe UI,Roboto,sans-serif';
    g.fillText('health plan cost curve · 2027 open enrollment', 56, 88);

    var plans = activePlans();
    var opts = {
      marginalRate: state.tax.marginalRate, stateRate: state.tax.stateRate, payroll: state.tax.payroll,
      coverage: state.tax.coverage, age55: state.tax.age55,
      hsaContribution: state.tax.hsaContribution, fsaContribution: state.tax.fsaContribution,
      otherEligible: state.tax.otherEligible
    };
    var head, big, sub;
    if (state.mode === 'aca') {
      var sc = E.acaScenario(acaInputs());
      head = 'At ' + money0(state.aca.magi) + ' of income';
      big = money0(sc.credit.credit) + ' credit';
      sub = 'Silver net ' + money0(sc.netSilverPremium) + ' · Bronze ' + money0(sc.netBronzePremium) +
            ' · cliff at ' + money0(sc.credit.cliff);
      var cdata = E.acaCurve({
        householdSize: state.aca.householdSize, silverMonthly: state.aca.silverMonthly,
        bronzeMonthly: state.aca.bronzeMonthly, benchmarkMonthly: state.aca.benchmarkMonthly
      }, 5, 80);
      drawCardChart(g, 56, 300, 700, 240, [
        { color: '#5b93f7', points: cdata.map(function (d) { return [d.magi, d.silver]; }) },
        { color: '#2ee6a8', points: cdata.map(function (d) { return [d.magi, d.bronze]; }) }
      ], E.povertyLine(state.aca.householdSize), E.povertyLine(state.aca.householdSize) * 5, Math.max(state.aca.silverMonthly, state.aca.bronzeMonthly) * 12, state.aca.magi);
    } else {
      var rows = plans.map(function (p, i) {
        var c = E.planCost(p, state.spend, opts); c.index = i; return c;
      }).sort(function (a, b) { return a.net - b.net; });
      head = 'At ' + money0(state.spend) + ' of annual care';
      big = money0(rows[0].net);
      sub = rows[0].plan + ' is cheapest' + (rows.length > 1 ? ' · ' + money0(rows[rows.length - 1].net - rows[0].net) + ' less than the priciest year' : '');
      var data = E.curve(plans, opts, 150000, 120);
      drawCardChart(g, 56, 300, 700, 240,
        plans.map(function (p, i) {
          return { color: COLORS[i], points: data.map(function (row) { return [row.spend, row.net[i]]; }) };
        }), 0, 150000, Math.max.apply(null, data.map(function (r) { return Math.max.apply(null, r.net); })), state.spend);
    }

    g.fillStyle = '#e9f1fa'; g.font = '600 22px -apple-system,Segoe UI,Roboto,sans-serif';
    g.fillText(head, 56, 152);
    g.fillStyle = '#2ee6a8'; g.font = 'bold 68px -apple-system,Segoe UI,Roboto,sans-serif';
    g.fillText(big, 52, 224);
    g.fillStyle = '#b6c5d6'; g.font = '22px -apple-system,Segoe UI,Roboto,sans-serif';
    g.fillText(sub.length > 62 ? sub.slice(0, 61) + '…' : sub, 56, 258);

    // right column: the numbers that matter in this mode
    var side = [];
    if (state.mode === 'aca') {
      side = [
        { color: '#5b93f7', label: 'Credit', value: money0(sc.credit.credit) },
        { color: '#5b93f7', label: 'Net silver premium', value: money0(sc.netSilverPremium) },
        { color: '#2ee6a8', label: 'Bronze net premium', value: money0(sc.netBronzePremium) },
        { color: '#ff7285', label: 'Cliff at', value: money0(sc.credit.cliff) }
      ];
    } else {
      plans.map(function (p, i) {
        var c = E.planCost(p, state.spend, opts); c.index = i; return c;
      }).sort(function (a, b) { return a.net - b.net; }).forEach(function (r) {
        side.push({ color: COLORS[r.index], label: r.plan, value: money0(r.net) });
      });
    }
    if (side.length) {
      var y = 330;
      side.forEach(function (r) {
        g.fillStyle = r.color;
        g.fillRect(830, y - 16, 12, 12);
        g.fillStyle = '#e9f1fa'; g.font = '600 20px -apple-system,Segoe UI,Roboto,sans-serif';
        g.fillText(r.label.length > 17 ? r.label.slice(0, 16) + '…' : r.label, 854, y);
        g.fillStyle = '#b6c5d6'; g.font = '20px -apple-system,Segoe UI,Roboto,sans-serif';
        g.fillText(r.value, 1090, y);
        y += 44;
      });
    }

    g.fillStyle = '#66788f'; g.font = '17px -apple-system,Segoe UI,Roboto,sans-serif';
    g.fillText('plancliff · free, no signup, nothing leaves your browser', 56, 596);
    g.fillStyle = '#3d4d61'; g.font = '14px -apple-system,Segoe UI,Roboto,sans-serif';
    g.fillText('Estimates only — not insurance, tax or legal advice. Verify against your plan\'s Summary of Benefits.', 56, 618);

    var a = document.createElement('a');
    a.download = 'plancliff-' + (state.mode === 'aca' ? 'aca' : 'plans') + '.png';
    a.href = cv.toDataURL('image/png');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast('Summary card saved');
  }

  function drawCardChart(g, x0, y0, w, h, series, xMin, xMax, yMax, vx) {
    g.strokeStyle = 'rgba(148,170,196,.18)';
    g.lineWidth = 1;
    for (var i = 0; i <= 4; i++) {
      var y = y0 + (h * i) / 4;
      g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 + w, y); g.stroke();
    }
    series.forEach(function (s) {
      g.strokeStyle = s.color; g.lineWidth = 3; g.lineJoin = 'round'; g.lineCap = 'round';
      g.beginPath();
      s.points.forEach(function (p, k) {
        var px = x0 + ((p[0] - xMin) / (xMax - xMin)) * w;
        var py = y0 + h - (p[1] / yMax) * h;
        if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
      });
      g.stroke();
    });
    if (vx !== undefined) {
      var px = x0 + ((vx - xMin) / (xMax - xMin)) * w;
      g.strokeStyle = 'rgba(233,241,250,.6)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(px, y0); g.lineTo(px, y0 + h); g.stroke();
    }
  }

  /* ------------------------------------------------------------------ *
   * Wiring
   * ------------------------------------------------------------------ */
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('on'); }, 2200);
  }

  function copyText(text, msg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(msg); },
        function () { fallbackCopy(text, msg); });
    } else fallbackCopy(text, msg);
  }
  function fallbackCopy(text, msg) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(msg); } catch (e) { toast('Copy failed'); }
    document.body.removeChild(ta);
  }

  function summaryText() {
    var lines = [];
    if (state.mode === 'aca') {
      var sc = E.acaScenario(acaInputs());
      var c = sc.credit;
      lines.push('PlanCliff — ACA marketplace, 2027 coverage year');
      lines.push('Household of ' + c.householdSize + ', MAGI ' + money0(c.magi) + ' (' + (c.ratio * 100).toFixed(1) + '% FPL)');
      lines.push('Cliff at ' + money0(c.cliff) + ' · credit ' + money0(c.credit) + ' a year');
      lines.push('Silver: ' + money0(sc.silverAnnual) + ' - credit = ' + money0(sc.netSilverPremium) + ' net');
      lines.push('Bronze: ' + money0(sc.bronzeAnnual) + ' - credit ' + money0(sc.creditForBronze) + ' = ' + money0(sc.netBronzePremium) + ' net');
      lines.push('At ' + money0(state.aca.spend) + ' of care: silver ' + money0(sc.silverTotal) + ', bronze ' + money0(sc.bronzeTotal));
      lines.push('Crossing the cliff costs ' + money0(sc.cliffLoss) + ' in one dollar.');
    } else {
      var plans = activePlans();
      var opts = {
        marginalRate: state.tax.marginalRate, stateRate: state.tax.stateRate, payroll: state.tax.payroll,
        coverage: state.tax.coverage, age55: state.tax.age55,
        hsaContribution: state.tax.hsaContribution, fsaContribution: state.tax.fsaContribution,
        otherEligible: state.tax.otherEligible
      };
      var rows = plans.map(function (p, i) { var c = E.planCost(p, state.spend, opts); c.index = i; return c; })
        .sort(function (a, b) { return a.net - b.net; });
      lines.push('PlanCliff — annual net cost of health plans, 2027 plan year');
      lines.push('Expected care: ' + money0(state.spend) + ' of allowed spending');
      rows.forEach(function (r) {
        lines.push('  ' + r.plan + ': ' + money0(r.net) + ' total (' + money0(r.premium) + ' premium + ' + money0(r.oop) + ' out of pocket' +
          (r.hsa.savings ? ', HSA saves ' + money0(r.hsa.savings) : '') + '), worst case ' + money0(r.worst.net));
      });
      var ranges = E.bestRanges(plans, opts, SPEND_MAX);
      lines.push('Cheapest by spending level: ' + ranges.map(function (r) {
        return (r.to >= SPEND_MAX ? money0(r.from) + '+' : money0(r.from) + '-' + money0(r.to)) + ' ' + plans[r.index].name;
      }).join(' | '));
      lines.push('Estimates only. Not insurance or tax advice.');
    }
    lines.push(shareUrl());
    return lines.join('\n');
  }

  function syncInputs() {
    $('spend').value = state.spend;
    $('spend-range').value = spendToSlider(state.spend);
    $('rate').value = String(state.tax.marginalRate);
    $('state-rate').value = Math.round(state.tax.stateRate * 1000) / 10;
    $('payroll').checked = !!state.tax.payroll;
    $('coverage').value = state.tax.coverage;
    $('age55').checked = !!state.tax.age55;
    $('hsa-contrib').value = state.tax.hsaContribution;
    $('fsa-contrib').value = state.tax.fsaContribution;
    $('other-elig').value = state.tax.otherEligible;

    $('hh-size').value = String(state.aca.householdSize);
    $('magi').value = state.aca.magi;
    $('magi-range').value = state.aca.magi;
    $('magi-range').max = String(E.povertyLine(state.aca.householdSize) * 5);
    $('bench-prem').value = state.aca.benchmarkMonthly;
    $('silver-prem').value = state.aca.silverMonthly;
    $('bronze-prem').value = state.aca.bronzeMonthly;
    $('aca-spend').value = state.aca.spend;
    $('silver-ded').value = state.aca.silverDeductible;
    $('silver-coins').value = Math.round(state.aca.silverCoinsurance * 100);
    $('silver-oop').value = state.aca.silverOopMax;
    $('bronze-ded').value = state.aca.bronzeDeductible;
    $('bronze-coins').value = Math.round(state.aca.bronzeCoinsurance * 100);
    $('bronze-oop').value = state.aca.bronzeOopMax;

    buildPlanCards();
  }

  function setMode(mode) {
    state.mode = mode;
    $('mode-employer').hidden = mode !== 'employer';
    $('mode-aca').hidden = mode !== 'aca';
    document.querySelectorAll('.mode-tabs button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.mode === mode);
    });
    render();
    save();
  }

  var renderTimer = null;
  function render() {
    if (state.mode === 'employer') renderEmployer();
    else renderAca();
  }
  function renderSoon() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(render, 0);
  }

  function bind() {
    // mode
    document.querySelectorAll('.mode-tabs button').forEach(function (b) {
      b.addEventListener('click', function () { hoverX = null; setMode(b.dataset.mode); });
    });

    // spend
    $('spend').addEventListener('input', function () {
      state.spend = clamp(Math.round(E.num(this.value, 0) / 50) * 50, 0, SPEND_MAX);
      $('spend-range').value = spendToSlider(state.spend);
      renderSoon(); save();
    });
    $('spend-range').addEventListener('input', function () {
      state.spend = sliderToSpend(E.num(this.value, 0));
      $('spend').value = state.spend;
      renderSoon(); save();
    });

    // plan list (delegated)
    $('plan-list').addEventListener('input', function (ev) {
      var t = ev.target;
      var pi = t.dataset.pi;
      if (pi === undefined) return;
      var i = +pi, key = t.dataset.key;
      var p = state.plans[i];
      if (!p) return;
      if (key === 'name') { p.name = t.value.slice(0, 24); renderSoon(); save(); return; }
      if (key === 'hsaEligible') {
        p.hsaEligible = t.checked;
        var card = t.closest('.plan-card');
        var f = card && card.querySelector('[data-field="employerHsa"]');
        if (f) f.hidden = !t.checked;
        renderSoon(); save(); return;
      }
      var v = E.num(t.value, 0);
      if (key === 'coinsurance') p.coinsurance = clamp(v / 100, 0, 1);
      else p[key] = Math.max(0, v);
      renderSoon(); save();
    });
    $('plan-list').addEventListener('change', function (ev) {
      if (ev.target.dataset.key === 'hsaEligible') return;
    });
    $('plan-list').addEventListener('click', function (ev) {
      var rm = ev.target.dataset && ev.target.dataset.remove;
      if (rm !== undefined) {
        state.planCount = 2;
        buildPlanCards(); renderSoon(); save();
      }
    });
    $('add-plan').addEventListener('click', function () {
      state.planCount = 3;
      buildPlanCards(); renderSoon(); save();
    });

    // tax settings
    $('rate').addEventListener('change', function () { state.tax.marginalRate = E.num(this.value, 0); renderSoon(); save(); });
    $('state-rate').addEventListener('input', function () { state.tax.stateRate = clamp(E.num(this.value, 0) / 100, 0, 0.2); renderSoon(); save(); });
    $('payroll').addEventListener('change', function () { state.tax.payroll = this.checked; renderSoon(); save(); });
    $('coverage').addEventListener('change', function () { state.tax.coverage = this.value; renderSoon(); save(); });
    $('age55').addEventListener('change', function () { state.tax.age55 = this.checked; renderSoon(); save(); });
    $('hsa-contrib').addEventListener('input', function () { state.tax.hsaContribution = Math.max(0, E.num(this.value, 0)); renderSoon(); save(); });
    $('fsa-contrib').addEventListener('input', function () { state.tax.fsaContribution = Math.max(0, E.num(this.value, 0)); renderSoon(); save(); });
    $('other-elig').addEventListener('input', function () { state.tax.otherEligible = Math.max(0, E.num(this.value, 0)); renderSoon(); save(); });

    // ACA inputs
    $('hh-size').addEventListener('change', function () {
      state.aca.householdSize = +this.value;
      $('magi-range').max = String(E.povertyLine(state.aca.householdSize) * 5);
      renderSoon(); save();
    });
    $('magi').addEventListener('input', function () {
      state.aca.magi = Math.max(0, E.num(this.value, 0));
      $('magi-range').value = state.aca.magi;
      renderSoon(); save();
    });
    $('magi-range').addEventListener('input', function () {
      state.aca.magi = Math.round(E.num(this.value, 0) / 100) * 100;
      $('magi').value = state.aca.magi;
      renderSoon(); save();
    });
    [['bench-prem', 'benchmarkMonthly'], ['silver-prem', 'silverMonthly'], ['bronze-prem', 'bronzeMonthly'],
     ['aca-spend', 'spend'], ['silver-ded', 'silverDeductible'], ['silver-oop', 'silverOopMax'],
     ['bronze-ded', 'bronzeDeductible'], ['bronze-oop', 'bronzeOopMax']
    ].forEach(function (pair) {
      $(pair[0]).addEventListener('input', function () {
        state.aca[pair[1]] = Math.max(0, E.num(this.value, 0));
        renderSoon(); save();
      });
    });
    [['silver-coins', 'silverCoinsurance'], ['bronze-coins', 'bronzeCoinsurance']].forEach(function (pair) {
      $(pair[0]).addEventListener('input', function () {
        state.aca[pair[1]] = clamp(E.num(this.value, 0) / 100, 0, 1);
        renderSoon(); save();
      });
    });

    // actions
    document.addEventListener('click', function (ev) {
      var a = ev.target.closest ? ev.target.closest('[data-action]') : null;
      if (!a) return;
      var act = a.dataset.action;
      if (act === 'summary') copyText(summaryText(), 'Summary copied');
      else if (act === 'link') copyText(shareUrl(), 'Share link copied');
      else if (act === 'png') downloadCard();
      else if (act === 'reset') {
        state = defaults();
        syncInputs(); render(); save();
        toast('Reset to the sample plans');
      }
    });

    // chart interaction
    ['emp-chart', 'aca-chart'].forEach(function (id) {
      var cv = $(id);
      var spec = function () { return chartSpec; };
      cv.addEventListener('pointermove', function (ev) {
        var s = spec();
        if (!s) return;
        var x = C.pickX(cv, ev.clientX, s);
        if (x === null) return;
        hoverX = x;
        C.draw(cv, Object.assign({}, s, { hover: x }));
        if (state.mode === 'employer') updateEmpReadout(activePlans(), currentOpts(), x);
        else updateAcaReadout();
      });
      cv.addEventListener('pointerleave', function () {
        var s = spec();
        hoverX = null;
        if (!s) return;
        C.draw(cv, Object.assign({}, s, { hover: null }));
        if (state.mode === 'employer') updateEmpReadout(activePlans(), currentOpts(), state.spend);
        else updateAcaReadout();
      });
      cv.addEventListener('click', function (ev) {
        var s = spec();
        if (!s) return;
        var x = C.pickX(cv, ev.clientX, s);
        if (x === null) return;
        if (state.mode === 'employer') {
          state.spend = clamp(Math.round(x / 50) * 50, 0, SPEND_MAX);
          $('spend').value = state.spend;
          $('spend-range').value = spendToSlider(state.spend);
        } else {
          state.aca.magi = Math.round(x / 100) * 100;
          $('magi').value = state.aca.magi;
          $('magi-range').value = state.aca.magi;
        }
        hoverX = null;
        render(); save();
      });
    });

    // x-view buttons
    document.querySelectorAll('[data-xview]').forEach(function (b) {
      b.addEventListener('click', function () {
        xView = +b.dataset.xview;
        document.querySelectorAll('[data-xview]').forEach(function (o) { o.classList.toggle('on', o === b); });
        render();
      });
    });

    // resize
    var rz = null;
    window.addEventListener('resize', function () {
      clearTimeout(rz);
      rz = setTimeout(function () {
        if (state.mode === 'employer') drawEmployerChart(activePlans(), currentOpts());
        else drawAcaChart(acaInputs(), E.acaScenario(acaInputs()));
      }, 120);
    });
  }

  function currentOpts() {
    return {
      marginalRate: state.tax.marginalRate, stateRate: state.tax.stateRate, payroll: state.tax.payroll,
      coverage: state.tax.coverage, age55: state.tax.age55,
      hsaContribution: state.tax.hsaContribution, fsaContribution: state.tax.fsaContribution,
      otherEligible: state.tax.otherEligible
    };
  }

  /* ------------------------------------------------------------------ */
  function init() {
    var fromHash = readHash();
    if (fromHash) state = fromHash;
    syncInputs();
    bind();
    setMode(state.mode || 'employer');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

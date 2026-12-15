/*!
 * PlanCliff chart — a small, dependency-free canvas line chart.
 * Handles device pixel ratio, responsive resize, shaded bands, crossover markers,
 * a highlighted vertical line and a hover crosshair.
 */
(function (root) {
  'use strict';

  var FONT = '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif';

  function makeTicks(min, max, target) {
    var span = max - min;
    if (!(span > 0)) return [min];
    var raw = span / Math.max(1, target);
    var mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var norm = raw / mag;
    var step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
    var out = [];
    for (var v = Math.ceil(min / step) * step; v <= max + step * 1e-6; v += step) out.push(v);
    return out;
  }

  function fmtMoney(v, compact) {
    var n = Math.round(v);
    if (compact) {
      if (Math.abs(n) >= 1000000) return '$' + (n / 1000000).toFixed(n % 1000000 === 0 ? 0 : 1) + 'M';
      if (Math.abs(n) >= 1000) return '$' + (n / 1000).toFixed(n % 1000 === 0 ? 0 : 1) + 'k';
    }
    return '$' + n.toLocaleString('en-US');
  }

  function draw(canvas, spec) {
    if (!canvas) return;
    var dpr = Math.min(3, root.devicePixelRatio || 1);
    var cssW = canvas.clientWidth || 640;
    var cssH = canvas.clientHeight || 320;
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    var pad = spec.padding || { l: 58, r: 18, t: 18, b: 34 };
    var w = cssW - pad.l - pad.r;
    var h = cssH - pad.t - pad.b;
    if (w <= 10 || h <= 10) return;

    var xMin = spec.xMin || 0;
    var xMax = spec.xMax || 1;
    var yMax = spec.yMax;
    if (yMax === undefined) {
      yMax = 0;
      (spec.series || []).forEach(function (s) {
        s.points.forEach(function (p) { if (p[1] > yMax) yMax = p[1]; });
      });
      yMax = yMax * 1.08 || 1;
    }
    var yMin = spec.yMin || 0;

    function X(v) { return pad.l + ((v - xMin) / (xMax - xMin)) * w; }
    function Y(v) { return pad.t + h - ((v - yMin) / (yMax - yMin)) * h; }

    // ---- shaded bands ----
    (spec.bands || []).forEach(function (b) {
      var x0 = Math.max(xMin, b.from), x1 = Math.min(xMax, b.to);
      if (x1 <= x0) return;
      ctx.fillStyle = b.color || 'rgba(255,114,133,.08)';
      ctx.fillRect(X(x0), pad.t, X(x1) - X(x0), h);
    });

    // ---- horizontal grid + y labels ----
    var yt = makeTicks(yMin, yMax, 5);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.font = '11px ' + FONT;
    yt.forEach(function (v) {
      var y = Y(v);
      if (y < pad.t - 1 || y > pad.t + h + 1) return;
      ctx.strokeStyle = v === 0 ? 'rgba(148,170,196,.34)' : 'rgba(148,170,196,.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.l, Math.round(y) + 0.5);
      ctx.lineTo(pad.l + w, Math.round(y) + 0.5);
      ctx.stroke();
      ctx.fillStyle = '#7d90a8';
      ctx.fillText(fmtMoney(v, true), pad.l - 8, y);
    });

    // ---- x labels ----
    var xt = spec.xTicks || makeTicks(xMin, xMax, 5);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    xt.forEach(function (v) {
      if (v < xMin - 1e-6 || v > xMax + 1e-6) return;
      ctx.strokeStyle = 'rgba(148,170,196,.07)';
      ctx.beginPath();
      ctx.moveTo(Math.round(X(v)) + 0.5, pad.t);
      ctx.lineTo(Math.round(X(v)) + 0.5, pad.t + h);
      ctx.stroke();
      ctx.fillStyle = '#7d90a8';
      ctx.fillText(spec.xFormat ? spec.xFormat(v) : fmtMoney(v, true), X(v), pad.t + h + 8);
    });

    // ---- area under the first series ----
    var first = (spec.series || [])[0];
    if (first && spec.fill && first.points.length > 1) {
      var g = ctx.createLinearGradient(0, pad.t, 0, pad.t + h);
      g.addColorStop(0, spec.fill);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(X(first.points[0][0]), Y(yMin));
      first.points.forEach(function (p) { ctx.lineTo(X(p[0]), Y(p[1])); });
      ctx.lineTo(X(first.points[first.points.length - 1][0]), Y(yMin));
      ctx.closePath();
      ctx.fill();
    }

    // ---- series ----
    (spec.series || []).forEach(function (s) {
      if (!s.points.length) return;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width || 2.4;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (s.dashed) ctx.setLineDash([6, 5]); else ctx.setLineDash([]);
      ctx.beginPath();
      s.points.forEach(function (p, i) {
        var x = X(p[0]), y = Y(p[1]);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
    });

    // ---- crossover markers ----
    (spec.markers || []).forEach(function (m, mi) {
      if (m.x < xMin || m.x > xMax) return;
      var x = X(m.x);
      ctx.strokeStyle = m.color || 'rgba(255,255,255,.30)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(x, pad.t + 12);
      ctx.lineTo(x, pad.t + h);
      ctx.stroke();
      ctx.setLineDash([]);
      if (m.label) {
        ctx.fillStyle = m.color || '#b6c5d6';
        ctx.font = '10.5px ' + FONT;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        // two rows so neighbouring break-evens never print over each other
        ctx.fillText(m.label, x, pad.t + h - 4 - (mi % 2 ? 15 : 0));
      }
    });

    // ---- highlighted vertical line ----
    if (spec.vline && spec.vline.x >= xMin && spec.vline.x <= xMax) {
      var vx = X(spec.vline.x);
      ctx.strokeStyle = 'rgba(233,241,250,.72)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(vx, pad.t);
      ctx.lineTo(vx, pad.t + h);
      ctx.stroke();
      (spec.series || []).forEach(function (s) {
        var pt = s.points.reduce(function (best, p) {
          return Math.abs(p[0] - spec.vline.x) < Math.abs(best[0] - spec.vline.x) ? p : best;
        }, s.points[0]);
        if (!pt) return;
        ctx.fillStyle = '#0a111b';
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(X(pt[0]), Y(pt[1]), 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
    }

    // ---- hover crosshair ----
    if (spec.hover !== null && spec.hover !== undefined && spec.hover >= xMin && spec.hover <= xMax) {
      var hx = X(spec.hover);
      ctx.strokeStyle = 'rgba(233,241,250,.32)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, pad.t);
      ctx.lineTo(hx, pad.t + h);
      ctx.stroke();
      ctx.setLineDash([]);
      (spec.series || []).forEach(function (s) {
        var pt = s.points.reduce(function (best, p) {
          return Math.abs(p[0] - spec.hover) < Math.abs(best[0] - spec.hover) ? p : best;
        }, s.points[0]);
        if (!pt) return;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(X(pt[0]), Y(pt[1]), 3.6, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // ---- axis titles ----
    if (spec.xLabel) {
      ctx.fillStyle = '#66788f';
      ctx.font = '10.5px ' + FONT;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(spec.xLabel, pad.l + w, pad.t - 7);
    }

    return { X: X, Y: Y, pad: pad, w: w, h: h, xMin: xMin, xMax: xMax };
  }

  /* Data-x under a pointer event, or null. */
  function pickX(canvas, clientX, spec) {
    if (!canvas) return null;
    var rect = canvas.getBoundingClientRect();
    var pad = spec.padding || { l: 58, r: 18, t: 18, b: 34 };
    var w = rect.width - pad.l - pad.r;
    if (w <= 0) return null;
    var t = (clientX - rect.left - pad.l) / w;
    if (t < 0 || t > 1) return null;
    return (spec.xMin || 0) + t * ((spec.xMax || 1) - (spec.xMin || 0));
  }

  root.PCChart = { draw: draw, pickX: pickX, fmtMoney: fmtMoney, makeTicks: makeTicks };
})(typeof window !== 'undefined' ? window : this);

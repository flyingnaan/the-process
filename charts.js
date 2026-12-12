/*
 * charts.js — simple SVG line charts for trends (no libraries).
 */
(function () {
  /**
   * series: [{ self: number|null, review: number|null, label: string }]
   * Returns an SVG string. Y axis is fixed 1–5.
   */
  function line(series) {
    const W = 340, H = 150;
    const pad = { l: 24, r: 10, t: 10, b: 22 };
    const iw = W - pad.l - pad.r;
    const ih = H - pad.t - pad.b;
    const n = series.length;
    const x = (i) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
    const y = (v) => pad.t + ih - ((v - 1) / 4) * ih;

    let out = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Trend chart">`;

    for (let v = 1; v <= 5; v++) {
      out += `<line class="grid-line" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/>`;
      out += `<text class="axis-label" x="${pad.l - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
    }

    // Self-rating line (skips gaps)
    let d = '';
    let pen = false;
    series.forEach((s, i) => {
      if (s.self == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(s.self).toFixed(1)} `;
      pen = true;
    });
    if (d) out += `<path class="line" d="${d}"/>`;

    series.forEach((s, i) => {
      if (s.self != null) out += `<circle class="dot" cx="${x(i)}" cy="${y(s.self)}" r="3.5"><title>${s.label}: ${s.self}</title></circle>`;
      if (s.review != null) out += `<circle class="dot-review" cx="${x(i)}" cy="${y(s.review)}" r="4.5"><title>${s.label} after review: ${s.review}</title></circle>`;
    });

    // First and last labels on the x axis
    if (n) {
      out += `<text class="axis-label" x="${x(0)}" y="${H - 4}" text-anchor="${n === 1 ? 'middle' : 'start'}">${series[0].label}</text>`;
      if (n > 1) out += `<text class="axis-label" x="${x(n - 1)}" y="${H - 4}" text-anchor="end">${series[n - 1].label}</text>`;
    }

    return out + '</svg>';
  }

  const PALETTE = ['var(--mint)', '#ffffff', '#4da3ff', '#ffd23f', '#ff8a3d', '#c792ff'];

  /**
   * Multi-line chart with labelled x positions.
   * opts: { labels: [str], series: [{ name, values: [num|null], color? }],
   *         min, max, invert (better = higher on screen when values are "lower is better"),
   *         ticks: [num], fmt: (v) => str }
   */
  function multi(opts) {
    const { labels, series } = opts;
    const W = 340, H = 170;
    const pad = { l: 44, r: 12, t: 12, b: 26 };
    const iw = W - pad.l - pad.r;
    const ih = H - pad.t - pad.b;
    const n = labels.length;
    const all = series.flatMap((s) => s.values).filter((v) => v != null);
    if (!all.length) return '';
    let min = opts.min ?? Math.min(...all);
    let max = opts.max ?? Math.max(...all);
    if (min === max) { min -= 1; max += 1; }
    const fmt = opts.fmt || ((v) => String(v));
    const x = (i) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
    const t = (v) => (v - min) / (max - min);
    const y = (v) => (opts.invert ? pad.t + t(v) * ih : pad.t + ih - t(v) * ih);
    const ticks = (opts.ticks || [min, (min + max) / 2, max]).filter((v) => opts.ref == null || Math.abs(y(v) - y(opts.ref)) > 12);

    let out = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">`;
    ticks.forEach((v) => {
      out += `<line class="grid-line" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/>`;
      out += `<text class="axis-label" x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
    });
    if (opts.ref != null) {
      out += `<line class="ref-line" x1="${pad.l}" x2="${W - pad.r}" y1="${y(opts.ref)}" y2="${y(opts.ref)}"/>`;
      out += `<text class="axis-label ref-label" x="${pad.l - 6}" y="${y(opts.ref) + 4}" text-anchor="end">${opts.refLabel || fmt(opts.ref)}</text>`;
    }
    series.forEach((s, si) => {
      const color = s.color || PALETTE[si % PALETTE.length];
      let d = '';
      let pen = false;
      s.values.forEach((v, i) => {
        if (v == null) { pen = false; return; }
        d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
        pen = true;
      });
      if (d) out += `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
      s.values.forEach((v, i) => {
        if (v != null) out += `<circle cx="${x(i)}" cy="${y(v)}" r="3.5" fill="${color}"><title>${s.name} · ${labels[i]}: ${fmt(v)}</title></circle>`;
      });
    });
    labels.forEach((l, i) => {
      out += `<text class="axis-label" x="${x(i)}" y="${H - 6}" text-anchor="${n === 1 ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${l}</text>`;
    });
    out += '</svg>';
    if (series.length > 1) {
      out += `<div class="legend" style="flex-wrap:wrap;gap:6px 14px">${series.map((s, si) => `<span><i style="background:${s.color || PALETTE[si % PALETTE.length]}"></i>${s.name}</span>`).join('')}</div>`;
    }
    return out;
  }

  window.Charts = { line, multi };
})();

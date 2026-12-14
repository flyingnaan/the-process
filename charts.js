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
      if (s.self != null) out += `<circle class="dot" cx="${x(i)}" cy="${y(s.self)}" r="2.6"><title>${s.label}: ${s.self}</title></circle>`;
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
    const hasCond = (opts.conditions || []).some(Boolean);
    const W = 340, H = hasCond ? 188 : 170;
    const pad = { l: 44, r: 12, t: 12, b: hasCond ? 44 : 26 };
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
    // Track conditions: hatch sessions run in mixed or wet conditions (expect bigger gaps there)
    const conds = opts.conditions || [];
    const step = n <= 1 ? iw : iw / (n - 1);
    const uid = 'c' + Math.random().toString(36).slice(2, 8);
    if (conds.some((cnd) => cnd === 'Wet' || cnd === 'Mixed')) {
      out += `<defs>
        <pattern id="${uid}w" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2.5" height="6" fill="#ffffff" fill-opacity="0.16"/></pattern>
        <pattern id="${uid}m" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1.5" height="8" fill="#ffffff" fill-opacity="0.12"/></pattern>
      </defs>`;
    }
    conds.forEach((cnd, i) => {
      if (cnd !== 'Wet' && cnd !== 'Mixed') return;
      const w = Math.min(step, 40);
      const x0 = Math.max(pad.l - 4, x(i) - w / 2), x1 = Math.min(W - pad.r + 4, x(i) + w / 2);
      out += `<rect x="${x0}" y="${pad.t - 6}" width="${x1 - x0}" height="${ih + 12}" rx="5" fill="url(#${uid}${cnd === 'Wet' ? 'w' : 'm'})"/>`;
    });
    // Day markers (event charts): a dashed line where each new day starts
    (opts.groups || []).forEach((g, gi) => {
      if (gi > 0) {
        const gx = x(g.start) - step / 2;
        out += `<line class="day-line" x1="${gx}" x2="${gx}" y1="${pad.t - 8}" y2="${H - 4}"/>`;
      }
    });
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
      if (d) out += `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>`;
      s.values.forEach((v, i) => {
        if (v != null) out += `<circle cx="${x(i)}" cy="${y(v)}" r="2.6" fill="${color}"><title>${s.name} · ${labels[i]}: ${fmt(v)}</title></circle>`;
      });
    });
    // Weather icon under every session, so the conditions are always visible
    if (hasCond) {
      const ICON = { Dry: '☀️', Mixed: '🌦️', Wet: '🌧️' };
      (opts.conditions || []).forEach((cnd, i) => {
        if (n > 16 && cnd === 'Dry') return; // crowded: only flag the mixed and wet ones
        if (ICON[cnd]) out += `<text x="${x(i)}" y="${pad.t + ih + 19}" text-anchor="middle" font-size="${n > 12 ? 9 : 12}"><title>${cnd}</title>${ICON[cnd]}</text>`;
      });
    }
    if (opts.groups) {
      let lastX = -99;
      opts.groups.forEach((g, gi) => {
        const end = gi + 1 < opts.groups.length ? opts.groups[gi + 1].start - 1 : n - 1;
        const cx = (x(g.start) + x(end)) / 2;
        if (cx - lastX < 40) return; // skip labels that would collide
        lastX = cx;
        out += `<text class="axis-label day-label" x="${(x(g.start) + x(end)) / 2}" y="${H - 6}" text-anchor="middle">${g.label}</text>`;
      });
    } else labels.forEach((l, i) => {
      out += `<text class="axis-label" x="${x(i)}" y="${H - 6}" text-anchor="${n === 1 ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${l}</text>`;
    });
    out += '</svg>';
    if (series.length > 1) {
      out += `<div class="legend" style="flex-wrap:wrap;gap:6px 14px">${series.map((s, si) => `<span><i style="background:${s.color || PALETTE[si % PALETTE.length]}"></i>${s.name}</span>`).join('')}</div>`;
    }
    return out;
  }

  /**
   * Radar chart of the process points (1–5).
   * axes: [{ label, cur, prev }]. cur is filled green, prev is a dashed white outline.
   */
  function radar(axes) {
    const W = 340, H = 300, cx = 170, cy = 148, R = 96;
    const n = axes.length;
    if (n < 3) return '';
    const ang = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const pt = (i, v) => [cx + Math.cos(ang(i)) * R * (v / 5), cy + Math.sin(ang(i)) * R * (v / 5)];
    let out = `<svg class="chart radar" viewBox="0 0 ${W} ${H}" role="img">`;
    [1, 2, 3, 4, 5].forEach((lv) => {
      const ring = axes.map((_, i) => pt(i, lv).map((c) => c.toFixed(1)).join(',')).join(' ');
      out += `<polygon points="${ring}" fill="none" class="radar-ring ${lv === 5 ? 'outer' : ''}"/>`;
    });
    axes.forEach((_, i) => {
      const [x, y] = pt(i, 5);
      out += `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" class="radar-ring"/>`;
    });
    [1, 3, 5].forEach((lv) => {
      const [, y] = pt(0, lv);
      out += `<text class="axis-label" x="${cx + 4}" y="${y + 3}">${lv}</text>`;
    });
    // Points with no ratings are left out of the shape instead of dropping to the centre
    const poly = (key) => axes.map((a, i) => (a[key] == null ? null : pt(i, a[key]).map((c) => c.toFixed(1)).join(','))).filter(Boolean).join(' ');
    if (axes.some((a) => a.prev != null)) out += `<polygon points="${poly('prev')}" class="radar-prev"/>`;
    out += `<polygon points="${poly('cur')}" class="radar-cur"/>`;
    axes.forEach((a, i) => {
      if (a.cur == null) return;
      const [x, y] = pt(i, a.cur);
      out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.2" class="radar-dot"/>`;
    });
    axes.forEach((a, i) => {
      const [x, y] = pt(i, 6.25);
      const c = Math.cos(ang(i));
      const anchor = Math.abs(c) < 0.3 ? 'middle' : c > 0 ? 'start' : 'end';
      const dx = Math.abs(c) < 0.3 ? 0 : c > 0 ? -6 : 6;
      out += `<text class="radar-label" x="${(x + dx).toFixed(1)}" y="${(y - 2).toFixed(1)}" text-anchor="${anchor}">${a.label}</text>`;
      if (a.cur == null) out += `<text class="radar-val none" x="${(x + dx).toFixed(1)}" y="${(y + 12).toFixed(1)}" text-anchor="${anchor}">–</text>`;
      else {
        const d = a.prev != null ? a.cur - a.prev : null;
        out += `<text class="radar-val" x="${(x + dx).toFixed(1)}" y="${(y + 12).toFixed(1)}" text-anchor="${anchor}">${(Math.round(a.cur * 10) / 10).toString()}${d != null && Math.abs(d) >= 0.1 ? `<tspan class="${d > 0 ? 'up' : 'down'}"> ${d > 0 ? '▲' : '▼'}${Math.abs(Math.round(d * 10) / 10)}</tspan>` : ''}</text>`;
      }
    });
    return out + '</svg>';
  }

  window.Charts = { line, multi, radar };
})();

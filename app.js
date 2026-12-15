/*
 * app.js — screens and routing.
 * Each screen returns { html, bind?, focus? } (or a plain HTML string).
 * Routes use the URL hash, e.g. #/day/abc123.
 */
(function () {
  const app = document.getElementById('app');

  /* ---------- Helpers ---------- */

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function prettyDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (iso === Store.todayISO()) return 'Today';
    return dt.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: dt.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  }

  function dayTitle(d) {
    return esc(Store.dayTitle(d));
  }

  function dayMeta(d) {
    return [d.vehicleType === 'kart' ? 'Kart' : 'Car', d.vehicleModel, d.track, d.event].filter(Boolean).map(esc).join(' · ');
  }

  /** "12 Dec" */
  function shortDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  }

  /** "11–12 Dec", "30 Nov – 1 Dec", or "12 Dec" */
  function dateRange(a, b) {
    if (!a) return '';
    if (!b || a === b) return shortDate(a);
    const [, m1, d1] = a.split('-').map(Number);
    const [, m2] = b.split('-').map(Number);
    return m1 === m2 ? `${d1}–${shortDate(b)}` : `${shortDate(a)} – ${shortDate(b)}`;
  }

  function eventMeta(e) {
    const ds = Store.daysForEvent(e.id);
    const uniqOf = (k) => [...new Set(ds.map((d) => d[k]).filter(Boolean))];
    const cat = uniqOf('vehicleType').map((v) => (v === 'kart' ? 'Kart' : 'Car'));
    return [...cat, ...uniqOf('vehicleModel'), ...uniqOf('track')].map(esc).join(' · ');
  }

  function dayTypeBadge(d) {
    return d.dayType === 'race' ? '<span class="badge mint">Race day</span>' : '<span class="badge">Test day</span>';
  }

  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), 1800);
  }

  function go(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  function anchorFor(point, v) {
    if (v === 1) return point.desc1;
    if (v === 3) return point.desc3;
    if (v === 5) return point.desc5;
    if (v === 2) return `Between: “${point.desc1}” and “${point.desc3}”`;
    if (v === 4) return `Between: “${point.desc3}” and “${point.desc5}”`;
    return '';
  }

  /** Session card: the process ratings as one slim colour strip (full numbers are on the session page). */
  function scoreChips(ratings) {
    const pts = Store.points({ includeInactive: true }).filter((p) => ratings?.[p.id] != null);
    if (!pts.length) return '';
    const avg = pts.reduce((x, p) => x + ratings[p.id], 0) / pts.length;
    const label = pts.map((p) => `${p.name} ${ratings[p.id]}`).join(', ');
    return `<div class="mini" aria-label="Process ratings: ${esc(label)}"><span class="mini-lbl">Process</span><span class="pstrip">${pts.map((p) => `<i class="r${ratings[p.id]}" title="${esc(p.name)} ${ratings[p.id]}"></i>`).join('')}</span><span class="mini-val mono">${Summary.fmt(avg)}</span></div>`;
  }
  /** Session card: how the last plan went, as dots. */
  function planDots(items) {
    if (!items?.some((it) => it.level)) return '';
    return `<div class="mini"><span class="mini-lbl">Plan</span><span class="fdots">${items.map((it) => `<i class="${it.level ? 'lvl-' + it.level : 'none'}" title="${esc(it.text)}: ${esc(it.level ? Summary.levelLabel(it.level) : 'Not rated')}"></i>`).join('')}</span><span class="mini-val small muted">${items.filter((it) => it.level === 4).length}/${items.length} learned</span></div>`;
  }

  /** Coloured chip for a follow-through level (1–4). */
  function levelChip(level) {
    const L = Store.LEVELS.find((x) => x.value === level);
    return L ? `<span class="lvl-chip lvl-${L.value}">${esc(L.label)}</span>` : '<span class="lvl-chip">Not rated</span>';
  }

  /** The action plan from a session, as a card. */
  function planCard(s, label = 'Action plan') {
    if (!s) return '';
    const d = Store.day(s.dayId);
    const acts = (s.analysis?.actions || []).filter(Boolean);
    return `<div class="commitment">
      <div class="kicker">${label}</div>
      <ol class="workon" style="font-weight:700">${acts.map((a) => `<li>${esc(a)}</li>`).join('')}</ol>
      <div class="small muted" style="margin-top:6px">From ${esc(Store.sessionLabel(s))} · ${d ? dayTitle(d) : ''}</div>
    </div>`;
  }

  /** Labelled block of free text, skipped when empty. */
  function qa(q, text, small = false) {
    return text ? `<div class="qa"><div class="q">${q}</div><div class="${small ? 'small' : ''}" style="white-space:pre-wrap">${esc(text)}</div></div>` : '';
  }

  function field(label, id, value, placeholder = '', list = null, options = []) {
    return `<label class="field"><span>${label}</span>
      <input type="text" id="${id}" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off" ${list ? `list="${list}"` : ''}>
      ${list ? `<datalist id="${list}">${options.map((o) => `<option value="${esc(o)}">`).join('')}</datalist>` : ''}
    </label>`;
  }

  function val(root, id) {
    return root.querySelector('#' + id).value.trim();
  }

  /* ---------- Rating widget ---------- */

  function ratingsHTML(points, values, previous, prevLabel = 'In your reflection you rated') {
    return points
      .map((p) => {
        const v = values[p.id];
        const was = previous?.[p.id];
        return `<div class="rating" data-point="${p.id}">
          <div class="rating-head">
            <h3>${esc(p.name)}${p.optional ? ' <span class="opt">Optional</span>' : ''}</h3>
            <button type="button" class="info" data-action="toggle-anchors">1 · 3 · 5 guide</button>
          </div>
          <div class="scale">
            ${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-rate="${n}" class="${v === n ? 'on' : ''} ${was === n ? 'was' : ''}" aria-label="${esc(p.name)} ${n}">${n}</button>`).join('')}
          </div>
          <div class="anchor">${v ? `<b>${v}</b> — ${esc(anchorFor(p, v))}` : was != null ? `${prevLabel} <b>${was}</b>.` : ''}</div>
          <div class="anchors" hidden>
            <div><b>1</b>${esc(p.desc1)}</div>
            <div><b>3</b>${esc(p.desc3)}</div>
            <div><b>5</b>${esc(p.desc5)}</div>
          </div>
        </div>`;
      })
      .join('');
  }

  function bindRatings(root, points, values) {
    root.querySelectorAll('.rating').forEach((el) => {
      const p = points.find((x) => x.id === el.dataset.point);
      el.querySelectorAll('[data-rate]').forEach((btn) =>
        btn.addEventListener('click', () => {
          const n = Number(btn.dataset.rate);
          values[p.id] = n;
          el.querySelectorAll('[data-rate]').forEach((b) => b.classList.toggle('on', b === btn));
          el.querySelector('.anchor').innerHTML = `<b>${n}</b> — ${esc(anchorFor(p, n))}`;
        })
      );
      el.querySelector('[data-action="toggle-anchors"]').addEventListener('click', () => {
        const a = el.querySelector('.anchors');
        a.hidden = !a.hidden;
      });
    });
  }

  function segmented(name, options, selected) {
    return `<div class="segmented ${options.length > 4 ? 'wrap' : ''}" data-seg="${name}">${options
      .map((o) => `<button type="button" data-value="${esc(o.value)}" class="${o.value === selected ? 'on' : ''}">${esc(o.label)}</button>`)
      .join('')}</div>`;
  }

  function bindSegmented(root, name, onPick) {
    const seg = root.querySelector(`[data-seg="${name}"]`);
    seg.querySelectorAll('button').forEach((b) =>
      b.addEventListener('click', () => {
        seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        onPick(b.dataset.value);
      })
    );
  }

  /* ---------- Home: about you ---------- */

  function Home() {
    const prof = Store.profile();
    if (!prof.name) return Store.guideSeen() ? ProfileForm(true) : Guide();

    const today = Store.todaysDay();
    const next = today ? nextUp(today.id) : null;
    const items = recentItems(today?.id);
    const shown = Home.all ? items : items.slice(0, 8);

    return {
      html: `
      <div class="row" style="align-items:flex-start">
        <div>
          <div class="kicker">${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <h1>${esc(prof.name)}</h1>
        </div>
        <a class="btn small ghost" href="#/profile">Edit</a>
      </div>

      ${backupNudge()}
      <h2>Today</h2>
      ${today
        ? `${dayCard(today, true)}
           ${next ? `<a class="btn primary" href="#/session/${next.id}/reflection">Reflect on ${esc(sessionName(next))}</a><div style="margin-top:12px">${goingOutCard(next, { compact: true })}</div>` : ''}`
        : `<a class="btn primary" href="#/day/new">Start day</a>`}

      <h2>Recent</h2>
      ${shown.length ? shown.map((it) => (it.kind === 'event' ? eventCard(it.e) : dayCard(it.d))).join('') : '<p class="muted small">Your events and days will show here.</p>'}
      ${items.length > shown.length ? `<button class="btn ghost" id="all">Show all (${items.length})</button>` : ''}
      ${today ? `<div style="margin-top:12px"><a class="btn ghost" href="#/day/new">+ Start another day</a></div>` : ''}
    `,
      bind(root) {
        const all = root.querySelector('#all');
        if (all) all.addEventListener('click', () => { Home.all = true; render(); });
        bindBackupNudge(root);
      },
    };
  }

  /* ---------- Pilot kit ---------- */

  /** First-launch guide: three screens on what the app is for and how to use it. Replayable from Settings. */
  const GUIDE = [
    {
      kicker: 'Welcome to The Process',
      title: 'Every session is a lesson.',
      body: `<p>Lap times show <i>what</i> happened. The Process helps you understand <b>why</b>: what was going on in your head, what actually happened on track, and the one thing to work on next time out.</p>
             <p class="muted">Built by a racing coach, for drivers and the people who coach them.</p>`,
    },
    {
      kicker: 'The routine',
      title: 'Four steps, every session.',
      body: `<ol class="guide-steps">
               <li><b>Start your day</b><span>Track, car or kart, and the session schedule. Once per day.</span></li>
               <li><b>Reflection</b><span>Straight after the session, before you look at data. How it felt: 2–3 minutes, honestly.</span></li>
               <li><b>Analysis</b><span>Later, with telemetry or video. What really happened, and an action plan for next time.</span></li>
               <li><b>Day summary</b><span>At the end of the day: what defined it, and the focus before next time out.</span></li>
             </ol>`,
    },
    {
      kicker: 'Good to know',
      title: 'Your data stays on your phone.',
      body: `<ul class="guide-list">
               <li><b>No account, nothing uploaded.</b> Only you can see your entries.</li>
               <li><b>Back it up every week.</b> The app reminds you. Clearing your browser deletes it.</li>
               <li><b>Always open it from the same place</b> (the home-screen icon or the browser, not both: they keep separate data).</li>
               <li><b>Share summaries</b> with your coach or family with one tap from any session, day or event.</li>
             </ul>`,
    },
  ];
  function Guide() {
    const i = Guide.step || 0;
    const g = GUIDE[i];
    const last = i === GUIDE.length - 1;
    return {
      focus: true,
      html: `
        <div class="guide">
          <div class="row"><div class="guide-dots">${GUIDE.map((_, j) => `<i class="${j === i ? 'on' : ''}"></i>`).join('')}</div>${last ? '<span style="height:40px"></span>' : '<button class="btn small ghost" id="skip">Skip</button>'}</div>
          <div class="kicker" style="margin-top:28px">${g.kicker}</div>
          <h1 class="guide-title">${g.title}</h1>
          <div class="guide-body">${g.body}</div>
        </div>
        <div class="sticky-cta"><div class="btn-row">
          ${i ? '<button class="btn ghost" id="prev">Back</button>' : ''}
          <button class="btn primary" id="next">${last ? 'Let’s go' : 'Next'}</button>
        </div></div>
      `,
      bind(root) {
        const done = () => { Guide.step = 0; Store.markGuided(); go(Store.profile().name ? '#/settings' : '#/'); render(); };
        root.querySelector('#next').addEventListener('click', () => { if (last) return done(); Guide.step = i + 1; render(); window.scrollTo(0, 0); });
        root.querySelector('#prev')?.addEventListener('click', () => { Guide.step = i - 1; render(); });
        root.querySelector('#skip')?.addEventListener('click', done);
      },
    };
  }

  function backupNudge() {
    const due = Store.backupDue();
    if (!due) return '';
    return `<div class="card nudge backup-nudge">
        <b>Time to back up</b>
        <div class="small muted" style="margin:4px 0 12px">${due.never ? `You've never backed up, and your first entry was ${due.days} days ago.` : `Last backup ${due.days} days ago.`} Everything lives on this phone only.</div>
        <div class="btn-row"><button class="btn small primary" id="bk-now">Back up now</button><button class="btn small ghost" id="bk-later">Later</button></div>
      </div>`;
  }
  function bindBackupNudge(root) {
    root.querySelector('#bk-now')?.addEventListener('click', () => downloadBackup().then(render));
    root.querySelector('#bk-later')?.addEventListener('click', () => { Store.snoozeBackup(); render(); });
  }
  /** Save a backup file. On a phone it opens the share sheet (Save to Files, or send it anywhere); on a computer it downloads. */
  async function downloadBackup() {
    const name = `the-process-backup-${Store.todayISO()}.json`;
    const json = Store.exportJSON();
    const touch = window.matchMedia('(pointer: coarse)').matches;
    if (touch && navigator.canShare && window.File) {
      const file = new File([json], name, { type: 'application/json' });
      if (navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'The Process backup' });
          Store.markBackedUp();
          toast('Backup saved');
        } catch (e) {
          if (e.name !== 'AbortError') toast('Backup failed');
        }
        return;
      }
    }
    const blob = new Blob([json], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    Store.markBackedUp();
    toast('Backup downloaded');
  }

  /** What the share buttons say: to the coach, or just Share when journaling alone. */
  function sendLabel(what) {
    return Store.solo() ? `Share ${what}` : `Send ${what} to coach`;
  }
  /** Send text to the coach: the phone's share sheet (WhatsApp, Messages, email…), or copy where there is none. */
  function shareText(text, title) {
    if (navigator.share) {
      navigator.share({ title, text }).catch((e) => { if (e.name !== 'AbortError') copyText(text); });
    } else copyText(text);
  }

  /** One session as plain text, for sending. */
  function sessionToText(s) {
    const d = Store.day(s.dayId);
    const r = s.reflection, an = s.analysis, c = s.coach;
    const L = [`${Store.sessionLabel(s)} · ${Store.dayTitle(d)} (${shortDate(d.date)})`];
    if (s.details) L.push(Summary.detailsLine(s.details));
    const lines = (arr) => arr.filter(Boolean).map((x, i) => `  ${i + 1}. ${x}`).join('\n');
    if (r) {
      const pts = Store.points({ includeInactive: true }).filter((p) => r.ratings?.[p.id] != null);
      if (pts.length) L.push('', 'PROCESS (1–5)', pts.map((p) => `${p.name} ${r.ratings[p.id]}`).join(' · '));
      if (r.followUp?.items?.length) L.push('', 'LAST ACTION PLAN', r.followUp.items.map((it) => `  ${it.text}: ${it.level ? Summary.levelLabel(it.level) : 'not rated'}`).join('\n'));
      if (r.wentWell) L.push('', 'DID WELL (FELT)', r.wentWell);
      if (r.notMaximised) L.push('', "DIDN'T MAXIMISE", r.notMaximised);
    }
    if (an) {
      if (an.wentWell) L.push('', 'ANALYSIS: DID WELL', an.wentWell);
      if (an.improve) L.push('', 'ANALYSIS: TO IMPROVE', an.improve);
      if ((an.actions || []).some(Boolean)) L.push('', 'ACTION PLAN FOR NEXT SESSION', lines(an.actions));
    }
    if (c && (c.feedback || []).some(Boolean)) L.push('', 'COACH FEEDBACK', lines(c.feedback));
    return L.filter((x) => x != null).join('\n');
  }

  /** Pilot numbers from the driver's own entries (samples left out) plus what they've opened. */
  function pilotStats() {
    const own = Store.ownSessions();
    const dayIds = new Set(own.map((s) => s.dayId));
    const days = Store.days().filter((d) => dayIds.has(d.id) || (!d.sample && Store.sessionsForDay(d.id).length));
    const n = own.length;
    const pct = (k) => (n ? Math.round((own.filter((s) => s[k]).length / n) * 100) : 0);
    const times = own.map((s) => s.reflection?.durationSec).filter((x) => x != null && x > 0).sort((x, y) => x - y);
    const median = times.length ? times[Math.floor(times.length / 2)] : null;
    const week = (iso) => Math.floor((Date.parse(iso) / 86400000 + 3) / 7);
    const dates = days.map((d) => d.date).filter(Boolean).sort();
    const activeWeeks = new Set(dates.map(week)).size;
    const spanWeeks = dates.length ? week(Store.todayISO()) - week(dates[0]) + 1 : 0;
    const lastDays = dates.length ? Math.round((Date.parse(Store.todayISO()) - Date.parse(dates[dates.length - 1])) / 86400000) : null;
    const u = Store.usage();
    const views = u.views || {};
    const secs = Object.entries(u.sections || {}).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([k, v]) => `${CHIP[k] || k} ${v}`);
    const lb = Store.lastBackup();
    return {
      rows: [
        ['Days logged', days.length],
        ['Sessions', n],
        ['Reflections done', n ? `${pct('reflection')}%` : '–'],
        ['Analyses done', n ? `${pct('analysis')}%` : '–'],
        ...(Store.solo() ? [] : [['Coach entries', n ? `${pct('coach')}%` : '–']]),
        ['Typical reflection time', median != null ? `${Math.floor(median / 60)}:${String(median % 60).padStart(2, '0')}` : '–'],
        ['Weeks used', spanWeeks ? `${activeWeeks} of ${spanWeeks}` : '–'],
        ['Last day logged', lastDays == null ? '–' : lastDays === 0 ? 'Today' : `${lastDays} days ago`],
        ['Day summaries opened', views['day summary'] || 0],
        ['Event summaries opened', views['event summary'] || 0],
        ['Trends opened', views.trends || 0],
        ['Last backup', lb ? shortDate(lb.slice(0, 10)) : 'Never'],
      ],
      sections: secs,
      since: u.since,
    };
  }
  function pilotStatsText() {
    const P = pilotStats();
    return [`The Process usage: ${Store.profile().name || 'driver'} (${shortDate(Store.todayISO())})`, '', ...P.rows.map(([k, v]) => `${k}: ${v}`), ...(P.sections.length ? ['', `Most-opened summary sections: ${P.sections.join(', ')}`] : [])].join('\n');
  }

  function ProfileForm(firstTime) {
    const p = Store.profile();
    return {
      html: `
        ${firstTime ? '' : '<a class="back" href="#/">‹ Back</a>'}
        ${firstTime ? '<div class="kicker">Welcome</div>' : ''}
        <h1>${firstTime ? 'What’s your name?' : 'Edit your name'}</h1>
        <div style="margin-top:16px">
          ${field('Your name', 'name', p.name, 'e.g. Alex Rivera')}
        </div>
        ${firstTime ? `<div class="field" style="margin-top:18px"><span>Do you work with a coach?</span>
          ${segmented('mode', [{ value: 'coach', label: 'Yes, with a coach' }, { value: 'solo', label: 'No, on my own' }], 'coach')}
          <p class="small muted" style="margin-top:8px">On your own, the app leaves out the coach's entries. You can change this any time in Settings.</p></div>` : ''}
        <div class="sticky-cta"><button class="btn primary" id="save">${firstTime ? 'Continue' : 'Save'}</button></div>
      `,
      bind(root) {
        let mode = 'coach';
        if (firstTime) bindSegmented(root, 'mode', (v) => (mode = v));
        root.querySelector('#save').addEventListener('click', () => {
          const name = val(root, 'name');
          if (!name) return alert('Add your name.');
          Store.saveProfile(firstTime ? { name, mode } : { name });
          toast('Saved');
          go('#/');
        });
      },
    };
  }

  /* ---------- Days ---------- */

  function dayCard(d, highlight = false) {
    const sessions = Store.sessionsForDay(d.id);
    const reflected = sessions.filter((s) => s.reflection).length;
    const analysed = sessions.filter((s) => s.analysis).length;
    const ev = d.eventId ? Store.event(d.eventId) : null;
    const k = kindOf([d]);
    return `<a class="card card-link day-card cat-${k.cat} ${k.race ? 'is-race' : 'is-test'} ${highlight ? 'accent' : ''}" href="#/day/${d.id}">
      ${ev && highlight ? `<div class="kicker" style="margin-bottom:6px">${esc(ev.name)}</div>` : ''}
      ${kindTags(k, false)}
      <div class="row" style="align-items:flex-start"><h3>${esc(Store.dayTitle(d))}</h3><span class="datechip">${d.date === Store.todayISO() ? 'Today' : shortDate(d.date)}</span></div>
      <div class="small muted" style="margin-top:4px">${dayMeta(d)}</div>
      <div class="small" style="margin-top:6px">${sessions.length
        ? `${sessions.length} session${sessions.length === 1 ? '' : 's'} · ${reflected} reflected · ${analysed} analysed`
        : 'No sessions scheduled'}</div>
    </a>`;
  }

  /** Kart or car, test or race weekend: used to colour cards on Home. */
  function kindOf(days) {
    const cats = [...new Set(days.map((d) => d.vehicleType).filter(Boolean))];
    const cat = cats[0] || 'kart';
    const race = days.some((d) => d.dayType === 'race');
    return { cat, race };
  }
  function kindTags(k, multi) {
    const catLabel = k.cat === 'car' ? 'Car' : 'Kart';
    const typeLabel = k.race ? (multi ? 'Race weekend' : 'Race day') : multi ? 'Test' : 'Test day';
    return `<div class="ev-tags"><span class="tag cat">${catLabel}</span><span class="tag type ${k.race ? 'race' : 'test'}">${k.race ? '<i class="flag"></i>' : ''}${typeLabel}</span></div>`;
  }

  /** An event with its days listed inside. */
  function eventCard(e) {
    const ds = Store.daysForEvent(e.id);
    const r = Store.eventDates(e.id);
    const k = kindOf(ds);
    return `<div class="card event-card cat-${k.cat} ${k.race ? 'is-race' : 'is-test'}">
      <a class="card-link" href="#/event/${e.id}">
        <div class="row" style="align-items:flex-start">
          <div>${kindTags(k, true)}<h3>${esc(e.name || 'Untitled event')}</h3></div>
          <span class="datechip event">${r ? dateRange(r.start, r.end) : '–'}</span>
        </div>
        <div class="small muted" style="margin-top:4px">${ds.length} day${ds.length === 1 ? '' : 's'}${eventMeta(e) ? ' · ' + eventMeta(e) : ''}</div>
      </a>
      ${ds.length ? `<div class="event-days">${ds.map((d, i) => {
        const n = Store.sessionsForDay(d.id).length;
        return `<a class="event-day" href="#/day/${d.id}"><span class="mono muted">D${i + 1}</span><span class="ed-title">${esc(Store.dayTitle(d))}</span><span class="small muted">${shortDate(d.date)} · ${n} session${n === 1 ? '' : 's'}</span><span class="chev">›</span></a>`;
      }).join('')}</div>` : ''}
    </div>`;
  }

  /** Events and standalone days, newest first. */
  function recentItems(excludeDayId) {
    const items = [];
    Store.events().forEach((e) => {
      const r = Store.eventDates(e.id);
      items.push({ kind: 'event', e, date: r?.end || e.createdAt.slice(0, 10), at: e.createdAt });
    });
    Store.days()
      .filter((d) => !d.eventId && d.id !== excludeDayId)
      .forEach((d) => items.push({ kind: 'day', d, date: d.date, at: d.createdAt }));
    return items.sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at));
  }

  /** The first session of a day that still needs its Reflection. */
  function nextUp(dayId) {
    return Store.sessionsForDay(dayId).find((s) => !s.reflection) || null;
  }

  /**
   * Pre-session reminder: read-only, nothing to fill in. Built from the session before `next`:
   * earlier the same day, or for a day's first session, the last session of the previous day.
   * Shows Keep/Lift process points, what the analysis said, the action plan and coach feedback.
   */
  function goingOutCard(next, opts = {}) {
    if (!next) return '';
    const { compact = false, open = false, inline = false } = opts;
    const d = Store.day(next.dayId);
    const all = Store.sessionsForDay(d.id);
    const hasEntry = (s) => s.reflection || s.analysis || s.coach;
    const idx = all.indexOf(next);
    // Ready only once the session right before it is done (analysed or coached); never skips ahead
    if (idx > 0 && !(all[idx - 1].analysis || all[idx - 1].coach)) return '';
    let prev = idx > 0 ? all[idx - 1] : null;
    let prevDay = null;
    if (!prev) {
      // Only carry over from the previous day of the same event; a new event starts fresh
      if (!d.eventId) return '';
      prevDay = Store.days().find((x) => x.date < d.date && x.eventId === d.eventId && Store.sessionsForDay(x.id).some(hasEntry)) || null;
      if (!prevDay) return '';
      if (prevDay) prev = Store.sessionsForDay(prevDay.id).filter(hasEntry).pop();
    }
    const firstLine = (t) => String(t || '').split(/(?<=[.!?])\s+/)[0];
    const pts = Store.points({ includeInactive: true });
    const blocks = [];
    if (prev) {
      const r = prev.reflection, a = prev.analysis || {}, c = prev.coach || {};
      if (r?.ratings && !compact) {
        const rated = pts.filter((p) => r.ratings[p.id] != null).map((p) => ({ p, v: r.ratings[p.id] })).sort((x, y) => y.v - x.v);
        const good = rated.filter((x) => x.v >= 4).slice(0, 2), low = rated.filter((x) => x.v <= 3).slice(-2).reverse();
        if (good.length || low.length) blocks.push(`<div class="go-pts">
          ${good.length ? `<div><div class="go-k good">Keep</div>${good.map((x) => `<span class="go-pt good">${esc(x.p.name)} <b>${x.v}</b></span>`).join('')}</div>` : ''}
          ${low.length ? `<div><div class="go-k low">Lift</div>${low.map((x) => `<span class="go-pt low">${esc(x.p.name)} <b>${x.v}</b></span>`).join('')}</div>` : ''}
        </div>`);
      }
      if ((a.wentWell || a.improve) && !compact) blocks.push(`<div class="go-sec"><div class="go-h">What you did</div>
        ${a.wentWell ? `<p class="small"><span class="go-plus">+</span>${esc(firstLine(a.wentWell))}</p>` : ''}
        ${a.improve ? `<p class="small"><span class="go-minus">−</span>${esc(firstLine(a.improve))}</p>` : ''}</div>`);
      const acts = (a.actions || []).filter(Boolean), fb = (c.feedback || []).filter(Boolean);
      if (acts.length) blocks.push(`<div class="go-sec"><div class="go-h">Your action plan</div>${kindList(acts, a.actionKinds)}</div>`);
      if (fb.length && !compact) blocks.push(`<div class="go-sec"><div class="go-h">Coach</div>${kindList(fb, c.feedbackKinds)}</div>`);
    }
    // A day's first session: also the last visit to this track
    if (prevDay !== null || !prev) {
      const tm = Summary.trackMemory(d.id);
      if (tm && tm.before.length && !compact) blocks.push(`<div class="go-sec"><div class="go-h">Last time at ${esc(tm.track)}</div>${tm.before.slice(0, 3).map((x) => `<p class="small"><span class="go-minus">−</span>${esc(x.key.charAt(0).toUpperCase() + x.key.slice(1))}</p>`).join('')}</div>`);
    }
    if (!blocks.length) return '';
    const from = prev ? (prevDay ? `from ${esc(Store.dayTitle(prevDay).split(' · ')[0])} · ${esc(Store.sessionLabel(prev))}` : `from ${esc(Store.sessionLabel(prev))}`) : '';
    const head = `<div class="kicker">Before ${esc(Store.sessionLabel(next))}</div><span class="small muted">${from}</span>`;
    if (inline) return `<details class="card going-out inline" ${open ? 'open' : ''}><summary class="row">${head}</summary>${blocks.join('')}</details>`;
    return `<div class="card going-out">
      <div class="row">${head}</div>
      ${blocks.join('')}
      ${compact ? `<a class="small" href="#/day/${d.id}">Full reminder ›</a>` : ''}
    </div>`;
  }

  /** "Heat 2 · 10:40" */
  function sessionName(s) {
    return Store.sessionLabel(s) + (s.time ? ` · ${s.time}` : '');
  }

  /** Start a day, or edit one (when id is given). */
  function DayForm(id, presetEventId) {
    const editing = id ? Store.day(id) : null;
    if (id && !editing) return NotFound();
    const lastDay = Store.days()[0];
    const evs = Store.events().slice(0, 8);
    const curEvent = editing ? editing.eventId || '' : presetEventId || '';
    if (curEvent && !evs.some((e) => e.id === curEvent) && Store.event(curEvent)) evs.unshift(Store.event(curEvent));
    const state = {
      vehicleType: editing ? editing.vehicleType : lastDay?.vehicleType || null,
      dayType: editing ? editing.dayType : null,
    };
    const src = editing || { date: Store.todayISO(), title: '', vehicleModel: lastDay?.vehicleModel || '', track: '', event: '' };

    return {
      html: `
        <a class="back" href="${editing ? `#/day/${editing.id}` : presetEventId ? `#/event/${presetEventId}` : '#/'}">‹ Back</a>
        <h1>${editing ? 'Edit day' : 'Start a day'}</h1>
        <p class="muted">${editing ? '' : 'Set this once. Every session you log today sits under it.'}</p>
        <div style="margin-top:20px">
          <label class="field"><span>Event</span>
            <select id="eventSel">
              <option value="">Standalone day</option>
              ${evs.map((e) => { const r = Store.eventDates(e.id); return `<option value="${e.id}" ${e.id === curEvent ? 'selected' : ''}>${esc(e.name || 'Untitled event')}${r ? ' · ' + dateRange(r.start, r.end) : ''}</option>`; }).join('')}
              <option value="__new">+ New event…</option>
            </select>
          </label>
          <div id="newEvent" hidden>${field('New event name', 'eventName', '', 'e.g. Round 3 Whilton Mill, Sepang 2-day test')}</div>
          <p class="small muted" style="margin:-6px 0 16px">Group days into one event, such as a race weekend or a multi-day test.</p>
          <div class="field" style="margin-bottom:16px"><span class="stat-label" style="display:block;margin-bottom:6px">Category</span>
            ${segmented('vehicle', [{ value: 'kart', label: 'Kart' }, { value: 'car', label: 'Car' }], state.vehicleType)}
            <p class="small muted" id="catLock" style="margin:6px 0 0" hidden></p>
          </div>
          <div class="field" style="margin-bottom:16px"><span class="stat-label" style="display:block;margin-bottom:6px">Type of day</span>
            ${segmented('daytype', [{ value: 'test', label: 'Testing' }, { value: 'race', label: 'Race day' }], state.dayType)}
          </div>
          <label class="field"><span>Date</span><input type="date" id="date" value="${src.date}"></label>
          ${field('Car / kart', 'model', src.vehicleModel, 'e.g. OK Senior, Formula 4, GT4', 'models', Store.knownModels())}
          ${field('Track', 'track', src.track, 'e.g. PFi', 'tracks', Store.knownTracks())}
          ${field('Championship / series', 'event', src.event, 'e.g. British Championship', 'events', Store.knownEvents())}
        </div>
        <div class="sticky-cta"><button class="btn primary" id="save" ${state.vehicleType && state.dayType ? '' : 'disabled'}>${editing ? 'Save' : 'Start day'}</button></div>
      `,
      bind(root) {
        const btn = root.querySelector('#save');
        const check = () => (btn.disabled = !(state.vehicleType && state.dayType));
        bindSegmented(root, 'vehicle', (v) => { state.vehicleType = v; check(); });
        bindSegmented(root, 'daytype', (v) => { state.dayType = v; check(); });
        const sel = root.querySelector('#eventSel');
        const prefill = () => {
          root.querySelector('#newEvent').hidden = sel.value !== '__new';
          if (editing || !sel.value || sel.value === '__new') return;
          // New day in an existing event: copy car, track and series from its last day.
          const ds = Store.daysForEvent(sel.value);
          const last = ds[ds.length - 1];
          if (!last) return;
          [['model', last.vehicleModel], ['track', last.track], ['event', last.event]].forEach(([k, v]) => {
            const el = root.querySelector('#' + k);
            if (v) el.value = v;
          });
          const vb = root.querySelector(`[data-seg="vehicle"] [data-value="${last.vehicleType}"]`);
          if (vb) vb.click();
        };
        // An event is all kart or all car: lock the category to match its other days.
        const eventCat = () => {
          if (!sel.value || sel.value === '__new') return null;
          const other = Store.daysForEvent(sel.value).find((d) => !editing || d.id !== editing.id);
          return other?.vehicleType || null;
        };
        const lockCat = () => {
          const cat = eventCat();
          const note = root.querySelector('#catLock');
          root.querySelectorAll('[data-seg="vehicle"] button').forEach((b) => {
            b.disabled = !!cat && b.dataset.value !== cat;
            if (cat && b.dataset.value === cat && state.vehicleType !== cat) b.click();
          });
          note.hidden = !cat;
          if (cat) note.textContent = `This event is ${cat === 'kart' ? 'karts' : 'cars'} only, so the category is set for you.`;
        };
        sel.addEventListener('change', () => { prefill(); lockCat(); });
        prefill();
        lockCat();
        btn.addEventListener('click', () => {
          const fields = {
            date: root.querySelector('#date').value || Store.todayISO(),
            vehicleType: state.vehicleType,
            vehicleModel: val(root, 'model'),
            track: val(root, 'track'),
            event: val(root, 'event'),
            dayType: state.dayType,
          };
          const ec = eventCat();
          if (ec && ec !== state.vehicleType) return alert(`This event is ${ec === 'kart' ? 'karts' : 'cars'} only.`);
          if (sel.value === '__new') {
            const name = val(root, 'eventName');
            if (!name) return alert('Give the new event a name.');
            fields.eventId = Store.createEvent({ name }).id;
          } else {
            fields.eventId = sel.value || null;
          }
          if (editing) {
            Store.updateDay(editing.id, fields);
            toast('Saved');
            go(`#/day/${editing.id}`);
          } else {
            const d = Store.createDay(fields);
            go(`#/day/${d.id}/schedule`);
          }
        });
      },
    };
  }

  /* ---------- Events ---------- */

  function EventView(id) {
    const e = Store.event(id);
    if (!e) return NotFound();
    const ds = Store.daysForEvent(id);
    const r = Store.eventDates(id);
    const hasData = ds.some((d) => Store.sessionsForDay(d.id).some((s) => s.reflection || s.coach || s.analysis));
    return {
      html: `
      <a class="back" href="#/">‹ Home</a>
      <div class="row"><div class="kicker">Event${r ? ' · ' + dateRange(r.start, r.end) : ''}</div><a class="small" href="#/event/${e.id}/edit">Edit</a></div>
      <h1>${esc(e.name || 'Untitled event')}</h1>
      <div class="muted">${eventMeta(e)}</div>
      <h2>Days</h2>
      ${ds.length ? ds.map((d) => dayCard(d)).join('') : '<p class="muted small">No days in this event yet.</p>'}
      <a class="btn ghost" href="#/event/${e.id}/day/new">+ Add a day to this event</a>
      ${hasData ? `<div style="margin-top:12px"><a class="btn primary" href="#/event/${e.id}/summary">Event summary</a></div>` : ''}
      ${deleteEventHTML(e)}
    `,
      bind(root) { bindDeleteEvent(root, e); },
    };
  }

  /** Delete an event, behind a clear "are you sure" step. */
  function deleteEventHTML(e) {
    const n = Store.daysForEvent(e.id).length;
    return `<div class="danger-zone">
      <button class="btn danger" id="delAsk">Delete event</button>
      <div class="confirm-box" id="delBox" hidden>
        <h3>Delete “${esc(e.name || 'this event')}”?</h3>
        <p class="small" style="margin:6px 0 12px">${n ? `It has ${n} day${n === 1 ? '' : 's'}. Deleting them removes every session, reflection, analysis and coach note in them. This can't be undone.` : 'It has no days.'}</p>
        ${n ? `<button class="btn danger solid" id="delAll">Yes, delete the event and its ${n} day${n === 1 ? '' : 's'}</button>
        <button class="btn" id="delKeep" style="margin-top:8px">Delete the event only, keep the days</button>` : `<button class="btn danger solid" id="delAll">Yes, delete it</button>`}
        <button class="btn ghost" id="delCancel" style="margin-top:8px">Cancel</button>
      </div>
    </div>`;
  }
  function bindDeleteEvent(root, e) {
    const ask = root.querySelector('#delAsk'), box = root.querySelector('#delBox');
    ask.addEventListener('click', () => { box.hidden = false; ask.hidden = true; box.scrollIntoView({ block: 'center', behavior: 'smooth' }); });
    root.querySelector('#delCancel').addEventListener('click', () => { box.hidden = true; ask.hidden = false; });
    root.querySelector('#delAll').addEventListener('click', () => {
      Store.daysForEvent(e.id).forEach((d) => Store.deleteDay(d.id));
      Store.deleteEvent(e.id);
      toast('Event deleted');
      go('#/');
    });
    const keep = root.querySelector('#delKeep');
    if (keep) keep.addEventListener('click', () => { Store.deleteEvent(e.id); toast('Event deleted, days kept'); go('#/'); });
  }

  function EventForm(id) {
    const e = Store.event(id);
    if (!e) return NotFound();
    return {
      html: `
        <a class="back" href="#/event/${e.id}">‹ Back</a>
        <h1>Edit event</h1>
        <div style="margin-top:16px">${field('Event name', 'name', e.name, 'e.g. Round 3 Whilton Mill')}</div>
        ${deleteEventHTML(e)}
        <div class="sticky-cta"><button class="btn primary" id="save">Save</button></div>
      `,
      bind(root) {
        root.querySelector('#save').addEventListener('click', () => {
          const name = val(root, 'name');
          if (!name) return alert('Give it a name.');
          Store.updateEvent(e.id, { name });
          toast('Saved');
          go(`#/event/${e.id}`);
        });
        bindDeleteEvent(root, e);
      },
    };
  }

  /** The coach's summary of the whole day, written once at the end. */
  function DayCoachForm(id) {
    const d = Store.day(id);
    if (!d) return NotFound();
    return {
      focus: true,
      html: `
        <a class="back" href="#/day/${d.id}">‹ Cancel</a>
        <div class="kicker">${dayTitle(d)}</div>
        <h1>Coach's day summary</h1>
        <p class="muted">The coach's view of the day as a whole. It leads the end-of-day summary.</p>
        <h2>What defined today, and what's the priority before next time out?</h2>
        <p class="small muted" style="margin-top:-4px">The biggest step forward, what's still holding them back, and the one thing to build on next.</p>
        <textarea id="text" rows="7" placeholder="e.g. Best day yet on commitment: straight onto the limit from lap 1. Track positioning cost a lot of clean laps. Next event: plan every run around free air and keep the early pace.">${esc(d.coachSummary?.text || '')}</textarea>
        <div class="sticky-cta"><button class="btn primary" id="save">Save</button></div>
      `,
      bind(root) {
        root.querySelector('#save').addEventListener('click', () => {
          const text = val(root, 'text');
          Store.updateDay(d.id, { coachSummary: text ? { text, completedAt: new Date().toISOString() } : null });
          toast('Saved');
          go(`#/day/${d.id}`);
        });
      },
    };
  }

  function DayView(id) {
    const d = Store.day(id);
    if (!d) return NotFound();
    const sessions = Store.sessionsForDay(id);
    const next = nextUp(id);
    return {
      html: `
        ${d.eventId && Store.event(d.eventId) ? `<a class="back" href="#/event/${d.eventId}">‹ ${esc(Store.event(d.eventId).name || 'Event')}</a>` : '<a class="back" href="#/">‹ Home</a>'}
        <div class="row"><div class="kicker">${prettyDate(d.date)}</div>${dayTypeBadge(d)}</div>
        <h1>${esc(Store.dayTitle(d))}</h1>
        <div class="muted">${dayMeta(d)}</div>
        ${sessions.length
          ? `${next ? `<div style="margin:16px 0"><a class="btn primary" href="#/session/${next.id}/reflection">Reflect on ${esc(sessionName(next))}</a></div>` : ''}
             <div class="row" style="margin-top:24px"><h2 style="margin:0">Sessions</h2><a class="small" href="#/day/${d.id}/schedule">Edit schedule</a></div>
             <div style="margin-top:10px">${sessions.map((s) => goingOutCard(s, { inline: true, open: s === next }) + sessionCard(s)).join('')}</div>
             ${Store.solo() && !d.coachSummary?.text ? '' : `<h2>Coach's day summary</h2>
             ${d.coachSummary?.text
               ? `<a class="card card-link coach" href="#/day/${d.id}/coach"><div class="row"><div class="kicker">The coach's verdict</div><span class="small">Edit</span></div><p style="margin:6px 0 0;white-space:pre-wrap">${esc(d.coachSummary.text)}</p></a>`
               : `<a class="btn" href="#/day/${d.id}/coach">Add coach's day summary</a>`}`}
             <a class="btn ghost" href="#/day/${d.id}/summary">End-of-day summary</a>`
          : `<div class="empty">No sessions scheduled yet.</div>
             <a class="btn primary" href="#/day/${d.id}/schedule">Add sessions</a>`}
        <div class="divider"></div>
        <div class="btn-row">
          <a class="btn ghost" href="#/day/${d.id}/edit">Edit day</a>
          <button class="btn danger" id="del">Delete day</button>
        </div>
      `,
      bind(root) {
        root.querySelector('#del').addEventListener('click', () => {
          if (confirm(`Delete this day and its ${sessions.length} session(s)? This can't be undone.`)) {
            Store.deleteDay(id);
            toast('Day deleted');
            go('#/');
          }
        });
      },
    };
  }

  function statusPill(done, label) {
    return `<span class="badge ${done ? 'mint' : ''}">${done ? '✓ ' : ''}${label}</span>`;
  }

  function statusPills(s) {
    return `<div class="pills">${statusPill(!!s.details, 'Details')}${statusPill(!!s.reflection, 'Reflection')}${statusPill(!!s.analysis, 'Analysis')}${Store.solo() ? '' : statusPill(!!s.coach, 'Coach')}</div>`;
  }

  /** Conditions · tyres · position · gaps as small chips. */
  function detailChips(dt) {
    if (!dt) return '';
    const chips = [
      dt.conditions && `<span class="dchip cond-${dt.conditions.toLowerCase()}">${{ Dry: "☀️ ", Mixed: "🌦️ ", Wet: "🌧️ " }[dt.conditions] || ""}${esc(dt.conditions)}</span>`,
      dt.tyres && `<span class="dchip tyre tyre-${dt.tyres.toLowerCase()}"><i></i>${esc(dt.tyres)} tyres</span>`,
      dt.startPos && (dt.position || dt.dnf) ? `<span class="dchip">P${esc(dt.startPos)} → <b>${dt.dnf ? 'DNF' : 'P' + esc(dt.position)}</b>${!dt.dnf && dt.startPos !== dt.position ? ` <span class="${dt.position < dt.startPos ? 'mint' : 'down'}">${dt.position < dt.startPos ? '▲' : '▼'}${Math.abs(dt.startPos - dt.position)}</span>` : ''}</span>`
        : dt.dnf ? '<span class="dchip"><b>DNF</b></span>' : dt.position && `<span class="dchip"><b>P${esc(dt.position)}</b></span>`,
      dt.gapP1 != null && `<span class="dchip"><b>${Summary.gap(dt.gapP1)}</b> to P1</span>`,
      dt.gapTeammate != null && `<span class="dchip"><b>${Summary.gap(dt.gapTeammate)}</b> to teammate</span>`,
    ].filter(Boolean);
    return chips.length ? `<div class="dchips">${chips.join('')}</div>` : '';
  }

  function sessionCard(s) {
    return `<a class="card card-link" href="#/session/${s.id}">
      <div class="row">
        <h3>${esc(Store.sessionLabel(s))}</h3>
        ${s.time ? `<div class="small muted mono">${esc(s.time)}</div>` : ''}
      </div>
      ${statusPills(s)}
      ${Store.followUpPending(s.id) ? `<div class="small" style="color:var(--lvl-3);margin-top:6px;font-weight:700">● Action plan to rate</div>` : ""}
      ${detailChips(s.details)}
      ${scoreChips(s.reflection?.ratings)}
      ${planDots(s.reflection?.followUp?.items)}
    </a>`;
  }

  /* ---------- Sessions ---------- */

  /** Plan the day's sessions (type + time) in advance. Also used to edit the schedule. */
  function SchedulePage(dayId) {
    const d = Store.day(dayId);
    if (!d) return NotFound();
    const types = Store.sessionTypesFor(d);
    const existing = Store.sessionsForDay(d.id);
    const isNewDay = !existing.length;
    const rows = existing.map((s) => ({ id: s.id, sessionType: s.sessionType, time: s.time || '' }));
    if (!rows.length) rows.push({ sessionType: types[0], time: '' });

    function rowsHTML() {
      return rows
        .map((r, i) => `
          <div class="sched-row" data-i="${i}">
            <b class="mono">${i + 1}</b>
            ${types.length > 1
              ? `<select data-k="sessionType" aria-label="Session ${i + 1} type">${[...new Set([...types, r.sessionType])].map((t) => `<option ${t === r.sessionType ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`
              : `<div class="sched-fixed">${esc(r.sessionType)}</div>`}
            <input type="time" data-k="time" value="${esc(r.time)}" aria-label="Session ${i + 1} time">
            <button type="button" class="sched-x" data-remove="${i}" aria-label="Remove session ${i + 1}">×</button>
          </div>`)
        .join('');
    }

    return {
      focus: true,
      html: `
        <a class="back" href="#/day/${d.id}">‹ ${isNewDay ? 'Skip for now' : 'Cancel'}</a>
        <div class="kicker">${dayTitle(d)} · ${d.dayType === 'race' ? 'Race day' : 'Testing'}</div>
        <h1>Sessions</h1>
        <p class="muted">${types.length > 1 ? 'Add each session, its type and start time. Repeats are numbered for you (e.g. Q1, Q2, R1, R2).' : 'Every session on a test day is Practice. Add the start times.'} You can change this any time.</p>
        <div id="rows" style="margin-top:16px">${rowsHTML()}</div>
        <button type="button" class="btn ghost" id="add">+ Add session</button>
        <div class="sticky-cta"><button class="btn primary" id="save">Save schedule</button></div>
      `,
      bind(root) {
        const box = root.querySelector('#rows');
        const sync = () =>
          box.querySelectorAll('.sched-row').forEach((el) => {
            const r = rows[Number(el.dataset.i)];
            el.querySelectorAll('[data-k]').forEach((inp) => (r[inp.dataset.k] = inp.value));
          });
        const redraw = () => {
          box.innerHTML = rowsHTML();
          wire();
        };
        const wire = () =>
          box.querySelectorAll('[data-remove]').forEach((b) =>
            b.addEventListener('click', () => {
              sync();
              const r = rows[Number(b.dataset.remove)];
              const s = r.id && Store.session(r.id);
              if (s && (s.reflection || s.analysis) && !confirm(`${Store.sessionLabel(s)} already has entries. Remove it and delete them?`)) return;
              rows.splice(Number(b.dataset.remove), 1);
              redraw();
            })
          );
        wire();

        root.querySelector('#add').addEventListener('click', () => {
          sync();
          // Suggest the next session type in race order (e.g. Qualifying after Free Practice).
          const last = rows[rows.length - 1];
          const idx = last ? types.indexOf(last.sessionType) : -1;
          const nextType = last?.sessionType === 'Heat' ? 'Heat' : types[Math.min(idx + 1, types.length - 1)] || types[0];
          rows.push({ sessionType: rows.length ? nextType : types[0], time: '' });
          redraw();
        });

        root.querySelector('#save').addEventListener('click', () => {
          sync();
          const keep = new Set(rows.filter((r) => r.id).map((r) => r.id));
          existing.filter((s) => !keep.has(s.id)).forEach((s) => Store.deleteSession(s.id));
          rows.forEach((r) => {
            if (r.id) Store.updateSession(r.id, { sessionType: r.sessionType, time: r.time });
            else Store.createSession({ dayId: d.id, sessionType: r.sessionType, time: r.time });
          });
          toast('Schedule saved');
          go(`#/day/${d.id}`);
        });
      },
    };
  }

  /** Reflection: how it felt. New (dayId + type) or edit (sessionId). */
  function ReflectionForm({ dayId, type, sessionId }) {
    const editing = sessionId ? Store.session(sessionId) : null;
    const d = Store.day(editing ? editing.dayId : dayId);
    if (!d || (sessionId && !editing)) return NotFound();
    const points = Store.points();
    const label = editing ? Store.sessionLabel(editing) : type;
    const r = editing?.reflection;
    const state = { ratings: { ...(r?.ratings || {}) }, startedAt: new Date().toISOString() };

    // Follow-up on the previous action plan: reuse what was saved, else build from the last plan.
    // Always rebuilt from the latest plan, so an Analysis written later still shows up here.
    const followUp = editing ? Store.followUpFor(editing.id) : (() => {
      const src = Store.lastActionPlan(null, d.id);
      return src ? { fromSessionId: src.id, items: src.analysis.actions.filter(Boolean).map((text) => ({ text, level: null })) } : null;
    })();
    const fromSession = followUp ? Store.session(followUp.fromSessionId) : null;

    const followHTML = followUp
      ? `<h2>Your action plan — how did it go?</h2>
         <p class="small muted" style="margin-top:-4px">From ${fromSession ? esc(Store.sessionLabel(fromSession)) + ' · ' + dayTitle(Store.day(fromSession.dayId)) : 'your last session'}</p>
         ${followUp.items.map((it, i) => `
           <div class="follow" data-i="${i}">
             <div class="follow-text"><b class="mono">${i + 1}</b> ${esc(it.text)}</div>
             <div class="levels">${Store.LEVELS.map((L) => `<button type="button" class="lvl lvl-${L.value} ${it.level === L.value ? 'on' : ''}" data-level="${L.value}" title="${esc(L.hint)}">${esc(L.label)}</button>`).join('')}</div>
           </div>`).join('')}`
      : '';

    return {
      focus: true,
      html: `
        <a class="back" href="${editing ? `#/session/${editing.id}` : `#/day/${d.id}`}">‹ Cancel</a>
        <div class="kicker">${dayTitle(d)} · ${esc(label)}</div>
        <h1>Reflection</h1>
        <p class="muted">How did it feel in the car? Rate your process, not your lap time.</p>
        <h2>Rate your process</h2>
        <div id="ratings">${ratingsHTML(points, state.ratings)}</div>
        ${followHTML}
        <h2>What did I do well?</h2>
        <textarea id="well" placeholder="Anything that worked.">${esc(r?.wentWell || '')}</textarea>
        <h2>Where didn't I maximise performance?</h2>
        <textarea id="notmax" placeholder="Mistakes, focus, session management, or the broad idea.">${esc(r?.notMaximised || '')}</textarea>
        <div class="sticky-cta"><button class="btn primary" id="save">Save reflection</button></div>
      `,
      bind(root) {
        bindRatings(root, points, state.ratings);
        // Progress on the save button: how much of the reflection is done
        const saveBtn = root.querySelector('#save');
        const progress = () => {
          const items = followUp?.items || [];
          const total = points.length + items.length;
          const done = points.filter((p) => state.ratings[p.id] != null).length + items.filter((it) => it.level).length;
          saveBtn.innerHTML = done >= total ? 'Save reflection <span class="save-tick">✓</span>' : `Save reflection <span class="save-count">${done}/${total}</span>`;
        };
        root.addEventListener('click', () => setTimeout(progress, 0));
        progress();
        root.querySelectorAll('.follow').forEach((el) => {
          const it = followUp.items[Number(el.dataset.i)];
          el.querySelectorAll('[data-level]').forEach((b) =>
            b.addEventListener('click', () => {
              it.level = Number(b.dataset.level);
              el.querySelectorAll('[data-level]').forEach((x) => x.classList.toggle('on', x === b));
            })
          );
        });
        root.querySelector('#save').addEventListener('click', () => {
          const missing = points.filter((p) => !p.optional && state.ratings[p.id] == null);
          if (missing.length && !confirm(`You haven't rated: ${missing.map((p) => p.name).join(', ')}. Save anyway?`)) return;
          let s = editing;
          if (!s) s = Store.createSession({ dayId: d.id, sessionType: type });
          Store.saveReflection(s.id, {
            ratings: state.ratings,
            wentWell: val(root, 'well'),
            notMaximised: val(root, 'notmax'),
            followUp,
            startedAt: state.startedAt,
          });
          toast('Reflection saved');
          go(editing ? `#/session/${s.id}` : `#/day/${d.id}`);
        });
      },
    };
  }

  /** Analysis: the objective review. Did well, to improve, and the action plan for next session. */
  function AnalysisForm(id) {
    const s = Store.session(id);
    if (!s) return NotFound();
    const d = Store.day(s.dayId);
    const a = s.analysis || {};
    const acts = (a.actions || []).filter(Boolean);
    const shown = Math.max(3, acts.length);
    const r = s.reflection;
    // Steps from the last plan that aren't learned yet: offer to repeat them.
    const fu = r?.followUp?.items?.length ? r.followUp : Store.followUpFor(s.id);
    const unfinished = (fu?.items || []).filter((it) => it.level && it.level < 4);

    return {
      focus: true,
      html: `
        <a class="back" href="#/session/${s.id}">‹ Cancel</a>
        <div class="kicker">${dayTitle(d)} · ${esc(Store.sessionLabel(s))}</div>
        <h1>Analysis</h1>
        <p class="muted">The objective view, after telemetry or video.</p>
        ${r && (r.wentWell || r.notMaximised)
          ? `<div class="card"><div class="kicker">In your reflection you said</div>${qa('Did well', r.wentWell, true)}${qa("Didn't maximise", r.notMaximised, true)}</div>`
          : ''}

        <h2>What did I do well?</h2>
        <textarea id="well" placeholder="e.g. Hit every apex in the final sector.">${esc(a.wentWell || '')}</textarea>

        <h2>What do I need to improve?</h2>
        <textarea id="improve" placeholder="e.g. Braking 5m early into T3 every lap.">${esc(a.improve || '')}</textarea>

        <h2>Action plan for next session</h2>
        ${unfinished.length ? `<div class="card carry">
          <div class="kicker">Not learned yet</div>
          <p class="small muted" style="margin:4px 0 8px">Repeat a step if it's still the main thing. Leave it if something more pressing came up.</p>
          ${unfinished.map((it, i) => `<div class="carry-row"><span>${esc(it.text)}</span>${levelChip(it.level)}<button type="button" class="btn small ghost" data-carry="${i}">Repeat</button></div>`).join('')}
        </div>` : ''}
        <p class="small muted" style="margin-top:-4px">Specific, one line each. 3 recommended. Tap the tag to mark a step Technical (driving), Management (running the session: traffic, lap timing, track position) or Mental.</p>
        <div id="acts">
          ${[0, 1, 2, 3, 4].map((i) => `<label class="field numbered" ${i >= shown ? 'hidden' : ''}><b>${i + 1}</b><input type="text" id="a${i}" value="${esc(acts[i] || '')}" autocomplete="off" placeholder="${i === 0 ? 'e.g. Brake at the 50 board into T3' : `Action ${i + 1}${i >= 3 ? ' (optional)' : ''}`}">${kindChip('a' + i, acts[i] ? Summary.kindAt(acts, a.actionKinds, i) : 'tech')}</label>`).join('')}
        </div>
        <button type="button" class="btn ghost small" id="more" ${shown >= 5 ? 'hidden' : ''}>+ Add another</button>

        <div class="sticky-cta"><button class="btn primary" id="save">Save analysis</button></div>
      `,
      bind(root) {
        const getKinds = bindKinds(root, Object.fromEntries(acts.map((_, i) => ['a' + i, 1])));
        const more = root.querySelector('#more');
        const boxes = () => [...root.querySelectorAll('#acts input')];
        const syncCarry = () =>
          root.querySelectorAll('[data-carry]').forEach((b) => {
            const t = unfinished[Number(b.dataset.carry)].text.trim().toLowerCase();
            const has = boxes().some((x) => x.value.trim().toLowerCase() === t);
            b.textContent = has ? '✓ Added' : 'Repeat';
            b.disabled = has;
          });
        root.querySelectorAll('[data-carry]').forEach((b) =>
          b.addEventListener('click', () => {
            const slot = boxes().find((x) => !x.value.trim());
            if (!slot) return toast('All 5 boxes are full');
            slot.closest('label').hidden = false;
            slot.value = unfinished[Number(b.dataset.carry)].text;
            slot.dispatchEvent(new Event('input'));
            if (root.querySelectorAll('#acts label[hidden]').length === 0) more.hidden = true;
            syncCarry();
          })
        );
        root.querySelector('#acts').addEventListener('input', syncCarry);
        syncCarry();
        more.addEventListener('click', () => {
          const hidden = root.querySelectorAll('#acts label[hidden]');
          if (hidden[0]) {
            hidden[0].hidden = false;
            hidden[0].querySelector('input').focus();
          }
          if (hidden.length <= 1) more.hidden = true;
        });
        root.querySelector('#save').addEventListener('click', () => {
          Store.saveAnalysis(s.id, {
            wentWell: val(root, 'well'),
            improve: val(root, 'improve'),
            ...(() => { const ids = [0, 1, 2, 3, 4].map((i) => 'a' + i).filter((id) => val(root, id)); return { actions: ids.map((id) => val(root, id)), actionKinds: getKinds(ids) }; })(),
          });
          const nextPending = Store.sessionsForDay(s.dayId).find((x) => x.id !== s.id && Store.followUpPending(x.id) && Store.followUpFor(x.id).fromSessionId === s.id);
          toast(nextPending ? `Saved. Rate it in ${Store.sessionLabel(nextPending)}'s reflection` : 'Analysis saved');
          go(`#/session/${s.id}`);
        });
      },
    };
  }

  function followUpHTML(fu) {
    if (!fu || !fu.items?.length) return '';
    const from = Store.session(fu.fromSessionId);
    return `<div class="qa"><div class="q">Action plan follow-through${from ? ' · from ' + esc(Store.sessionLabel(from)) : ''}</div>
      ${fu.items.map((it) => `<div class="follow-row"><span>${esc(it.text)}</span>${levelChip(it.level)}</div>`).join('')}
    </div>`;
  }

  /* Technical / Management / Mental tag on a plan or feedback line. Tap to change; guessed while typing. */
  const KINDS = { tech: 'Technical', mgmt: 'Management', mental: 'Mental' };
  const NEXT_KIND = { tech: 'mgmt', mgmt: 'mental', mental: 'tech' };
  function kindChip(inputId, kind) {
    return `<button type="button" class="kind-chip k-${kind}" data-kind-for="${inputId}" data-kind="${kind}" aria-label="Type: ${KINDS[kind]}. Tap to change">${KINDS[kind]}</button>`;
  }
  function kindTag(kind) {
    return `<span class="kind-tag k-${kind}">${KINDS[kind]}</span>`;
  }
  /** Wire every kind chip under root. Returns a getter: kinds for the given input ids. */
  function bindKinds(root, stored) {
    const manual = new Set(Object.keys(stored || {}));
    const set = (b, k) => { b.dataset.kind = k; b.className = `kind-chip k-${k}`; b.textContent = KINDS[k]; };
    root.querySelectorAll('[data-kind-for]').forEach((b) => {
      const inp = root.querySelector('#' + b.dataset.kindFor);
      b.addEventListener('click', () => { manual.add(b.dataset.kindFor); set(b, NEXT_KIND[b.dataset.kind]); });
      inp.addEventListener('input', () => { if (!manual.has(b.dataset.kindFor)) set(b, Summary.guessKind(inp.value)); });
    });
    return (ids) => ids.map((id) => root.querySelector(`[data-kind-for="${id}"]`)?.dataset.kind || 'tech');
  }
  /** Numbered list with kind tags, for read-only views. */
  function kindList(items, kinds) {
    return `<ol class="workon" style="font-weight:700">${items.map((x, i) => `<li>${esc(x)} ${kindTag(Summary.kindAt(items, kinds, i))}</li>`).join('')}</ol>`;
  }

  /** 3 recommended one-line boxes, "+ Add another" up to 5. */
  function lineListHTML(prefix, values, example, kinds) {
    const vals = (values || []).filter(Boolean);
    const shown = Math.max(3, vals.length);
    return `<div id="${prefix}-list">
        ${[0, 1, 2, 3, 4].map((i) => `<label class="field numbered" ${i >= shown ? 'hidden' : ''}><b>${i + 1}</b><input type="text" id="${prefix}${i}" value="${esc(vals[i] || '')}" autocomplete="off" placeholder="${i === 0 ? esc(example) : `${i + 1}${i >= 3 ? ' (optional)' : ''}`}">${kindChip(prefix + i, vals[i] ? Summary.kindAt(vals, kinds, i) : 'tech')}</label>`).join('')}
      </div>
      <button type="button" class="btn ghost small" id="${prefix}-more" ${shown >= 5 ? 'hidden' : ''}>+ Add another</button>`;
  }

  function bindLineList(root, prefix) {
    const more = root.querySelector(`#${prefix}-more`);
    more.addEventListener('click', () => {
      const hidden = root.querySelectorAll(`#${prefix}-list label[hidden]`);
      if (hidden[0]) {
        hidden[0].hidden = false;
        hidden[0].querySelector('input').focus();
      }
      if (hidden.length <= 1) more.hidden = true;
    });
    return () => [0, 1, 2, 3, 4].map((i) => val(root, prefix + i)).filter(Boolean);
  }

  /** Details: conditions, tyres, and optional results. */
  function DetailsForm(id) {
    const s = Store.session(id);
    if (!s) return NotFound();
    const d = Store.day(s.dayId);
    const dt = s.details || {};
    const state = { conditions: dt.conditions || null, tyres: dt.tyres || null, dnf: !!dt.dnf };
    const race = Store.isRace(s);
    const gapVal = (n) => (n == null ? '' : (n > 0 ? '+' : '') + n);

    return {
      focus: true,
      html: `
        <a class="back" href="#/session/${s.id}">‹ Cancel</a>
        <div class="kicker">${dayTitle(d)} · ${esc(Store.sessionLabel(s))}</div>
        <h1>Details</h1>
        <h2>Conditions</h2>
        ${segmented('cond', Store.CONDITIONS.map((c) => ({ value: c, label: c })), state.conditions)}
        <h2>Tyre life</h2>
        ${segmented('tyres', Store.TYRES.map((t) => ({ value: t, label: t })), state.tyres)}
        <h2>Result <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:600">(optional)</span></h2>
        ${race ? `
        <div class="pos-pair">
          <label class="field"><span>Start position</span><input type="text" inputmode="numeric" id="spos" value="${esc(dt.startPos ?? '')}" placeholder="e.g. 9" autocomplete="off"></label>
          <label class="field"><span>Finish position</span><input type="text" inputmode="numeric" id="pos" value="${esc(dt.dnf ? '' : dt.position ?? '')}" placeholder="e.g. 6" autocomplete="off" ${dt.dnf ? 'disabled' : ''}></label>
        </div>
        <button type="button" class="btn dnf-toggle ${dt.dnf ? 'on' : ''}" id="dnf" style="margin:-4px 0 16px">${dt.dnf ? '✓ DNF (did not finish)' : 'Mark as DNF'}</button>`
        : `<label class="field"><span>Position</span><input type="text" inputmode="numeric" id="pos" value="${esc(dt.position ?? '')}" placeholder="e.g. 4" autocomplete="off"></label>`}
        <label class="field"><span>Gap to P1 (seconds)</span><input type="text" inputmode="decimal" id="gp1" value="${esc(gapVal(dt.gapP1))}" placeholder="e.g. 0.345" autocomplete="off"></label>
        <label class="field"><span>Gap to fastest teammate (seconds)</span><input type="text" inputmode="decimal" id="gtm" value="${esc(gapVal(dt.gapTeammate))}" placeholder="e.g. 0.120, or -0.05 if you were faster" autocomplete="off"></label>
        <div class="sticky-cta"><button class="btn primary" id="save">Save details</button></div>
      `,
      bind(root) {
        bindSegmented(root, 'cond', (v) => (state.conditions = v));
        bindSegmented(root, 'tyres', (v) => (state.tyres = v));
        const dnfBtn = root.querySelector('#dnf');
        if (dnfBtn) dnfBtn.addEventListener('click', () => {
          state.dnf = !state.dnf;
          dnfBtn.classList.toggle('on', state.dnf);
          dnfBtn.textContent = state.dnf ? '✓ DNF (did not finish)' : 'Mark as DNF';
          const p = root.querySelector('#pos');
          p.disabled = state.dnf;
          if (state.dnf) p.value = '';
        });
        root.querySelector('#save').addEventListener('click', () => {
          const posText = val(root, 'pos').replace(/^p/i, '');
          const position = posText && !state.dnf ? parseInt(posText, 10) : null;
          const sText = race ? val(root, 'spos').replace(/^p/i, '') : '';
          const startPos = sText ? parseInt(sText, 10) : null;
          if (sText && isNaN(startPos)) return alert('Start position needs to be a number, e.g. 9.');
          const gapP1 = Summary.parseGap(val(root, 'gp1'));
          const gapTeammate = Summary.parseGap(val(root, 'gtm'));
          if ((posText && isNaN(position)) || (val(root, 'gp1') && gapP1 == null) || (val(root, 'gtm') && gapTeammate == null)) {
            return alert('Position and gaps need to be numbers, e.g. 4 and 0.345.');
          }
          Store.saveDetails(s.id, { conditions: state.conditions, tyres: state.tyres, position, gapP1, gapTeammate, ...(race ? { startPos, dnf: state.dnf } : {}) });
          toast('Details saved');
          go(`#/session/${s.id}`);
        });
      },
    };
  }

  /** Coach: what the coach saw. Did well, did poorly, feedback (3–5 lines). */
  function CoachForm(id) {
    const s = Store.session(id);
    if (!s) return NotFound();
    const d = Store.day(s.dayId);
    const c = s.coach || {};
    // The previous session today with coach feedback, so points can be kept word for word
    const today = Store.sessionsForDay(s.dayId);
    const prev = today.slice(0, today.indexOf(s)).reverse().find((x) => (x.coach?.feedback || []).some(Boolean));
    const prevFb = prev ? prev.coach.feedback.filter(Boolean) : [];
    return {
      focus: true,
      html: `
        <a class="back" href="#/session/${s.id}">‹ Cancel</a>
        <div class="kicker">${dayTitle(d)} · ${esc(Store.sessionLabel(s))}</div>
        <h1>Coach analysis</h1>
        <p class="muted">The coach's own view of this session.</p>
        <h2>What did they do well?</h2>
        <textarea id="well" placeholder="e.g. Consistent entry speed in the fast section.">${esc(c.wentWell || '')}</textarea>
        <h2>What did they do poorly?</h2>
        <textarea id="poor" placeholder="e.g. Over-driving the hairpin on worn tyres.">${esc(c.didPoorly || '')}</textarea>
        <h2>Feedback for next session</h2>
        <p class="small muted" style="margin-top:-4px">Specific, one line each. 3 recommended.</p>
        ${prevFb.length ? `<div class="card carry">
          <div class="kicker">Last session's feedback · ${esc(Store.sessionLabel(prev))}</div>
          <p class="small muted" style="margin:4px 0 8px">Keep a point word for word if it still applies, so the summary can see it wasn't fixed yet.</p>
          ${prevFb.map((t, i) => `<div class="carry-row"><span>${esc(t)} ${kindTag(Summary.kindAt(prev.coach.feedback, prev.coach.feedbackKinds, prev.coach.feedback.indexOf(t)))}</span><button type="button" class="btn small ghost" data-keep="${i}">Keep</button></div>`).join('')}
          ${prevFb.length > 1 ? '<button type="button" class="btn small ghost" id="keepAll" style="margin-top:8px">Keep all</button>' : ''}
        </div>` : ''}
        ${lineListHTML('fb', c.feedback, 'e.g. Pushing entries more (T5, T10)', c.feedbackKinds)}
        <h2>Setup changes for this session <span class="opt">Optional</span></h2>
        <textarea id="setup" placeholder="e.g. Rear ride height +2mm, front bar one click softer.">${esc(c.setup || '')}</textarea>
        <div class="sticky-cta"><button class="btn primary" id="save">Save coach analysis</button></div>
      `,
      bind(root) {
        bindLineList(root, 'fb');
        const getKinds = bindKinds(root, Object.fromEntries((c.feedback || []).filter(Boolean).map((_, i) => ['fb' + i, 1])));
        const fbInputs = () => [0, 1, 2, 3, 4].map((i) => root.querySelector('#fb' + i));
        const keep = (i) => {
          const t = prevFb[i];
          if (fbInputs().some((x) => x.value.trim() === t)) return;
          const slot = fbInputs().find((x) => !x.value.trim());
          if (!slot) return toast('All 5 boxes are full');
          slot.closest('label').hidden = false;
          slot.value = t;
          const chip = root.querySelector(`[data-kind-for="${slot.id}"]`);
          const k = Summary.kindAt(prev.coach.feedback, prev.coach.feedbackKinds, prev.coach.feedback.indexOf(t));
          chip.dataset.kind = k; chip.className = `kind-chip k-${k}`; chip.textContent = KINDS[k];
          syncKeep();
        };
        const syncKeep = () => root.querySelectorAll('[data-keep]').forEach((b) => {
          const has = fbInputs().some((x) => x.value.trim() === prevFb[Number(b.dataset.keep)]);
          b.textContent = has ? '✓ Kept' : 'Keep';
          b.disabled = has;
        });
        root.querySelectorAll('[data-keep]').forEach((b) => b.addEventListener('click', () => keep(Number(b.dataset.keep))));
        const all = root.querySelector('#keepAll');
        if (all) all.addEventListener('click', () => prevFb.forEach((_, i) => keep(i)));
        root.querySelector('#fb-list').addEventListener('input', syncKeep);
        syncKeep();
        root.querySelector('#save').addEventListener('click', () => {
          const ids = [0, 1, 2, 3, 4].map((i) => 'fb' + i).filter((id) => val(root, id));
          Store.saveCoach(s.id, { wentWell: val(root, 'well'), didPoorly: val(root, 'poor'), feedback: ids.map((id) => val(root, id)), feedbackKinds: getKinds(ids), setup: val(root, 'setup') });
          toast('Coach analysis saved');
          go(`#/session/${s.id}`);
        });
      },
    };
  }

  function SessionView(id) {
    const s = Store.session(id);
    if (!s) return NotFound();
    const d = Store.day(s.dayId);
    const r = s.reflection;
    const a = s.analysis;
    const c = s.coach;
    const ratedPts = Store.points({ includeInactive: true }).filter((p) => r?.ratings?.[p.id] != null);
    const numbered = (items, label) =>
      items.length ? `<div class="commitment"><div class="kicker">${label}</div><ol class="workon" style="font-weight:700">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>` : '';

    const detailsBlock = s.details
      ? `<div class="card"><div class="row card-top"><span></span><a class="small edit-link" href="#/session/${s.id}/details">Edit</a></div>${detailChips(s.details)}</div>`
      : `<a class="btn" href="#/session/${s.id}/details">Add details</a>`;

    const pendingFrom = Store.followUpPending(s.id) ? Store.session(Store.followUpFor(s.id).fromSessionId) : null;
    const pendingBlock = pendingFrom
      ? `<a class="card card-link nudge" href="#/session/${s.id}/reflection"><b>Rate the action plan from ${esc(Store.sessionLabel(pendingFrom))}</b><div class="small muted" style="margin-top:4px">Its analysis was added after this reflection. Tap to rate how each step went.</div></a>`
      : '';

    const reflectionBlock = r
      ? `<div class="card">
           <div class="row card-top"><div class="kicker">How it felt</div><a class="small edit-link" href="#/session/${s.id}/reflection">Edit</a></div>
           ${ratedPts.length ? `<table class="grid" style="margin-top:8px">${ratedPts.map((p) => `<tr><td>${esc(p.name)}</td><td><span class="rc rbadge r${r.ratings[p.id]}">${r.ratings[p.id]}</span></td></tr>`).join('')}</table>` : ''}
           ${followUpHTML(r.followUp)}
           ${qa('Did well', r.wentWell)}
           ${qa("Didn't maximise", r.notMaximised)}
           ${r.durationSec != null ? `<div class="small muted" style="margin-top:10px">Took ${r.durationSec}s</div>` : ''}
         </div>`
      : `<a class="btn primary" href="#/session/${s.id}/reflection">Add reflection</a>`;

    const analysisBlock = a
      ? `<div class="card">
           <div class="row card-top"><div class="kicker">The objective view</div><a class="small edit-link" href="#/session/${s.id}/analysis">Edit</a></div>
           ${qa('Did well', a.wentWell)}
           ${qa('To improve', a.improve)}
         </div>
         ${(a.actions || []).some(Boolean) ? `<div class="commitment"><div class="kicker">Action plan for next session</div>${kindList(a.actions.filter(Boolean), a.actionKinds)}</div>` : ''}`
      : `<p class="small muted">After you've looked at telemetry or video.</p><a class="btn ${r ? 'primary' : ''}" href="#/session/${s.id}/analysis">Add analysis</a>`;

    const coachBlock = c
      ? `<div class="card coach">
           <div class="row card-top"><span></span><a class="small edit-link" href="#/session/${s.id}/coach">Edit</a></div>
           ${qa('Did well', c.wentWell)}
           ${qa('Did poorly', c.didPoorly)}
           ${qa('Setup changes', c.setup)}
           ${(c.feedback || []).some(Boolean) ? `<div class="qa"><div class="q">Feedback for next session</div>${kindList(c.feedback.filter(Boolean), c.feedbackKinds)}</div>` : ''}
         </div>`
      : Store.solo() ? '' : `<a class="btn" href="#/session/${s.id}/coach">Add coach analysis</a>`;

    return {
      html: `
        <a class="back" href="#/day/${d.id}">‹ ${dayTitle(d)}</a>
        <div class="kicker">${dayMeta(d)}</div>
        <h1>${esc(Store.sessionLabel(s))}${s.time ? ` <span class="muted mono" style="font-size:18px">${esc(s.time)}</span>` : ''}</h1>
        <h2>Details</h2>
        ${detailsBlock}
        <h2>Reflection</h2>
        ${pendingBlock}
        ${reflectionBlock}
        <h2>Analysis</h2>
        ${analysisBlock}
        ${coachBlock ? `<h2>Coach</h2>${coachBlock}` : ''}
        ${r || a ? `<button class="btn ghost" id="send" style="margin-top:18px">${sendLabel('session')}</button>` : ''}
        <div class="divider"></div>
        <button class="btn danger" id="del">Delete session</button>
      `,
      bind(root) {
        root.querySelector('#send')?.addEventListener('click', () => shareText(sessionToText(Store.session(id)), Store.sessionLabel(s)));
        root.querySelector('#del').addEventListener('click', () => {
          if (confirm("Delete this session? This can't be undone.")) {
            Store.deleteSession(id);
            toast('Session deleted');
            go(`#/day/${d.id}`);
          }
        });
      },
    };
  }

  /* ---------- Summary ---------- */

  function levelBar(counts, noLegend) {
    const total = counts.reduce((x, y) => x + y, 0);
    if (!total) return '';
    return `<div class="lvl-bar">${Store.LEVELS.map((L, i) => (counts[i] ? `<span class="lvl-${L.value}" style="flex:${counts[i]}">${counts[i]}</span>` : '')).join('')}</div>${noLegend ? '' : `
      <div class="legend" style="flex-wrap:wrap;gap:6px 14px">${Store.LEVELS.map((L) => `<span><i class="lvl-dot lvl-${L.value}"></i>${esc(L.label)}</span>`).join('')}</div>`}`;
  }

  /** Follow-through by day, and the steps carried from one day to the next (event summary). */
  function eventWorkHTML(es) {
    const w = es.work;
    if (!w.perDay.some((d) => d.steps)) return '';
    const cols = es.days.length;
    const rows = w.perDay.map((d, i) => `<div class="wday">
        <div class="row"><span class="wlabel"><span class="mono">${es.dayLabels[i]}</span> ${esc(Store.dayTitle(es.days[i]))}</span><span class="mono small ${d.learned != null ? '' : 'muted'}">${d.rated ? d.learned + '% learned' : '–'}</span></div>
        ${d.rated ? levelBar(d.counts, true) : `<div class="small muted">${d.steps ? `${d.steps} step${d.steps === 1 ? '' : 's'} set, none followed up` : 'No action plan this day'}</div>`}
      </div>`).join('');
    const legend = `<div class="legend" style="flex-wrap:wrap;gap:6px 14px;margin-top:4px">${Store.LEVELS.map((L) => `<span><i class="lvl-dot lvl-${L.value}"></i>${esc(L.label)}</span>`).join('')}</div>`;
    const carried = w.carried.length
      ? `<div class="kicker" style="margin:18px 0 10px">Carried from day to day</div>
        <div class="matrix" style="--cols:${cols}">
          <div></div>${es.dayLabels.map((l) => `<div class="mh">${l}</div>`).join('')}
          ${w.carried.map((c) => `<div class="mt">${esc(c.text)}</div>${c.days.map((v) => `<div class="mc">${v == null ? '' : v === 0 ? '<span class="mset" title="Planned, not followed up"></span>' : `<span class="mdot lvl-${v}" title="${esc(Summary.levelLabel(v))}"></span>`}</div>`).join('')}`).join('')}
        </div>
        <p class="small muted" style="margin:10px 0 0">The same step on more than one day, and how it went by the end of each day. A ring means it was planned but not followed up.</p>`
      : '<p class="small muted" style="margin:16px 0 0">Every day started with new steps: nothing was carried from one day to the next.</p>';
    return `<h2>What they worked on</h2><div class="card">${rows}${legend}${carried}</div>`;
  }

  /** Action steps × sessions: where each plan was set (ring), the sessions it applied to (band), and how it went (dot). */
  function followMatrix(sum) {
    const steps = sum.planSteps;
    if (!steps.length) return '';
    const n = sum.sessions.length;
    const setIdx = [...new Set(steps.map((p) => p.setAt))].sort((a, b) => a - b);
    const appliesTo = (p) => {
      const next = setIdx.find((j) => j > p.setAt);
      const lastRated = p.levels.reduce((m, l, i) => (l ? i : m), -1);
      return [p.setAt + 1, Math.max(next == null ? n - 1 : next, lastRated)];
    };
    return `<div class="matrix" style="--cols:${n}">
      <div></div>${sum.labels.map((l) => `<div class="mh">${l}</div>`).join('')}
      ${steps.map((p) => {
        const [from, to] = appliesTo(p);
        return `<div class="mt">${esc(p.text)}</div>${sum.sessions.map((s, i) => {
          if (i === p.setAt) return `<div class="mc"><span class="mset" title="Set after ${esc(Store.sessionLabel(s))}"></span></div>`;
          if (i >= from && i <= to) return `<div class="mc band ${i === from ? 'first' : ''} ${i === to ? 'last' : ''}">${p.levels[i] ? `<span class="mdot lvl-${p.levels[i]}" title="${esc(Summary.levelLabel(p.levels[i]))}"></span>` : '<span class="mdot none" title="Not rated"></span>'}</div>`;
          return '<div class="mc"></div>';
        }).join('')}`;
      }).join('')}
    </div>
    <div class="legend" style="flex-wrap:wrap;gap:6px 14px;margin-top:12px">
      <span><i class="mset" style="width:12px;height:12px"></i>Plan set after this session</span>
      <span><i class="band-key"></i>Sessions it applied to</span>
      ${Store.LEVELS.map((L) => `<span><i class="lvl-dot lvl-${L.value}"></i>${esc(L.label)}</span>`).join('')}
    </div>`;
  }

  /** Process ratings as a colour grid: every question, every session. */
  function ratingsGrid(sum) {
    const col = (v) => (v == null ? '' : `r${v}`);
    return `<div class="rgrid" style="--cols:${sum.labels.length}">
      <div></div>${sum.labels.map((l) => `<div class="mh">${l}</div>`).join('')}<div class="mh">Avg</div>
      ${sum.perPoint.map((r) => `<div class="mt">${esc(r.point.name)}</div>${r.felt.map((v) => `<div class="rc ${col(v)}">${v ?? '–'}</div>`).join('')}<div class="rc avg">${Summary.fmt(r.avgFelt)}</div>`).join('')}
    </div>
    ${sum.perPoint.some((r) => r.felt.every((v) => v == null)) ? '<p class="small muted" style="margin:10px 0 0">– = not rated (some questions were added after these sessions).</p>' : ''}`;
  }

  /** **bold** -> <b>bold</b>, everything else escaped. */
  function richText(t) {
    return esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  }

  function insightCard(i) {
    const tag = { watch: 'Watch', note: 'Note', strength: 'Strength' }[i.type];
    return `<div class="card insight ${i.type}">
      <div class="itag">${tag}</div>
      <h3>${esc(i.title)}</h3>
      <p class="small" style="margin-top:6px">${esc(i.body)}</p>
      ${i.evidence.length ? `<div class="quotes">${i.evidence.map((e) => `<div class="quote">“${esc(e.text)}”<span>${esc(e.at)}</span></div>`).join('')}</div>` : ''}
      ${i.link ? `<div class="link-box"><div class="kicker">Could be related on track</div><p class="small" style="margin:4px 0 0">${esc(i.link.text)}</p>${i.link.evidence.map((e) => `<div class="quote">“${esc(e.text)}”<span>${esc(e.at)}</span></div>`).join('')}</div>` : ''}
    </div>`;
  }

  /** The driver across events, at the bottom of the day summary. */
  function profileHTML(pr) {
    if (!pr.count) return `<div class="card"><p class="small muted" style="margin:0">This is the first event with entries. From the next one, this section compares days and builds a picture of the driver over time.</p></div>`;
    const arrow = (d) => (d == null ? '' : d >= 0.5 ? '<span class="delta-up">▲</span>' : d <= -0.5 ? '<span class="delta-down">▼</span>' : '<span class="muted">=</span>');
    return `
      ${pr.lines.length ? `<div class="card takeaways"><ul>${pr.lines.map((t) => `<li>${richText(t)}</li>`).join('')}</ul></div>` : ''}
      ${pr.points.length ? `<div class="card">
        <div class="kicker" style="margin-bottom:8px">Process vs previous ${pr.count === 1 ? 'event' : pr.count + ' events'}</div>
        <div class="pgrid"><div></div><div class="mh">Before</div><div class="mh">Today</div><div></div>
        ${pr.points.map((r) => `<div class="mt">${esc(r.point.name)}</div><div class="rc">${Summary.fmt(r.before)}</div><div class="rc ${r.today != null ? 'r' + Math.round(r.today) : ''}">${Summary.fmt(r.today)}</div><div style="text-align:center">${arrow(r.delta)}</div>`).join('')}
        </div></div>` : ''}
      ${pr.recurring.length || pr.fresh.length || pr.resolved.length ? `<div class="card">
        ${pr.recurring.length ? `<div class="kicker">Keeps coming up</div>${pr.recurring.map((f) => `<div class="follow-row"><span>${esc(f.title)}</span><span class="small muted">${f.times} of ${f.of} events</span></div>`).join('')}` : ''}
        ${pr.fresh.length ? `<div class="kicker" style="margin-top:${pr.recurring.length ? 12 : 0}px">New today</div>${pr.fresh.map((f) => `<div class="follow-row"><span>${esc(f.title)}</span></div>`).join('')}` : ''}
        ${pr.resolved.length ? `<div class="kicker" style="margin-top:12px;color:var(--mint)">Not flagged today (was before)</div>${pr.resolved.map((f) => `<div class="follow-row"><span>${esc(f.title)}</span><span class="small muted">${f.times} earlier events</span></div>`).join('')}` : ''}
      </div>` : ''}
      ${pr.follow ? `<div class="card"><div class="row"><h3>Action steps learned</h3><span class="stat mono" style="font-size:20px">${Math.round(pr.follow.today * 100)}%</span></div><div class="small muted">vs ${Math.round(pr.follow.before * 100)}% at previous events</div></div>` : ''}`;
  }

  function SummaryView(dayId) {
    const d = Store.day(dayId);
    if (!d) return NotFound();
    const sum = Summary.build(dayId);
    const pr = Summary.profile(dayId);
    const f = Summary.fmt;
    if (!sum.sessions.length) return `<a class="back" href="#/day/${d.id}">‹ Back</a><h1>Summary</h1><div class="empty">Add sessions first.</div>`;
    const pts = Store.points({ includeInactive: true });
    const gaps = sum.sessions.map((s) => s.details?.gapP1 ?? null);
    const pos = sum.sessions.map((s) => s.details?.position ?? null);
    const tms = sum.sessions.map((s) => s.details?.gapTeammate ?? null);
    const nf = sum.nextFocus;

    const posVals = pos.filter((v) => v != null);
    const posChart = posVals.length >= 2
      ? Charts.multi({ labels: sum.labels, conditions: sum.sessions.map((s) => s.details?.conditions), series: [{ name: 'Position', values: pos, color: '#4d8dff' }], min: 1, max: Math.max(...posVals) + 1, invert: true, ticks: [...new Set([1, Math.ceil((Math.max(...posVals) + 1) / 2), Math.max(...posVals) + 1])], fmt: (v) => 'P' + v })
      : '';
    const gapVals = [...gaps, ...tms].filter((v) => v != null);
    const gapChart = gapVals.length >= 2
      ? Charts.multi({
          labels: sum.labels,
          series: [{ name: 'Gap to P1', values: gaps, color: '#4d8dff' }, ...(tms.some((v) => v != null) ? [{ name: 'Gap to teammate', values: tms, color: '#ffffff' }] : [])],
          conditions: sum.sessions.map((s) => s.details?.conditions),
          min: Math.min(0, ...gapVals),
          max: Math.max(0, ...gapVals),
          invert: true,
          ref: 0,
          refLabel: "0.00",
          ticks: [Math.min(0, ...gapVals), Math.max(0, ...gapVals)],
          fmt: (v) => (Math.abs(v) < 0.0005 ? '0' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(2)),
        })
      : '';

    const guideHTML = sum.guide.map((g, i) => {
      const s = g.s;
      const r = s.reflection, a = s.analysis, c = s.coach;
      return `<div class="card guide">
        <div class="row"><h3>${i + 1}. ${esc(Store.sessionLabel(s))}</h3>${s.time ? `<span class="small muted mono">${esc(s.time)}</span>` : ''}</div>
        ${detailChips(s.details)}
        <div class="gsec"><div class="kicker">Coming in</div>
          ${g.comingIn
            ? `<p class="small muted" style="margin:2px 0 4px">Plan from ${g.comingIn.from ? esc(Store.sessionLabel(g.comingIn.from)) : 'the last session'}:</p>
               ${g.comingIn.items.map((it) => `<div class="follow-row"><span>${esc(it.text)}</span>${levelChip(it.level)}</div>`).join('')}`
            : `<p class="small muted" style="margin:2px 0 0">${i === 0 ? 'First session of the day.' : 'No action plan was followed up.'}</p>`}
        </div>
        ${r || g.gapDelta != null ? `<div class="gsec"><div class="kicker">How it went</div>
          ${r ? `<div class="scores">${pts.filter((p) => r.ratings?.[p.id] != null).map((p) => {
            const dv = g.ratingDeltas[p.id];
            return `<span class="score">${esc(p.name)} <b>${r.ratings[p.id]}</b>${dv ? `<span class="${dv > 0 ? 'delta-up' : 'delta-down'}">${dv > 0 ? '+' : ''}${dv}</span>` : ''}</span>`;
          }).join('')}</div>` : ''}
          ${Object.keys(g.ratingDeltas).length ? `<p class="small muted" style="margin:6px 0 0">Changes vs ${esc(g.ratingsVs)}.</p>` : ''}
          ${g.gapDelta != null ? `<p class="small" style="margin:8px 0 0">Pace: <b class="${g.gapDelta <= 0 ? 'delta-up' : 'delta-down'}">${Math.abs(g.gapDelta).toFixed(2)}s ${g.gapDelta <= 0 ? 'closer to' : 'further from'}</b> P1 than ${esc(g.gapVs)}.</p>` : ''}
        </div>` : ''}
        ${r && (r.wentWell || r.notMaximised) ? `<div class="gsec"><div class="kicker">Driver felt</div>${qa('Did well', r.wentWell, true)}${qa("Didn't maximise", r.notMaximised, true)}</div>` : ''}
        ${a && (a.wentWell || a.improve) ? `<div class="gsec"><div class="kicker">Driver analysis</div>${qa('Did well', a.wentWell, true)}${qa('To improve', a.improve, true)}</div>` : ''}
        ${c ? `<div class="gsec coach"><div class="kicker">Coach</div>${qa('Did well', c.wentWell, true)}${qa('Did poorly', c.didPoorly, true)}${qa('Setup changes', c.setup, true)}${(c.feedback || []).some(Boolean) ? `<div class="qa"><div class="q">Feedback</div><ol class="workon small">${c.feedback.filter(Boolean).map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>` : ''}</div>` : ''}
        ${(a?.actions || []).some(Boolean) ? `<div class="gsec"><div class="kicker">Going out</div><ol class="workon small" style="font-weight:700">${a.actions.filter(Boolean).map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>` : ''}
        <a class="small" href="#/session/${s.id}">Open session ›</a>
      </div>`;
    }).join('');

    return {
      html: `
        <a class="back" href="#/day/${d.id}">‹ ${dayTitle(d)}</a>
        <div class="kicker">End of day · ${d.dayType === 'race' ? 'Race day' : 'Test day'}</div>
        <h1>${esc(Store.dayTitle(d))}</h1>
        <div class="muted">${dayMeta(d)}</div>

        <h2>The day</h2>
        <div class="card prose"><p>${esc(sum.paragraph)}</p></div>
        ${sum.runRows.length ? `<div class="card runtable">
          <div class="kicker" style="margin-bottom:8px">Run plan</div>
          <table>
            <thead><tr><th>Session</th><th>Tyres</th><th>Setup</th></tr></thead>
            <tbody>${sum.runRows.map((r) => `<tr>
              <td><b>${esc(r.label)}</b>${r.conditions && r.conditions !== 'Dry' ? `<span class="cond-tag ${r.conditions.toLowerCase()}">${esc(r.conditions)}</span>` : ''}</td>
              <td>${esc(r.tyres || '–')}</td>
              <td class="${r.setup ? '' : 'muted'}">${esc(r.setup || 'No change')}</td>
            </tr>`).join('')}</tbody>
          </table>
        </div>` : ''}
        ${d.coachSummary?.text ? `<h2>The coach's verdict</h2><div class="card coach"><p style="margin:0;white-space:pre-wrap">${esc(d.coachSummary.text)}</p></div>` : Store.solo() ? '' : `<h2>The coach's verdict</h2><a class="btn ghost" href="#/day/${d.id}/coach">+ Add the coach's day summary</a>`}

        ${sum.takeaways.positives.length || sum.takeaways.learning.length ? `
        <h2>Positives</h2>
        <div class="card takeaways pos">${sum.takeaways.positives.length ? `<ul>${sum.takeaways.positives.map((t) => `<li>${richText(t)}</li>`).join('')}</ul>` : '<p class="small muted" style="margin:0">Nothing stood out yet. Add more ratings and coach notes.</p>'}</div>
        <h2>Learning opportunities</h2>
        <div class="card takeaways neg">${sum.takeaways.learning.length ? `<ul>${sum.takeaways.learning.map((t) => `<li>${richText(t)}</li>`).join('')}</ul>` : '<p class="small muted" style="margin:0">Nothing stood out yet.</p>'}</div>` : ''}

        ${sum.perPoint.length ? `<h2>Process ratings</h2><div class="card">${ratingsGrid(sum)}</div>` : ''}

        ${sum.planSteps.length ? `<h2>What they worked on</h2><div class="card">${followMatrix(sum)}</div>` : ''}

        ${gapChart || posChart ? `<h2>Lap time and position</h2>
          ${gapChart ? `<div class="card"><div class="kicker" style="margin-bottom:6px">Gap (seconds) · above 0.00 = faster</div>${gapChart}</div>` : ''}
          ${posChart ? `<div class="card"><div class="kicker" style="margin-bottom:6px">Position</div>${posChart}</div>` : ''}` : ''}

        ${sum.insights.length ? `<h2>Mental performance</h2>
          <p class="small muted" style="margin-top:-4px">Read from the driver's own words, ratings and follow-through.</p>
          ${sum.insights.map(insightCard).join('')}` : ''}

        ${nf.technical || nf.mental ? `<h2>Next time out</h2>
          ${nf.technical ? `<div class="card focus tech"><div class="kicker">Technical focus</div><h3>${esc(nf.technical.title)}</h3><p class="small" style="margin-top:6px">${esc(nf.technical.body)}</p>${nf.technical.anchor ? `<div class="quote">“${esc(nf.technical.anchor)}”</div>` : ''}</div>` : ''}
          ${nf.management ? `<div class="card focus mgmt"><div class="kicker">Session management</div><h3>${esc(nf.management.title)}</h3><p class="small muted" style="margin-top:6px">${esc(nf.management.body)}</p></div>` : ''}
          ${nf.mental ? `<div class="card focus mind"><div class="kicker">Mental focus</div><h3>${esc(nf.mental.body)}</h3><p class="small muted" style="margin-top:6px">Because: ${esc(nf.mental.title.toLowerCase())}.</p></div>` : ''}` : ''}

        ${(() => { const tm = sum.trackMemory; if (!tm) return ''; const cap = (k) => k.charAt(0).toUpperCase() + k.slice(1);
          return `<h2>Last time at ${esc(tm.track)}</h2>
          <div class="card">
            <p class="small muted" style="margin:0 0 10px">Compared by corner number with ${esc(tm.name || 'the last visit')} (${shortDate(tm.when)}).</p>
            ${tm.repeated.length ? `<div class="kicker" style="color:#ff8a3d">Came up again</div>${tm.repeated.map((r) => `<div class="unit-row"><span>${esc(cap(r.key))}</span><span class="small muted">${r.before} → ${r.now} session${r.now === 1 ? '' : 's'}</span></div>`).join('')}
              <p class="small" style="margin:8px 0 12px">The same corner, the same issue, a different visit. That's a driving habit, not a track problem.</p>` : ''}
            ${tm.cleared.length ? `<div class="kicker">Not an issue this time</div>${tm.cleared.slice(0, 4).map((r) => `<div class="unit-row"><span>${esc(cap(r.key))}</span><span class="small muted">${r.n} session${r.n === 1 ? '' : 's'} last time</span></div>`).join('')}` : ''}
          </div>`; })()}

        <h2>Across events</h2>
        <p class="small muted" style="margin-top:-4px">How today compares with ${pr.count ? `the last ${pr.count === 1 ? 'event' : pr.count + ' events'}` : 'earlier events'}. The driver's patterns over time.</p>
        ${profileHTML(pr)}

        ${commonTrendsHTML(d.date)}

        <h2>Session by session</h2>
        <p class="small muted" style="margin-top:-4px">The detail behind everything above, session by session.</p>
        <div class="small muted" style="margin:-4px 0 10px">${sum.labels.map((l, i) => `${l} = ${esc(Store.sessionLabel(sum.sessions[i]))}`).join(' · ')}</div>
        ${guideHTML}
        <div class="sticky-cta"><button class="btn primary" id="copy">${sendLabel('summary')}</button></div>
      `,
      bind(root) {
        root.querySelector('#copy').addEventListener('click', () => shareText(Summary.toText(sum), 'Day summary'));
      },
    };
  }

  /** What keeps coming up in the most recent sessions. */
  function commonTrendsHTML(uptoDate) {
    const ct = Summary.commonTrends(uptoDate);
    if (!ct.items.length) return '';
    return `<h2>Common trends</h2>
      <p class="small muted" style="margin-top:-4px">What keeps coming up in the last ${ct.days === 1 ? 'day' : ct.days + ' days'} (${ct.sessions} sessions). Weak = rated 1 or 2, strong = 4 or 5.</p>
      ${ct.items.map((t) => `<div class="card trend ${t.kind === 'strength' ? 'is-strength' : ''}">
        <div class="row" style="align-items:flex-start"><h3>${esc(t.title)}</h3><span class="datechip">${t.kind === 'strength' ? `${t.strong} of ${t.of}` : t.kind === 'stuck' ? `${t.of} of ${t.of}` : t.weak != null ? `${t.weak} of ${t.of} sessions` : `${t.dayCount} of ${ct.days} days`}</span></div>
        <div class="small muted" style="margin-top:4px">${t.kind === 'strength' ? `${esc(t.point)} rated 4 or 5 in ${t.strong} of the last ${t.of} sessions` : t.kind === 'stuck' ? `${esc(t.point)}: rated exactly 3 in all ${t.of} sessions of the last day. Not a problem, but not moving` : t.weak != null ? `${esc(t.point)} was weak in ${t.weak} of the last ${t.of} sessions` : `Came up on ${t.dayCount} of the last ${ct.days} days`}</div>
        <div class="trend-bar"><span style="width:${Math.round(t.share * 100)}%"></span></div>
        ${t.cue ? `<p class="small" style="margin:8px 0 0"><span class="kicker" style="color:var(--sec-trend)">Cue</span> ${esc(t.cue)}</p>` : ''}
      </div>`).join('')}`;
  }

  /** Event summary: the big picture across the event's days. */
  function EventSummaryView(id) {
    const e = Store.event(id);
    if (!e) return NotFound();
    const es = Summary.eventBuild(id);
    const r = Store.eventDates(id);
    const f = Summary.fmt;
    const res = es.results;
    const gapVals = [...res.gaps, ...res.mates].filter((v) => v != null);
    const gapChart = gapVals.length >= 2
      ? Charts.multi({
          labels: res.labels,
          conditions: res.conds,
          groups: res.groups,
          series: [{ name: 'Gap to P1', values: res.gaps, color: '#4d8dff' }, ...(res.mates.some((v) => v != null) ? [{ name: 'Gap to teammate', values: res.mates, color: '#ffffff' }] : [])],
          min: Math.min(0, ...gapVals), max: Math.max(0, ...gapVals), invert: true, ref: 0, refLabel: '0.00',
          ticks: [Math.min(0, ...gapVals), Math.max(0, ...gapVals)],
          fmt: (v) => (Math.abs(v) < 0.005 ? '0' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(2)),
        })
      : '';
    const posVals = res.pos.filter((v) => v != null);
    const posChart = posVals.length >= 2
      ? Charts.multi({ labels: res.labels, groups: res.groups, conditions: res.conds, series: [{ name: 'Position', values: res.pos, color: '#4d8dff' }], min: 1, max: Math.max(...posVals) + 1, invert: true, ticks: [...new Set([1, Math.ceil((Math.max(...posVals) + 1) / 2), Math.max(...posVals) + 1])], fmt: (v) => 'P' + v })
      : '';
    const nf = es.nextFocus;
    const cols = es.days.length;
    return {
      html: `
        <a class="back" href="#/event/${e.id}">‹ ${esc(e.name || 'Event')}</a>
        <div class="kicker">Event summary${r ? ' · ' + dateRange(r.start, r.end) : ''}</div>
        <h1>${esc(e.name || 'Untitled event')}</h1>
        <div class="muted">${eventMeta(e)}</div>

        <h2>The event</h2>
        <div class="card prose"><p>${esc(es.paragraph)}</p></div>

        ${es.takeaways.positives.length ? `<h2>Positives</h2><div class="card takeaways pos"><ul>${es.takeaways.positives.map((t) => `<li>${richText(t)}</li>`).join('')}</ul></div>` : ''}
        ${es.takeaways.learning.length ? `<h2>Learning opportunities</h2><div class="card takeaways neg"><ul>${es.takeaways.learning.map((t) => `<li>${richText(t)}</li>`).join('')}</ul></div>` : ''}

        ${es.grid.length ? `<h2>Process by day</h2><div class="card">
          <div class="rgrid" style="--cols:${cols}">
            <div></div>${es.dayLabels.map((l) => `<div class="mh">${l}</div>`).join('')}<div class="mh">Avg</div>
            ${es.grid.map((g) => `<div class="mt">${esc(g.point.name)}</div>${g.vals.map((v) => `<div class="rc ${v == null ? '' : 'r' + Math.round(v)}">${v == null ? '–' : f(v)}</div>`).join('')}<div class="rc avg">${f(g.avg)}</div>`).join('')}
          </div>
          <p class="small muted" style="margin:10px 0 0">Each cell is that day's average.</p>
        </div>` : ''}

        ${eventWorkHTML(es)}

        ${es.flags.some((f) => f.days.length >= 2) || es.flags.length >= 3 ? `<h2>Mental patterns</h2><div class="card">
          <div class="matrix" style="--cols:${cols}">
            <div></div>${es.dayLabels.map((l) => `<div class="mh">${l}</div>`).join('')}
            ${es.flags.map((fl) => `<div class="mt">${esc(fl.title)}</div>${es.days.map((d, i) => `<div class="mc">${fl.days.includes(i) ? `<span class="mdot ${fl.type === 'watch' ? 'watch' : 'note'}"></span>` : '<span class="mdot none"></span>'}</div>`).join('')}`).join('')}
          </div>
          <div class="legend" style="flex-wrap:wrap;gap:6px 14px;margin-top:10px"><span><i class="lvl-dot watch"></i>Watch: a clear issue that day</span><span><i class="lvl-dot note"></i>Note: worth keeping an eye on</span><span><i class="lvl-dot none-dot"></i>Not flagged</span></div>
          <p class="small muted" style="margin:8px 0 0">Something flagged on more than one day is a pattern to work on, not a one-off.</p>
        </div>` : ''}

        ${gapChart || posChart ? `<h2>Lap time and position</h2>
          ${gapChart ? `<div class="card"><div class="kicker" style="margin-bottom:6px">Gap (seconds) · above 0.00 = faster</div>${gapChart}</div>` : ''}
          ${posChart ? `<div class="card"><div class="kicker" style="margin-bottom:6px">Position</div>${posChart}</div>` : ''}` : ''}

        ${es.verdicts.length ? `<h2>The coach's verdicts</h2>${es.verdicts.map((v) => `<div class="card coach"><div class="kicker">Day ${v.i + 1} · ${dayTitle(es.days[v.i])}</div><p style="margin:6px 0 0;white-space:pre-wrap">${esc(v.t)}</p></div>`).join('')}` : ''}

        ${nf.technical || nf.mental ? `<h2>Next event</h2>
          ${nf.technical ? `<div class="card focus tech"><div class="kicker">Technical focus</div><h3>${esc(nf.technical.title)}</h3><p class="small" style="margin-top:6px">${esc(nf.technical.body)}</p></div>` : ''}
          ${nf.mental ? `<div class="card focus mind"><div class="kicker">Mental focus</div><h3>${esc(nf.mental.body)}</h3><p class="small muted" style="margin-top:6px">Because: ${esc(nf.mental.title.toLowerCase())}${nf.mental.days ? ` (${nf.mental.days} of ${cols} days)` : ''}.</p></div>` : ''}` : ''}

        ${commonTrendsHTML(r ? r.end : null)}

        <h2>Day by day</h2>
        ${es.days.map((d, i) => `<a class="card card-link" href="#/day/${d.id}/summary">
          <div class="row" style="align-items:flex-start"><h3>${dayTitle(d)}</h3><span class="datechip">${shortDate(d.date)}</span></div>
          <p class="small muted" style="margin:6px 0 0">${esc(d.coachSummary?.text ? `Coach: “${d.coachSummary.text.split(/(?<=[.!?])\s/)[0]}”` : es.builds[i].paragraph.split(/(?<=\.)\s/).slice(1, 2).join(' ') || es.builds[i].paragraph.split(/(?<=\.)\s/)[0])}</p>
          <div class="small" style="margin-top:6px">Day summary ›</div>
        </a>`).join('')}

        <div class="sticky-cta"><button class="btn primary" id="copy">${sendLabel('event summary')}</button></div>
      `,
      bind(root) {
        root.querySelector('#copy').addEventListener('click', () => shareText(Summary.eventToText(es), 'Event summary'));
      },
    };
  }

  function copyText(text) {
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); toast('Copied'); } catch (e) { toast('Copy failed'); }
      ta.remove();
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => toast('Copied'), fallback);
    else fallback();
  }

  /* ---------- History & trends ---------- */

  /* Short names for the radar's axes */
  const SHORT_NAME = { clarity: 'Clarity', fitness: 'Fitness', body: 'Body', commitment: 'Commitment', approach: 'Approach', present: 'Present', self: 'Self', acceptance: 'Acceptance' };
  const shortName = (p) => SHORT_NAME[p.key] || p.name.split(' ')[0];

  function Trends() {
    const interval = Trends.interval || 'e3';
    const T = Summary.trends(interval);
    const f = Summary.fmt;
    if (!Summary.outings().length) return `<h1>Trends</h1><div class="empty">Trends appear once you've reflected on a few sessions.</div>`;

    const rangeText = (u) => (u.start === u.end ? shortDate(u.start) : dateRange(u.start, u.end));
    const unitName = (u) => esc(u.name || (u.days.length === 1 ? (u.days[0].dayType === 'race' ? 'Race day' : 'Test day') : 'Event'));
    const cur = T.cur, prev = T.prev;
    const what = interval === 'day' ? 'day' : interval === 'all' ? 'everything so far' : cur.length === 1 ? 'event' : `${cur.length} events`;
    const scope = !cur.length
      ? 'No reflections in this window.'
      : cur.length === 1
        ? `<b>${unitName(cur[0])}</b> · ${rangeText(cur[0])} · ${T.sessions.length} sessions`
        : `${cur.length} ${interval === 'day' ? 'days' : 'events'} · ${rangeText({ start: cur[0].start, end: cur[cur.length - 1].end })} · ${T.sessions.length} sessions`;

    // Deep dive on one process point
    const weakest = [...T.deep].filter((d) => d.avg != null).sort((a, b) => a.avg - b.avg)[0];
    const sel = T.deep.find((d) => d.point.id === Trends.point) || weakest || T.deep[0];
    const pu = sel?.perUnit || [];
    const move = pu.length >= 2 ? pu[pu.length - 1].avg - pu[0].avg : null;
    // Big windows: one point per event. Small ones: every session, with event markers.
    const perEvent = T.sessions.length > 16;
    const deepChart = sel && sel.values.some((v) => v != null)
      ? perEvent
        ? Charts.multi({ labels: pu.map((u) => shortDate(u.date)), series: [{ name: sel.point.name, values: pu.map((u) => Math.round(u.avg * 10) / 10), color: '#22ff5e' }], min: 1, max: 5, ticks: [1, 3, 5], fmt: (v) => String(v) }) + '<p class="small muted" style="margin:4px 0 0">One point per event (its average). Pick a shorter window to see every session.</p>'
        : Charts.multi({ labels: T.labels, groups: T.groups, conditions: T.conditions, condNote: 'Hatched sessions were mixed or wet.', series: [{ name: sel.point.name, values: sel.values, color: '#22ff5e' }], min: 1, max: 5, ticks: [1, 3, 5], fmt: (v) => String(v) })
      : '<p class="small muted">No ratings for this process point in this window.</p>';

    const links = Summary.paceLinks();
    const pres = Summary.pressure(T.sessions);
    const totalRated = T.counts.reduce((x, y) => x + y, 0);

    return {
      html: `
        <h1>Trends</h1>
        <div class="interval-seg" style="margin:14px 0 6px">${segmented('interval', Summary.INTERVALS, interval)}</div>
        <p class="small muted" style="margin:0 0 4px">${scope}${prev.length ? ` · compared with the ${prev.length === 1 ? (interval === 'day' ? 'day' : 'event') : prev.length + ' ' + (interval === 'day' ? 'days' : 'events')} before` : ''}</p>

        <h2>Process points</h2>
        <div class="card">
          ${Charts.radar(T.radar.map((r) => ({ label: esc(shortName(r.point)), cur: r.cur, prev: r.prev })))}
          <div class="legend" style="flex-wrap:wrap;gap:6px 14px;justify-content:center"><span><i style="background:var(--mint)"></i>${interval === 'all' ? 'Everything so far' : cur.length > 1 ? 'These ' + what : 'This ' + what}</span>${T.radar.some((r) => r.cur == null) ? '<span class="muted">– = not rated</span>' : ''}${prev.length ? '<span><i class="dash-key"></i>The one before</span>' : ''}</div>
        </div>

        <h2>Deep dive</h2>
        <div class="chips-wrap" id="pick">${T.deep.map((d) => `<button type="button" class="pchip ${d === sel ? 'on' : ''}" data-p="${d.point.id}">${esc(d.point.name)}</button>`).join('')}</div>
        ${sel ? `<div class="card">
          <div class="row"><h3>${esc(sel.point.name)}</h3><span class="stat mono" style="font-size:22px">${f(sel.avg)}</span></div>
          <div class="small muted" style="margin-bottom:8px">${sel.point.desc5 ? `5 = ${esc(sel.point.desc5)}` : ''}</div>
          ${deepChart}
          ${pu.length >= 2 ? `<div class="unit-list">${pu.map((u) => `<div class="unit-row"><span>${esc(u.name || shortDate(u.date))}</span><b class="mono">${f(u.avg)}</b></div>`).join('')}</div>
            <p class="small" style="margin:8px 0 0">${Math.abs(move) < 0.3 ? `Steady across these ${interval === 'day' ? 'days' : 'events'}.` : move > 0 ? `<span class="delta-up">Up ${f(move)}</span> from the first to the latest.` : `<span class="delta-down">Down ${f(-move)}</span> from the first to the latest.`}</p>` : ''}
        </div>` : ''}

        <h2>Process points and pace</h2>
        ${links.rows.length ? `<div class="card">
          <p class="small" style="margin:0 0 10px">How much quicker the driver was (gap to P1) when a process point was rated <b>4–5</b> instead of <b>1–3</b>. Compared within the same day, so tracks and conditions don't skew it.</p>
          ${(() => { const mx = Math.max(...links.rows.map((r) => Math.abs(r.diff)), 0.05); return links.rows.slice(0, 6).map((r) => `<div class="link-row">
            <div class="lr-name">${esc(r.point.name)}</div>
            <div class="lr-bar"><span class="${r.diff >= 0 ? 'good' : 'bad'}" style="width:${Math.round((Math.abs(r.diff) / mx) * 100)}%"></span></div>
            <div class="lr-val mono ${r.diff >= 0 ? 'delta-up' : 'delta-down'}">${r.diff >= 0 ? '−' : '+'}${Math.abs(r.diff).toFixed(2)}s</div>
          </div>`).join(''); })()}
          <p class="small muted" style="margin:10px 0 0">${links.rows[0].diff > 0.03 ? `Biggest link: <b>${esc(links.rows[0].point.name)}</b>. At 4–5 the gap was ${links.rows[0].diff.toFixed(2)}s smaller (${links.rows[0].hi} vs ${links.rows[0].lo} sessions). ` : ''}A link in the data, not proof: it gets more reliable with every session logged.</p>
        </div>` : `<div class="card"><p class="small muted" style="margin:0">Needs gaps to P1 on at least 3 sessions rated 4–5 and 3 rated 1–3 for a process point. Keep logging Details.</p></div>`}

        <h2>Under pressure</h2>
        ${pres ? `<div class="card">
          <p class="small" style="margin:0 0 10px">Process points in <b>practice and testing</b> vs <b>counted sessions</b> (qualifying and races), across the ${pres.practice + pres.counted} sessions in this window.</p>
          ${pres.rows.map((r) => `<div class="press-row">
            <div class="lr-name">${esc(r.point.name)}</div>
            <div class="press-bars"><span class="pr-p" style="width:${(r.practice / 5) * 100}%"></span><span class="pr-c" style="width:${(r.counted / 5) * 100}%"></span></div>
            <div class="lr-val mono ${r.delta <= -0.3 ? 'delta-down' : r.delta >= 0.3 ? 'delta-up' : 'muted'}">${r.delta >= 0 ? '+' : '−'}${f(Math.abs(r.delta))}</div>
          </div>`).join('')}
          <div class="legend" style="gap:6px 14px;margin-top:8px"><span><i style="background:#6f7774"></i>Practice / testing</span><span><i style="background:var(--sec-mental)"></i>Qualifying / races</span></div>
          ${pres.worst && pres.worst.delta <= -0.3 ? `<p class="small" style="margin:10px 0 0"><b>${esc(pres.worst.point.name)}</b> drops most when it counts (${f(pres.worst.practice)} → ${f(pres.worst.counted)}).${pres.gapDelta != null ? (Math.abs(pres.gapDelta) < 0.05 ? ' The gap to P1 stayed about the same in counted sessions.' : ` On days with both, the gap to P1 was ${Math.abs(pres.gapDelta).toFixed(2)}s ${pres.gapDelta > 0 ? 'bigger' : 'smaller'} in counted sessions${pres.gapDelta > 0 ? ', so the drop shows on the timing screen too' : ''}.`) : ''}</p>` : `<p class="small muted" style="margin:10px 0 0">No process point drops much when it counts. The driver holds their process under pressure.</p>`}
        </div>` : `<div class="card"><p class="small muted" style="margin:0">Needs at least 2 practice and 2 qualifying or race sessions in this window. Try a longer window.</p></div>`}

        ${totalRated ? `<h2>Action plan follow-through</h2>
          <div class="card">
            <div class="row"><h3>Learned</h3><span class="stat mono" style="font-size:22px">${Math.round((T.counts[3] / totalRated) * 100)}%</span></div>
            <div class="small muted" style="margin-bottom:10px">${totalRated} action step${totalRated === 1 ? '' : 's'} rated in this window</div>
            ${levelBar(T.counts)}
          </div>` : ''}
      `,
      bind(root) {
        bindSegmented(root, 'interval', (v) => { Trends.interval = v; render(); });
        root.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => { Trends.point = b.dataset.p; render(); }));
      },
    };
  }

  /* ---------- Settings ---------- */

  function Settings() {
    const pts = Store.points({ includeInactive: true });
    return {
      html: `
        <h1>Settings</h1>
        <h2>How you use it</h2>
        ${segmented('mode', [{ value: 'coach', label: 'With a coach' }, { value: 'solo', label: 'On my own' }], Store.solo() ? 'solo' : 'coach')}
        <p class="small muted" style="margin-top:8px">${Store.solo() ? 'Journaling on your own: no coach entries. The summaries compare how it felt (Reflection) with what you found (Analysis).' : 'With a coach: each session also has a Coach entry, and the summaries compare your view with theirs.'} Nothing is deleted when you switch.</p>
        <h2>Process points</h2>
        <p class="small muted">What you rate in each Reflection. Each needs a clear 1, 3 and 5.</p>
        ${pts.map((p, i) => `
          <div class="card" style="${p.active ? '' : 'opacity:.5'}">
            <div class="row">
              <div><h3>${esc(p.name)}</h3>${p.active ? '' : '<span class="small muted">Hidden</span>'}</div>
              <div class="btn-row" style="flex:none">
                <button class="btn small ghost" data-move="${p.id}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
                <button class="btn small ghost" data-move="${p.id}" data-dir="1" ${i === pts.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
                <a class="btn small" href="#/settings/point/${p.id}">Edit</a>
              </div>
            </div>
          </div>`).join('')}
        <a class="btn ghost" href="#/settings/point/new">+ Add your own question</a>

        <h2>Backup</h2>
        <p class="small muted">Your data is saved on this device only. Back up once a week: on a phone, choose "Save to Files" (or send it to yourself). Last backup: <b>${Store.lastBackup() ? shortDate(Store.lastBackup().slice(0, 10)) : 'never'}</b>.</p>
        <div class="btn-row">
          <button class="btn" id="export">Back up now</button>
          <button class="btn ghost" id="import">Restore</button>
        </div>
        <input type="file" id="file" accept="application/json,.json" hidden>

        <h2>Your usage</h2>
        <p class="small muted">How the app is being used, from your own entries (sample events left out). ${Store.solo() ? '' : "Send it to your coach so they can see what's working."}</p>
        <div class="card"><table class="grid stats">${pilotStats().rows.map(([k, v]) => `<tr><td>${k}</td><td class="mono">${v}</td></tr>`).join('')}</table>
          ${pilotStats().sections.length ? `<div class="small muted" style="margin-top:10px">Most-opened summary sections: ${esc(pilotStats().sections.join(', '))}</div>` : ''}</div>
        <button class="btn ghost" id="stats">${sendLabel('usage')}</button>

        <h2>Help</h2>
        <a class="btn ghost" href="#/guide">How The Process works</a>

        <h2>Sample events</h2>
        <p class="small muted">${Samples.loaded()
          ? 'Four example events are loaded: a kart test and race weekend, and an F4 test and race weekend. Removing them leaves your own days untouched.'
          : 'Load four fully filled-in examples (a kart test and race weekend, an F4 test and race weekend) to see how everything looks with real information. You can remove them any time.'}</p>
        <button class="btn ${Samples.loaded() ? 'ghost' : ''}" id="samples">${Samples.loaded() ? 'Remove sample events' : 'Load sample events'}</button>

        <div class="divider"></div>
        <button class="btn danger" id="reset">Erase all data</button>
      `,
      bind(root) {
        bindSegmented(root, 'mode', (v) => { Store.saveProfile({ mode: v }); toast(v === 'solo' ? 'On your own' : 'With a coach'); render(); });
        root.querySelectorAll('[data-move]').forEach((b) =>
          b.addEventListener('click', () => {
            Store.movePoint(b.dataset.move, Number(b.dataset.dir));
            render();
          })
        );
        root.querySelector('#samples').addEventListener('click', () => {
          if (Samples.loaded()) {
            Samples.remove();
            toast('Sample events removed');
            render();
          } else {
            Samples.load();
            toast('Sample events loaded');
            go('#/');
          }
        });
        root.querySelector('#export').addEventListener('click', () => downloadBackup().then(render));
        root.querySelector('#stats').addEventListener('click', () => shareText(pilotStatsText(), 'The Process usage'));
        const file = root.querySelector('#file');
        root.querySelector('#import').addEventListener('click', () => file.click());
        file.addEventListener('change', async () => {
          const f = file.files[0];
          if (!f) return;
          if (!confirm('Restoring replaces everything currently in the app with the backup. Continue?')) return;
          try {
            Store.importJSON(await f.text());
            toast('Backup restored');
            render();
          } catch (e) {
            alert(e.message);
          }
        });
        root.querySelector('#reset').addEventListener('click', () => {
          if (confirm("Erase ALL days, sessions, your profile and custom questions? This can't be undone.") && confirm('Really erase everything?')) {
            Store.resetAll();
            toast('All data erased');
            go('#/');
          }
        });
      },
    };
  }

  function PointEdit(id) {
    const isNew = id === 'new';
    const p = isNew ? { name: '', desc1: '', desc3: '', desc5: '', active: true } : Store.point(id);
    if (!p) return NotFound();
    return {
      html: `
        <a class="back" href="#/settings">‹ Settings</a>
        <h1>${isNew ? 'New question' : 'Edit point'}</h1>
        <div style="margin-top:16px">
          ${field('Name', 'name', p.name, 'e.g. Vision')}
          <label class="field"><span>What a 1 looks like</span><textarea id="d1">${esc(p.desc1)}</textarea></label>
          <label class="field"><span>What a 3 looks like</span><textarea id="d3">${esc(p.desc3)}</textarea></label>
          <label class="field"><span>What a 5 looks like</span><textarea id="d5">${esc(p.desc5)}</textarea></label>
        </div>
        ${isNew ? '' : `<button class="btn ghost" id="toggle" style="margin-bottom:10px">${p.active ? 'Hide from reflections' : 'Show in reflections'}</button>
          <p class="small muted">Hiding keeps past ratings in your history and trends.</p>`}
        <div class="sticky-cta"><button class="btn primary" id="save">Save</button></div>
      `,
      bind(root) {
        const toggle = root.querySelector('#toggle');
        if (toggle)
          toggle.addEventListener('click', () => {
            Store.savePoint({ id: p.id, active: !p.active });
            toast(p.active ? 'Hidden' : 'Shown');
            go('#/settings');
          });
        root.querySelector('#save').addEventListener('click', () => {
          const name = val(root, 'name');
          if (!name) return alert('Give it a name.');
          Store.savePoint({ ...(isNew ? {} : { id: p.id }), name, desc1: val(root, 'd1'), desc3: val(root, 'd3'), desc5: val(root, 'd5') });
          toast('Saved');
          go('#/settings');
        });
      },
    };
  }

  function NotFound() {
    return `<h1>Not found</h1><p class="muted">That page doesn't exist.</p><a class="btn" href="#/">Home</a>`;
  }

  /* ---------- Router ---------- */

  const routes = [
    [/^#?\/?$/, () => Home(), 'home'],
    [/^#\/profile$/, () => ProfileForm(false), 'home'],
    [/^#\/guide$/, () => Guide(), 'settings'],
    [/^#\/day\/new$/, () => DayForm(), 'home'],
    [/^#\/event\/([^/]+)\/day\/new$/, (m) => DayForm(null, m[1]), 'home'],
    [/^#\/event\/([^/]+)\/summary$/, (m) => EventSummaryView(m[1]), 'home'],
    [/^#\/event\/([^/]+)\/edit$/, (m) => EventForm(m[1]), 'home'],
    [/^#\/event\/([^/]+)$/, (m) => EventView(m[1]), 'home'],
    [/^#\/day\/([^/]+)\/edit$/, (m) => DayForm(m[1]), 'home'],
    [/^#\/day\/([^/]+)\/summary$/, (m) => SummaryView(m[1]), 'home'],
    [/^#\/day\/([^/]+)\/coach$/, (m) => DayCoachForm(m[1]), 'home'],
    [/^#\/day\/([^/]+)$/, (m) => DayView(m[1]), 'home'],
    [/^#\/day\/([^/]+)\/schedule$/, (m) => SchedulePage(m[1]), 'home'],
    [/^#\/reflect\/([^/]+)\/([^/]+)$/, (m) => ReflectionForm({ dayId: m[1], type: decodeURIComponent(m[2]) }), 'home'],
    [/^#\/session\/([^/]+)\/reflection$/, (m) => ReflectionForm({ sessionId: m[1] }), 'home'],
    [/^#\/session\/([^/]+)\/analysis$/, (m) => AnalysisForm(m[1]), 'home'],
    [/^#\/session\/([^/]+)\/details$/, (m) => DetailsForm(m[1]), 'home'],
    [/^#\/session\/([^/]+)\/coach$/, (m) => CoachForm(m[1]), 'home'],
    [/^#\/session\/([^/]+)$/, (m) => SessionView(m[1]), 'home'],
    [/^#\/history$/, () => Home(), 'home'],
    [/^#\/trends$/, () => Trends(), 'trends'],
    [/^#\/settings$/, () => Settings(), 'settings'],
    [/^#\/settings\/point\/([^/]+)$/, (m) => PointEdit(m[1]), 'settings'],
  ];

  /* Section colours: the marker next to each summary heading matches its content. */
  const SECTIONS = [
    [/^(the day|the event)$/i, 'day'], [/^positives$/i, 'pos'], [/^learning/i, 'learn'],
    [/^process (ratings|by day)/i, 'ratings'], [/^what they worked on/i, 'work'], [/^lap time/i, 'pace'],
    [/^mental/i, 'mental'], [/^the coach/i, 'coach'], [/^(session by session|day by day)/i, 'sessions'],
    [/^next/i, 'next'], [/^last time at/i, 'track'], [/^across events/i, 'across'], [/^common trends/i, 'trend'],
    [/^process points$/i, 'ratings'], [/^deep dive/i, 'work'], [/^process points and pace/i, 'pace'], [/^under pressure/i, 'mental'], [/^action plan follow/i, 'coach'],
  ];
  function tagSections(root) {
    root.querySelectorAll('h2').forEach((h) => {
      const hit = SECTIONS.find(([re]) => re.test(h.textContent.trim()));
      if (!hit) return;
      h.dataset.sec = hit[1];
      h.style.setProperty('--c', `var(--sec-${hit[1]})`);
      // Everything up to the next heading belongs to this section and takes its colour
      for (let el = h.nextElementSibling; el && el.tagName !== 'H2'; el = el.nextElementSibling) {
        el.classList.add('in-sec');
        el.style.setProperty('--c', `var(--sec-${hit[1]})`);
      }
    });
  }

  /*
   * Summaries: a sticky row of coloured chips to jump between sections, and sections that fold.
   * Detail sections start folded; whatever the user opens or closes is remembered.
   */
  const CHIP = { day: 'Overview', coach: 'Coach', pos: 'Positives', learn: 'Learning', ratings: 'Ratings', work: 'Worked on', pace: 'Pace', mental: 'Mental', next: 'Next', track: 'Last time', across: 'Across events', trend: 'Trends', sessions: 'Sessions' };
  const FOLDED_BY_DEFAULT = ['ratings', 'across', 'sessions'];
  const foldState = JSON.parse(localStorage.getItem('theprocess.folds') || '{}');
  // 'What they worked on' used to start folded and looked missing: open it once for everyone
  if (!localStorage.getItem('theprocess.folds.work-open')) {
    delete foldState.work;
    localStorage.setItem('theprocess.folds', JSON.stringify(foldState));
    localStorage.setItem('theprocess.folds.work-open', '1');
  }

  function buildJumpBar(root) {
    const heads = [...root.querySelectorAll('h2[data-sec]')];
    if (heads.length < 6) return;
    const isFolded = (sec) => (sec in foldState ? foldState[sec] : FOLDED_BY_DEFAULT.includes(sec));

    // Wrap each section's content so it can fold
    heads.forEach((h) => {
      const body = document.createElement('div');
      body.className = 'sec-body';
      let el = h.nextElementSibling;
      while (el && el.tagName !== 'H2' && !el.classList.contains('sticky-cta')) {
        const next = el.nextElementSibling;
        body.appendChild(el);
        el = next;
      }
      h.after(body);
      h.classList.add('fold-head');
      h.setAttribute('role', 'button');
      h.tabIndex = 0;
      const set = (folded) => {
        body.hidden = folded;
        h.classList.toggle('folded', folded);
        h.setAttribute('aria-expanded', String(!folded));
      };
      set(isFolded(h.dataset.sec));
      h._set = set;
      h.addEventListener('click', () => {
        const folded = !body.hidden;
        set(folded);
        foldState[h.dataset.sec] = folded;
        localStorage.setItem('theprocess.folds', JSON.stringify(foldState));
        if (!folded) Store.track('sections', h.dataset.sec);
      });
    });

    // The chip row
    const bar = document.createElement('nav');
    bar.className = 'jumpbar';
    bar.innerHTML = heads
      .map((h) => {
        const label = h.dataset.sec === 'sessions' && /^day by day/i.test(h.textContent.trim()) ? 'Days' : h.dataset.sec === 'day' && /event/i.test(h.textContent) ? 'Overview' : CHIP[h.dataset.sec];
        return `<button type="button" class="chip" data-target="${h.dataset.sec}" style="--c:var(--sec-${h.dataset.sec})">${label}</button>`;
      })
      .join('');
    heads[0].before(bar);
    const topbar = document.querySelector('.topbar');
    bar.style.top = topbar.offsetHeight + 'px';

    const offset = () => topbar.offsetHeight + bar.offsetHeight + 10;
    bar.addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      const h = heads.find((x) => x.dataset.sec === chip.dataset.target);
      Store.track('sections', h.dataset.sec);
      if (h.classList.contains('folded')) {
        h._set(false);
        foldState[h.dataset.sec] = false;
        localStorage.setItem('theprocess.folds', JSON.stringify(foldState));
      }
      lockUntil = Date.now() + 900;
      highlight(heads.indexOf(h));
      window.scrollTo({ top: h.getBoundingClientRect().top + window.scrollY - offset(), behavior: 'smooth' });
    });

    // Highlight the section you're reading
    const chips = [...bar.querySelectorAll('.chip')];
    let current = null;
    let lockUntil = 0;
    function highlight(idx) {
      if (current === idx) return;
      current = idx;
      chips.forEach((c, i) => c.classList.toggle('on', i === idx));
      const c = chips[idx];
      bar.scrollTo({ left: c.offsetLeft - bar.clientWidth / 2 + c.offsetWidth / 2, behavior: 'smooth' });
    }
    const onScroll = () => {
      if (!bar.isConnected) return window.removeEventListener('scroll', onScroll);
      if (Date.now() < lockUntil) return;
      const line = offset() + 40;
      let idx = 0;
      heads.forEach((h, i) => { if (h.getBoundingClientRect().top <= line) idx = i; });
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) idx = heads.length - 1;
      highlight(idx);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  /* Each tab remembers the screen (and scroll) you were on, so Trends → Home brings you back. */
  const TAB_ROOT = { home: '#/', trends: '#/trends', settings: '#/settings' };
  const lastByTab = JSON.parse(sessionStorage.getItem('theprocess.tabs') || '{}');
  const scrollByHash = {};
  let restoreScroll = false;

  function render() {
    const hash = location.hash || '#/';
    let view = NotFound();
    let tab = '';
    for (const [re, fn, t] of routes) {
      const m = hash.match(re);
      if (m) { view = fn(m); tab = t; break; }
    }
    if (typeof view === 'string') view = { html: view };
    app.innerHTML = view.html;
    document.body.classList.toggle('focus', !!view.focus);
    document.querySelectorAll('#tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
    view.bind && view.bind(app);
    tagSections(app);
    buildJumpBar(app);
    // Top-bar back button mirrors the page's own back link
    const back = app.querySelector('.back');
    const tb = document.getElementById('topback');
    tb.hidden = !back;
    if (back) { tb.href = back.getAttribute('href'); tb.title = back.textContent.replace('‹', '').trim(); }
    // Remember where each tab was
    if (tab) {
      lastByTab[tab] = hash;
      sessionStorage.setItem('theprocess.tabs', JSON.stringify(lastByTab));
    }
    document.querySelectorAll('#tabbar a').forEach((a) => {
      const t = a.dataset.tab;
      a.setAttribute('href', t === tab ? TAB_ROOT[t] : lastByTab[t] || TAB_ROOT[t]);
    });
  }

  document.getElementById('tabbar').addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (a && !a.classList.contains('active')) restoreScroll = true;
  });

  window.addEventListener('hashchange', (e) => {
    const old = (e.oldURL || '').split('#')[1];
    if (old != null) scrollByHash['#' + old] = window.scrollY;
    render();
    trackView();
    window.scrollTo(0, restoreScroll ? scrollByHash[location.hash] || 0 : 0);
    restoreScroll = false;
  });
  function trackView() {
    const h = location.hash;
    const k = /^#\/event\/[^/]+\/summary$/.test(h) ? 'event summary' : /^#\/day\/[^/]+\/summary$/.test(h) ? 'day summary' : h === '#/trends' ? 'trends' : null;
    if (k) Store.track('views', k);
  }
  render();
  trackView();
})();

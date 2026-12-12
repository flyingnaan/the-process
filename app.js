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
    return d.title ? esc(d.title) : prettyDate(d.date);
  }

  function dayMeta(d) {
    return [d.vehicleType === 'kart' ? 'Kart' : 'Car', d.vehicleModel, d.track, d.event].filter(Boolean).map(esc).join(' · ');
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

  function scoreChips(ratings) {
    const pts = Store.points({ includeInactive: true }).filter((p) => ratings?.[p.id] != null);
    if (!pts.length) return '';
    return `<div class="scores">${pts
      .map((p) => `<span class="score">${esc(p.name)} <b class="${ratings[p.id] >= 4 ? 'hi' : ''}">${ratings[p.id]}</b></span>`)
      .join('')}</div>`;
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
    if (!prof.name) return ProfileForm(true);

    const today = Store.todaysDay();
    const recent = Store.days().filter((d) => d !== today).slice(0, 5);
    const next = today ? nextUp(today.id) : null;

    return `
      <div class="row" style="align-items:flex-start">
        <div>
          <div class="kicker">${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <h1>${esc(prof.name)}</h1>
        </div>
        <a class="btn small ghost" href="#/profile">Edit</a>
      </div>

      <h2>Today</h2>
      ${today
        ? `${dayCard(today, true)}
           ${next ? `<a class="btn primary" href="#/session/${next.id}/reflection">Reflect on ${esc(sessionName(next))}</a>` : ''}`
        : `<a class="btn primary" href="#/day/new">Start day</a>`}

      <h2>Recent days</h2>
      ${recent.length ? recent.map((d) => dayCard(d)).join('') : '<p class="muted small">Your past days will show here.</p>'}
    `;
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
        <div class="sticky-cta"><button class="btn primary" id="save">${firstTime ? 'Continue' : 'Save'}</button></div>
      `,
      bind(root) {
        root.querySelector('#save').addEventListener('click', () => {
          const name = val(root, 'name');
          if (!name) return alert('Add your name.');
          Store.saveProfile({ name });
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
    return `<a class="card card-link ${highlight ? 'accent' : ''}" href="#/day/${d.id}">
      <div class="row"><h3>${dayTitle(d)}</h3><span class="badge">${d.dayType === 'race' ? 'Race day' : 'Test day'}</span></div>
      <div class="small muted" style="margin-top:4px">${d.title ? prettyDate(d.date) + ' · ' : ''}${dayMeta(d)}</div>
      <div class="small" style="margin-top:6px">${sessions.length
        ? `${sessions.length} session${sessions.length === 1 ? '' : 's'} · ${reflected} reflected · ${analysed} analysed`
        : 'No sessions scheduled'}</div>
    </a>`;
  }

  /** The first session of a day that still needs its Reflection. */
  function nextUp(dayId) {
    return Store.sessionsForDay(dayId).find((s) => !s.reflection) || null;
  }

  /** "Heat 2 · 10:40" */
  function sessionName(s) {
    return Store.sessionLabel(s) + (s.time ? ` · ${s.time}` : '');
  }

  /** Start a day, or edit one (when id is given). */
  function DayForm(id) {
    const editing = id ? Store.day(id) : null;
    if (id && !editing) return NotFound();
    const lastDay = Store.days()[0];
    const state = {
      vehicleType: editing ? editing.vehicleType : lastDay?.vehicleType || null,
      dayType: editing ? editing.dayType : null,
    };
    const src = editing || { date: Store.todayISO(), title: '', vehicleModel: lastDay?.vehicleModel || '', track: '', event: '' };

    return {
      html: `
        <a class="back" href="${editing ? `#/day/${editing.id}` : '#/'}">‹ Back</a>
        <h1>${editing ? 'Edit day' : 'Start a day'}</h1>
        <p class="muted">${editing ? '' : 'Set this once. Every session you log today sits under it.'}</p>
        <div style="margin-top:20px">
          <div class="field" style="margin-bottom:16px"><span class="stat-label" style="display:block;margin-bottom:6px">Category</span>
            ${segmented('vehicle', [{ value: 'kart', label: 'Kart' }, { value: 'car', label: 'Car' }], state.vehicleType)}
          </div>
          <div class="field" style="margin-bottom:16px"><span class="stat-label" style="display:block;margin-bottom:6px">Type of day</span>
            ${segmented('daytype', [{ value: 'test', label: 'Testing' }, { value: 'race', label: 'Race day' }], state.dayType)}
          </div>
          ${field('Title', 'title', src.title, 'e.g. Round 3 — pre-season test')}
          <label class="field"><span>Date</span><input type="date" id="date" value="${src.date}"></label>
          ${field('Car / kart', 'model', src.vehicleModel, 'e.g. OK Senior, Formula 4, GT4', 'models', Store.knownModels())}
          ${field('Track', 'track', src.track, 'e.g. PFi', 'tracks', Store.knownTracks())}
          ${field('Event', 'event', src.event, 'e.g. British Championship R3', 'events', Store.knownEvents())}
        </div>
        <div class="sticky-cta"><button class="btn primary" id="save" ${state.vehicleType && state.dayType ? '' : 'disabled'}>${editing ? 'Save' : 'Start day'}</button></div>
      `,
      bind(root) {
        const btn = root.querySelector('#save');
        const check = () => (btn.disabled = !(state.vehicleType && state.dayType));
        bindSegmented(root, 'vehicle', (v) => { state.vehicleType = v; check(); });
        bindSegmented(root, 'daytype', (v) => { state.dayType = v; check(); });
        btn.addEventListener('click', () => {
          const fields = {
            date: root.querySelector('#date').value || Store.todayISO(),
            title: val(root, 'title'),
            vehicleType: state.vehicleType,
            vehicleModel: val(root, 'model'),
            track: val(root, 'track'),
            event: val(root, 'event'),
            dayType: state.dayType,
          };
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
        <a class="back" href="#/">‹ Home</a>
        <div class="row"><div class="kicker">${prettyDate(d.date)}</div>${dayTypeBadge(d)}</div>
        <h1>${d.title ? esc(d.title) : prettyDate(d.date)}</h1>
        <div class="muted">${dayMeta(d)}</div>
        ${sessions.length
          ? `${next ? `<div style="margin:16px 0"><a class="btn primary" href="#/session/${next.id}/reflection">Reflect on ${esc(sessionName(next))}</a></div>` : ''}
             <div class="row" style="margin-top:24px"><h2 style="margin:0">Sessions</h2><a class="small" href="#/day/${d.id}/schedule">Edit schedule</a></div>
             <div style="margin-top:10px">${sessions.map(sessionCard).join('')}</div>
             <h2>Coach's day summary</h2>
             ${d.coachSummary?.text
               ? `<a class="card card-link coach" href="#/day/${d.id}/coach"><div class="row"><div class="kicker">The coach's verdict</div><span class="small">Edit</span></div><p style="margin:6px 0 0;white-space:pre-wrap">${esc(d.coachSummary.text)}</p></a>`
               : `<a class="btn" href="#/day/${d.id}/coach">Add coach's day summary</a>`}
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
    return `<div class="pills">${statusPill(!!s.details, 'Details')}${statusPill(!!s.reflection, 'Reflection')}${statusPill(!!s.analysis, 'Analysis')}${statusPill(!!s.coach, 'Coach')}</div>`;
  }

  /** Conditions · tyres · position · gaps as small chips. */
  function detailChips(dt) {
    if (!dt) return '';
    const chips = [
      dt.conditions && `<span class="dchip cond-${dt.conditions.toLowerCase()}">${esc(dt.conditions)}</span>`,
      dt.tyres && `<span class="dchip">${esc(dt.tyres)} tyres</span>`,
      dt.position && `<span class="dchip"><b>P${esc(dt.position)}</b></span>`,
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
      ${s.reflection?.followUp?.items?.some((it) => it.level) ? `<div class="scores">${s.reflection.followUp.items.map((it) => levelChip(it.level)).join('')}</div>` : ''}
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
        <p class="muted">${d.dayType === 'race' ? 'Add each session and its start time.' : 'Every session on a test day is Practice. Add the start times.'} You can change this any time.</p>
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
    // Steps from the last plan that aren't locked in yet: offer to repeat them.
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
          <div class="kicker">Not locked in yet</div>
          <p class="small muted" style="margin:4px 0 8px">Repeat a step if it's still the main thing. Leave it if something more pressing came up.</p>
          ${unfinished.map((it, i) => `<div class="carry-row"><span>${esc(it.text)}</span>${levelChip(it.level)}<button type="button" class="btn small ghost" data-carry="${i}">Repeat</button></div>`).join('')}
        </div>` : ''}
        <p class="small muted" style="margin-top:-4px">Specific, one line each. 3 recommended.</p>
        <div id="acts">
          ${[0, 1, 2, 3, 4].map((i) => `<label class="field numbered" ${i >= shown ? 'hidden' : ''}><b>${i + 1}</b><input type="text" id="a${i}" value="${esc(acts[i] || '')}" autocomplete="off" placeholder="${i === 0 ? 'e.g. Brake at the 50 board into T3' : `Action ${i + 1}${i >= 3 ? ' (optional)' : ''}`}"></label>`).join('')}
        </div>
        <button type="button" class="btn ghost small" id="more" ${shown >= 5 ? 'hidden' : ''}>+ Add another</button>

        <div class="sticky-cta"><button class="btn primary" id="save">Save analysis</button></div>
      `,
      bind(root) {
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
            actions: [0, 1, 2, 3, 4].map((i) => val(root, 'a' + i)).filter(Boolean),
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

  /** 3 recommended one-line boxes, "+ Add another" up to 5. */
  function lineListHTML(prefix, values, example) {
    const vals = (values || []).filter(Boolean);
    const shown = Math.max(3, vals.length);
    return `<div id="${prefix}-list">
        ${[0, 1, 2, 3, 4].map((i) => `<label class="field numbered" ${i >= shown ? 'hidden' : ''}><b>${i + 1}</b><input type="text" id="${prefix}${i}" value="${esc(vals[i] || '')}" autocomplete="off" placeholder="${i === 0 ? esc(example) : `${i + 1}${i >= 3 ? ' (optional)' : ''}`}"></label>`).join('')}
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
    const state = { conditions: dt.conditions || null, tyres: dt.tyres || null };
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
        <label class="field"><span>Position</span><input type="text" inputmode="numeric" id="pos" value="${esc(dt.position ?? '')}" placeholder="e.g. 4" autocomplete="off"></label>
        <label class="field"><span>Gap to P1 (seconds)</span><input type="text" inputmode="decimal" id="gp1" value="${esc(gapVal(dt.gapP1))}" placeholder="e.g. 0.345" autocomplete="off"></label>
        <label class="field"><span>Gap to fastest teammate (seconds)</span><input type="text" inputmode="decimal" id="gtm" value="${esc(gapVal(dt.gapTeammate))}" placeholder="e.g. 0.120, or -0.05 if you were faster" autocomplete="off"></label>
        <div class="sticky-cta"><button class="btn primary" id="save">Save details</button></div>
      `,
      bind(root) {
        bindSegmented(root, 'cond', (v) => (state.conditions = v));
        bindSegmented(root, 'tyres', (v) => (state.tyres = v));
        root.querySelector('#save').addEventListener('click', () => {
          const posText = val(root, 'pos').replace(/^p/i, '');
          const position = posText ? parseInt(posText, 10) : null;
          const gapP1 = Summary.parseGap(val(root, 'gp1'));
          const gapTeammate = Summary.parseGap(val(root, 'gtm'));
          if ((posText && isNaN(position)) || (val(root, 'gp1') && gapP1 == null) || (val(root, 'gtm') && gapTeammate == null)) {
            return alert('Position and gaps need to be numbers, e.g. 4 and 0.345.');
          }
          Store.saveDetails(s.id, { conditions: state.conditions, tyres: state.tyres, position, gapP1, gapTeammate });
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
        ${lineListHTML('fb', c.feedback, 'e.g. Release the brake earlier into T2')}
        <h2>Setup changes for this session <span class="opt">Optional</span></h2>
        <textarea id="setup" placeholder="e.g. Rear ride height +2mm, front bar one click softer.">${esc(c.setup || '')}</textarea>
        <div class="sticky-cta"><button class="btn primary" id="save">Save coach analysis</button></div>
      `,
      bind(root) {
        const feedback = bindLineList(root, 'fb');
        root.querySelector('#save').addEventListener('click', () => {
          Store.saveCoach(s.id, { wentWell: val(root, 'well'), didPoorly: val(root, 'poor'), feedback: feedback(), setup: val(root, 'setup') });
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
      ? `<div class="card"><div class="row"><div class="kicker">Details</div><a class="small" href="#/session/${s.id}/details">Edit</a></div>${detailChips(s.details)}</div>`
      : `<a class="btn" href="#/session/${s.id}/details">Add details</a>`;

    const pendingFrom = Store.followUpPending(s.id) ? Store.session(Store.followUpFor(s.id).fromSessionId) : null;
    const pendingBlock = pendingFrom
      ? `<a class="card card-link nudge" href="#/session/${s.id}/reflection"><b>Rate the action plan from ${esc(Store.sessionLabel(pendingFrom))}</b><div class="small muted" style="margin-top:4px">Its analysis was added after this reflection. Tap to rate how each step went.</div></a>`
      : '';

    const reflectionBlock = r
      ? `<div class="card">
           <div class="row"><div class="kicker">Reflection · how it felt</div><a class="small" href="#/session/${s.id}/reflection">Edit</a></div>
           ${ratedPts.length ? `<table class="grid" style="margin-top:8px">${ratedPts.map((p) => `<tr><td>${esc(p.name)}</td><td>${r.ratings[p.id]}</td></tr>`).join('')}</table>` : ''}
           ${followUpHTML(r.followUp)}
           ${qa('Did well', r.wentWell)}
           ${qa("Didn't maximise", r.notMaximised)}
           ${r.durationSec != null ? `<div class="small muted" style="margin-top:10px">Took ${r.durationSec}s</div>` : ''}
         </div>`
      : `<a class="btn primary" href="#/session/${s.id}/reflection">Add reflection</a>`;

    const analysisBlock = a
      ? `<div class="card">
           <div class="row"><div class="kicker">Analysis · the objective view</div><a class="small" href="#/session/${s.id}/analysis">Edit</a></div>
           ${qa('Did well', a.wentWell)}
           ${qa('To improve', a.improve)}
         </div>
         ${numbered((a.actions || []).filter(Boolean), 'Action plan for next session')}`
      : `<p class="small muted">After you've looked at telemetry or video.</p><a class="btn ${r ? 'primary' : ''}" href="#/session/${s.id}/analysis">Add analysis</a>`;

    const coachBlock = c
      ? `<div class="card coach">
           <div class="row"><div class="kicker">Coach</div><a class="small" href="#/session/${s.id}/coach">Edit</a></div>
           ${qa('Did well', c.wentWell)}
           ${qa('Did poorly', c.didPoorly)}
           ${qa('Setup changes', c.setup)}
           ${(c.feedback || []).some(Boolean) ? `<div class="qa"><div class="q">Feedback for next session</div><ol class="workon" style="font-weight:700">${c.feedback.filter(Boolean).map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>` : ''}
         </div>`
      : `<a class="btn" href="#/session/${s.id}/coach">Add coach analysis</a>`;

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
        <h2>Coach</h2>
        ${coachBlock}
        <div class="divider"></div>
        <button class="btn danger" id="del">Delete session</button>
      `,
      bind(root) {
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

  function levelBar(counts) {
    const total = counts.reduce((x, y) => x + y, 0);
    if (!total) return '';
    return `<div class="lvl-bar">${Store.LEVELS.map((L, i) => (counts[i] ? `<span class="lvl-${L.value}" style="flex:${counts[i]}">${counts[i]}</span>` : '')).join('')}</div>
      <div class="legend" style="flex-wrap:wrap;gap:6px 14px">${Store.LEVELS.map((L) => `<span><i class="lvl-dot lvl-${L.value}"></i>${esc(L.label)}</span>`).join('')}</div>`;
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
      ${pr.follow ? `<div class="card"><div class="row"><h3>Action steps locked in</h3><span class="stat mono" style="font-size:20px">${Math.round(pr.follow.today * 100)}%</span></div><div class="small muted">vs ${Math.round(pr.follow.before * 100)}% at previous events</div></div>` : ''}`;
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
      ? Charts.multi({ labels: sum.labels, series: [{ name: 'Position', values: pos }], min: 1, max: Math.max(...posVals) + 1, invert: true, ticks: [...new Set([1, Math.ceil((Math.max(...posVals) + 1) / 2), Math.max(...posVals) + 1])], fmt: (v) => 'P' + v })
      : '';
    const gapVals = [...gaps, ...tms].filter((v) => v != null);
    const gapChart = gapVals.length >= 2
      ? Charts.multi({
          labels: sum.labels,
          series: [{ name: 'Gap to P1', values: gaps }, ...(tms.some((v) => v != null) ? [{ name: 'Gap to teammate', values: tms, color: '#ffffff' }] : [])],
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
        <h1>${d.title ? esc(d.title) : prettyDate(d.date)}</h1>
        <div class="muted">${dayMeta(d)}</div>

        <h2>The day</h2>
        <div class="card prose"><p>${esc(sum.paragraph)}</p>${sum.runPlan ? `<div class="runplan"><span class="kicker">Run plan</span> ${esc(sum.runPlan)}</div>` : ''}</div>
        ${d.coachSummary?.text ? `<div class="card coach"><div class="kicker">The coach's verdict</div><p style="margin:6px 0 0;white-space:pre-wrap">${esc(d.coachSummary.text)}</p></div>` : `<a class="small" href="#/day/${d.id}/coach">+ Add the coach's day summary</a>`}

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

        <h2>Session by session</h2>
        <div class="small muted" style="margin:-4px 0 10px">${sum.labels.map((l, i) => `${l} = ${esc(Store.sessionLabel(sum.sessions[i]))}`).join(' · ')}</div>
        ${guideHTML}

        ${nf.technical || nf.mental ? `<h2>Next time out</h2>
          ${nf.technical ? `<div class="card focus tech"><div class="kicker">Technical focus</div><h3>${esc(nf.technical.title)}</h3><p class="small" style="margin-top:6px">${esc(nf.technical.body)}</p>${nf.technical.anchor ? `<div class="quote">“${esc(nf.technical.anchor)}”</div>` : ''}</div>` : ''}
          ${nf.mental ? `<div class="card focus mind"><div class="kicker">Mental focus</div><h3>${esc(nf.mental.body)}</h3><p class="small muted" style="margin-top:6px">Because: ${esc(nf.mental.title.toLowerCase())}.</p></div>` : ''}` : ''}

        <h2>Across events</h2>
        <p class="small muted" style="margin-top:-4px">How today compares with ${pr.count ? `the last ${pr.count === 1 ? 'event' : pr.count + ' events'}` : 'earlier events'}. The driver's patterns over time.</p>
        ${profileHTML(pr)}

        <div class="sticky-cta"><button class="btn primary" id="copy">Copy summary to send</button></div>
      `,
      bind(root) {
        root.querySelector('#copy').addEventListener('click', () => copyText(Summary.toText(sum)));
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

  function History() {
    const list = Store.days();
    return `
      <h1>History</h1>
      ${list.length ? list.map((d) => dayCard(d)).join('') : '<div class="empty">No days logged yet.<br><br><a class="btn primary" href="#/day/new">Start day</a></div>'}
      ${list.length ? `<div style="margin-top:16px"><a class="btn ghost" href="#/day/new">+ Start another day</a></div>` : ''}
    `;
  }

  function Trends() {
    const range = Trends.range || 10;
    // Only sessions with entries; scheduled-but-empty ones would leave gaps.
    const all = Store.allSessions().filter((s) => s.reflection || s.analysis);
    const sessions = range === 'all' ? all : all.slice(-range);
    const points = Store.points();
    const label = (s) => Store.day(s.dayId)?.date.slice(5).replace('-', '/') || '';

    if (!all.length) return `<h1>Trends</h1><div class="empty">Trends appear once you've logged a few sessions.</div>`;

    // Follow-through across the range
    const counts = [0, 0, 0, 0];
    sessions.forEach((s) => (s.reflection?.followUp?.items || []).forEach((it) => it.level && counts[it.level - 1]++));
    const totalRated = counts.reduce((x, y) => x + y, 0);

    const cards = points.map((p) => {
      const series = sessions.map((s) => ({ self: s.reflection?.ratings?.[p.id] ?? null, review: null, label: label(s) }));
      const feltVals = all.map((s) => s.reflection?.ratings?.[p.id]).filter((v) => v != null);
      const recent = Summary.avg(feltVals.slice(-5));
      const prior = Summary.avg(feltVals.slice(-10, -5));
      const delta = recent != null && prior != null ? recent - prior : null;
      return `<div class="card">
        <div class="row"><h3>${esc(p.name)}</h3><span class="stat mono" style="font-size:22px">${Summary.fmt(recent)}</span></div>
        <div class="small muted" style="margin-bottom:8px">Last 5 avg${delta != null ? ` · <span class="${delta >= 0 ? 'delta-up' : 'delta-down'}">${delta >= 0 ? '+' : ''}${Summary.fmt(delta)} vs previous 5</span>` : ''}</div>
        ${series.some((x) => x.self != null) ? Charts.line(series) : '<div class="small muted">No ratings in this range.</div>'}
      </div>`;
    });

    return {
      html: `
        <h1>Trends</h1>
        <div style="margin:14px 0 16px">${segmented('range', [{ value: '10', label: 'Last 10' }, { value: '30', label: 'Last 30' }, { value: 'all', label: 'All' }], String(range))}</div>
        ${totalRated ? `<h2>Action plan follow-through</h2>
          <div class="card">
            <div class="row"><h3>Locked in</h3><span class="stat mono" style="font-size:22px">${Math.round((counts[3] / totalRated) * 100)}%</span></div>
            <div class="small muted" style="margin-bottom:10px">${totalRated} action step${totalRated === 1 ? '' : 's'} rated in this range</div>
            ${levelBar(counts)}
          </div>` : ''}
        <h2>Process ratings</h2>
        ${cards.join('')}
      `,
      bind(root) {
        bindSegmented(root, 'range', (v) => {
          Trends.range = v === 'all' ? 'all' : Number(v);
          render();
        });
      },
    };
  }

  /* ---------- Settings ---------- */

  function Settings() {
    const pts = Store.points({ includeInactive: true });
    return {
      html: `
        <h1>Settings</h1>
        <h2>Reflection points</h2>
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
        <p class="small muted">Your data is saved on this device only. Download a backup regularly.</p>
        <div class="btn-row">
          <button class="btn" id="export">Download backup</button>
          <button class="btn ghost" id="import">Restore</button>
        </div>
        <input type="file" id="file" accept="application/json,.json" hidden>

        <div class="divider"></div>
        <button class="btn danger" id="reset">Erase all data</button>
      `,
      bind(root) {
        root.querySelectorAll('[data-move]').forEach((b) =>
          b.addEventListener('click', () => {
            Store.movePoint(b.dataset.move, Number(b.dataset.dir));
            render();
          })
        );
        root.querySelector('#export').addEventListener('click', () => {
          const blob = new Blob([Store.exportJSON()], { type: 'application/json' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `the-process-backup-${Store.todayISO()}.json`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        });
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
    [/^#\/day\/new$/, () => DayForm(), 'home'],
    [/^#\/day\/([^/]+)\/edit$/, (m) => DayForm(m[1]), 'history'],
    [/^#\/day\/([^/]+)\/summary$/, (m) => SummaryView(m[1]), 'history'],
    [/^#\/day\/([^/]+)\/coach$/, (m) => DayCoachForm(m[1]), 'history'],
    [/^#\/day\/([^/]+)$/, (m) => DayView(m[1]), 'history'],
    [/^#\/day\/([^/]+)\/schedule$/, (m) => SchedulePage(m[1]), 'history'],
    [/^#\/reflect\/([^/]+)\/([^/]+)$/, (m) => ReflectionForm({ dayId: m[1], type: decodeURIComponent(m[2]) }), 'history'],
    [/^#\/session\/([^/]+)\/reflection$/, (m) => ReflectionForm({ sessionId: m[1] }), 'history'],
    [/^#\/session\/([^/]+)\/analysis$/, (m) => AnalysisForm(m[1]), 'history'],
    [/^#\/session\/([^/]+)\/details$/, (m) => DetailsForm(m[1]), 'history'],
    [/^#\/session\/([^/]+)\/coach$/, (m) => CoachForm(m[1]), 'history'],
    [/^#\/session\/([^/]+)$/, (m) => SessionView(m[1]), 'history'],
    [/^#\/history$/, () => History(), 'history'],
    [/^#\/trends$/, () => Trends(), 'trends'],
    [/^#\/settings$/, () => Settings(), 'settings'],
    [/^#\/settings\/point\/([^/]+)$/, (m) => PointEdit(m[1]), 'settings'],
  ];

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
  }

  window.addEventListener('hashchange', () => {
    render();
    window.scrollTo(0, 0);
  });
  render();
})();

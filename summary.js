/*
 * summary.js — the automatic end-of-day summary.
 *
 * Rule-based (no AI, no cost). It reads the day's details, ratings, follow-through
 * and — importantly — the driver's own words, and produces:
 *   1. paragraph   — a written overview of the day
 *   2. charts data — ratings, follow-through per action step, gap to P1, position
 *   3. insights    — a mental-performance read (language patterns, fear of
 *                    mistakes, outcome focus, pressure, self-awareness, …)
 *   4. guide       — session-by-session, each linked to the one before
 *   5. nextFocus   — one technical and one mental focus, synthesized from the day
 *
 * Designed so an AI writer could later replace paragraph/insights/nextFocus
 * while keeping the same output shape.
 */
(function () {
  /* ---------- Small helpers ---------- */

  function avg(nums) {
    const v = nums.filter((n) => typeof n === 'number');
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  }
  function fmt(n) {
    return n == null ? '–' : (Math.round(n * 10) / 10).toString();
  }
  /** Lap-time gap in seconds -> "+0.345s" */
  function gap(n) {
    if (n == null || isNaN(n)) return '–';
    return `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n).toFixed(2)}s`;
  }
  /** "+0.345" / "0,345" / "-0.1" -> seconds, or null */
  function parseGap(text) {
    const t = String(text ?? '').trim().replace(',', '.').replace(/s$/i, '').replace('−', '-');
    if (!t) return null;
    const n = Number(t);
    return isNaN(n) ? null : n;
  }
  function levelLabel(v) {
    return Store.LEVELS.find((x) => x.value === v)?.label || 'Not rated';
  }
  function list(items) {
    items = items.filter(Boolean);
    if (items.length <= 1) return items.join('');
    return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
  }
  function lc(s) {
    return s && /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
  }
  /** "the Final", "the Heat", but "Qualifying", "Practice 2" */
  function the(lbl) {
    return /^(Final|Heat|Pre-final)/.test(lbl) ? 'the ' + lbl : lbl;
  }
  function q(s) {
    return `“${String(s).replace(/[.\s]+$/, '')}”`;
  }
  function ordinalSessions(n) {
    return ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'][n] || String(n);
  }

  /* ---------- Language patterns (the driver's words) ---------- */

  const RX = {
    avoid: /\b(don'?t|do not|not|never|avoid|stop|no more|less|without|careful|stay off|try not|shouldn'?t)\b/i,
    fear: /\b(mistakes?|crash|spin|off track|lose (it|the rear|the front)|risk|scared|afraid|nervous|safe|cautious|careful|hesitant|hesitat\w*|hold(ing)? back|conservative|backed off|lifted)\b/i,
    outcome: /\b(P\d+|position|podium|win|winning|beat|result|points|lap ?time|fastest|quicker than|faster than|front row|pole)\b/i,
    process: /\b(brak\w*|throttle|line|apex|entry|exit|vision|look\w*|eyes|steer\w*|release|commit\w*|breath\w*|routine|smooth\w*|patient|patience|rotate|trail)\b/i,
    hedge: /\b(try|trying|maybe|hopefully|might|attempt|a bit|bit more|kind of|sort of|if possible)\b/i,
    emoNeg: /\b(focus|concentrat\w*|distract\w*|switched off|lost (my )?(head|focus|concentration)|rush\w*|panic\w*|nervous|tense|pressure|frustrat\w*|angry|annoy\w*|stress\w*|overthink\w*|overdr[io]v\w*)\b/i,
    emoPos: /\b(calm|relaxed|confident|enjoy\w*|composed|in the zone|flow)\b/i,
    external: /\b(tyres?|tires?|kart|chassis|engine|set-?up|grip|traffic|blocked|other drivers?|unlucky|track was|conditions|mechanic\w*)\b/i,
  };

  const CORNER = /\b(?:T|turn\s*)(\d{1,2})\b/gi;
  const FEATURE = /\b(hairpin|chicane|restarts?|start|kerbs?|straight|final sector|sector \d)\b/gi;
  const SKILL = {
    braking: /\bbrak\w*/i,
    throttle: /\bthrottle|accelerat\w*|power\b/i,
    entry: /\bentr(?:y|ies)\b|turn-?in\b/i,
    exit: /\bexits?\b/i,
    'the line': /\blines?\b|\bapex\w*/i,
    defending: /\bdefend\w*|\bcover\w*/i,
    overtaking: /\bovertak\w*|\bpass\w*/i,
    vision: /\blook\w*|\beyes\b|\bvision\b/i,
    'tyre management': /\btyre (management|wear|saving)|\bsave tyres?/i,
  };

  /** "T3" stays, "hairpin" becomes "the hairpin". */
  /** An avoid-phrased goal. "Do X, not Y" is a positive goal with a contrast, so it does not count. */
  /**
   * What kind of point a plan or feedback line is:
   * technical (driving inputs: braking, steering, lines), management (running the session:
   * traffic, lap timing, tyres, track position, racecraft) or mental (focus, breathing, routines).
   */
  const KIND_RX = {
    mental: /\b(breath\w*|relax\w*|calm|focus\w*|routine|reset|confiden\w*|trust|mind\w*|nerv\w*|tense|tension|loose hands|enjoy|self-talk|visuali[sz]\w*|frustrat\w*|patien\w*|results?|outcome|think\w*|angry|anger|emotion\w*|pressure|mistakes?|the others|teammate\w*)\b/i,
    mgmt: /\b(traffic|gaps?|space|clean air|track position\w*|position\w*|out-?laps?|in-?laps?|push laps?|lap timing|time (the|your|my) laps?|tyres?|warm\w*|sessions?|run plan|pits?|fuel|tow|slipstream|overtak\w*|pass\w*|moves?|defen\w*|race ?craft|strategy|starts?|restarts?|grid|flags?|stints?|manag\w*|programme)\b/i,
  };
  function guessKind(text) {
    const t = String(text || '');
    if (KIND_RX.mental.test(t)) return 'mental';
    if (KIND_RX.mgmt.test(t)) return 'mgmt';
    return 'tech';
  }
  /** The stored kind of item i in a list, or a guess. */
  function kindAt(list, kinds, i) {
    return (kinds && kinds[i]) || guessKind(list[i]);
  }

  function isAvoid(t) {
    // Place names like "Bus Stop" aren't avoid words
    return RX.avoid.test(String(t).replace(/\b[A-Z]\w*\s+Stop\b/g, '').replace(/,?\s*(and\s+)?not\s+(the|on|about|just)\b.*$/i, ""));
  }

  function placeName(k) {
    return /^T\d/.test(k) || /^the /.test(k) || /^[A-Z]/.test(k) ? k : 'the ' + k;
  }
  const isPlace = (k) => /^T\d/.test(k) || /^(hairpin|chicane|restart|start|kerb|straight|final sector|sector \d)$/.test(k);
  const SKILL_NAME = { braking: 'braking', throttle: 'throttle application', entry: 'corner entry', exit: 'corner exits', 'the line': 'the line', defending: 'defending', overtaking: 'overtaking', vision: 'where they look', 'tyre management': 'tyre management' };
  const themeName = (k) => (isPlace(k) ? placeName(k) : SKILL_NAME[k] || k);

  /**
   * The most repeated coach theme across units (sessions or days), named as specifically
   * as possible: "throttle application at the hairpin" beats "throttle".
   * units: an array of arrays of note strings. Returns { name, idx } or null.
   */
  function repeatedTheme(units, min = 2) {
    const combo = new Map(), bare = new Map(), withPlace = new Map();
    units.forEach((items, i) => {
      const seenC = new Set(), seenB = new Set();
      items.filter(Boolean).forEach((t) => {
        const { places, skills } = themesIn(t);
        skills.forEach((k) => {
          seenB.add(k);
          places.forEach((p) => {
            seenC.add(`${SKILL_NAME[k] || k} at ${placeName(p)}`);
            withPlace.set(k, [...(withPlace.get(k) || []), placeName(p)]);
          });
        });
        places.forEach((p) => seenB.add(p));
      });
      seenC.forEach((k) => combo.set(k, [...(combo.get(k) || []), i]));
      seenB.forEach((k) => bare.set(k, [...(bare.get(k) || []), i]));
    });
    const best = (m) => [...m.entries()].filter(([, v]) => v.length >= min).sort((a, b) => b[1].length - a[1].length)[0];
    const c = best(combo);
    if (c) return { name: c[0], idx: c[1] };
    const b = best(bare);
    if (!b) return null;
    if (isPlace(b[0])) return { name: placeName(b[0]), idx: b[1] };
    const pl = withPlace.get(b[0]) || [];
    const top = pl.sort((x, y) => pl.filter((v) => v === y).length - pl.filter((v) => v === x).length)[0];
    return { name: themeName(b[0]) + (top ? ` (mostly at ${top})` : ''), idx: b[1] };
  }

  /** Coach praise like "Best session of the day" says nothing specific: skip to the next sentence. */
  const GENERIC = /^\s*(the\s+)?(best|great|good|excellent|strong|solid|nice|decent|brilliant|awesome)\s+(session|run|race|day|one|effort|job|stint|drive|work)\b|^\s*(well done|good job|great job|nice one|great|good|excellent|fine|okay|ok|steady|consistent|consistent laps|finished|finished the session|completed the programme)\s*[.!]?\s*$/i;
  const PRAISE = /\b(best|great|good|excellent|strong|solid|nice|decent|brilliant|awesome|fantastic|superb|massive|big)\b/i;
  const CONCRETE = /\b(consisten\w*|long run|racecraft|recover\w*|reset|manag\w*|pace|tyres?|traffic|overtak\w*|defend\w*|feel|smooth\w*|calm|commit\w*|focus\w*|patien\w*|routine|plan)\b/i;
  /** True when a sentence is praise with nothing specific in it ("Great first session", "Excellent Friday"). */
  function isGeneric(p) {
    if (GENERIC.test(p)) return true;
    if (!PRAISE.test(p)) return false;
    const th = themesIn(p);
    return !th.places.length && !th.skills.length && !CONCRETE.test(p) && !RX.process.test(p) && p.split(/\s+/).length <= 6;
  }
  function specific(t) {
    const parts = String(t || '').split(/(?<=[.!?])\s+|\n/).map((x) => x.trim().replace(/[.!\s]+$/, '')).filter(Boolean);
    return parts.find((p) => !isGeneric(p)) || null;
  }

  /** "in mixed conditions" etc. Only ever about the track, never about how it went. */
  function conditionsPhrase(conds) {
    const u = [...new Set(conds.filter(Boolean))];
    if (!u.length || (u.length === 1 && u[0] === 'Dry')) return '';
    if (u.length === 1) return u[0] === 'Wet' ? ' in the wet' : ' in mixed track conditions';
    return ' in changing track conditions';
  }

  function themesIn(text) {
    const places = new Set();
    let m;
    CORNER.lastIndex = 0;
    while ((m = CORNER.exec(text))) places.add('T' + m[1]);
    FEATURE.lastIndex = 0;
    while ((m = FEATURE.exec(text))) places.add(m[1].toLowerCase().replace(/s$/, ''));
    // Named corners: "into the Bus Stop", "at La Source", "through Eau Rouge"
    const NAMED = /\b(?:into|at|through|out of|exit of|in)\s+(the\s+)?((?:[A-Z][\w'-]+)(?:\s+[A-Z][\w'-]+){0,2})/g;
    while ((m = NAMED.exec(text))) {
      if (/^(Turn|T\d|Heat|Q\d|R\d|Practice|Qualifying|Race|Final|Pre-final)\b/.test(m[2])) continue;
      places.delete('chicane');
      places.add((m[1] ? 'the ' : '') + m[2]);
    }
    const skills = Object.keys(SKILL).filter((k) => SKILL[k].test(text));
    return { places: [...places], skills };
  }

  /* ---------- Feedback mix: technical / management / mental ---------- */

  /** Count the kinds across the driver's action plans and the coach's feedback. */
  function kindMix(sessions) {
    const z = () => ({ tech: 0, mgmt: 0, mental: 0, n: 0 });
    const out = { driver: z(), coach: z(), all: z() };
    sessions.forEach((s) => {
      const a = s.analysis || {}, c = s.coach || {};
      (a.actions || []).forEach((t, i) => { if (!t) return; const k = kindAt(a.actions, a.actionKinds, i); out.driver[k]++; out.driver.n++; out.all[k]++; out.all.n++; });
      (c.feedback || []).forEach((t, i) => { if (!t) return; const k = kindAt(c.feedback, c.feedbackKinds, i); out.coach[k]++; out.coach.n++; out.all[k]++; out.all.n++; });
    });
    return out;
  }

  /**
   * One sentence on the mix, only when it says something. A spread says nothing.
   * mentalFlag: the top mental Watch title, if any (for "all technical, but ...").
   */
  function kindMixSentence(mix, mentalFlag) {
    const { all, driver, coach } = mix;
    if (all.n < 4) return '';
    const of = (k) => `${all[k]} of ${all.n}`;
    const top = (m) => (m.n >= 3 ? ['tech', 'mgmt', 'mental'].find((k) => m[k] / m.n >= 0.6) : null);
    const NAME = { tech: 'technical', mgmt: 'about managing the session', mental: 'mental' };
    const dTop = top(driver), cTop = top(coach);
    if (dTop && cTop && dTop !== cTop)
      return `The driver's plans were mostly ${NAME[dTop]}, while the coach's feedback was mostly ${NAME[cTop]}: worth checking they're working on the same thing.`;
    if (all.mental / all.n >= 0.6) return `Most of the plan was mental (${of('mental')} points), so the driving itself got little direct attention.`;
    if (all.mgmt / all.n >= 0.5) return `Half or more of the plan was about managing the session (${of('mgmt')} points: traffic, timing, tyres, track position) rather than the driving.`;
    if (all.tech === all.n && mentalFlag) return `Every point in the plan was technical, though the mental read flags ${lc(mentalFlag)}: nothing in the plan addressed it.`;
    if (all.tech === all.n && all.n >= 6) return `Every point in the plan was technical (${all.n}), with nothing on session management or the mental side.`;
    return '';
  }

  /* ---------- Track memory: corners are numbered the same at every visit (T5 is always T5) ---------- */

  /** Corner issues (by T-number) in a set of days: "braking in T1" → sessions it came up in. */
  function cornerIssues(days) {
    const out = new Map();
    days.forEach((d) => Store.sessionsForDay(d.id).forEach((s) => {
      const a = s.analysis || {}, c = s.coach || {};
      const lines = [s.reflection?.notMaximised, a.improve, c.didPoorly]
        .concat((a.actions || []).filter((t, i) => t && kindAt(a.actions, a.actionKinds, i) === 'tech'))
        .concat((c.feedback || []).filter((t, i) => t && kindAt(c.feedback, c.feedbackKinds, i) === 'tech'))
        .filter(Boolean);
      const keys = new Map();
      lines.forEach((t) => String(t).split(/(?<=[.!?;])\s+/).forEach((sent) => {
        const { places, skills } = themesIn(sent);
        places.filter((p) => /^T\d/.test(p)).forEach((p) => { if (!keys.has(p)) keys.set(p, new Set()); skills.forEach((k) => keys.get(p).add(k)); });
      }));
      keys.forEach((sk, p) => { const o = out.get(p) || { n: 0, skills: new Set() }; o.n++; sk.forEach((k) => o.skills.add(k)); out.set(p, o); });
    }));
    return out;
  }

  /** The last visit to this track before this day (another event or standalone day). */
  function trackMemory(dayId) {
    const day = Store.day(dayId);
    if (!day?.track) return null;
    const norm = (t) => String(t || '').trim().toLowerCase();
    const earlier = Store.days().filter((d) => d.id !== day.id && norm(d.track) === norm(day.track) && d.date < day.date && (!day.eventId || d.eventId !== day.eventId));
    if (!earlier.length) return null;
    const lastVisit = earlier[0].eventId ? earlier.filter((d) => d.eventId === earlier[0].eventId) : [earlier[0]];
    const before = cornerIssues(lastVisit);
    if (!before.size) return null;
    const thisVisit = day.eventId ? Store.daysForEvent(day.eventId).filter((d) => d.date <= day.date) : [day];
    const now = cornerIssues(thisVisit);
    const ev = lastVisit[0].eventId ? Store.event(lastVisit[0].eventId) : null;
    const sorted = (m) => [...m.entries()].map(([k, o]) => [k, o.n, o.skills]).sort((a, b) => b[1] - a[1]);
    const nameOf = (k, sk) => (sk.size ? `${k} · ${[...sk].slice(0, 2).join(', ')}` : k);
    return {
      track: day.track,
      when: lastVisit[lastVisit.length - 1].date,
      name: ev?.name || Store.dayTitle(lastVisit[0]),
      before: sorted(before).map(([k, n, sk]) => ({ key: nameOf(k, sk), n })),
      repeated: sorted(before).filter(([k]) => now.has(k)).map(([k, n, sk]) => ({ key: nameOf(k, new Set([...sk].filter((x) => now.get(k).skills.has(x))).size ? new Set([...sk].filter((x) => now.get(k).skills.has(x))) : sk), before: n, now: now.get(k).n })),
      cleared: sorted(before).filter(([k]) => !now.has(k)).map(([k, n, sk]) => ({ key: nameOf(k, sk), n })),
    };
  }

  /* ---------- Build ---------- */

  function build(dayId) {
    const day = Store.day(dayId);
    const sessions = Store.sessionsForDay(dayId);
    const label = (s) => Store.sessionLabel(s);
    const name = (Store.profile().name || '').split(' ')[0] || 'The driver';
    const allPoints = Store.points({ includeInactive: true });
    // Every active point (so new questions show even before they are rated), plus hidden ones that were rated today.
    const points = allPoints.filter((p) => p.active || sessions.some((s) => s.reflection?.ratings?.[p.id] != null)).sort((a, b) => a.order - b.order);
    const reflected = sessions.filter((s) => s.reflection);
    const analysed = sessions.filter((s) => s.analysis);
    const coached = sessions.filter((s) => s.coach);
    const avgRating = (s) => avg(Object.values(s.reflection?.ratings || {}));

    /* ----- Process ratings ----- */
    const perPoint = points.map((p) => {
      const felt = sessions.map((s) => s.reflection?.ratings?.[p.id] ?? null);
      const vals = felt.filter((v) => v != null);
      return { point: p, felt, avgFelt: avg(felt), change: vals.length >= 2 ? vals[vals.length - 1] - vals[0] : null };
    });

    /* ----- Follow-through, grouped by action step ----- */
    const steps = new Map();
    sessions.forEach((s, si) =>
      (s.reflection?.followUp?.items || []).forEach((it) => {
        const key = it.text.trim().toLowerCase();
        if (!steps.has(key)) steps.set(key, { text: it.text, levels: sessions.map(() => null), history: [] });
        const st = steps.get(key);
        st.levels[si] = it.level || null;
        if (it.level) st.history.push({ level: it.level, at: label(s) });
      })
    );
    const stepList = [...steps.values()].filter((st) => st.history.length);
    stepList.forEach((st) => (st.last = st.history[st.history.length - 1].level));
    const fixed = stepList.filter((st) => st.last === 4);
    const developing = stepList.filter((st) => st.last === 3);
    const open = stepList.filter((st) => st.last <= 2);
    const followCounts = [0, 0, 0, 0];
    stepList.forEach((st) => st.history.forEach((h) => followCounts[h.level - 1]++));
    const followTotal = followCounts.reduce((a, b) => a + b, 0);

    /* ----- Pace & position ----- */
    const paced = sessions.filter((s) => s.details?.gapP1 != null);
    const placed = sessions.filter((s) => s.details?.position);

    /* ----- All the words of the day, tagged ----- */
    const words = [];
    const add = (text, src, s) => text && words.push({ text, src, at: label(s), s });
    sessions.forEach((s) => {
      add(s.reflection?.wentWell, 'felt-well', s);
      add(s.reflection?.notMaximised, 'felt-notmax', s);
      add(s.analysis?.wentWell, 'an-well', s);
      add(s.analysis?.improve, 'an-improve', s);
      (s.analysis?.actions || []).filter(Boolean).forEach((a) => add(a, 'action', s));
      add(s.coach?.wentWell, 'coach-well', s);
      add(s.coach?.didPoorly, 'coach-poor', s);
      (s.coach?.feedback || []).filter(Boolean).forEach((a) => add(a, 'coach-fb', s));
    });
    const driverWords = words.filter((w) => !w.src.startsWith('coach'));
    const actions = words.filter((w) => w.src === 'action');

    /* =====================================================================
     * 1. The day: a short general overview, woven around the coach's comments.
     *    The run plan sits on its own line underneath.
     * ===================================================================== */
    const n = sessions.length;
    const ratedSessions = reflected.filter((s) => avgRating(s) != null);
    const kind = day.dayType === 'race' ? 'race day' : 'test day';
    const first = (t) => {
      let x = String(t || '').split(/(?<=[.!?])\s|\n/)[0].replace(/[.\s]+$/, '');
      if (x.length > 50 && x.indexOf(',') > 10) x = x.slice(0, x.indexOf(','));
      return x;
    };
    const range = (idxs) => {
      if (idxs.length >= 3 && idxs.every((v, k) => k === 0 || v === idxs[k - 1] + 1)) return `${label(sessions[idxs[0]])} to ${label(sessions[idxs[idxs.length - 1]])}`;
      return list(idxs.map((i) => label(sessions[i])));
    };

    /* ----- Run plan line: conditions, tyres, setup ----- */
    const conds = sessions.map((s) => s.details?.conditions).filter(Boolean);
    const uniqC = [...new Set(conds)];
    const tyreRuns = [];
    sessions.forEach((s, i) => {
      const t = s.details?.tyres;
      if (!t) return;
      const last = tyreRuns[tyreRuns.length - 1];
      if (last && last.t === t && last.idx[last.idx.length - 1] === i - 1) last.idx.push(i);
      else tyreRuns.push({ t, idx: [i] });
    });
    const seen = new Set();
    const tyreTxt = tyreRuns.map((r) => {
      const again = seen.has(r.t) ? ' again' : '';
      seen.add(r.t);
      return `${r.t.toLowerCase()}${again} for ${range(r.idx)}`;
    });
    const setups = sessions.map((s, i) => ({ i, text: s.coach?.setup })).filter((x) => x.text);
    const RP = [];
    if (uniqC.length === 1) RP.push(`${uniqC[0]} all day`);
    else if (uniqC.length > 1) RP.push(`${conds[0]} to ${conds[conds.length - 1].toLowerCase()}`);
    if (tyreRuns.length === 1) RP.push(`${tyreRuns[0].t.toLowerCase()} tyres throughout`);
    else if (tyreRuns.length) RP.push(`tyres: ${tyreTxt.join(', then ')}`);
    if (setups.length) RP.push(`setup: ${setups.map((x) => `${lc(first(x.text))} (${label(sessions[x.i])})`).join('; ')}`);
    else if (tyreRuns.length) RP.push('no setup changes');
    const runPlan = RP.length ? RP.join(' · ').replace(/^./, (c) => c.toUpperCase()) : '';
    const runRows = sessions.some((s) => s.details?.tyres || s.coach?.setup)
      ? sessions.map((s, i) => ({ label: label(s), short: `S${i + 1}`, conditions: s.details?.conditions || '', tyres: s.details?.tyres || '', setup: s.coach?.setup || '' }))
      : [];

    /* ----- Shared reads used by the overview and the bullets ----- */
    const ratedRows = perPoint.filter((r) => r.felt.some((v) => v != null));
    const sortedRows = [...ratedRows].sort((a, b) => b.avgFelt - a.avgFelt);
    const bestRow = sortedRows[0], worstRow = sortedRows[sortedRows.length - 1];
    const agreed = sessions
      .map((s, i) => {
        const dr = themesIn([s.reflection?.notMaximised, s.analysis?.improve].filter(Boolean).join(' '));
        const co = themesIn([s.coach?.didPoorly, ...(s.coach?.feedback || [])].filter(Boolean).join(' '));
        const shared = [...dr.skills.filter((k) => co.skills.includes(k)), ...dr.places.filter((k) => co.places.includes(k))];
        return shared.length ? { i, shared } : null;
      })
      .filter(Boolean);
    const repeatedCoach = repeatedTheme(sessions.map((s) => [s.coach?.didPoorly, ...(s.coach?.feedback || [])]));

    /* ----- Action plan steps: where each was set, and how it went ----- */
    const planSteps = [];
    sessions.forEach((s, si) =>
      (s.analysis?.actions || []).filter(Boolean).forEach((text) => {
        const key = text.trim().toLowerCase();
        if (planSteps.some((p) => p.key === key)) return;
        planSteps.push({ key, text, setAt: si, levels: sessions.map((x) => (x.reflection?.followUp?.items || []).find((it) => it.text.trim().toLowerCase() === key)?.level || null) });
      })
    );
    // A step "didn't improve" if it was rated 2+ times and went backwards, or stayed at Not tried / Struggled.
    // Staying at Developed means it's working, just not learned yet, so it isn't flagged.
    const stuck = stepList.filter((st) => {
      const h = st.history.map((x) => x.level);
      return st.last < 4 && h.length >= 2 && (h[h.length - 1] < h[0] || (h[h.length - 1] === h[0] && st.last <= 2));
    });
    // Same step, set again and again, never past Developed: a holding pattern
    const plateauSteps = stepList.filter((st) => st.history.length >= 3 && st.history.every((x) => x.level === 3));
    const improving = stepList.filter((st) => {
      const h = st.history.map((x) => x.level);
      return h.length >= 2 && h[h.length - 1] > h[0] && st.last < 4;
    });

    /* ----- The overview ----- */
    const P = [];
    const allRatings = sessions.flatMap((s) => Object.values(s.reflection?.ratings || {}));
    const avgAll = avg(allRatings);
    const r1 = ratedSessions.length >= 2 ? avgRating(ratedSessions[0]) : null;
    const r2 = ratedSessions.length >= 2 ? avgRating(ratedSessions[ratedSessions.length - 1]) : null;
    let tone = '';
    if (avgAll != null) {
      if (r1 != null && r2 - r1 >= 0.7) tone = 'A building';
      else if (r1 != null && r1 - r2 >= 0.7) tone = 'A fading';
      else if (avgAll >= 4) tone = 'A strong';
      else if (avgAll < 2.8) tone = 'A tough';
      else {
        const per = ratedSessions.map(avgRating);
        const swing = per.slice(1).some((v, i) => Math.abs(v - per[i]) >= 1);
        const flatPts = ratedRows.every((r) => { const v = r.felt.filter((x) => x != null); return Math.max(...v) - Math.min(...v) <= 1; });
        tone = swing ? 'An up-and-down' : flatPts && (plateauSteps.length || ratedSessions.length >= 3) ? 'A flat' : 'A steady';
      }
    }
    const flatDay = tone === 'A flat';
    P.push(`${tone || 'A'} ${n ? ordinalSessions(n) + '-session ' : ''}${kind}${conditionsPhrase(sessions.map((s) => s.details?.conditions))} for ${name}${tone === 'A building' ? ', with the process getting better as the day went on' : tone === 'A fading' ? ', with the process slipping as the day went on' : flatDay ? ', where nothing really moved' : ''}.`);

    const cWell = sessions.map((s, i) => ({ i, t: specific(s.coach?.wentWell) })).filter((x) => x.t);
    const nonIssue = /^\s*(nothing|none|n\/?a|-+|no(thing)? (major|much|really)|all good)\b/i;
    const cPoor = sessions.map((s, i) => ({ i, t: s.coach?.didPoorly })).filter((x) => x.t && !nonIssue.test(x.t));
    const pick2 = (arr) => (arr.length <= 2 ? arr : [arr[0], arr[arr.length - 1]]);
    const quoteList = (arr) => list(arr.map((x) => `“${lc(first(x.t))}”`));
    const feltStrong = bestRow && bestRow.avgFelt >= 3.5 && (!worstRow || bestRow.avgFelt - worstRow.avgFelt >= 0.3);
    if (feltStrong || cWell.length) {
      const hp = pick2(cWell);
      let s1 = feltStrong ? `They felt best on ${lc(bestRow.point.name)}` : '';
      if (cWell.length) s1 += `${feltStrong ? ', and the coach' : 'The coach'} picked out ${quoteList(hp)} as ${hp.length === 1 ? 'the high point' : 'the high points'}`;
      P.push(s1 + '.');
    }
    const weakRow = worstRow && worstRow !== bestRow && worstRow.avgFelt < 4 && bestRow.avgFelt - worstRow.avgFelt >= 0.3 ? worstRow : null;
    if (weakRow || cPoor.length) {
      let s2 = weakRow ? `The weaker side was ${lc(weakRow.point.name)}` : '';
      if (repeatedCoach) s2 += `${weakRow ? ', and the coach' : 'The coach'} kept coming back to ${repeatedCoach.name} (${repeatedCoach.idx.length} sessions)`;
      else if (cPoor.length) s2 += `${weakRow ? ', while the coach' : 'The coach'} wanted ${quoteList(pick2(cPoor))} fixed`;
      P.push(s2 + '.');
    }
    if (agreed.length) P.push(`Driver and coach spotted the same issue (${themeName(agreed[0].shared[0])}) in ${the(label(sessions[agreed[0].i]))}.`);
    if (stepList.length) {
      const bits = [];
      if (fixed.length) bits.push(`${fixed.length} learned`);
      if (stuck.length) bits.push(`${stuck.length} didn't improve`);
      else if (open.length + developing.length) bits.push(`${open.length + developing.length} still in progress`);
      P.push(`Of the action steps followed up, ${bits.join(' and ')}.`);
    }
    if (!reflected.length && !coached.length) P.push(Store.solo() ? 'No reflections or analyses yet, so there is little to read into.' : 'No reflections or coach notes yet, so there is little to read into.');
    const mix = kindMix(sessions);
    const paragraph = P.join(' ');

    /* =====================================================================
     * 1b. Positives and learning opportunities: process only, interpreted.
     *     (No pace, position or teammate comparisons here: those are outcomes.)
     * ===================================================================== */
    const KEYS = [['clarity', /clarity/i], ['fitness', /fitness/i], ['body', /body/i], ['commitment', /commit/i], ['approach', /approach|mistake|fear/i], ['present', /present|moment/i], ['self', /focus on self|compar/i], ['acceptance', /accept|uncontrol/i]];
    const keyOf = (p) => p.key || (KEYS.find(([, rx]) => rx.test(p.name)) || [])[0];
    const GOOD = {
      clarity: 'Every session had a specific purpose.',
      fitness: 'Fitness never limited the driving.',
      body: 'Relaxed and switched on in the car.',
      commitment: 'The plan was driven with full intent.',
      approach: 'Driving towards targets, not away from mistakes.',
      present: 'Attention stayed on the next corner, not the lap time.',
      self: 'Attention stayed on their own driving.',
      acceptance: 'Setbacks didn’t snowball.',
    };
    const BAD = {
      clarity: 'Without specifics, sessions turn into laps rather than practice.',
      fitness: 'When the body tires, concentration goes with it.',
      body: 'Tension costs feel through the wheel.',
      commitment: 'Half-committed inputs are the slowest option.',
      approach: 'Driving not to make mistakes leaves margin everywhere.',
      present: 'Thinking about the result takes attention off the corner in front.',
      self: 'Attention on others is attention off the next corner.',
      acceptance: 'One bad moment can cost the whole session.',
    };
    const sp = (t) => (t ? ' ' + t : '');
    const pos = [], neg = [];
    ratedRows.forEach((r) => {
      const v = r.felt.filter((x) => x != null);
      const k = keyOf(r.point);
      const nm = r.point.name;
      const mn = Math.min(...v), mx = Math.max(...v);
      const seq = v.join(' → ');
      const monoUp = v.every((x, j) => j === 0 || x >= v[j - 1]);
      const monoDown = v.every((x, j) => j === 0 || x <= v[j - 1]);
      if (k === 'fitness') {
        if (r.avgFelt <= 3) neg.push({ s: 5 + (3 - r.avgFelt), t: `**Fitness is an issue** (${seq}). It won't change within a day, so it's a training job away from the track.${sp(BAD[k])}` });
        else if (v.length >= 2 && v[0] - v[v.length - 1] >= 2) neg.push({ s: 5, t: `**Fitness faded through the day** (${seq}).${sp(BAD[k])}` });
        if (v.length >= 2 && mn >= 4 && r.avgFelt >= 4.5) pos.push({ s: 4 + r.avgFelt, t: `**Fitness was a strength** (${mn === 5 ? '5 every session' : 'averaged ' + fmt(r.avgFelt)}).${sp(GOOD[k])}` });
        return;
      }
      if (v.length >= 2 && mn >= 4 && r.avgFelt >= 4.5) pos.push({ s: 4 + r.avgFelt, t: `**${nm} was a strength** (${mn === 5 ? '5 every session' : 'averaged ' + fmt(r.avgFelt)}).${sp(GOOD[k])}` });
      else if (v.length >= 2 && v[v.length - 1] - v[0] >= 2) pos.push({ s: 5 + (v[v.length - 1] - v[0]), t: `**${nm} improved through the day** (${seq})${monoUp ? ', steadily, session on session' : ''}. Whatever changed is worth keeping.` });
      const bigDrop = v.some((x, j) => j > 0 && v[j - 1] - x >= 2);
      if (v.length >= 3 && mx - mn >= 2 && !monoUp && !monoDown && bigDrop) neg.push({ s: 4 + (mx - mn), t: `**Inconsistent ${lc(nm)}** (${seq}). It came and went rather than building.${sp(BAD[k])}` });
      else if (v.length >= 2 && v[0] - v[v.length - 1] >= 2) neg.push({ s: 5 + (v[0] - v[v.length - 1]), t: `**${nm} dropped through the day** (${seq}).${sp(BAD[k])}` });
      else if (v.length >= 3 && mx - mn <= 1 && r.avgFelt <= 3.5 && v[v.length - 1] <= v[0]) neg.push({ s: 3.5 + (3.5 - r.avgFelt), t: `**${nm} didn't improve** (${seq}). It stayed put while other things moved, so it needs its own focus.${sp(BAD[k])}` });
      else if (r.avgFelt <= 2.5) neg.push({ s: 4 + (3 - r.avgFelt), t: `**Low ${lc(nm)}** (avg ${fmt(r.avgFelt)}).${sp(BAD[k])}` });
    });
    // Action plans: the core of "did the process work"
    fixed.forEach((st) => {
      const h = st.history.map((x) => levelLabel(x.level));
      pos.push({ s: 5, t: `**Turned feedback into action:** ${q(st.text)} ${h.length > 1 ? `went ${h.join(' → ')}` : 'was learned'}.` });
    });
    improving.forEach((st) => pos.push({ s: 3.5, t: `**Moving the right way:** ${q(st.text)} went ${st.history.map((x) => levelLabel(x.level)).join(' → ')}. Not there yet, but building.` }));
    plateauSteps.forEach((st) => neg.push({ s: 6.5, t: `**Same plan, no movement:** ${q(st.text)} was rated ${st.history.length} times and stayed at Developed every time. Repeating a step that isn't moving is laps, not practice: change the approach or make it smaller.` }));
    stuck.forEach((st) => neg.push({ s: 6, t: `**${q(st.text)} didn't improve** (${st.history.map((x) => levelLabel(x.level)).join(' → ')}). It was meant to get better and didn't, so either the step needs changing or it needs more focus.` }));
    open.filter((st) => !stuck.includes(st)).forEach((st) => neg.push({ s: 4.5, t: `**${q(st.text)} hasn't landed** (${levelLabel(st.last).toLowerCase()}). ${st.last === 1 ? 'It was never tried, so it may not have been the right step or was one too many.' : 'Tried but not executed: it may need breaking into a smaller step.'}` }));
    if (repeatedCoach) neg.push({ s: 5 + repeatedCoach.idx.length, t: `**The coach flagged ${repeatedCoach.name} in ${repeatedCoach.idx.length} sessions** (${list(repeatedCoach.idx.map((i) => label(sessions[i])))}). A repeated note means it isn't sticking yet.` });
    if (agreed.length >= 2) pos.push({ s: 4, t: `**Reading their own driving well:** driver and coach independently flagged the same issue in ${agreed.length} sessions (${list(agreed.map((a) => label(sessions[a.i])))}).` });
    const acts = words.filter((w) => w.src === 'action');
    const avoidN = acts.filter((w) => isAvoid(w.text)).length;
    if (avoidN >= 2) neg.push({ s: 4.5, t: `**${avoidN} action steps were written as “don't” or “avoid”.** Goals phrased as things to avoid make drivers picture the mistake.` });
    // Results as growth: one combined bullet (position + gap to the leader), only when it shows progression.
    const res = sessions.filter((s) => s.details?.position || s.details?.gapP1 != null);
    if (res.length >= 2) {
      const ps = res.map((s) => s.details.position || null), gs = res.map((s) => s.details.gapP1 ?? null);
      const pv = ps.filter((v) => v != null), gv = gs.filter((v) => v != null);
      const everyP = pv.length >= 2 && pv.every((v, j) => j === 0 || v <= pv[j - 1]) && pv[pv.length - 1] < pv[0];
      const everyG = gv.length >= 2 && gv.every((v, j) => j === 0 || v <= gv[j - 1]) && gv[gv.length - 1] < gv[0];
      const netP = pv.length >= 2 && pv[pv.length - 1] < pv[0];
      const netG = gv.length >= 2 && gv[gv.length - 1] < gv[0];
      const pTxt = pv.length >= 2 ? `P${pv[0]} → P${pv[pv.length - 1]}` : '';
      const gTxt = gv.length >= 2 ? `${gap(gv[0])} → ${gap(gv[gv.length - 1])} to the leader` : '';
      const nums = [pTxt, gTxt].filter(Boolean).join(', ');
      if ((everyP || !pv.length) && (everyG || !gv.length) && (everyP || everyG))
        pos.push({ s: 5.5, t: `**Built through the day:** improved ${everyP && everyG ? 'position and gap to the leader' : everyP ? 'position' : 'gap to the leader'} every session (${nums}). The work between sessions is showing on track.` });
      else if ((netP || !pv.length) && (netG || !gv.length) && (netP || netG))
        pos.push({ s: 4.5, t: `**Finished stronger than it started:** ${netP && netG ? 'better position and closer to the leader' : netP ? 'better position' : 'closer to the leader'} by the end (${nums}), though not every session moved forward.` });
    }
    const takeaways = {
      // Weak positives are left out rather than padded in.
      positives: pos.filter((x) => x.s >= 4).sort((a, b) => b.s - a.s).slice(0, 3).map((x) => x.t),
      learning: neg.sort((a, b) => b.s - a.s).slice(0, 3).map((x) => x.t),
    };

    /* =====================================================================
     * 2. Mental-performance insights
     * ===================================================================== */
    const insights = [];
    const ev = (arr, k = 3) => arr.slice(0, k).map((w) => ({ text: w.text, at: w.at }));
    const words_ = (rx) => driverWords.filter((w) => w.src !== 'action' && rx.test(w.text));

    // The mental points, found by key (or by name for older/custom data).
    const byKey = (key, rx) => allPoints.find((p) => p.key === key) || allPoints.find((p) => rx.test(p.name));
    const MP = {
      clarity: byKey('clarity', /clarity/i),
      fitness: byKey('fitness', /fitness/i),
      body: byKey('body', /body/i),
      commitment: byKey('commitment', /commit/i),
      approach: byKey('approach', /approach|mistake|fear/i),
      self: byKey('self', /focus on self|compar/i),
      acceptance: byKey('acceptance', /accept|uncontrol/i),
      present: byKey('present', /present|moment/i),
    };
    /** avg, lowest value and where, biggest decline across the day. */
    function stat(p) {
      if (!p) return null;
      const v = sessions.map((s, i) => ({ x: s.reflection?.ratings?.[p.id], i })).filter((o) => o.x != null);
      if (!v.length) return null;
      const low = v.reduce((a, b) => (b.x < a.x ? b : a));
      let drop = 0;
      v.forEach((a, j) => v.slice(j + 1).forEach((b) => (drop = Math.max(drop, a.x - b.x))));
      return { avg: avg(v.map((o) => o.x)), min: low.x, minIdx: low.i, minAt: label(sessions[low.i]), drop, n: v.length };
    }
    const weak = (st) => st && (st.avg <= 2.5 || st.min <= 1 || st.drop >= 2);
    const strong = (st) => st && st.n >= 2 && st.avg >= 4.3;
    const ratedLine = (p, st) =>
      `${p.name} averaged ${fmt(st.avg)}` + (st.n > 1 && st.min < st.avg - 0.4 ? `, dipping to ${st.min} in ${the(st.minAt)}` : '') + (st.drop >= 2 ? ` (a drop of ${st.drop} within the day)` : '') + '. ';
    const wt = (st, extra = 0) => 3 + (3 - st.avg) * 3 + st.drop + extra;

    const avoidActs = actions.filter((w) => isAvoid(w.text));
    const avoidHeavy = avoidActs.length >= 2 || (actions.length && avoidActs.length / actions.length >= 0.3 && avoidActs.length);
    const rewriteCue = 'Rewrite every action step as a “do” before going out. Say what you will do, not what you won’t (e.g. “brake at the 50 board”, not “don’t brake late”).';

    // Approach focus, cross-checked with how the action plans are worded.
    const sA = stat(MP.approach);
    if (weak(sA)) {
      insights.push({
        type: 'watch', key: 'approach', weight: wt(sA, avoidActs.length * 1.5),
        title: 'Driving to avoid, not to achieve',
        body: ratedLine(MP.approach, sA) +
          (avoidActs.length ? `The action plans show the same thing: ${avoidActs.length} of ${actions.length} steps were written as things to avoid. ` : '') +
          'To avoid a mistake, the brain first has to picture it. Drivers then get tighter, brake earlier and leave margin everywhere. Changing how the goal is written is the first step.',
        evidence: ev(avoidActs), cue: rewriteCue,
      });
    } else if (avoidHeavy) {
      insights.push({
        type: 'watch', key: 'approach-mismatch', weight: 5 + avoidActs.length,
        title: 'Says “approach”, writes “avoid”',
        body: (sA ? `Approach focus was rated ${fmt(sA.avg)}, but ` : '') +
          `${avoidActs.length} of ${actions.length} action steps were written as things not to do. How a goal is written shapes what the driver pictures on track. This is worth catching before it becomes a habit.`,
        evidence: ev(avoidActs), cue: rewriteCue,
      });
    } else if (strong(sA)) {
      insights.push({ type: 'strength', key: 'approach+', weight: 2, title: 'Chasing what to do', body: ratedLine(MP.approach, sA) + 'The driver is going after targets, not avoiding mistakes. That is where commitment and lap time come from.', evidence: [] });
    }

    // Focus on self
    const sS = stat(MP.self);
    if (weak(sS)) {
      const low = sessions[sS.minIdx];
      const behind = low?.details?.gapTeammate > 0 ? ` In ${the(sS.minAt)}, the lowest-rated session, the driver was also ${low.details.gapTeammate.toFixed(2)}s behind the teammate. Comparing tends to get louder when you're behind.` : '';
      insights.push({
        type: 'watch', key: 'self', weight: wt(sS),
        title: 'Attention on others',
        body: ratedLine(MP.self, sS) + "Comparing to teammates or rivals splits attention. Part of the brain is watching them instead of the next braking point. Their times are for the debrief, not the cockpit." + behind,
        evidence: ev(words_(/teammate|others?|compar\w*|beat|faster than|quicker than|P\d/i)),
        cue: 'Decide before going out what you will judge the session on. Make it something only you control, and ignore everyone else’s times until the debrief.',
      });
    } else if (strong(sS)) {
      insights.push({ type: 'strength', key: 'self+', weight: 1, title: 'Own race, own plan', body: ratedLine(MP.self, sS) + 'Attention stayed on the driver’s own job, not on others.', evidence: [] });
    }

    // Acceptance of uncontrollables, plus carry-over into the next session
    const sU = stat(MP.acceptance);
    if (weak(sU)) {
      const i = sU.minIdx;
      const before = sessions.slice(0, i).reverse().find((s) => avgRating(s) != null);
      const after = sessions.slice(i + 1).find((s) => avgRating(s) != null);
      const carried = before && after && avgRating(after) < avgRating(before) - 0.3;
      insights.push({
        type: 'watch', key: 'acceptance', weight: wt(sU, carried ? 2 : 0),
        title: 'Spiralling after setbacks',
        body: ratedLine(MP.acceptance, sU) +
          (carried ? `The session after it (${label(after)}) also scored lower than ${label(before)}, so it looks like it carried over. ` : '') +
          'When something goes wrong (a mistake, contact, traffic, a red flag), the next few corners decide whether it costs one corner or the whole session.',
        evidence: ev(words_(/frustrat\w*|angry|annoy\w*|went wrong|bad luck|unlucky|ruined|lost (my )?(head|focus)|after (a|the|that|my) (mistake|error|spin|off)/i)),
        cue: 'Have a reset ready. If something goes wrong: one long breath out on the next straight, your cue word, then drive the next corner only.',
      });
    } else if (strong(sU)) {
      insights.push({ type: 'strength', key: 'acceptance+', weight: 1, title: 'Moves on quickly', body: ratedLine(MP.acceptance, sU) + 'Setbacks didn’t snowball. That resilience is worth a lot over a race weekend.', evidence: [] });
    }

    // Present focus (1 = on the result, 5 = on what to do right now)
    const sPr = stat(MP.present);
    if (weak(sPr)) {
      insights.push({
        type: 'watch', key: 'present', weight: wt(sPr),
        title: 'Thinking about the result',
        body: ratedLine(MP.present, sPr) + "When attention goes to the lap time or the position, it isn't on the corner in front. Results come from the process, not the other way round.",
        evidence: ev(words_(RX.outcome)),
        cue: 'Pick one thing to do in the next corner, and only that. If your mind goes to the lap time, bring it back to that corner.',
      });
    } else if (strong(sPr)) {
      insights.push({ type: 'strength', key: 'present+', weight: 1, title: 'In the moment', body: ratedLine(MP.present, sPr) + 'Attention stayed on what to do right now, not on the result.', evidence: [] });
    }

    // Body feeling
    const sB = stat(MP.body);
    if (weak(sB)) {
      insights.push({
        type: 'watch', key: 'body', weight: wt(sB),
        title: 'Tension in the body',
        body: ratedLine(MP.body, sB) + 'Physical tension is often the first sign of nerves. Tight hands and shoulders mean less feel through the wheel and slower reactions.',
        evidence: ev(words_(/tight|tense|tension|nerv\w*|grip\w*|stiff|anxious/i)),
        cue: 'On the out-lap, check your grip and shoulders, and breathe out slowly before the first flying lap.',
      });
    }

    // Commitment
    const sC = stat(MP.commitment);
    if (weak(sC)) {
      insights.push({
        type: 'watch', key: 'commitment', weight: wt(sC),
        title: 'Plan not fully committed to',
        body: ratedLine(MP.commitment, sC) + 'The intent was there but not executed fully. That usually comes from doubt about whether the step will work, and half-committing is the slowest option.',
        evidence: ev(words_(/hesitat\w*|held back|holding back|cautious|careful|lifted|bottled|unsure/i)),
        cue: 'Pick the one step you believe in most and commit to it fully for the first five laps, whatever the stopwatch says.',
      });
    } else if (strong(sC)) {
      insights.push({ type: 'strength', key: 'commit+', weight: 1, title: 'High commitment', body: ratedLine(MP.commitment, sC) + 'The plan was driven with full intent. That is the foundation the rest is built on.', evidence: [] });
    }

    // Clarity
    const sL = stat(MP.clarity);
    if (weak(sL)) {
      insights.push({
        type: 'watch', key: 'clarity', weight: wt(sL),
        title: 'Going out without a clear plan',
        body: ratedLine(MP.clarity, sL) + 'Without specifics, a session becomes laps rather than practice. Everything else (commitment, approach focus) depends on knowing exactly what you are working on.',
        evidence: [],
        cue: 'Before every session, say the plan out loud in one sentence: where on track, and what you will do there.',
      });
    }

    // Fitness (optional point): physical, so it's a note rather than a mental watch
    const sF = stat(MP.fitness);
    if (weak(sF)) {
      insights.push({ type: 'note', key: 'fitness', weight: wt(sF) - 2, title: 'Physical limit', body: ratedLine(MP.fitness, sF) + 'When the body tires, concentration and precision go with it, and it can look like a mental problem when it isn’t.', evidence: ev(words_(/tired|fatigue\w*|arms|neck|fitness|exhaust\w*/i)), cue: 'Note when in the session it fades. That decides whether the fix is fitness work or pacing within the session.' });
    }

    // Custom points the user added: flag the low ones plainly.
    perPoint
      .filter((r) => !Object.values(MP).includes(r.point))
      .forEach((r) => {
        const st = stat(r.point);
        if (weak(st)) insights.push({ type: 'note', key: 'custom-' + r.point.id, weight: wt(st) - 1, title: `${r.point.name} was low`, body: ratedLine(r.point, st) + `The 1 looks like: “${r.point.desc1}”`, evidence: [] });
      });

    // Pressure response: competitive vs practice sessions
    const trend = ratedSessions.length >= 3 ? avgRating(ratedSessions[ratedSessions.length - 1]) - avgRating(ratedSessions[0]) : 0;
    const comp = Math.abs(trend) >= 1 ? [] : reflected.filter((s) => /qualif|heat|final|race/i.test(s.sessionType));
    const prac = reflected.filter((s) => /practice/i.test(s.sessionType));
    if (comp.length && prac.length) {
      const a1 = avg(prac.map(avgRating)), a2 = avg(comp.map(avgRating));
      if (a1 != null && a2 != null && a1 - a2 >= 0.7) {
        insights.push({ type: 'watch', key: 'pressure', weight: 5, title: 'Process drops when it counts', body: `Process scores averaged ${fmt(a1)} in practice but ${fmt(a2)} in competitive sessions. The driving doesn't change between them; the pressure does. That gap is a mental skill, and it can be trained.`, evidence: [], cue: 'Run the exact same pre-session routine for practice and race sessions, so a race feels like any other run.' });
      } else if (a1 != null && a2 != null && a2 - a1 >= 0.7) {
        insights.push({ type: 'strength', key: 'pressure+', weight: 2, title: 'Rises to the occasion', body: `Process scores were higher in competitive sessions (${fmt(a2)}) than in practice (${fmt(a1)}). Pressure seems to sharpen rather than tighten. The risk is under-using practice, so drive practice with the same intent.`, evidence: [] });
      }
    }

    // Trajectory through the day
    if (ratedSessions.length >= 3) {
      const r1 = avgRating(ratedSessions[0]), r2 = avgRating(ratedSessions[ratedSessions.length - 1]);
      const fitDrop = sF && sF.drop >= 2;
      if (r2 - r1 <= -1) {
        insights.push({ type: 'watch', key: 'fade', weight: fitDrop ? 9 : 4, title: fitDrop ? 'Faded through the day: physical first' : 'Faded through the day', body: `Process scores dropped from ${fmt(r1)} to ${fmt(r2)}. ` + (fitDrop ? 'Fitness dropped with them, so the other drops (tension, commitment, focus) most likely follow the body tiring rather than being separate mental problems.' : 'Fitness held up, so this looks mental: frustration carried over, or no real reset between sessions.'), evidence: [], cue: fitDrop ? 'Fix the body first: a fitness block, and shorter runs until it is built. Then see which mental flags are still there.' : 'Build a 10-minute reset between sessions: water, away from the data, then one cue for the next run.' });
      } else if (r2 - r1 >= 1) {
        insights.push({ type: 'strength', key: 'build', weight: 2, title: 'Built into the day', body: `Process scores rose from ${fmt(r1)} to ${fmt(r2)}. The plan-review-adjust loop is working; ${name === 'The driver' ? 'the driver is' : name + ' is'} learning within the day, not just between events.`, evidence: [] });
      }
    }

    // Easier to name faults than strengths
    const noStrength = reflected.filter((s) => !s.reflection.wentWell && s.reflection.notMaximised);
    if (noStrength.length >= 2) {
      insights.push({ type: 'note', key: 'critic', weight: 3, title: 'Quick to find faults, slow to name strengths', body: `In ${noStrength.length} reflections the driver wrote what went wrong but nothing that went right. Confidence comes from knowing exactly what works, so naming strengths is part of the job.`, evidence: [], cue: 'Start every reflection with one specific thing that worked before writing anything else.' });
    }

    // Follow-through behaviour
    const notTried = stepList.filter((st) => st.history.some((h) => h.level === 1));
    const struggled = stepList.filter((st) => st.history.some((h) => h.level === 2));
    if (notTried.length >= 2 || (followTotal && followCounts[0] / followTotal >= 0.3 && notTried.length)) {
      insights.push({ type: 'watch', key: 'nottried', weight: 4 + notTried.length, title: 'Plans not being attempted', body: `${notTried.length} action step${notTried.length === 1 ? ' was' : 's were'} not even tried. That usually means too many steps to hold in mind, or steps that weren't the driver's own idea. Fewer steps, owned by the driver, get done.`, evidence: notTried.map((st) => ({ text: st.text, at: 'Not tried' })), cue: 'Go out with one action step, chosen by you, and repeat it to yourself on the out-lap.' });
    } else if (struggled.length >= 2) {
      insights.push({ type: 'note', key: 'struggled', weight: 3, title: 'Trying, not yet executing', body: `${struggled.length} steps were attempted but not done well. The intent is there; the skill isn't automatic yet. That calls for smaller steps or rehearsal, not more effort.`, evidence: struggled.map((st) => ({ text: st.text, at: 'Struggled' })), cue: 'Visualise the step for three laps in your head before you go out.' });
    }
    if (fixed.length && followTotal && followCounts[3] / followTotal >= 0.5) {
      insights.push({ type: 'strength', key: 'execution', weight: 2, title: 'Strong follow-through', body: 'More than half of the action steps were learned. Plans from the analysis are turning into behaviour on track. That is the whole loop working.', evidence: fixed.map((st) => ({ text: st.text, at: 'Learned' })) });
    }

    /* ----- "Could be related": link a mental flag to what was said about the driving.
     * Only when the same session has both a low rating (≤ 3) on that point and a matching
     * driving description, so the link is grounded, and always phrased as a possibility. */
    const LINKS = {
      approach: { p: MP.approach, rx: /brak\w* (?:(?:too|a bit|slightly|bit) )*early|early brak\w*|\blift\w*|margin|cautious|careful|held back|holding back|under-?driv\w*/i, text: 'Braking early, lifting or leaving margin can be the physical side of driving not to make mistakes.' },
      commitment: { p: MP.commitment, rx: /\blift\w*|hesitat\w*|brak\w* (?:(?:too|a bit|slightly|bit) )*early|half[- ]commit\w*|not commit\w*|bottled/i, text: 'Lifting or braking early is often what low commitment looks like on the stopwatch.' },
      present: { p: MP.present, rx: /over-?push\w*|over-?driv\w*|trying too hard|forc\w*|too aggressive|chasing/i, text: 'Over-driving and forcing the car is a common sign of chasing a lap time instead of driving the corner in front.' },
      self: { p: MP.self, rx: /traffic|big group|racing (?:others|in practice)|slipstream|\btow\b|following|behind (?:many|other)|track position\w*/i, text: 'Getting caught racing others in practice often comes from watching them instead of running your own programme.' },
      acceptance: { p: MP.acceptance, rx: /after (?:a|the|that|my) (?:mistake|error|spin|off)|kept making|lost (?:it|laps)|messy|one mistake/i, text: 'Mistakes that come in clusters are often one moment that wasn’t let go.' },
      body: { p: MP.body, rx: /hands|jerky|tight|aggressive (?:steering|inputs)|smooth\w*/i, text: 'Tension often shows up in the hands: aggressive or jerky inputs can come from a tight body.' },
    };
    const linkSrc = new Set(['felt-notmax', 'an-improve', 'coach-poor', 'coach-fb']);
    insights.forEach((ins) => {
      const L = LINKS[ins.key] || (ins.key === 'approach-mismatch' ? LINKS.approach : null);
      if (!L || !L.p) return;
      const hits = words.filter((w) => linkSrc.has(w.src) && L.rx.test(w.text) && (w.s.reflection?.ratings?.[L.p.id] ?? 5) <= 3);
      if (hits.length) ins.link = { text: L.text, evidence: hits.slice(0, 2).map((w) => ({ text: w.text, at: w.at + (w.src.startsWith('coach') ? ' · coach' : '') })) };
    });

    if (flatDay || plateauSteps.length >= 2) {
      insights.push({ type: 'watch', key: 'plateau', weight: 6, title: 'Holding pattern', body: `${flatDay ? 'Same ratings and the same pace all day. ' : ''}${plateauSteps.length ? `${plateauSteps.length === 1 ? q(plateauSteps[0].text) + ' was' : plateauSteps.length + ' action steps were'} set again and again and stayed at Developed. ` : ''}Nothing went wrong, but nothing moved. A plateau like this usually means the plan has gone stale, not the driver.`, evidence: plateauSteps.slice(0, 2).map((st) => ({ text: st.text, at: `Developed × ${st.history.length}` })), cue: 'Change one thing on purpose: a new reference point, a different line or a smaller step, and judge it after one run.' });
    }
    insights.sort((a, b) => (a.type === b.type ? b.weight - a.weight : a.type === 'watch' ? -1 : b.type === 'watch' ? 1 : a.type === 'note' ? -1 : 1));
    // Keep it actionable: at most 3 Watch cards (the rest become Notes), 3 Notes and 2 Strengths.
    {
      let w = 0;
      insights.forEach((x) => { if (x.type === 'watch' && ++w > 3) x.type = 'note'; });
      insights.sort((a, b) => (a.type === b.type ? b.weight - a.weight : a.type === 'watch' ? -1 : b.type === 'watch' ? 1 : a.type === 'note' ? -1 : 1));
      const cap = { watch: 3, note: 3, strength: 2 }, seen = { watch: 0, note: 0, strength: 0 };
      const kept = insights.filter((x) => ++seen[x.type] <= cap[x.type]);
      insights.length = 0;
      insights.push(...kept);
    }
    // Everything is kept for patterns over time; the summary shows only the 3 most definitive.
    const allInsights = [...insights];
    insights.length = Math.min(insights.length, 3);

    /** The latest management point (from the last plan or coach feedback that has one). */
    function managementFocus() {
      for (let i = sessions.length - 1; i >= 0; i--) {
        const a = sessions[i].analysis || {}, c = sessions[i].coach || {};
        const fb = (c.feedback || []).filter(Boolean), ac = (a.actions || []).filter(Boolean);
        const hit = fb.map((t, j) => ({ t, k: kindAt(c.feedback, c.feedbackKinds, j), who: 'coach' })).concat(ac.map((t, j) => ({ t, k: kindAt(a.actions, a.actionKinds, j), who: 'driver' }))).find((x) => x.k === 'mgmt');
        if (hit) return { title: hit.t, body: `Set by the ${hit.who} after ${label(sessions[i])}. How the session is run, not how the car is driven.` };
      }
      return null;
    }

    /* =====================================================================
     * 3. Next time out: one technical, one mental
     * ===================================================================== */
    // Technical: a thread only counts if it came up in 2+ separate sessions.
    // Otherwise, use where the day finished: the latest plan, not yet tested on track.
    const problemSrc = new Set(['felt-notmax', 'an-improve', 'coach-poor', 'coach-fb', 'action']);
    const tally = new Map();
    // Breathing, relaxing and routines are mental cues, not technical themes
    const mentalCue = /\b(breath\w*|relax\w*|loose|calm|routine|reset)\b/i;
    // Only technical lines count: management and mental items are not driving technique
    const kindOfLine = (w) => { if (w.src === 'action') { const a = w.s.analysis || {}; const i = (a.actions || []).indexOf(w.text); return i >= 0 ? kindAt(a.actions, a.actionKinds, i) : guessKind(w.text); } if (w.src === 'coach-fb') { const c = w.s.coach || {}; const i = (c.feedback || []).indexOf(w.text); return i >= 0 ? kindAt(c.feedback, c.feedbackKinds, i) : guessKind(w.text); } return 'tech'; };
    words.filter((w) => problemSrc.has(w.src) && !mentalCue.test(w.text) && kindOfLine(w) === 'tech').forEach((w) => {
      const { places, skills } = themesIn(w.text);
      const keys = places.length && skills.length ? places.flatMap((p) => skills.map((k) => `${k} in ${placeName(p)}`)) : places.length ? places.map(placeName) : skills;
      const si = sessions.indexOf(w.s);
      keys.forEach((k) => {
        if (!tally.has(k)) tally.set(k, { key: k, sess: new Set(), sources: new Set(), quotes: [] });
        const t = tally.get(k);
        t.sess.add(si);
        t.sources.add(w.src.startsWith('coach') ? 'coach' : 'driver');
        t.quotes.push(w);
      });
    });
    const fixedText = fixed.map((st) => st.text.toLowerCase()).join(' | ');
    const ranked = [...tally.values()]
      .filter((t) => t.sess.size >= 2 && !fixedText.includes(t.key.split(' in ').pop().toLowerCase()))
      .sort((a, b) => b.sess.size - a.sess.size || Math.max(...b.sess) - Math.max(...a.sess) || (b.key.includes(' in ') ? 1 : 0) - (a.key.includes(' in ') ? 1 : 0));
    let technical = null;
    const top = ranked[0];
    if (top) {
      const idx = [...top.sess].sort((a, b) => a - b);
      const best = [...top.quotes].reverse().find((w) => w.src === 'coach-fb') || [...top.quotes].reverse().find((w) => w.src === 'action') || top.quotes[top.quotes.length - 1];
      technical = {
        title: top.key.charAt(0).toUpperCase() + top.key.slice(1),
        body: `This came up in ${idx.length} of ${n} sessions (${list(idx.map((i) => label(sessions[i])))}), from the ${list([...top.sources])}. A theme that keeps coming back is the one to own next time out.`,
        anchor: best.text,
      };
    } else if (stuck.length) {
      const st = stuck[0];
      technical = {
        title: st.text,
        body: `This was an action step meant to improve, and it didn't (${st.history.map((x) => levelLabel(x.level)).join(' → ')}). Before adding anything new, decide: keep it as the main job, or change the step so it's easier to execute.`,
        anchor: null,
      };
    } else {
      // Where the day finished: last session with a coach note or action plan
      const lastI = sessions.map((s, i) => ((s.coach?.feedback || []).some(Boolean) || (s.analysis?.actions || []).some(Boolean) ? i : -1)).filter((i) => i >= 0).pop();
      if (lastI != null) {
        const s = sessions[lastI];
        const cf = (s.coach?.feedback || []).filter(Boolean);
        const ac = (s.analysis?.actions || []).filter(Boolean);
        const agree = agreed.find((a) => a.i === lastI);
        technical = {
          title: cf[0] || ac[0],
          body: `No technical theme ran through the whole day, so start from where it finished. This was set after ${the(label(s))} by ${cf.length && ac.length ? (agree ? 'the coach, and the driver reached the same conclusion' : 'the coach and the driver') : cf.length ? 'the coach' : 'the driver'}. It hasn't been tested on track yet.`,
          anchor: cf[0] && ac[0] ? ac[0] : null,
        };
      } else if (open.length) {
        technical = { title: open[0].text, body: `This action step is still ${levelLabel(open[0].last).toLowerCase()} after today. Carry it over as the single technical priority.`, anchor: null };
      }
    }

    // Mental: the top "watch" insight's cue, or a strength-based one.
    const topWatch = insights.find((i) => i.type === 'watch' && i.cue) || insights.find((i) => i.type === 'note' && i.cue);
    const mental = topWatch
      ? { title: topWatch.title, body: topWatch.cue }
      : insights.find((i) => i.type === 'strength')
      ? { title: 'Keep the routine', body: 'Nothing in today’s data points to a mental block. Repeat what worked: the same preparation, the same cues.' }
      : null;

    /* =====================================================================
     * 4. Session-by-session guide
     * ===================================================================== */
    let prevRated = null;
    let prevPaced = null;
    const guide = sessions.map((s, i) => {
      const fu = s.reflection?.followUp;
      const from = fu ? Store.session(fu.fromSessionId) : null;
      const ratingDeltas = {};
      if (s.reflection && prevRated) {
        Object.keys(s.reflection.ratings || {}).forEach((pid) => {
          const a = prevRated.reflection.ratings?.[pid];
          if (a != null) ratingDeltas[pid] = s.reflection.ratings[pid] - a;
        });
      }
      const gapDelta = s.details?.gapP1 != null && prevPaced ? s.details.gapP1 - prevPaced.details.gapP1 : null;
      const item = {
        s,
        comingIn: fu ? { from, items: fu.items } : null,
        ratingDeltas,
        ratingsVs: s.reflection && prevRated ? label(prevRated) : null,
        gapDelta,
        gapVs: gapDelta != null ? label(prevPaced) : null,
      };
      if (s.reflection) prevRated = s;
      if (s.details?.gapP1 != null) prevPaced = s;
      return item;
    });

    return {
      day,
      sessions,
      labels: sessions.map((s, i) => `S${i + 1}`),
      perPoint,
      stepList,
      planSteps,
      fixed,
      stuck,
      takeaways,
      runPlan,
      runRows,
      followCounts,
      // The feedback-mix line goes last, once the mental read is known
      paragraph: [paragraph, kindMixSentence(mix, insights.find((i) => i.type === 'watch' && !/^(fade|plateau|nottried|struggled)$/.test(i.key))?.title)].filter(Boolean).join(' '),
      mix,
      allInsights,
      insights,
      nextFocus: { technical, mental, management: managementFocus() },
      trackMemory: trackMemory(dayId),
      guide,
      reflectedCount: reflected.length,
      analysedCount: analysed.length,
      coachedCount: coached.length,
    };
  }

  /**
   * The driver across events: how this day compares with the ones before it.
   * Looks at up to the last 5 earlier days that have entries.
   */
  function profile(dayId) {
    const all = Store.days().slice().reverse(); // oldest first
    const idx = all.findIndex((d) => d.id === dayId);
    const hasData = (d) => Store.sessionsForDay(d.id).some((s) => s.reflection || s.coach || s.analysis);
    const prior = all.slice(0, idx).filter(hasData).slice(-5);
    const today = build(dayId);
    const before = prior.map((d) => build(d.id));
    const out = { count: before.length, lines: [], points: [], recurring: [], fresh: [], resolved: [], follow: null };
    if (!before.length) return out;

    // Process points: today vs the average of earlier events
    const pts = Store.points();
    pts.forEach((p) => {
      const t = today.perPoint.find((r) => r.point.id === p.id)?.avgFelt ?? null;
      const prev = before.map((b) => b.perPoint.find((r) => r.point.id === p.id)?.avgFelt).filter((v) => v != null);
      if (t == null && !prev.length) return;
      const pa = avg(prev);
      out.points.push({ point: p, today: t, before: pa, n: prev.length, delta: t != null && pa != null ? t - pa : null, series: [...prev, t] });
    });

    // Long-run strengths and work-ons (need 3+ events with ratings, today included)
    const longRun = out.points
      .map((r) => ({ ...r, vals: r.series.filter((v) => v != null) }))
      .filter((r) => r.vals.length >= 3);
    const strengths = longRun.filter((r) => r.vals.every((v) => v >= 4));
    const workons = longRun.filter((r) => r.vals.filter((v) => v <= 3.2).length >= Math.ceil(r.vals.length * 0.6));
    if (strengths.length) out.lines.push(`**Consistent strength:** ${list(strengths.map((r) => `${r.point.name} (${fmt(avg(r.vals))} across ${r.vals.length} events)`))}.`);
    workons.sort((a, b) => avg(a.vals) - avg(b.vals)).splice(2);
    if (workons.length) out.lines.push(`**Recurring work-on:** ${list(workons.map((r) => `${r.point.name} (low at ${r.vals.filter((v) => v <= 3.2).length} of ${r.vals.length} events)`))}.`);
    const movers = out.points.filter((r) => r.delta != null && Math.abs(r.delta) >= 1).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 2);
    movers.forEach((r) => out.lines.push(`**${r.point.name} ${r.delta > 0 ? 'up' : 'down'}** on previous events (${fmt(r.before)} → ${fmt(r.today)}).`));

    // Mental-performance flags: recurring, new, resolved (only when today was reflected on)
    out.todayRated = today.reflectedCount > 0;
    if (!out.todayRated) return out;
    const flags = (b) => new Map(b.allInsights.filter((i) => i.type !== 'strength').map((i) => [i.key.replace('-mismatch', ''), i.title]));
    const todayF = flags(today);
    const beforeF = before.map(flags);
    todayF.forEach((title, key) => {
      const times = beforeF.filter((m) => m.has(key)).length;
      if (times) out.recurring.push({ title, times: times + 1, of: before.length + 1 });
      else out.fresh.push({ title });
    });
    const seenBefore = new Map();
    beforeF.forEach((m) => m.forEach((title, key) => seenBefore.set(key, { title, times: (seenBefore.get(key)?.times || 0) + 1 })));
    seenBefore.forEach((v, key) => {
      if (v.times >= 2 && !todayF.has(key)) out.resolved.push(v);
    });

    // Follow-through over time
    const rate = (b) => {
      const tot = b.followCounts.reduce((x, y) => x + y, 0);
      return tot ? b.followCounts[3] / tot : null;
    };
    const prevRates = before.map(rate).filter((v) => v != null);
    const tr = rate(today);
    if (tr != null && prevRates.length) out.follow = { today: tr, before: avg(prevRates) };
    return out;
  }

  /**
   * Event summary: the big picture across all of an event's days
   * (a race weekend or a multi-day test). Built from each day's summary.
   */
  function eventBuild(eventId) {
    const ev = Store.event(eventId);
    const days = Store.daysForEvent(eventId);
    const name = (Store.profile().name || '').split(' ')[0] || 'The driver';
    const B = days.map((d) => build(d.id));
    const n = days.length;
    const dayName = (i) => `Day ${i + 1}`;
    const P = [];

    /* ----- What they worked on: follow-through per day, and steps carried across days ----- */
    const work = (() => {
      const perDay = B.map((b) => {
        const counts = [0, 0, 0, 0];
        b.planSteps.forEach((p) => p.levels.forEach((l) => { if (l) counts[l - 1]++; }));
        const rated = counts.reduce((x, y) => x + y, 0);
        return { steps: b.planSteps.length, counts, rated, learned: rated ? Math.round((counts[3] / rated) * 100) : null };
      });
      const byKey = new Map();
      B.forEach((b, i) => b.planSteps.forEach((p) => {
        const e = byKey.get(p.key) || { text: p.text, days: new Array(n).fill(null) };
        e.days[i] = [...p.levels].reverse().find(Boolean) || 0; // 0 = planned that day, not rated
        byKey.set(p.key, e);
      }));
      const onDays = (e) => e.days.filter((v) => v != null).length;
      const carried = [...byKey.values()].filter((e) => onDays(e) >= 2).sort((a, b) => onDays(b) - onDays(a)).slice(0, 6);
      return { perDay, carried };
    })();

    /* ----- Process by day ----- */
    const grid = Store.points()
      .map((p) => {
        const vals = B.map((b) => b.perPoint.find((r) => r.point.id === p.id)?.avgFelt ?? null);
        return { point: p, vals, avg: avg(vals) };
      })
      .filter((r) => r.vals.some((v) => v != null));
    const dayAvg = B.map((b) => avg(b.perPoint.map((r) => r.avgFelt)));
    const dv = dayAvg.map((v, i) => ({ v, i })).filter((x) => x.v != null);

    /* ----- Overview ----- */
    const types = [...new Set(days.map((d) => d.dayType))];
    const nWord = ordinalSessions(n);
    const ofN = (k) => (k === n ? (n === 2 ? 'both days' : `all ${n} days`) : `${k} of the ${n} days`);
    const kind = !n ? 'new event' : types.includes('race') ? (n > 1 ? `${nWord}-day race weekend` : 'race day') : n > 1 ? `${nWord}-day test` : 'test day';
    let tone = '';
    const all = avg(dv.map((x) => x.v));
    if (dv.length >= 2 && dv[dv.length - 1].v - dv[0].v >= 0.5) tone = 'building';
    else if (dv.length >= 2 && dv[0].v - dv[dv.length - 1].v >= 0.5) tone = 'fading';
    else if (all != null) tone = all >= 4 ? 'strong' : all < 2.8 ? 'tough' : 'up-and-down';
    const evConds = conditionsPhrase(days.flatMap((d) => Store.sessionsForDay(d.id).map((x) => x.details?.conditions)));
    P.push(`${tone ? (tone === 'up-and-down' ? 'An up-and-down' : 'A ' + tone) : 'A'} ${kind}${evConds} for ${name}${tone === 'building' ? ', with the process stronger by the end' : tone === 'fading' ? ', with the process slipping by the end' : ''}.`);
    if (grid.length) {
      const sorted = [...grid].sort((a, b) => b.avg - a.avg);
      let s = `Across the event they were strongest on ${lc(sorted[0].point.name)}`;
      if (sorted.length > 1 && sorted[sorted.length - 1].avg < sorted[0].avg) s += ` and weakest on ${lc(sorted[sorted.length - 1].point.name)}`;
      const movers = grid
        .map((r) => { const v = r.vals.filter((x) => x != null); return { r, d: v.length >= 2 ? v[v.length - 1] - v[0] : 0, v }; })
        .filter((m) => Math.abs(m.d) >= 1)
        .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0];
      if (movers) s += `, while ${lc(movers.r.point.name)} ${movers.d > 0 ? 'grew' : 'dropped'} from ${fmt(movers.v[0])} to ${fmt(movers.v[movers.v.length - 1])} over the ${n > 1 ? n + ' days' : 'day'}`;
      P.push(s + '.');
    }
    // The coach: the latest day verdict, plus any theme that came back on more than one day
    const verdicts = days.map((d, i) => ({ i, t: d.coachSummary?.text })).filter((x) => x.t);
    const lastV = verdicts[verdicts.length - 1];
    const firstSentence = (t) => String(t).split(/(?<=[.!?])\s|\n/)[0].replace(/[.\s]+$/, '');
    const coachRepeat = repeatedTheme(days.map((d) => Store.sessionsForDay(d.id).flatMap((x) => [x.coach?.didPoorly, ...(x.coach?.feedback || [])])));
    const lastVs = lastV && specific(lastV.t);
    if (lastVs) P.push(`The coach's verdict on ${n > 1 ? dayName(lastV.i).toLowerCase() : 'the day'}: “${lastVs}”.`);
    if (coachRepeat) P.push(`The coach came back to ${coachRepeat.name} on ${ofN(coachRepeat.idx.length)}.`);
    const fixedAll = B.flatMap((b) => b.fixed);
    const stuckAll = B.flatMap((b) => b.stuck);
    if (fixedAll.length || stuckAll.length) P.push(`${fixedAll.length} action step${fixedAll.length === 1 ? ' was' : 's were'} learned${stuckAll.length ? `, and ${stuckAll.length} didn't improve` : ''}.`);

    /* ----- Results across the whole event (growth only) ----- */
    const allSess = days.flatMap((d) => Store.sessionsForDay(d.id));
    const rLabels = days.flatMap((d, i) => Store.sessionsForDay(d.id).map((s, j) => `${i + 1}.${j + 1}`));
    const pv = allSess.map((s) => s.details?.position).filter((v) => v);
    const gv = allSess.map((s) => s.details?.gapP1).filter((v) => v != null);
    const growth = [];
    if (pv.length >= 2 && pv[pv.length - 1] < pv[0]) growth.push(`P${pv[0]} → P${pv[pv.length - 1]}`);
    if (gv.length >= 2 && gv[gv.length - 1] < gv[0]) growth.push(`${gap(gv[0])} → ${gap(gv[gv.length - 1])} to the leader`);

    /* ----- Positives / learning, big picture ----- */
    const pos = [], neg = [];
    grid.forEach((r) => {
      const v = r.vals.filter((x) => x != null);
      if (v.length < 2) return;
      const seq = v.map(fmt).join(' → ');
      if (v.every((x) => x >= 4.3)) pos.push({ s: 5 + r.avg, t: `**${r.point.name} was a strength all event** (${seq} by day).` });
      else if (v[v.length - 1] - v[0] >= 1) pos.push({ s: 5 + (v[v.length - 1] - v[0]), t: `**${r.point.name} grew across the event** (${seq} by day). Whatever changed between days is worth keeping.` });
      if (r.point.key === 'fitness' && r.avg <= 3) neg.push({ s: 5 + (3 - r.avg), t: `**Fitness is an issue** (${seq} by day). It's a training job away from the track, not something to fix at the event.` });
      else if (v.every((x) => x <= 3)) neg.push({ s: 5 + (3 - r.avg), t: `**${r.point.name} was low every day** (${seq}). It's a pattern, not a bad day, so it needs its own plan.` });
      else if (v[0] - v[v.length - 1] >= 1) neg.push({ s: 5 + (v[0] - v[v.length - 1]), t: `**${r.point.name} dropped across the event** (${seq} by day).` });
    });
    // Mental flags day by day
    const flagDays = new Map();
    B.forEach((b, i) =>
      b.allInsights.filter((x) => x.type !== 'strength').forEach((x) => {
        const k = x.key.replace('-mismatch', '');
        const f = flagDays.get(k) || { title: x.title, cue: x.cue, type: x.type, days: [] };
        f.days.push(i);
        f.title = x.title;
        if (x.cue) f.cue = x.cue;
        flagDays.set(k, f);
      })
    );
    const flags = [...flagDays.values()].sort((a, b) => b.days.length - a.days.length);
    const lastReflected = [...B.keys()].reverse().find((i) => B[i].reflectedCount);
    flags.filter((f) => f.days.length >= 2).forEach((f) => neg.push({ s: 5.5 + f.days.length, t: `**“${f.title}” came up on ${ofN(f.days.length)}.** A repeat across days makes it a pattern to work on, not a one-off.` }));
    flags
      .filter((f) => f.days.length === 1 && lastReflected != null && f.days[0] < lastReflected && f.type === 'watch')
      .slice(0, 1)
      .forEach((f) => pos.push({ s: 5, t: `**Moved past “${f.title.toLowerCase()}”:** flagged on ${dayName(f.days[0])}, not on later days.` }));
    if (fixedAll.length >= 2) pos.push({ s: 4.5 + fixedAll.length * 0.2, t: `**${fixedAll.length} action steps learned** across the event, including ${q(fixedAll[fixedAll.length - 1].text)}.` });
    stuckAll.slice(0, 1).forEach((st) => neg.push({ s: 5.5, t: `**${q(st.text)} didn't improve** (${st.history.map((x) => levelLabel(x.level)).join(' → ')}).` }));
    if (coachRepeat) neg.push({ s: 5 + coachRepeat.idx.length, t: `**The coach flagged ${coachRepeat.name} on ${ofN(coachRepeat.idx.length)}.** It's carrying over from day to day.` });
    if (growth.length) pos.push({ s: 6.2, t: `**Built over the event:** ${growth.join(', ')} from the first session to the last.` });
    const takeaways = {
      positives: pos.filter((x) => x.s >= 4).sort((a, b) => b.s - a.s).slice(0, 3).map((x) => x.t),
      learning: neg.filter((x) => x.s >= 4).sort((a, b) => b.s - a.s).slice(0, 3).map((x) => x.t),
    };

    /* ----- Next event: one technical, one mental ----- */
    const techDays = new Map();
    const probe = (t) => t && themesIn(t);
    days.forEach((d, i) =>
      Store.sessionsForDay(d.id).forEach((s) => {
        [s.reflection?.notMaximised, s.analysis?.improve, ...(s.analysis?.actions || []), s.coach?.didPoorly, ...(s.coach?.feedback || [])].filter(Boolean).forEach((t) => {
          const { places, skills } = probe(t);
          const keys = places.length && skills.length ? places.flatMap((p) => skills.map((k) => `${k} in ${placeName(p)}`)) : places.length ? places.map(placeName) : skills;
          keys.forEach((k) => techDays.set(k, new Set([...(techDays.get(k) || []), i])));
        });
      })
    );
    const topTech = [...techDays.entries()].filter(([, s]) => s.size >= 2).sort((a, b) => b[1].size - a[1].size || (b[0].includes(' in ') ? 1 : 0) - (a[0].includes(' in ') ? 1 : 0))[0];
    const lastB = [...B].reverse().find((b) => b.nextFocus.technical || b.nextFocus.mental);
    const technical = topTech
      ? { title: topTech[0].charAt(0).toUpperCase() + topTech[0].slice(1), body: `This came up on ${ofN(topTech[1].size)}. A theme that survives from one day to the next is the clearest job for the next event.` }
      : lastB?.nextFocus.technical || null;
    const topFlag = flags.find((f) => f.cue && f.days.length >= 2) || null;
    const mental = topFlag ? { title: topFlag.title, body: topFlag.cue, days: topFlag.days.length } : lastB?.nextFocus.mental || null;

    return {
      event: ev,
      days,
      work,
      builds: B,
      dayLabels: days.map((d, i) => `D${i + 1}`),
      grid,
      paragraph: [P.join(' '), kindMixSentence(kindMix(days.flatMap((d) => Store.sessionsForDay(d.id))), flags.find((f) => f.type === 'watch' && f.days.length >= 2)?.title)].filter(Boolean).join(' '),
      takeaways,
      flags,
      verdicts,
      results: { groups: (() => { let k = 0; return days.map((d, i) => { const g = { start: k, label: `Day ${i + 1}` }; k += Store.sessionsForDay(d.id).length; return g; }).filter((g, i, arr) => i === arr.length - 1 || g.start < (arr[i + 1]?.start ?? Infinity)); })(), conds: allSess.map((x) => x.details?.conditions), labels: rLabels, gaps: allSess.map((s) => s.details?.gapP1 ?? null), pos: allSess.map((s) => s.details?.position ?? null), mates: allSess.map((s) => s.details?.gapTeammate ?? null) },
      nextFocus: { technical, mental },
    };
  }

  /**
   * Common trends: what keeps coming up recently, measured in sessions, not all-time days.
   * Window: the last 3 days with a reflection (up to the given date). For a process point,
   * "weak" means rated 1 or 2 in a session. Other flags count the days they came up on.
   */
  const POINT_KEYS = ['clarity', 'fitness', 'body', 'commitment', 'approach', 'present', 'self', 'acceptance'];
  function commonTrends(uptoDate) {
    const days = Store.days()
      .filter((d) => (!uptoDate || d.date <= uptoDate) && Store.sessionsForDay(d.id).some((s) => s.reflection))
      .slice(0, 3);
    if (!days.length) return { days: 0, sessions: 0, items: [] };
    const sessions = days.flatMap((d) => Store.sessionsForDay(d.id).filter((s) => s.reflection));
    const pts = Store.points({ includeInactive: true });
    const tally = new Map();
    days.forEach((d) => {
      build(d.id).allInsights.filter((x) => x.type !== 'strength').forEach((x) => {
        const k = x.key.replace('-mismatch', '');
        const t = tally.get(k) || { key: k, title: x.title, cue: x.cue || '', dayHits: new Set() };
        t.dayHits.add(d.id);
        if (!t.cue && x.cue) t.cue = x.cue;
        tally.set(k, t);
      });
    });
    const items = [];
    tally.forEach((t) => {
      if (POINT_KEYS.includes(t.key)) {
        const p = pts.find((x) => x.key === t.key);
        const rated = p ? sessions.filter((s) => s.reflection.ratings?.[p.id] != null) : [];
        const weak = rated.filter((s) => s.reflection.ratings[p.id] <= 2).length;
        if (weak >= 2) items.push({ ...t, point: p?.name, weak, of: rated.length, share: weak / rated.length });
      } else if (t.dayHits.size >= 2) {
        items.push({ ...t, dayCount: t.dayHits.size, share: t.dayHits.size / days.length });
      }
    });
    items.sort((x, y) => y.share - x.share);
    // From day one: points stuck at exactly 3, and the strongest points, so there's always a read
    const ratedOf = (p) => sessions.map((s) => s.reflection.ratings?.[p.id]).filter((v) => v != null);
    const active = Store.points();
    const latest = Store.sessionsForDay(days[0].id).filter((s) => s.reflection);
    const stuckPts = active.filter((p) => {
      const v = latest.map((s) => s.reflection.ratings?.[p.id]).filter((x) => x != null);
      return v.length >= 3 && v.every((x) => x === 3) && !items.some((t) => t.point === p.name);
    });
    if (stuckPts.length) {
      const names = stuckPts.map((p) => p.name);
      items.push({ kind: 'stuck', key: 'stuck', title: stuckPts.length === 1 ? `${names[0]} stuck at 3` : `${stuckPts.length} process points stuck at 3`, point: stuckPts.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${stuckPts.length - 3} more`, of: latest.length, share: 0.5, cue: 'Pick one specific thing that would make one of them a 4 next session.' });
    }
    const strengths = active
      .filter((p) => !stuckPts.includes(p))
      .map((p) => { const v = ratedOf(p); const strong = v.filter((x) => x >= 4).length; return { kind: 'strength', key: 'str-' + p.id, title: `${p.name} is a strength`, point: p.name, strong, of: v.length, share: v.length ? strong / v.length : 0 }; })
      .filter((t) => t.of >= 2 && t.share >= 0.5)
      .sort((a, b) => b.share - a.share || b.of - a.of)
      .slice(0, 2);
    const issues = items.slice(0, 4);
    return { days: days.length, sessions: sessions.length, items: [...issues, ...strengths].slice(0, 5) };
  }

  /* =====================================================================
   * Trends across events
   * ===================================================================== */

  /** Events (with their days) and standalone days, oldest first. Only ones with reflections. */
  function outings() {
    const out = [];
    Store.events().forEach((e) => {
      const ds = Store.daysForEvent(e.id);
      if (ds.length) out.push({ id: e.id, kind: 'event', name: e.name || 'Event', days: ds, start: ds[0].date, end: ds[ds.length - 1].date });
    });
    Store.days()
      .filter((d) => !d.eventId || !Store.event(d.eventId))
      .forEach((d) => out.push({ id: d.id, kind: 'day', name: Store.dayTitle(d), days: [d], start: d.date, end: d.date }));
    out.forEach((o) => (o.sessions = o.days.flatMap((d) => Store.sessionsForDay(d.id)).filter((s) => s.reflection)));
    return out.filter((o) => o.sessions.length).sort((a, b) => a.end.localeCompare(b.end));
  }

  const INTERVALS = [
    { value: 'day', label: 'Last day' },
    { value: 'e1', label: 'Last event' },
    { value: 'e3', label: 'Last 3' },
    { value: 'e10', label: 'Last 10' },
    { value: 'all', label: 'All' },
  ];

  /** The units (days or events) in the chosen window, and the same-sized window before it. */
  function windowFor(interval) {
    if (interval === 'day') {
      const days = Store.days().filter((d) => Store.sessionsForDay(d.id).some((s) => s.reflection)).reverse();
      const unit = (d) => ({ id: d.id, name: Store.dayTitle(d), start: d.date, end: d.date, days: [d], sessions: Store.sessionsForDay(d.id).filter((s) => s.reflection) });
      return { cur: days.slice(-1).map(unit), prev: days.slice(-2, -1).map(unit) };
    }
    const all = outings();
    if (interval === 'all') return { cur: all, prev: [] };
    const k = { e1: 1, e3: 3, e10: 10 }[interval] || 3;
    return { cur: all.slice(-k), prev: all.slice(-2 * k, -k) };
  }

  const ratingOf = (s, p) => s.reflection?.ratings?.[p.id] ?? null;

  /**
   * How each process point relates to pace. Gaps are compared within the same day
   * (gap minus that day's average), so different tracks and conditions don't skew it.
   * Returns, per point, how much quicker the driver was when it was rated 4–5 vs 1–3.
   */
  function paceLinks() {
    const pts = Store.points();
    const rows = [];
    const byDay = new Map();
    Store.allSessions().forEach((s) => {
      if (s.details?.gapP1 == null || !s.reflection) return;
      byDay.set(s.dayId, [...(byDay.get(s.dayId) || []), s]);
    });
    const resid = new Map();
    byDay.forEach((list) => {
      if (list.length < 2) return;
      const m = avg(list.map((s) => s.details.gapP1));
      list.forEach((s) => resid.set(s.id, s.details.gapP1 - m));
    });
    const ss = [...resid.keys()].map((id) => Store.session(id));
    pts.forEach((p) => {
      const hi = ss.filter((s) => ratingOf(s, p) >= 4);
      const lo = ss.filter((s) => ratingOf(s, p) != null && ratingOf(s, p) <= 3);
      if (hi.length < 3 || lo.length < 3) return;
      const diff = avg(lo.map((s) => resid.get(s.id))) - avg(hi.map((s) => resid.get(s.id)));
      rows.push({ point: p, diff, hi: hi.length, lo: lo.length });
    });
    return { sessions: ss.length, rows: rows.sort((a, b) => b.diff - a.diff) };
  }

  /**
   * Pressure: process points in practice/testing vs counted sessions (qualifying, races),
   * and how the gap to P1 changes between them on the same day.
   */
  function pressure(sessions) {
    const pts = Store.points();
    const all = (sessions || Store.allSessions()).filter((s) => s.reflection);
    const counted = all.filter((s) => Store.isCounted(s));
    const practice = all.filter((s) => !Store.isCounted(s));
    if (counted.length < 2 || practice.length < 2) return null;
    const rows = pts
      .map((p) => {
        const a = avg(practice.map((s) => ratingOf(s, p)));
        const b = avg(counted.map((s) => ratingOf(s, p)));
        return a != null && b != null ? { point: p, practice: a, counted: b, delta: b - a } : null;
      })
      .filter(Boolean);
    // Gap change on days that had both
    const dayDiffs = [];
    const byDay = new Map();
    all.forEach((s) => byDay.set(s.dayId, [...(byDay.get(s.dayId) || []), s]));
    byDay.forEach((list) => {
      const pg = list.filter((s) => !Store.isCounted(s) && s.details?.gapP1 != null).map((s) => s.details.gapP1);
      const cg = list.filter((s) => Store.isCounted(s) && s.details?.gapP1 != null).map((s) => s.details.gapP1);
      if (pg.length && cg.length) dayDiffs.push(avg(cg) - avg(pg));
    });
    const worst = [...rows].sort((a, b) => a.delta - b.delta)[0];
    return { rows, counted: counted.length, practice: practice.length, gapDelta: dayDiffs.length ? avg(dayDiffs) : null, gapDays: dayDiffs.length, worst };
  }

  function trends(interval) {
    const { cur, prev } = windowFor(interval);
    const pts = Store.points();
    const curS = cur.flatMap((u) => u.sessions);
    const prevS = prev.flatMap((u) => u.sessions);
    const radar = pts.map((p) => ({ point: p, cur: avg(curS.map((s) => ratingOf(s, p))), prev: avg(prevS.map((s) => ratingOf(s, p))) }));
    let k = 0;
    const groups = cur.map((u) => {
      const g = { start: k, label: u.start === u.end ? shortDate(u.start) : shortDate(u.end) };
      k += u.sessions.length;
      return g;
    });
    const deep = pts.map((p) => {
      const values = curS.map((s) => ratingOf(s, p));
      const perUnit = cur.map((u) => ({ name: u.name, date: u.end, avg: avg(u.sessions.map((s) => ratingOf(s, p))) })).filter((x) => x.avg != null);
      return { point: p, values, perUnit, avg: avg(values) };
    });
    const counts = [0, 0, 0, 0];
    curS.forEach((s) => (s.reflection?.followUp?.items || []).forEach((it) => it.level && counts[it.level - 1]++));
    return {
      interval, cur, prev, sessions: curS, radar, groups,
      conditions: curS.map((s) => s.details?.conditions || null),
      labels: curS.map((s) => Store.sessionLabel(s)),
      deep, counts,
    };
  }

  function shortDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  }

  function eventToText(es) {
    const L = [];
    const plain = (t) => t.replace(/\*\*/g, '');
    L.push(`THE PROCESS — ${es.event.name || 'Event'}`, '', es.paragraph, '');
    if (es.takeaways.positives.length) L.push('POSITIVES', ...es.takeaways.positives.map((t) => '+ ' + plain(t)), '');
    if (es.takeaways.learning.length) L.push('LEARNING OPPORTUNITIES', ...es.takeaways.learning.map((t) => '• ' + plain(t)), '');
    if (es.grid.length) L.push('PROCESS BY DAY', ...es.grid.map((r) => `  ${r.point.name}: ${r.vals.map((v) => fmt(v)).join(' / ')}`), '');
    if (es.flags.length) L.push('MENTAL PATTERNS', ...es.flags.map((f) => `  ${f.title}: ${f.days.map((i) => 'Day ' + (i + 1)).join(', ')}`), '');
    es.verdicts.forEach((v) => L.push(`COACH, DAY ${v.i + 1}: ${v.t}`));
    if (es.verdicts.length) L.push('');
    const nf = es.nextFocus;
    if (nf.technical || nf.mental) {
      L.push('NEXT EVENT');
      if (nf.technical) L.push(`  Technical: ${nf.technical.title}. ${nf.technical.body}`);
      if (nf.mental) L.push(`  Mental: ${nf.mental.body}`);
    }
    return L.join('\n').trim();
  }

  function detailsLine(d) {
    if (!d) return '';
    const result = d.dnf ? (d.startPos ? `P${d.startPos} → DNF` : 'DNF') : d.startPos && d.position ? `P${d.startPos} → P${d.position}` : d.position && 'P' + d.position;
    return [d.conditions, d.tyres && d.tyres + ' tyres', result, d.gapP1 != null && gap(d.gapP1) + ' to P1', d.gapTeammate != null && gap(d.gapTeammate) + ' to teammate']
      .filter(Boolean)
      .join(' · ');
  }

  /** Plain-text version, for copying into a message. */
  function toText(sum) {
    const d = sum.day;
    const L = [];
    const push = (...x) => L.push(...x);
    const plain = (t) => t.replace(/\*\*/g, '');
    push(`THE PROCESS — ${Store.dayTitle(d)}`, '', sum.paragraph, '');
    if (sum.runPlan) push(`Run plan: ${sum.runPlan}`, '');
    if (d.coachSummary?.text) push("COACH'S VERDICT", d.coachSummary.text, '');
    if (sum.takeaways.positives.length) push('POSITIVES', ...sum.takeaways.positives.map((t) => '+ ' + plain(t)), '');
    if (sum.takeaways.learning.length) push('LEARNING OPPORTUNITIES', ...sum.takeaways.learning.map((t) => '• ' + plain(t)), '');
    if (sum.perPoint.length) push('PROCESS RATINGS (avg)', ...sum.perPoint.filter((r) => r.avgFelt != null).map((r) => `  ${r.point.name}: ${fmt(r.avgFelt)}`), '');
    if (sum.insights.length) {
      push('MENTAL PERFORMANCE');
      sum.insights.forEach((i) => {
        push(`${i.type === 'strength' ? '+' : '•'} ${i.title}`, `  ${i.body}`);
        i.evidence.forEach((e) => push(`    “${e.text}” (${e.at})`));
        if (i.link) push(`  Could be related on track: ${i.link.text}`, ...i.link.evidence.map((e) => `    “${e.text}” (${e.at})`));
      });
      push('');
    }
    push('SESSION BY SESSION');
    sum.guide.forEach((g) => {
      const s = g.s;
      push('', `${Store.sessionLabel(s).toUpperCase()}${s.time ? ' · ' + s.time : ''}${s.details ? ' — ' + detailsLine(s.details) : ''}`);
      if (g.comingIn) push(`  Coming in (plan from ${g.comingIn.from ? Store.sessionLabel(g.comingIn.from) : 'last session'}):`, ...g.comingIn.items.map((it) => `    [${levelLabel(it.level)}] ${it.text}`));
      if (g.gapDelta != null) push(`  Pace: ${Math.abs(g.gapDelta).toFixed(2)}s ${g.gapDelta < 0 ? 'closer to' : 'further from'} P1 than ${g.gapVs}`);
      const r = s.reflection, a = s.analysis, c = s.coach;
      if (r?.wentWell) push(`  Felt, did well: ${r.wentWell}`);
      if (r?.notMaximised) push(`  Felt, didn't maximise: ${r.notMaximised}`);
      if (a?.wentWell) push(`  Analysis, did well: ${a.wentWell}`);
      if (a?.improve) push(`  Analysis, to improve: ${a.improve}`);
      if (c?.wentWell) push(`  Coach, did well: ${c.wentWell}`);
      if (c?.didPoorly) push(`  Coach, did poorly: ${c.didPoorly}`);
      if (c?.setup) push(`  Setup changes: ${c.setup}`);
      if ((c?.feedback || []).some(Boolean)) push(`  Coach feedback: ${c.feedback.filter(Boolean).join('; ')}`);
      if ((a?.actions || []).some(Boolean)) push(`  Action plan: ${a.actions.filter(Boolean).join('; ')}`);
    });
    const nf = sum.nextFocus;
    if (nf.technical || nf.mental) {
      push('', 'NEXT TIME OUT');
      if (nf.technical) push(`  Technical: ${nf.technical.title}. ${nf.technical.body}`);
      if (nf.mental) push(`  Mental: ${nf.mental.body}`);
    }
    return L.join('\n').trim();
  }

  window.Summary = { guessKind, kindAt, trackMemory, build, profile, eventBuild, eventToText, commonTrends, trends, paceLinks, pressure, outings, INTERVALS, toText, fmt, avg, gap, parseGap, detailsLine, levelLabel };
})();

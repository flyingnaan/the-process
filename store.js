/*
 * store.js — the data model and storage.
 * This is the ONLY file that reads or writes storage. When the app moves to a
 * real database (with logins), only this file needs to change.
 *
 * Shape:
 *   profile  { name }   (racing/goal may exist from older versions; unused)
 *   points   [{ id, name, desc1, desc3, desc5, active, order }]   (reflection rating points)
 *   days     [{ id, date, title, vehicleType: 'kart'|'car', vehicleModel, track, event, dayType: 'test'|'race' }]
 *   sessions [{ id, dayId, sessionType, time ("HH:MM", optional), createdAt,
 *               reflection: { ratings, wentWell, notMaximised,
 *                             followUp: { fromSessionId, items: [{ text, level }] } | null,
 *                             startedAt, completedAt, durationSec } | null,
 *               analysis:   { wentWell, improve, actions: [up to 5 strings], completedAt } | null,
 *               details:    { conditions: 'Dry'|'Mixed'|'Wet', tyres: 'New'|'Fresh'|'Old',
 *                             position: number|null, gapP1: seconds|null, gapTeammate: seconds|null } | null,
 *               coach:      { wentWell, didPoorly, feedback: [up to 5 strings], completedAt } | null }]
 *   (Older entries may still carry analysis.source / analysis.ratings; they are no longer shown.)
 */
(function () {
  const KEY = 'theprocess.v1';
  const SCHEMA_VERSION = 6;

  /** How well a driver followed through on a previous action step. Worst to best. */
  const LEVELS = [
    { value: 1, label: "Not tried", hint: "Did not try it" },
    { value: 2, label: "Struggled", hint: "Tried but did not do it well" },
    { value: 3, label: "Developed", hint: "Did it well some of the time" },
    { value: 4, label: "Learned", hint: "Did it well every time: it's part of the driving now" },
  ];

/** 1 is bad, 5 is good. `key` lets the summary recognise each point even if it is renamed. */
const DEFAULT_POINTS = [
  {
    key: 'clarity',
    name: 'Clarity',
    desc1: 'No clear plan. Reacting lap to lap.',
    desc3: 'Had a plan but lost the specifics at times.',
    desc5: 'Planned, and focused on the specifics every lap.',
  },
  {
    key: 'fitness',
    name: 'Fitness',
    optional: true,
    desc1: 'Physically struggling. Fading, heavy arms, losing precision.',
    desc3: 'Fine early on, tired by the end.',
    desc5: 'Strong all session. Fitness never limited my driving.',
  },
  {
    key: 'body',
    name: 'Body feeling',
    desc1: 'Tight, tense or nervy. Gripping the wheel.',
    desc3: 'Mostly fine, but tension or nerves crept in.',
    desc5: 'Relaxed and active. Loose hands, alert body.',
  },
  {
    key: 'commitment',
    name: 'Commitment',
    desc1: "Didn't commit to what I needed to work on.",
    desc3: 'Committed in some laps or corners, not others.',
    desc5: 'Fully committed to what I was working on, every lap.',
  },
  {
    key: 'approach',
    name: 'Approach focus',
    desc1: 'Thinking about what to avoid. Driving not to make mistakes.',
    desc3: 'A mix of what to do and what to avoid.',
    desc5: 'Focused on what TO do, every corner.',
  },
    {
      key: 'present',
      name: 'Present focus',
      desc1: 'Thinking about the result: lap times, position, how it will look.',
      desc3: 'In the moment some of the time, drifted to the result at times.',
      desc5: 'Fully in the present: only what to do right now, this corner.',
    },
  {
    key: 'self',
    name: 'Focus on self',
    desc1: 'Kept comparing myself to others, especially teammates.',
    desc3: 'Glanced at others, then came back to my own job.',
    desc5: 'Only my own driving and my own plan.',
  },
  {
    key: 'acceptance',
    name: 'Acceptance of uncontrollables',
    desc1: 'Something went wrong and I spiralled.',
    desc3: 'It bothered me for a while, then I moved on.',
    desc5: 'Accepted it straight away and got on with the next corner.',
  },
];

  /** Which sessions can be logged, by day type and category. */
  const SESSION_TYPES = {
    test: { kart: ['Practice'], car: ['Testing', 'Practice'] },
    race: {
      kart: ['Free Practice', 'Qualifying', 'Heat', 'Pre-final', 'Final'],
      // Cars: several qualifyings and races are normal (F4: Q1, Q2, R1, R2, R3)
      car: ['Testing', 'Practice', 'Qualifying', 'Race'],
    },
  };

  const CONDITIONS = ['Dry', 'Mixed', 'Wet'];
  const TYRES = ['New', 'Fresh', 'Old'];

  function sessionTypesFor(day) {
    return SESSION_TYPES[day.dayType]?.[day.vehicleType] || ['Practice'];
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function todayISO() {
    const d = new Date();
    const off = d.getTimezoneOffset();
    return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
  }

  function freshData() {
    return {
      version: SCHEMA_VERSION,
      profile: { name: '', racing: '', goal: '' },
      points: DEFAULT_POINTS.map((p, i) => ({
        id: uid() + i,
        ...p,
        optional: !!p.optional,
        active: true,
        order: i,
        createdAt: new Date().toISOString(),
      })),
      events: [],
      days: [],
      sessions: [],
    };
  }

  /** Upgrades data saved by older versions of the app. */
  function migrate(d) {
    if (!d.version || d.version < 2) {
      d.profile = d.profile || { name: '', racing: '', goal: '' };
      d.days.forEach((day) => {
        day.title = day.title || '';
        day.track = day.track || '';
        day.event = day.event || '';
        day.dayType = day.dayType || 'test';
      });
      d.sessions.forEach((s) => {
        const day = d.days.find((x) => x.id === s.dayId);
        if (day && !day.track && s.track) day.track = s.track;
        if (s.quick) {
          s.reflection = { ratings: s.quick.ratings || {}, startedAt: s.quick.startedAt, completedAt: s.quick.completedAt, durationSec: s.quick.durationSec };
        }
        if (s.reassess || s.quick?.nextAction) {
          s.analysis = {
            source: s.reassess?.source || null,
            wentWell: '',
            wentBadly: s.reassess?.notes || '',
            workOn: ['', '', ''],
            action: s.quick?.nextAction || '',
            ratings: s.reassess?.ratings || {},
            completedAt: s.reassess?.completedAt || s.quick?.completedAt,
          };
        }
        s.reflection = s.reflection || null;
        s.analysis = s.analysis || null;
        delete s.quick;
        delete s.reassess;
        delete s.track;
      });
      d.version = 2;
    }
    if (d.version < 3) {
      d.sessions.forEach((s) => {
        const a = s.analysis;
        if (a) {
          a.improve = a.improve ?? a.wentBadly ?? "";
          a.actions = a.actions || [a.action, ...(a.workOn || [])].filter(Boolean).slice(0, 5);
          delete a.wentBadly;
          delete a.workOn;
          delete a.action;
        }
        if (s.reflection) {
          s.reflection.wentWell = s.reflection.wentWell || "";
          s.reflection.notMaximised = s.reflection.notMaximised || "";
          s.reflection.followUp = s.reflection.followUp || null;
        }
      });
  d.version = 3;
}
if (d.version < 4) {
  // New reflection points. Old ones are matched by name and updated in place,
  // so past ratings stay on the same point (Not fearing mistakes -> Approach focus).
  const OLD = {
    clarity: ['clarity'],
    commitment: ['commitment'],
    approach: ['not fearing mistakes', 'approach focus'],
  };
  const OLD_DEFAULT_DESC = ['No clear plan going in. Reacting lap to lap.', 'Hesitant. Lifting or braking early out of doubt.', 'Drove to avoid mistakes. Played it safe.'];
  DEFAULT_POINTS.forEach((def, i) => {
    const names = OLD[def.key] || [def.name.toLowerCase()];
    let p = d.points.find((x) => names.includes((x.name || '').trim().toLowerCase()));
    if (p) {
      // Only overwrite wording the user never customised.
      if (!p.desc1 || OLD_DEFAULT_DESC.includes(p.desc1) || def.key === 'approach') Object.assign(p, { name: def.name, desc1: def.desc1, desc3: def.desc3, desc5: def.desc5 });
      p.key = def.key;
      p.optional = !!def.optional;
      p.active = true;
    } else {
      p = { id: uid() + i, ...def, optional: !!def.optional, active: true, createdAt: new Date().toISOString() };
      d.points.push(p);
    }
    p.order = i;
  });
  d.points.filter((p) => !p.key).forEach((p, i) => (p.order = DEFAULT_POINTS.length + i));
  d.version = 4;
}
    if (d.version < 5) {
      // Adds Present focus (1 = focused on the result, 5 = on what to do right now).
      if (!d.points.some((p) => p.key === 'present')) {
        const def = DEFAULT_POINTS.find((p) => p.key === 'present');
        d.points.push({ id: uid() + 'pf', ...def, optional: false, active: true, createdAt: new Date().toISOString() });
      }
      const keyed = DEFAULT_POINTS.map((def) => d.points.find((p) => p.key === def.key)).filter(Boolean);
      const rest = d.points.filter((p) => !keyed.includes(p)).sort((a, b) => a.order - b.order);
      [...keyed, ...rest].forEach((p, i) => (p.order = i));
      d.version = 5;
    }
    if (d.version < 6) {
      // Events group days (a race weekend, a 2-day test). Existing days stay standalone.
      d.events = d.events || [];
      d.days.forEach((day) => (day.eventId = day.eventId || null));
      d.version = 6;
    }
    return d;
  }

  let data = load();

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return freshData();
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.points)) return freshData();
      const migrated = migrate(parsed);
      localStorage.setItem(KEY, JSON.stringify(migrated));
      return migrated;
    } catch (e) {
      console.error('Could not load data', e);
      return freshData();
    }
  }

  function save() {
    localStorage.setItem(KEY, JSON.stringify(data));
  }

  /* ---------- Profile ---------- */

  function profile() {
    return data.profile;
  }

  /** Driver alone (journaling on their own) or with a coach. Old data has no mode: with a coach. */
  function solo() {
    return data.profile.mode === 'solo';
  }

  function saveProfile(fields) {
    Object.assign(data.profile, fields);
    save();
  }

  /* ---------- Reflection points ---------- */

  function points({ includeInactive = false } = {}) {
    return data.points
      .filter((p) => includeInactive || p.active)
      .sort((a, b) => a.order - b.order);
  }

  function point(id) {
    return data.points.find((p) => p.id === id);
  }

  function savePoint(p) {
    if (p.id) {
      Object.assign(point(p.id), p);
    } else {
      data.points.push({ ...p, id: uid(), active: true, order: data.points.length, createdAt: new Date().toISOString() });
    }
    save();
  }

  function movePoint(id, dir) {
    const list = points({ includeInactive: true });
    const i = list.findIndex((p) => p.id === id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    list.forEach((p, idx) => (p.order = idx));
    save();
  }

  /* ---------- Days ---------- */

  function days() {
    return [...data.days].sort((a, b) =>
      a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date)
    );
  }

  function day(id) {
    return data.days.find((d) => d.id === id);
  }

  function todaysDay() {
    return days().find((d) => d.date === todayISO());
  }

  function createDay(fields) {
    const d = { id: uid(), ...fields, createdAt: new Date().toISOString() };
    data.days.push(d);
    save();
    return d;
  }

  function updateDay(id, fields) {
    Object.assign(day(id), fields);
    save();
  }

  /* ---------- Events (groups of days) ---------- */

  function daysForEvent(eventId) {
    return data.days
      .filter((d) => d.eventId === eventId)
      .sort((a, b) => (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date.localeCompare(b.date)));
  }

  /** First and last date of an event's days. */
  function eventDates(eventId) {
    const ds = daysForEvent(eventId);
    return ds.length ? { start: ds[0].date, end: ds[ds.length - 1].date } : null;
  }

  /** Most recent first (by the event's last day). */
  function events() {
    const last = (e) => eventDates(e.id)?.end || e.createdAt.slice(0, 10);
    return [...(data.events || [])].sort((a, b) => last(b).localeCompare(last(a)) || b.createdAt.localeCompare(a.createdAt));
  }

  function event(id) {
    return (data.events || []).find((e) => e.id === id);
  }

  function createEvent(fields) {
    const e = { id: uid(), name: '', ...fields, createdAt: new Date().toISOString() };
    data.events = data.events || [];
    data.events.push(e);
    save();
    return e;
  }

  function updateEvent(id, fields) {
    Object.assign(event(id), fields);
    save();
  }

  /** Removes the event only. Its days stay, as standalone days. */
  function deleteEvent(id) {
    data.events = data.events.filter((e) => e.id !== id);
    data.days.forEach((d) => d.eventId === id && (d.eventId = null));
    save();
  }

  function deleteDay(id) {
    data.days = data.days.filter((d) => d.id !== id);
    data.sessions = data.sessions.filter((s) => s.dayId !== id);
    save();
  }

  /* ---------- Sessions ---------- */

  /** Within a day: by scheduled time (HH:MM) when both have one, else by when they were added. */
  /** Heats, pre-finals, finals and races have a start and finish position. */
  function isRace(s) {
    return /^(heat|pre-?final|final|race|sprint|feature)/i.test(s?.sessionType || '');
  }

  function sessionOrder(a, b) {
    if (a.time && b.time && a.time !== b.time) return a.time.localeCompare(b.time);
    return a.createdAt.localeCompare(b.createdAt);
  }

  function sessionsForDay(dayId) {
    return data.sessions.filter((s) => s.dayId === dayId).sort(sessionOrder);
  }

  /** All sessions, oldest first (by day date, then schedule order). */
  function allSessions() {
    return [...data.sessions].sort((a, b) => {
      const da = day(a.dayId)?.date || '';
      const db = day(b.dayId)?.date || '';
      return da === db ? sessionOrder(a, b) : da.localeCompare(db);
    });
  }

  function session(id) {
    return data.sessions.find((s) => s.id === id);
  }

  /** Display name, numbered when a type repeats in a day: "Heat 2", "Practice 3". */
  /** Short codes for repeated car sessions: Q1, Q2, R1, R2. */
  const SHORT = { Qualifying: 'Q', Race: 'R' };
  function sessionLabel(s) {
    const same = sessionsForDay(s.dayId).filter((x) => x.sessionType === s.sessionType);
    const n = same.indexOf(s) + 1;
    const dy = day(s.dayId);
    if (SHORT[s.sessionType] && dy?.vehicleType === 'car') {
      // Number qualifyings and races across the whole event (Sat R1, Sun R2 + R3)
      const ds = dy.eventId && event(dy.eventId) ? daysForEvent(dy.eventId) : [dy];
      const all = ds.flatMap((d) => sessionsForDay(d.id)).filter((x) => x.sessionType === s.sessionType);
      if (all.length > 1) return SHORT[s.sessionType] + (all.indexOf(s) + 1);
    }
    if (same.length <= 1 && s.sessionType !== 'Practice' && s.sessionType !== 'Testing') return s.sessionType;
    return `${s.sessionType} ${n}`;
  }

  /**
   * The day's title, built automatically (drivers no longer type one).
   * Day in an event:   "Saturday · Qualifying & heats", "Sunday · Races 2 & 3", "Monday · Testing"
   * Standalone day:    "Champions of the Future at Lonato", "Kart test day at Lonato", "Car race day"
   */
  function dayTitle(d) {
    if (!d) return '';
    const test = d.dayType !== 'race';
    const cat = d.vehicleType === 'car' ? 'Car' : d.vehicleType === 'kart' ? 'Kart' : '';
    const at = d.track ? ` at ${d.track}` : '';
    if (d.eventId && event(d.eventId)) {
      const wd = d.date ? new Date(d.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long' }) : 'Day';
      return `${wd} · ${dayContent(d)}`;
    }
    if (!test && d.event) return `${d.event}${at}`;
    return `${cat ? cat + ' ' : ''}${test ? 'test day' : 'race day'}${at}`.replace(/^./, (c) => c.toUpperCase());
  }

  /** What the day was, from its sessions: "Practice", "Qualifying & heats", "Pre-final & final", "Races 2 & 3". */
  function dayContent(d) {
    const ss = sessionsForDay(d.id);
    if (d.dayType !== 'race' || !ss.length) return d.dayType === 'race' ? 'Race day' : 'Testing';
    const parts = [];
    const add = (p) => { if (!parts.includes(p)) parts.push(p); };
    const races = ss.filter((s) => s.sessionType === 'Race');
    const heats = ss.filter((s) => s.sessionType === 'Heat').length;
    ss.forEach((s) => {
      const t = s.sessionType;
      if (/practice|testing/i.test(t)) add('practice');
      else if (t === 'Qualifying') add('qualifying');
      else if (t === 'Heat') add(heats > 1 ? 'heats' : 'heat');
      else if (t === 'Pre-final') add('pre-final');
      else if (t === 'Final') add('final');
      else if (t === 'Race') {
        const nums = races.map((r) => (sessionLabel(r).match(/\d+$/) || [])[0]).filter(Boolean);
        add(nums.length ? `race${nums.length > 1 ? 's' : ''} ${listJoin(nums)}` : races.length > 1 ? 'races' : 'race');
      } else add(t.toLowerCase());
    });
    // Practice only counts as the headline when nothing else happened
    const main = parts.length > 1 ? parts.filter((p) => p !== 'practice') : parts;
    return listJoin(main).replace(/^./, (c) => c.toUpperCase());
  }

  function listJoin(a) {
    return a.length <= 1 ? (a[0] || '') : `${a.slice(0, -1).join(', ')} & ${a[a.length - 1]}`;
  }

  /** Sessions where the result counts (qualifying and races), as opposed to practice and testing. */
  function isCounted(s) {
    return /^(qualifying|heat|pre-?final|final|race|sprint|feature)/i.test(s?.sessionType || '');
  }

  /** The most recent session (before `beforeId`, if given) with an action statement. */
  /**
   * The most recent session (before `beforeId`, if given) whose Analysis has an
   * action plan. If the previous session was never analysed, this falls back to
   * the last one that was.
   */
  function lastActionPlan(beforeId, dayId) {
    let list = allSessions();
    if (beforeId) {
      const i = list.findIndex((s) => s.id === beforeId);
      if (i >= 0) {
        dayId = dayId || list[i].dayId;
        list = list.slice(0, i);
      }
    }
    // Same day only: the first session of a day has no plan to follow up.
    list = list.filter((s) => (!dayId || s.dayId === dayId) && (s.analysis?.actions || []).some(Boolean));
    return list[list.length - 1] || null;
  }

/**
 * The follow-up a session's Reflection should show: the latest action plan before it,
 * keeping any levels already rated. Recomputed every time, so an Analysis written late
 * still reaches the next session.
 */
function followUpFor(sessionId) {
  const s = sessionId ? session(sessionId) : null;
  const saved = s?.reflection?.followUp || null;
  const src = lastActionPlan(sessionId);
  if (!src) return null;
  const keep = new Map((saved?.fromSessionId === src.id ? saved.items : []).map((it) => [it.text.trim().toLowerCase(), it.level]));
  return {
    fromSessionId: src.id,
    items: src.analysis.actions.filter(Boolean).map((text) => ({ text, level: keep.get(text.trim().toLowerCase()) ?? null })),
  };
}

/** True when a saved Reflection hasn't rated the action plan it should be following up. */
function followUpPending(sessionId) {
  const s = session(sessionId);
  if (!s?.reflection) return false;
  const fu = followUpFor(sessionId);
  return !!fu && fu.items.length > 0 && (s.reflection.followUp?.fromSessionId !== fu.fromSessionId || fu.items.some((it) => it.level == null));
}

  function createSession({ dayId, sessionType, time = '' }) {
    const s = { id: uid(), dayId, sessionType, time, createdAt: new Date().toISOString(), reflection: null, analysis: null };
    data.sessions.push(s);
    save();
    return s;
  }

  function saveReflection(id, { ratings, wentWell, notMaximised, followUp, startedAt }) {
    const s = session(id);
    const now = new Date().toISOString();
    const first = !s.reflection;
    s.reflection = {
      ratings,
      wentWell,
      notMaximised,
      followUp,
      startedAt: first ? startedAt : s.reflection.startedAt,
      completedAt: now,
      // How long the first entry took, in seconds (for the 60–90s goal).
      durationSec: first ? Math.round((Date.parse(now) - Date.parse(startedAt)) / 1000) : s.reflection.durationSec,
    };
    save();
  }

  function saveDetails(id, fields) {
    session(id).details = { ...fields, completedAt: new Date().toISOString() };
    save();
  }

  function saveCoach(id, fields) {
    session(id).coach = { ...fields, completedAt: new Date().toISOString() };
    save();
  }

  function saveAnalysis(id, fields) {
    session(id).analysis = { ...fields, completedAt: new Date().toISOString() };
    save();
  }

  function updateSession(id, fields) {
    Object.assign(session(id), fields);
    save();
  }

  function deleteSession(id) {
    data.sessions = data.sessions.filter((s) => s.id !== id);
    save();
  }

  /* ---------- Suggestions for quick entry ---------- */

  function uniq(list) {
    return [...new Set(list.filter(Boolean))];
  }

  function knownTracks() {
    return uniq(days().map((d) => d.track));
  }
  function knownModels(type) {
    return uniq(days().filter((d) => !type || d.vehicleType === type).map((d) => d.vehicleModel));
  }
  function knownEvents() {
    return uniq(days().map((d) => d.event));
  }

  /* ---------- Pilot: guide, backup reminder, usage (kept apart from the data, so backups are unchanged) ---------- */

  const USAGE_KEY = 'theprocess.usage';
  const BACKUP_KEY = 'theprocess.lastBackup';
  const SNOOZE_KEY = 'theprocess.backupSnooze';
  const GUIDE_KEY = 'theprocess.guided';
  const DAY_MS = 86400000;

  function guideSeen() { return !!localStorage.getItem(GUIDE_KEY); }
  function markGuided() { localStorage.setItem(GUIDE_KEY, '1'); }

  function usage() {
    try { return JSON.parse(localStorage.getItem(USAGE_KEY)) || {}; } catch (e) { return {}; }
  }
  /** Count a screen view or a section opened, for the pilot usage stats. */
  function track(kind, name) {
    const u = usage();
    u.since = u.since || new Date().toISOString();
    u[kind] = u[kind] || {};
    u[kind][name] = (u[kind][name] || 0) + 1;
    localStorage.setItem(USAGE_KEY, JSON.stringify(u));
  }

  /** The driver's own entries (sample events left out). */
  function ownSessions() {
    const sampleDays = new Set(data.days.filter((d) => d.sample).map((d) => d.id));
    return data.sessions.filter((s) => !sampleDays.has(s.dayId));
  }

  function lastBackup() { return localStorage.getItem(BACKUP_KEY); }
  function markBackedUp() { localStorage.setItem(BACKUP_KEY, new Date().toISOString()); localStorage.removeItem(SNOOZE_KEY); }
  function snoozeBackup() { localStorage.setItem(SNOOZE_KEY, new Date(Date.now() + 2 * DAY_MS).toISOString()); }
  /** A backup is due a week after the last one (or a week after the first entry, if never backed up). */
  function backupDue() {
    const own = ownSessions().filter((s) => s.reflection || s.analysis || s.coach);
    if (!own.length) return null;
    const snooze = localStorage.getItem(SNOOZE_KEY);
    if (snooze && Date.parse(snooze) > Date.now()) return null;
    const last = lastBackup();
    const ref = last ? Date.parse(last) : Math.min(...own.map((s) => Date.parse(s.createdAt || s.reflection?.completedAt || Date.now())));
    const days = Math.floor((Date.now() - ref) / DAY_MS);
    return days >= 7 ? { days, never: !last } : null;
  }

  /* ---------- Backup ---------- */

  function exportJSON() {
    return JSON.stringify(data, null, 2);
  }

  function importJSON(text) {
    const parsed = JSON.parse(text);
    if (!parsed || !Array.isArray(parsed.points) || !Array.isArray(parsed.days) || !Array.isArray(parsed.sessions)) {
      throw new Error('This file is not a The Process backup.');
    }
    data = migrate(parsed);
    save();
  }

  function resetAll() {
    data = freshData();
    save();
  }

  window.Store = {
    dayTitle,
    sessionTypesFor, CONDITIONS, TYRES,
    todayISO,
    profile, saveProfile, solo,
    points, point, savePoint, movePoint,
    days, day, todaysDay, createDay, updateDay, deleteDay,
    events, event, createEvent, updateEvent, deleteEvent, daysForEvent, eventDates,
    sessionsForDay, allSessions, session, sessionLabel, isRace, isCounted, lastActionPlan, followUpFor, followUpPending, LEVELS,
    createSession, saveReflection, saveAnalysis, saveDetails, saveCoach, updateSession, deleteSession,
    knownTracks, knownModels, knownEvents,
    exportJSON, importJSON, resetAll,
    guideSeen, markGuided, usage, track, ownSessions, lastBackup, markBackedUp, snoozeBackup, backupDue,
  };
})();

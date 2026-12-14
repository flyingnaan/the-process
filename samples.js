/*
 * samples.js — four test events (kart test, kart race weekend, F4 test, F4 race weekend) with deliberately
 * different days: building, plateau, fading, steady, up-and-down, bad, recovery, pressure, mixed with a DNF.
 * Everything here is marked sample: true, so it can be removed without touching real data.
 * Ratings order: clarity, fitness, body, commitment, approach, present, self, acceptance.
 */
(function () {
  const KEYS = ['clarity', 'fitness', 'body', 'commitment', 'approach', 'present', 'self', 'acceptance'];

  // Kart = OK Senior, car = Formula 4. Each day has a different shape so every part of the app gets used.
  const K = { vehicleType: 'kart', vehicleModel: 'OK Senior' };
  const C = { vehicleType: 'car', vehicleModel: 'Formula 4' };
  const S = (type, time, d, r, fu, well, nm, actions, aWell, aImp, cWell, cPoor, fb, setup = '', extra = {}) =>
    ({ type, time, d, r, fu, well, nm, a: { well: aWell, improve: aImp, actions }, c: { well: cWell, poor: cPoor, fb, setup }, ...extra });

  const EVENTS = [
    {
      name: 'Lonato 2-day test',
      days: [
        { // BUILDING day
          date: '2026-10-03', title: 'Lonato test · day 1', dayType: 'test', ...K, track: 'Lonato', event: 'WSK Super Master',
          coach: 'A building day. T1 braking went from early to committed, and T7 exit improved run by run. The relaxed body in the last run gave the best pace. Next: keep the same routine and fix T7 exit for good.',
          sessions: [
            S('Practice', '09:30', ['Dry', 'New', 8, 0.55, 0.20], [3, 4, 3, 3, 3, 3, 4, 3], null, 'Good rhythm in the middle sector.', 'Braking too early into T1, slow on the exit of T7.', ['Brake at the marker into T1', 'Early throttle out of T7', 'Look further ahead in T11'], 'Rhythm in sector 2.', 'T1 braking and T7 exit.', 'Tidy and calm on the first run.', 'Not pushing the entries, losing a tenth (T1).', ['Pushing entries more (T1)', 'Earlier brake release to rotate the kart (T7)'], 'Baseline, 72 front'),
            S('Practice', '11:00', ['Dry', 'Fresh', 6, 0.38, 0.10], [4, 4, 4, 4, 4, 4, 4, 3], [3, 3, 2], 'T1 better, more committed on the brakes.', 'T11 still tight, scrubbing the front. T7 exit okay.', ['Brake at the marker into T1', 'Open the hands in T11', 'Early throttle out of T7'], 'Committed into T1.', 'Too much steering mid-corner, scrubbing the front (T11).', 'T1 braking much better.', 'Too much steering mid-corner, scrubbing the front (T11).', ['Less steering input mid-corner (T11)', 'Pushing entries more (T1)'], '+2 mm rear width'),
            S('Practice', '14:00', ['Dry', 'Fresh', 4, 0.22, 0.02], [4, 4, 4, 5, 4, 5, 4, 4], [4, 3, 3], 'Committed everywhere, best lap at the end.', 'T7 exit could be cleaner.', ['Open the hands in T11', 'Early throttle out of T7'], 'Commitment all lap.', 'T7 exit.', 'Committed on the brakes into T1 every lap.', 'Late brake release, the kart isn’t rotating (T7).', ['Earlier brake release to rotate the kart (T7)']),
            S('Practice', '16:00', ['Dry', 'New', 2, 0.10, -0.05], [5, 4, 5, 5, 5, 5, 5, 4], [4, 4], 'Everything clicked, relaxed and fast.', 'Nothing major, one small lock-up at T1.', ['Same routine every run', 'Early throttle out of T7'], 'Relaxed and fast.', 'Nothing major.', 'Relaxed, committed, quickest in the team.', 'Nothing major.', ['Bring this routine to day 2']),
          ],
        },
        { // PLATEAU day
          date: '2026-10-04', title: 'Lonato test · day 2', dayType: 'test', ...K, track: 'Lonato', event: 'WSK Super Master',
          coach: 'A flat day. Same pace, same ratings and the same problem at T7 exit all day. Nothing went wrong, but nothing moved. Next: change the approach to T7 instead of repeating the same plan.',
          sessions: [
            S('Practice', '09:30', ['Dry', 'New', 6, 0.31, 0.12], [3, 3, 3, 3, 3, 3, 3, 3], null, 'Okay run.', 'T7 exit not clean.', ['Early throttle out of T7', 'Brake at the marker into T1'], 'Consistent.', 'T7 exit.', 'Consistent laps.', 'Late brake release, the kart isn’t rotating (T7).', ['Earlier brake release to rotate the kart (T7)'], 'Same as yesterday'),
            S('Practice', '11:00', ['Dry', 'Fresh', 6, 0.30, 0.11], [3, 3, 3, 3, 3, 3, 3, 3], [3, 3], 'Same as before.', 'T7 exit, same thing.', ['Early throttle out of T7', 'Brake at the marker into T1'], 'Consistent.', 'T7 exit.', 'Consistent laps.', 'Late brake release, the kart isn’t rotating (T7).', ['Earlier brake release to rotate the kart (T7)'], '-2 mm front'),
            S('Practice', '14:00', ['Dry', 'Old', 7, 0.33, 0.13], [3, 3, 3, 3, 3, 3, 3, 3], [3, 3], 'Steady.', 'T7 exit and not much grip.', ['Early throttle out of T7', 'Brake at the marker into T1'], 'Steady.', 'T7 exit.', 'Steady.', 'Late brake release, the kart isn’t rotating (T7).', ['Earlier brake release to rotate the kart (T7)']),
            S('Practice', '16:00', ['Dry', 'Old', 6, 0.31, 0.12], [3, 3, 3, 3, 3, 3, 3, 3], [3, 3], 'Fine.', 'Same as before.', ['Early throttle out of T7', 'Brake at the marker into T1'], 'Fine.', 'Same.', 'Consistent.', 'Late brake release, the kart isn’t rotating (T7). No change all day.', ['Try a new brake reference for T7, not the same plan']),
          ],
        },
      ],
    },
    {
      name: 'F4 Barcelona 2-day test',
      days: [
        { // FADING day
          date: '2026-10-20', title: 'Barcelona test · day 1', dayType: 'test', ...C, track: 'Barcelona', event: 'F4 Championship',
          coach: 'Started sharp and faded. The first run was the best of the day, then fitness dropped and with it the braking into T1 and the focus. This is physical first. Next: a fitness block, and a breathing cue on the straights.',
          sessions: [
            S('Testing', '09:30', ['Dry', 'New', 3, 0.20, 0.05], [5, 4, 4, 5, 4, 4, 4, 4], null, 'Sharp from the start, T1 braking strong.', 'T10 exit a bit abrupt.', ['Smooth throttle out of T10', 'Use all the exit kerb at T5', 'Same braking marker into T1'], 'T1 braking.', 'T10 exit.', 'T1 braking very strong.', 'T10 exit a little abrupt.', ['Smoother throttle pick-up on exits (T10)'], 'Baseline'),
            S('Testing', '11:30', ['Dry', 'Fresh', 4, 0.28, 0.08], [4, 3, 4, 4, 4, 4, 4, 4], [3, 4, 4], 'Good long run pace.', 'T10 exit still abrupt, arms getting heavy.', ['Smooth throttle out of T10', 'Breathe on the straights'], 'Long run pace.', 'T10 exit.', 'Strong long run in sector 1.', 'Throttle out of T10 still abrupt.', ['Smoother throttle pick-up on exits (T10)', 'Build tyre temperature on the out-lap'], '+1 click rear wing'),
            S('Testing', '14:00', ['Dry', 'Old', 7, 0.45, 0.20], [3, 2, 3, 3, 3, 3, 4, 3], [2, 3], 'Kept it on track.', 'Tired, arms heavy, braking early into T1 late in the run.', ['Breathe on the straights', 'Same braking marker into T1'], 'Clean.', 'Fitness and T1 braking.', 'Kept it clean.', 'Braking early into T1, physically fading.', ['Fitness: this is a training job']),
            S('Testing', '16:00', ['Dry', 'Old', 9, 0.62, 0.31], [3, 2, 2, 2, 3, 2, 3, 3], [2, 2], 'Finished the programme.', 'Exhausted and tight in the body. Lost focus and was thinking about the lap time.', ['Breathe on the straights', 'Focus on the next corner, not the lap time'], 'Finished.', 'Fitness, tension, focus.', 'Completed the programme.', 'Faded badly, braking early into T1 and tense.', ['Shorter runs tomorrow, fitness block after']),
          ],
        },
        { // STEADY GOOD day
          date: '2026-10-21', title: 'Barcelona test · day 2', dayType: 'test', ...C, track: 'Barcelona', event: 'F4 Championship',
          coach: 'Steady and professional. Shorter runs kept the fitness in check, and the throttle out of T10 is now learned. Calm and committed on the sim lap. Next: take the same routine into the race weekend.',
          sessions: [
            S('Testing', '09:30', ['Dry', 'New', 4, 0.25, 0.06], [4, 4, 4, 4, 4, 4, 4, 4], null, 'Fresh and sharp, T1 braking back.', 'T10 exit okay but not perfect.', ['Smooth throttle out of T10', 'Breathe on the straights'], 'T1 braking.', 'T10 exit.', 'T1 braking back to its best.', 'T10 exit.', ['Smoother throttle pick-up on exits (T10)'], 'Baseline'),
            S('Testing', '11:00', ['Dry', 'Fresh', 3, 0.22, 0.04], [4, 4, 4, 4, 4, 4, 4, 4], [3, 4], 'T10 cleaner, breathing helped.', 'Small moment at T5.', ['Smooth throttle out of T10', 'Breathe on the straights'], 'T10 cleaner.', 'T5 exit.', 'T10 cleaner.', 'Moment at the T5 exit.', ['Keep the breathing']),
            S('Practice', '14:00', ['Dry', 'Fresh', 3, 0.18, 0.01], [4, 4, 4, 5, 4, 4, 4, 4], [4, 4], 'Strong run, T10 learned.', 'Nothing major.', ['Breathe on the straights', 'Qualifying sim: same routine'], 'Strong run.', 'Nothing major.', 'T10 exit sorted.', 'Nothing major.', ['Qualifying sim next']),
            S('Practice', '16:00', ['Dry', 'New', 2, 0.15, -0.02], [5, 4, 4, 5, 4, 4, 4, 4], [4, 4], 'Good sim lap with the same routine.', 'Could brake a touch later into T1.', ['Same routine before every push lap'], 'Good sim lap.', 'Nothing major.', 'Good sim lap, calm and committed.', 'Nothing major.', ['Ready for Spa']),
          ],
        },
      ],
    },
    {
      name: 'Round 4 · Lonato',
      days: [
        { // UP-AND-DOWN day, changing weather
          date: '2026-11-06', title: 'Friday practice', dayType: 'race', ...K, track: 'Lonato', event: 'Champions of the Future',
          coach: 'Up and down. Strong in the first run and in the full wet, but the damp and old-tyre runs fell apart and the frustration showed. Direction changes through T9 were messy all day. Next: a reset routine between runs.',
          sessions: [
            S('Free Practice', '09:00', ['Dry', 'New', 5, 0.30, 0.10], [4, 4, 4, 4, 4, 4, 4, 4], null, 'Good start, T1 braking strong.', 'Messy exit of T9.', ['Clean exit of T9', 'Brake at the marker into T1', 'Look ahead in T4'], 'T1.', 'Two steering inputs through direction changes (T9).', 'Strong into T1.', 'Two steering inputs through direction changes (T9).', ['One clean steering input through direction changes (T9)'], 'Baseline'),
            S('Free Practice', '11:00', ['Mixed', 'Fresh', 11, 0.80, 0.40], [2, 4, 2, 2, 2, 2, 2, 2], [2, 3, 2], 'Stayed out of trouble.', 'Got frustrated when it started raining, did not want to push, braking early everywhere.', ['Don\'t brake too early when it\'s damp', 'Clean exit of T9'], 'No offs.', 'Too careful in the damp.', 'No offs.', 'Lifting and braking early in the damp, frustrated.', ['Look for grip off the racing line in the damp', 'One clean steering input through direction changes (T9)'], 'Wet-ish pressures'),
            S('Free Practice', '13:30', ['Wet', 'New', 4, 0.40, 0.10], [4, 4, 4, 4, 4, 4, 4, 4], [3, 3], 'Loved the wet, found grip off line.', 'T9 exit still messy.', ['Clean exit of T9', 'Find grip off line in the wet'], 'Wet lines.', 'Two steering inputs through direction changes (T9).', 'Excellent in the wet.', 'Two steering inputs through direction changes (T9).', ['One clean steering input through direction changes (T9)'], 'Full wet'),
            S('Free Practice', '15:30', ['Dry', 'Old', 10, 0.70, 0.35], [2, 3, 2, 2, 3, 2, 2, 2], [2, 2], 'Finished the session.', 'Annoyed about the last run and thinking about the result. Tight on the wheel, messy through T9 again.', ['Clean exit of T9', 'Loose hands on the wheel'], 'Finished.', 'Tension and T9.', 'Finished.', 'Tense and messy in T9.', ['Reset between runs'], 'Back to dry'),
          ],
        },
        { // BAD day
          date: '2026-11-07', title: 'Saturday · qualifying and heats', dayType: 'race', ...K, track: 'Lonato', event: 'Champions of the Future',
          coach: 'A tough day. Qualifying pressure tightened everything, then the contact in Heat 1 started a spiral that carried into Heat 2. The plans were all "don\'t" statements. Next: one reset routine after a mistake, and plans written as what to do.',
          sessions: [
            S('Qualifying', '09:00', ['Dry', 'New', 14, 0.55, 0.30], [2, 4, 2, 2, 2, 1, 2, 2], [2, 2], 'Got a lap in.', 'Thinking about the grid position, tight, overdriving T9.', ['Don\'t overdrive T9', 'Don\'t think about the result'], 'Clean lap.', 'Overdriving, tension.', 'Got a clean lap.', 'Overdriving T9, tight, half a second away.', ['Focus on the next corner']),
            S('Heat', '12:00', ['Dry', 'Fresh', 18, 1.10, 0.70, 14], [2, 4, 2, 2, 2, 2, 2, 1], [1, 1], 'Nothing really.', 'Contact at T1 on lap 2, lost it after that, angry, made more mistakes.', ['Don\'t let a mistake ruin the session', 'Don\'t brake too early into T1'], 'Kept going.', 'Spiral after contact.', 'Kept going after the contact.', 'Spiralled after the contact, mistakes every lap after.', ['After a mistake: reset by the next corner']),
            S('Heat', '15:00', ['Dry', 'Old', 16, 0.95, 0.60, 18], [2, 3, 2, 2, 2, 2, 1, 1], [1, 2], 'Gained two places.', 'Still angry about Heat 1, watching my teammate\'s position, tight.', ['Don\'t watch the others', 'Don\'t brake too early into T1'], 'Two places.', 'Carrying Heat 1.', 'Gained two places.', 'Still carrying Heat 1, racing the teammate instead of the track.', ['Reset routine before every session', 'Use track position: protect the inside into T1']),
          ],
        },
        { // RECOVERY day
          date: '2026-11-08', title: 'Sunday · finals', dayType: 'race', ...K, track: 'Lonato', event: 'Champions of the Future',
          coach: 'A full recovery. The reset routine and clear plans changed everything: P16 to P5 in a day. One clean input through direction changes (T9) is still the technical gap. Next: T9 exit, with the same routine.',
          sessions: [
            S('Heat', '09:30', ['Dry', 'New', 12, 0.45, 0.20, 16], [4, 4, 3, 4, 4, 4, 4, 3], null, 'The reset routine before the start worked, passed four.', 'One mistake in T9, but moved on.', ['Breathe and reset after a mistake', 'Clean exit of T9', 'Commit to moves into T1'], 'Four places.', 'Chicane.', 'Reset routine worked, four places.', 'One mistake in T9.', ['Keep the reset routine']),
            S('Pre-final', '12:30', ['Dry', 'Fresh', 8, 0.30, 0.10, 12], [4, 4, 4, 5, 4, 4, 4, 4], [4, 3, 4], 'Strong moves into T1, calm.', 'T9 exit still a bit messy.', ['Clean exit of T9', 'Breathe and reset after a mistake'], 'Overtakes.', 'Two steering inputs through direction changes (T9).', 'Committed overtakes into T1.', 'Two steering inputs through direction changes (T9).', ['One clean steering input through direction changes (T9)']),
            S('Final', '15:30', ['Dry', 'New', 5, 0.20, 0.02, 8], [5, 4, 5, 5, 5, 5, 5, 4], [3, 4], 'Best race of the year, P5, relaxed the whole way.', 'T9 exit still not quite clean.', ['Same reset routine every session', 'Clean exit of T9'], 'Relaxed race.', 'Two steering inputs through direction changes (T9).', 'Relaxed and committed, P5 from P8.', 'T9 exit still the gap.', ['This routine is the standard now']),
          ],
        },
      ],
    },
    {
      name: 'F4 Round 3 · Spa',
      days: [
        { // GOOD practice
          date: '2026-11-27', title: 'Friday practice', dayType: 'race', ...C, track: 'Spa', event: 'F4 Championship',
          coach: 'Strong Friday. Braking into T18 moved forward fast and the routine held. Take the same routine into qualifying.',
          sessions: [
            S('Practice', '10:00', ['Dry', 'New', 6, 0.35, 0.10], [4, 4, 4, 4, 4, 4, 4, 4], null, 'Comfortable straight away, flat through T3.', 'Braking too early into T18.', ['Brake later into T18', 'Use all the exit kerb at T1', 'Same routine every run'], 'T3 flat.', 'T18 braking.', 'Confident from lap one.', 'Not pushing the entries (T18).', ['Pushing entries more (T18)'], 'Low downforce baseline'),
            S('Practice', '14:30', ['Dry', 'Fresh', 4, 0.22, 0.04], [5, 4, 4, 5, 4, 4, 4, 4], [4, 4, 4], 'T18 braking much better.', 'Small moment at T10.', ['Same routine before qualifying', 'Find a gap before the push lap'], 'T18.', 'T10.', 'T18 sorted, quick in sector 2.', 'Moment at T10.', ['Qualifying: same routine, find a gap'], '+1 click rear wing'),
          ],
        },
        { // PRESSURE day
          date: '2026-11-28', title: 'Saturday · qualifying and race 1', dayType: 'race', ...C, track: 'Spa', event: 'F4 Championship',
          coach: 'The practice pace did not make it into qualifying. Tight body and early braking, the same pattern as the fading run in Barcelona. The race was cleaner. Next: the breathing routine before every counted session.',
          sessions: [
            S('Qualifying', '09:40', ['Dry', 'New', 11, 0.52, 0.25], [3, 4, 2, 3, 2, 2, 2, 3], [2, 2], 'Got a gap.', 'Tight in the body, gripping the wheel, thinking about the grid position. Braked early into T18 on the push lap.', ['Breathe out on the straight after T4', 'Brake at my practice marker into T18', 'Focus on the next corner, not the result'], 'Found a gap.', 'Tension, early braking.', 'Good gap.', 'Tense, braking early into T18, half a second off practice.', ['Pushing entries more (T18)']),
            S('Qualifying', '10:10', ['Mixed', 'New', 9, 0.48, 0.20], [3, 4, 2, 3, 3, 3, 3, 3], [3, 2, 3], 'Better in sector 1.', 'Still tight, tricky damp patches.', ['Breathe out on the straight after T4', 'Brake at my practice marker into T18'], 'Sector 1.', 'Still tense.', 'Sector 1 better.', 'Still tense, braking early into T18.', ['Breathe, then commit']),
            S('Race', '15:00', ['Dry', 'Fresh', 9, 0.35, 0.10, 9], [4, 4, 3, 4, 4, 3, 3, 3], [3, 3], 'Good start, held position.', 'Could not pass at T18, frustrated.', ['Commit to the move into T18', 'Breathe out on the straight after T4'], 'Clean race.', 'Overtaking.', 'Clean race, good start.', 'Hesitant on the move into T18.', ['Commit earlier to overtakes', 'Pushing entries more (T18)']),
          ],
        },
        { // MIXED day: DNF then the best drive
          date: '2026-11-29', title: 'Sunday · races 2 and 3', dayType: 'race', ...C, track: 'Spa', event: 'F4 Championship',
          coach: 'Two different races. Race 2 ended in the gravel after over-pushing post-contact; race 3 was the best drive of the year, P12 to P5. The difference was the reset. Next: the same routine into qualifying.',
          sessions: [
            S('Race', '10:30', ['Dry', 'New', null, null, null, 9], [3, 4, 2, 3, 2, 2, 3, 1], [3, 2], 'Good start, up to P7.', 'Got hit at T1, then pushed too hard to recover and went off at T10. So frustrated.', ['Reset after contact before pushing again', 'Brake later into T18'], 'Good start.', 'Over-pushing after contact.', 'Good start.', 'Over-pushed after the contact, off at T10.', ['After contact: one lap to reset'], '', { dnf: true }),
            S('Race', '15:30', ['Dry', 'Old', 5, 0.18, -0.03, 12], [5, 4, 5, 5, 5, 5, 5, 4], [4, 3], 'From P12 to P5, calm the whole race.', 'Could have attacked earlier.', ['Same routine before every race'], 'Relaxed and committed.', 'Nothing major.', 'Relaxed and committed, seven places.', 'Nothing major.', ['Same routine for qualifying next time']),
          ],
        },
      ],
    },
  ];

  function loaded() {
    return Store.events().some((e) => e.sample);
  }

  function load() {
    if (loaded()) return;
    const ids = Object.fromEntries(Store.points({ includeInactive: true }).filter((p) => p.key).map((p) => [p.key, p.id]));
    EVENTS.forEach((ev) => {
      const e = Store.createEvent({ name: ev.name, sample: true });
      ev.days.forEach((dd) => {
        const day = Store.createDay({
          date: dd.date, title: dd.title, dayType: dd.dayType, vehicleType: dd.vehicleType,
          vehicleModel: dd.vehicleModel, track: dd.track, event: dd.event, eventId: e.id, sample: true,
        });
        let prev = null;
        dd.sessions.forEach((x) => {
          const s = Store.createSession({ dayId: day.id, sessionType: x.type, time: x.time });
          const [conditions, tyres, position, gapP1, gapTeammate, startPos] = x.d;
          Store.saveDetails(s.id, { conditions, tyres, position, gapP1, gapTeammate, ...(startPos ? { startPos, dnf: !!x.dnf } : {}) });
          const ratings = {};
          KEYS.forEach((k, i) => ids[k] && (ratings[ids[k]] = x.r[i]));
          const followUp = prev && x.fu
            ? { fromSessionId: prev.id, items: prev.analysis.actions.map((text, i) => ({ text, level: x.fu[i] ?? null })) }
            : null;
          Store.saveReflection(s.id, { ratings, wentWell: x.well, notMaximised: x.nm, followUp, startedAt: new Date(Date.now() - 75000).toISOString() });
          Store.saveAnalysis(s.id, { wentWell: x.a.well, improve: x.a.improve, actions: x.a.actions });
          Store.saveCoach(s.id, { wentWell: x.c.well, didPoorly: x.c.poor, feedback: x.c.fb, setup: x.c.setup });
          prev = Store.session(s.id);
        });
        Store.updateDay(day.id, { coachSummary: { text: dd.coach, completedAt: new Date().toISOString() } });
      });
    });
  }

  function remove() {
    Store.days().filter((d) => d.sample).forEach((d) => Store.deleteDay(d.id));
    Store.events().filter((e) => e.sample).forEach((e) => Store.deleteEvent(e.id));
  }

  window.Samples = { load, remove, loaded };
})();

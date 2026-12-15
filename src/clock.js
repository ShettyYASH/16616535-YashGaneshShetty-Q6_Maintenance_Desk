/**
 * Plant clock.
 *
 * The brief pins "Today = 2026-11-10 IST" and gives sample events at 02:15 and
 * 02:30. By default the plant clock starts at 02:45 IST on that day and advances
 * with real elapsed time. The anchor is persisted so a restart does not reset
 * plant time. CLOCK_MODE=system uses the host clock instead.
 */
export const SCENARIO_START_ISO = '2026-11-10T02:45:00+05:30';
export const SCENARIO_START_MS = Date.parse(SCENARIO_START_ISO);

export function createClock(db, { mode = process.env.CLOCK_MODE || 'scenario', realNow = Date.now } = {}) {
  if (mode === 'system') {
    return { mode: 'system', now: () => new Date(realNow()) };
  }

  let realRow = db.prepare("SELECT value FROM app_meta WHERE key = 'clock_anchor_real'").get();
  let scenarioRow = db.prepare("SELECT value FROM app_meta WHERE key = 'clock_anchor_scenario'").get();

  if (!realRow || !scenarioRow) {
    const real = realNow();
    const setMeta = db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)');
    setMeta.run('clock_anchor_real', String(real));
    setMeta.run('clock_anchor_scenario', String(SCENARIO_START_MS));
    realRow = { value: String(real) };
    scenarioRow = { value: String(SCENARIO_START_MS) };
  }

  const anchorReal = Number(realRow.value);
  const anchorScenario = Number(scenarioRow.value);

  return {
    mode: 'scenario',
    now: () => new Date(anchorScenario + Math.max(0, realNow() - anchorReal)),
  };
}

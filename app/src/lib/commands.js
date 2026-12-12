// Voice / text command parser. Pure functions only (unit-tested).
// parseCommand(text) -> command object or null
// toPayload(cmd, status) -> { payload, say } | { nudge, say } | { error }

const norm = (t) =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(hey|ok|okay|please|robot|crv|crv01|the|now|can you|could you)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const has = (s, re) => re.test(s);

export function parseCommand(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const s = norm(raw);
  if (!s) return null;

  // 1. Emergency stop always wins.
  if (has(s, /\b(emergency|panic|e stop|estop)\b/)) return { kind: 'estop' };

  // 2. Stop everything.
  if (
    has(s, /\b(stop|halt|end|finish|shut|turn off|switch off)\b.*\b(cleaning|everything|all|down)\b/) ||
    has(s, /\b(everything|all)\b.*\b(off|stop)\b/) ||
    has(s, /\bshut down\b|\bpower off\b/)
  )
    return { kind: 'stopAll' };

  // 3. Pause / resume.
  if (has(s, /\bpause\b/)) return { kind: 'pause' };
  if (has(s, /\b(resume|continue|unpause)\b/)) return { kind: 'resume' };

  // 4. Mode: manual / auto.
  if (has(s, /\bmanual\b|\btake control\b/)) return { kind: 'manual' };
  if (has(s, /\b(auto|autonomous|automatic)\b/)) {
    return has(s, /\b(off|stop|disable|exit)\b/) ? { kind: 'manual' } : { kind: 'auto' };
  }

  const off = has(s, /\b(off|stop|disable)\b/);
  const starting = has(s, /\b(start|begin|run|clean|go)\b/);

  // 5. Water pump / mopping off.
  if (has(s, /\b(pump|water)\b/)) return { kind: 'pump', on: !off };
  if (has(s, /\bmop(ping)?\b/) && off) return { kind: 'pump', on: false };

  // 6. Vacuum motor off.
  if (has(s, /\bvacuum(ing)?\b/) && off) return { kind: 'vacuum', on: false };

  // 7. Cleaning mode (before generic movement words).
  if (has(s, /\b(both|hybrid)\b/) || has(s, /\bvacuum(ing)?\b.*\bmop(ping)?\b|\bmop(ping)?\b.*\bvacuum(ing)?\b/))
    return { kind: 'mode', mode: 2, start: starting };
  if (has(s, /\bvacuum(ing)?\b/)) return { kind: 'mode', mode: 0, start: starting };
  if (has(s, /\bmop(ping)?\b/)) return { kind: 'mode', mode: 1, start: starting };

  // 8. Start cleaning.
  if (has(s, /\b(start|begin)\b.*\bclean(ing)?\b|\bclean (room|floor|house)\b|^(start|begin|go)$/))
    return { kind: 'startCleaning' };

  // 9. Manual movement (a short, timed nudge).
  if (has(s, /\b(forward|ahead|straight)\b/)) return { kind: 'move', dir: 'forward' };
  if (has(s, /\b(back|backward|backwards|reverse)\b/)) return { kind: 'move', dir: 'backward' };
  if (has(s, /\bleft\b/)) return { kind: 'move', dir: 'left' };
  if (has(s, /\bright\b/)) return { kind: 'move', dir: 'right' };

  // 10. Plain stop.
  if (has(s, /\b(stop|halt|freeze|wait)\b/)) return { kind: 'stop' };

  return null;
}

export const NUDGE_MS = 1500;

const MODE_NAMES = ['vacuum only', 'mopping only', 'vacuum and mop'];

export function toPayload(cmd, status) {
  switch (cmd.kind) {
    case 'estop':
    case 'stopAll':
      // Key order matters: the firmware applies keys in this order.
      return {
        payload: { autoMode: false, vacuum: false, pump: false, movement: 'stop' },
        say: cmd.kind === 'estop' ? 'Emergency stop' : 'Stopping everything',
      };
    case 'stop':
      return { payload: { autoMode: false, movement: 'stop' }, say: 'Stopped. Manual mode' };
    case 'pause':
      return { payload: { pause: true }, say: 'Paused' };
    case 'resume':
      return { payload: { pause: false }, say: 'Resuming' };
    case 'manual':
      return { payload: { autoMode: false, movement: 'stop' }, say: 'Manual mode' };
    case 'auto':
    case 'startCleaning':
      return { payload: { autoMode: true, pause: false }, say: 'Autonomous cleaning' };
    case 'mode': {
      const payload = { cleaningMode: cmd.mode };
      if (cmd.start) Object.assign(payload, { autoMode: true, pause: false });
      return { payload, say: `Mode: ${MODE_NAMES[cmd.mode]}${cmd.start ? ', starting' : ''}` };
    }
    case 'vacuum':
      return { payload: { vacuum: cmd.on }, say: `Vacuum ${cmd.on ? 'on' : 'off'}` };
    case 'pump':
      return { payload: { pump: cmd.on }, say: `Water pump ${cmd.on ? 'on' : 'off'}` };
    case 'move':
      if (!status) return { error: 'Not connected to the robot.' };
      if (status.autoMode) return { error: 'Switch to manual mode first (say "manual mode").' };
      if (status.isPaused) return { error: 'The robot is paused. Say "resume" first.' };
      return { nudge: cmd.dir, say: `Moving ${cmd.dir}` };
    default:
      return { error: 'Unknown command.' };
  }
}

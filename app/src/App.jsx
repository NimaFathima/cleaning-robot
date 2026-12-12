import { useCallback, useEffect, useRef, useState } from 'react';
import { useRobotStatus, useVoice, normalizeBase, sendControl } from './hooks.js';
import { parseCommand, toPayload, NUDGE_MS } from './lib/commands.js';

const MODES = ['Vacuum only', 'Mop only', 'Vacuum + Mop'];
const HOLD_MS = 400; // re-send interval while a move is held (firmware stops after 1.5 s of silence)

export default function App() {
  const [ip, setIp] = useState(() => localStorage.getItem('robotIp') || '');
  const [base, setBase] = useState('');
  const { status, error } = useRobotStatus(base);
  const [log, setLog] = useState([]);
  const [text, setText] = useState('');
  const [speak, setSpeak] = useState(true);
  const holdRef = useRef(null);
  const nudgeRef = useRef(null);
  const connected = !!status;

  const add = useCallback((kind, msg) => setLog((l) => [{ id: Date.now() + Math.random(), kind, msg }, ...l].slice(0, 40)), []);
  const say = useCallback((m) => {
    if (speak && 'speechSynthesis' in window) window.speechSynthesis.speak(new SpeechSynthesisUtterance(m));
  }, [speak]);

  const send = useCallback(async (payload) => {
    try { await sendControl(base, payload); return true; }
    catch (e) { add('error', `Send failed: ${e.message}`); return false; }
  }, [base, add]);

  const stopHold = useCallback(() => {
    clearInterval(holdRef.current); clearTimeout(nudgeRef.current);
    holdRef.current = null;
    if (base) send({ movement: 'stop' });
  }, [base, send]);

  const startHold = useCallback((dir, durationMs) => {
    clearInterval(holdRef.current); clearTimeout(nudgeRef.current);
    send({ movement: dir });
    holdRef.current = setInterval(() => send({ movement: dir }), HOLD_MS);
    if (durationMs) nudgeRef.current = setTimeout(stopHold, durationMs);
  }, [send, stopHold]);

  const run = useCallback(async (cmd) => {
    const r = toPayload(cmd, status);
    if (r.error) { add('error', r.error); say(r.error); return; }
    clearInterval(holdRef.current); clearTimeout(nudgeRef.current);
    if (r.nudge) { startHold(r.nudge, NUDGE_MS); add('robot', `${r.say} (${NUDGE_MS / 1000}s)`); say(r.say); return; }
    const ok = await send(r.payload);
    if (ok) { add('robot', `${r.say}  →  ${JSON.stringify(r.payload)}`); say(r.say); }
  }, [status, send, add, say, startHold]);

  const onUtterance = useCallback((t) => {
    add('you', t);
    const cmd = parseCommand(t);
    if (!cmd) { add('error', "Didn't understand. Try: start cleaning, pause, vacuum only, manual mode, forward, emergency stop."); return; }
    run(cmd);
  }, [add, run]);

  const voice = useVoice((t) => onUtterance(t));

  // Keyboard drive (WASD / arrows) in manual mode; Space = stop.
  useEffect(() => {
    const keyDir = { w: 'forward', arrowup: 'forward', s: 'backward', arrowdown: 'backward', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right' };
    const down = (e) => {
      if (e.repeat || ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      if (k === ' ') { e.preventDefault(); run({ kind: 'estop' }); return; }
      if (keyDir[k] && connected && !status.autoMode && !status.isPaused) { e.preventDefault(); startHold(keyDir[k]); }
    };
    const up = (e) => { if (keyDir[e.key.toLowerCase()] && holdRef.current) stopHold(); };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, [connected, status, run, startHold, stopHold]);

  // Leaving the page while a move is held must stop it.
  useEffect(() => () => { clearInterval(holdRef.current); clearTimeout(nudgeRef.current); }, []);

  const connect = (e) => {
    e.preventDefault();
    const b = normalizeBase(ip);
    localStorage.setItem('robotIp', ip.trim());
    setBase(b);
  };

  const canDrive = connected && !status.autoMode && !status.isPaused;
  const dpad = (dir, label) => (
    <button
      className="dpad" disabled={!canDrive}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); startHold(dir); }}
      onPointerUp={stopHold} onPointerCancel={stopHold}
    >{label}</button>
  );

  return (
    <main>
      <header>
        <h1>Cleaning Robot Control</h1>
        <span className={`badge ${connected ? 'ok' : 'bad'}`}>{connected ? 'Connected' : base ? 'Disconnected' : 'Not connected'}</span>
      </header>

      <form className="card row" onSubmit={connect}>
        <label>ESP32 IP address
          <input value={ip} onChange={(e) => setIp(e.target.value)} placeholder="e.g. 192.168.1.50" inputMode="decimal" />
        </label>
        <button type="submit">Connect</button>
        {error && !connected && <span className="err">{error}</span>}
      </form>

      <button className="estop" disabled={!base} onClick={() => run({ kind: 'estop' })}>EMERGENCY STOP (Space)</button>

      <section className="grid">
        <div className="card">
          <h2>Status</h2>
          {connected ? (
            <dl>
              <dt>Mode</dt><dd>{status.autoMode ? 'Autonomous' : 'Manual'}{status.isPaused ? ' (paused)' : ''}</dd>
              <dt>Movement</dt><dd>{status.movement}</dd>
              <dt>Cleaning</dt><dd>{MODES[status.cleaningMode] ?? '?'}</dd>
              <dt>Vacuum / Pump</dt><dd>{status.vacuumOn ? 'ON' : 'off'} / {status.pumpOn ? 'ON' : 'off'}</dd>
              <dt>Front / Back</dt><dd>{status.sensors.frontDistance} cm / {status.sensors.backDistance} cm</dd>
              <dt>IR left / right</dt><dd>{status.sensors.irLeft} / {status.sensors.irRight}</dd>
              <dt>Avoidance</dt><dd>{status.avoidanceState}</dd>
              <dt>Wi-Fi / Uptime</dt><dd>{status.wifiSignal} dBm / {status.uptime}s</dd>
            </dl>
          ) : <p className="muted">Enter the robot's IP (shown in the Arduino Serial Monitor) and press Connect.</p>}
          <p className="muted small">Battery is not measured by the robot firmware, so it is not shown.</p>
        </div>

        <div className="card">
          <h2>Controls</h2>
          <div className="btns">
            <button disabled={!connected} onClick={() => run({ kind: 'startCleaning' })}>Start (auto)</button>
            <button disabled={!connected} onClick={() => run({ kind: 'manual' })}>Manual</button>
            <button disabled={!connected} onClick={() => run({ kind: status?.isPaused ? 'resume' : 'pause' })}>{status?.isPaused ? 'Resume' : 'Pause'}</button>
          </div>
          <div className="btns">
            {MODES.map((m, i) => <button key={m} disabled={!connected} className={status?.cleaningMode === i ? 'on' : ''} onClick={() => run({ kind: 'mode', mode: i, start: false })}>{m}</button>)}
          </div>
          <div className="btns">
            <button disabled={!connected} className={status?.vacuumOn ? 'on' : ''} onClick={() => run({ kind: 'vacuum', on: !status.vacuumOn })}>Vacuum motor</button>
            <button disabled={!connected} className={status?.pumpOn ? 'on' : ''} onClick={() => run({ kind: 'pump', on: !status.pumpOn })}>Water pump</button>
          </div>
          <h3>Manual drive {canDrive ? '' : <span className="muted small">(switch to Manual, not paused)</span>}</h3>
          <div className="pad">
            <span />{dpad('forward', '▲')}<span />
            {dpad('left', '◀')}<button className="dpad" disabled={!canDrive} onClick={stopHold}>■</button>{dpad('right', '▶')}
            <span />{dpad('backward', '▼')}<span />
          </div>
          <p className="muted small">Hold a button or W/A/S/D. Release = stop. The robot also stops by itself if commands stop arriving.</p>
        </div>

        <div className="card">
          <h2>Voice &amp; text commands</h2>
          <div className="row">
            <button className={voice.listening ? 'on' : ''} disabled={!voice.supported || !connected} onClick={voice.listening ? voice.stop : voice.start}>
              {voice.listening ? '● Listening… (tap to stop)' : '🎤 Speak'}
            </button>
            <label className="check"><input type="checkbox" checked={speak} onChange={(e) => setSpeak(e.target.checked)} /> Spoken replies</label>
          </div>
          {!voice.supported && <p className="err small">This browser has no speech recognition. Use Chrome or Edge on a laptop, or type below.</p>}
          {voice.voiceError && <p className="err small">Voice error: {voice.voiceError}</p>}
          <form className="row" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onUtterance(text); setText(''); } }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder='type a command, e.g. "vacuum only"' disabled={!connected} />
            <button type="submit" disabled={!connected}>Send</button>
          </form>
          <p className="muted small">Examples: <em>start cleaning · pause · resume · vacuum only · mop mode · vacuum and mop · pump off · manual mode · forward · turn left · stop · emergency stop</em>. Movement by voice is a {NUDGE_MS / 1000}s step and only works in manual mode.</p>
        </div>

        <div className="card">
          <h2>Command log</h2>
          <ul className="log">
            {log.length === 0 && <li className="muted">Nothing yet.</li>}
            {log.map((l) => <li key={l.id} className={l.kind}>{l.kind === 'you' ? '🗣 ' : l.kind === 'error' ? '⚠ ' : '🤖 '}{l.msg}</li>)}
          </ul>
        </div>
      </section>
    </main>
  );
}

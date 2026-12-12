// Mock ESP32 for development and tests. NOT the real robot.
// Mirrors the API and rules of firmware/esp32_robot/esp32_robot.ino:
//   GET /status, POST /control (+ CORS), movement only in manual mode and not paused,
//   dead-man timeout, cleaningMode presets.
// Run:  node tools/mock-esp32.js [port]     (default 8080)
import http from 'node:http';
import { fileURLToPath } from 'node:url';

export function createMockEsp32({ moveTimeoutMs = 1500 } = {}) {
  const state = {
    autoMode: true, vacuumOn: true, pumpOn: true, isPaused: false, cleaningMode: 2,
    movement: 'IDLE', lastMoveCmd: 0, start: Date.now(),
  };
  const log = [];
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
  const send = (res, code, body, type = 'application/json') => {
    res.writeHead(code, { ...cors, 'Content-Type': type });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
  const deadman = () => {
    if (!state.autoMode && !state.isPaused && !['STOPPED', 'IDLE'].includes(state.movement)
        && Date.now() - state.lastMoveCmd > moveTimeoutMs) state.movement = 'STOPPED';
  };
  const status = () => {
    deadman();
    const t = (Date.now() - state.start) / 1000;
    return {
      autoMode: state.autoMode, vacuumOn: state.vacuumOn, pumpOn: state.pumpOn,
      movement: state.autoMode && !state.isPaused ? 'FORWARD' : state.movement,
      isPaused: state.isPaused, cleaningMode: state.cleaningMode,
      battery: 100, runtime: Math.floor(t),
      sensors: { irLeft: 'CLEAR', irRight: 'CLEAR', frontDistance: 40 + Math.round(10 * Math.sin(t)), backDistance: -1 },
      avoidanceState: 'IDLE', wifiSignal: -52, uptime: Math.floor(t),
    };
  };
  const control = (doc) => {
    if ('autoMode' in doc) { state.autoMode = !!doc.autoMode; if (!state.autoMode) state.movement = 'STOPPED'; }
    if ('vacuum' in doc) state.vacuumOn = !!doc.vacuum;
    if ('pump' in doc) state.pumpOn = !!doc.pump;
    if ('movement' in doc && !state.autoMode && !state.isPaused) {
      const m = { forward: 'FORWARD', backward: 'BACKWARD', left: 'LEFT', right: 'RIGHT', stop: 'STOPPED' }[doc.movement];
      if (m) { state.movement = m; state.lastMoveCmd = Date.now(); }
    }
    if ('pause' in doc) { state.isPaused = !!doc.pause; if (state.isPaused) state.movement = 'STOPPED'; }
    if ('cleaningMode' in doc) {
      state.cleaningMode = doc.cleaningMode;
      state.vacuumOn = doc.cleaningMode !== 1;
      state.pumpOn = doc.cleaningMode !== 0;
    }
  };
  const server = http.createServer((req, res) => {
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    if (req.url === '/status' && req.method === 'GET') return send(res, 200, status());
    if (req.url === '/control' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        try { const doc = JSON.parse(body); log.push(doc); control(doc); send(res, 200, { success: true }); }
        catch { send(res, 400, { error: 'Invalid JSON' }); }
      });
      return;
    }
    if (req.url === '/') return send(res, 200, 'Mock ESP32 cleaning robot', 'text/plain');
    send(res, 404, '404: Not Found', 'text/plain');
  });
  return { server, state, log };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2]) || 8080;
  createMockEsp32().server.listen(port, () => console.log(`Mock ESP32 on http://localhost:${port}  (not a real robot)`));
}

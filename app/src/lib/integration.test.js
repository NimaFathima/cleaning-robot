// End-to-end: real parser + real API client against the mock ESP32 (tools/mock-esp32.js).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createMockEsp32 } from '../../../tools/mock-esp32.js';
import { getStatus, sendControl, normalizeBase } from './robotApi.js';
import { parseCommand, toPayload } from './commands.js';

let mock, base;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Same pipeline the UI uses: text -> command -> payload -> POST /control
async function say(text) {
  const cmd = parseCommand(text);
  const r = toPayload(cmd, await getStatus(base));
  if (r.payload) await sendControl(base, r.payload);
  return r;
}

beforeAll(async () => {
  mock = createMockEsp32({ moveTimeoutMs: 300 });
  await new Promise((res) => mock.server.listen(0, res));
  base = normalizeBase(`localhost:${mock.server.address().port}`);
});
afterAll(() => mock.server.close());

describe('voice pipeline -> mock ESP32', () => {
  it('normalizes the IP input', () => {
    expect(normalizeBase('192.168.1.5')).toBe('http://192.168.1.5');
    expect(normalizeBase(' http://10.0.0.2/ ')).toBe('http://10.0.0.2');
  });
  it('reads status', async () => {
    const s = await getStatus(base);
    expect(s).toHaveProperty('autoMode');
    expect(s.sensors).toHaveProperty('frontDistance');
  });
  it('"vacuum only" changes the cleaning mode and actuators', async () => {
    await say('vacuum only');
    const s = await getStatus(base);
    expect(s.cleaningMode).toBe(0);
    expect(s.vacuumOn).toBe(true);
    expect(s.pumpOn).toBe(false);
  });
  it('"manual mode" then movement works; auto mode refuses movement', async () => {
    await say('auto mode');
    expect((await say('go forward')).error).toMatch(/manual/);
    await say('manual mode');
    expect((await getStatus(base)).autoMode).toBe(false);
    await sendControl(base, { movement: 'forward' });
    expect((await getStatus(base)).movement).toBe('FORWARD');
  });
  it('dead-man timeout stops a move that is not re-sent', async () => {
    await sendControl(base, { movement: 'left' });
    expect((await getStatus(base)).movement).toBe('LEFT');
    await wait(450);
    expect((await getStatus(base)).movement).toBe('STOPPED');
  });
  it('pause blocks movement; resume allows it', async () => {
    await say('pause');
    await sendControl(base, { movement: 'forward' });
    expect((await getStatus(base)).movement).not.toBe('FORWARD');
    expect((await say('go forward')).error).toMatch(/paused/);
    await say('resume');
    expect((await getStatus(base)).isPaused).toBe(false);
  });
  it('emergency stop switches everything off and stops', async () => {
    await say('auto mode');
    await say('start vacuum and mop');
    await say('emergency stop');
    const s = await getStatus(base);
    expect(s).toMatchObject({ autoMode: false, vacuumOn: false, pumpOn: false });
    expect(s.movement).toBe('STOPPED');
  });
  it('CORS headers are present (browser access)', async () => {
    const res = await fetch(`${base}/control`, { method: 'OPTIONS' });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });
  it('rejects invalid JSON', async () => {
    const res = await fetch(`${base}/control`, { method: 'POST', body: 'not json' });
    expect(res.status).toBe(400);
  });
});

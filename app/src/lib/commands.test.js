import { describe, it, expect } from 'vitest';
import { parseCommand, toPayload } from './commands.js';

const k = (t) => parseCommand(t)?.kind ?? null;

describe('parseCommand', () => {
  it('emergency stop wins over everything', () => {
    expect(k('emergency stop')).toBe('estop');
    expect(k('Robot, EMERGENCY!')).toBe('estop');
  });
  it('stop everything vs plain stop', () => {
    expect(k('stop cleaning')).toBe('stopAll');
    expect(k('turn everything off')).toBe('stopAll');
    expect(k('shut down')).toBe('stopAll');
    expect(k('stop')).toBe('stop');
    expect(k('please halt')).toBe('stop');
  });
  it('pause and resume', () => {
    expect(k('pause')).toBe('pause');
    expect(k('resume cleaning')).toBe('resume');
    expect(k('continue')).toBe('resume');
  });
  it('auto and manual', () => {
    expect(k('auto mode')).toBe('auto');
    expect(k('switch to manual mode')).toBe('manual');
    expect(k('turn auto mode off')).toBe('manual');
  });
  it('cleaning modes', () => {
    expect(parseCommand('vacuum only')).toMatchObject({ kind: 'mode', mode: 0, start: false });
    expect(parseCommand('start vacuum')).toMatchObject({ kind: 'mode', mode: 0, start: true });
    expect(parseCommand('mop mode')).toMatchObject({ kind: 'mode', mode: 1 });
    expect(parseCommand('vacuum and mop')).toMatchObject({ kind: 'mode', mode: 2 });
    expect(parseCommand('hybrid cleaning')).toMatchObject({ kind: 'mode', mode: 2 });
    expect(parseCommand('start mopping')).toMatchObject({ kind: 'mode', mode: 1, start: true });
  });
  it('vacuum / pump switches', () => {
    expect(parseCommand('vacuum off')).toEqual({ kind: 'vacuum', on: false });
    expect(parseCommand('stop the vacuum')).toEqual({ kind: 'vacuum', on: false });
    expect(parseCommand('water pump on')).toEqual({ kind: 'pump', on: true });
    expect(parseCommand('turn off the pump')).toEqual({ kind: 'pump', on: false });
    expect(parseCommand('stop mopping')).toEqual({ kind: 'pump', on: false });
  });
  it('start cleaning', () => {
    expect(k('start cleaning')).toBe('startCleaning');
    expect(k('clean the room')).toBe('startCleaning');
    expect(k('start')).toBe('startCleaning');
  });
  it('movement', () => {
    expect(parseCommand('go forward')).toEqual({ kind: 'move', dir: 'forward' });
    expect(parseCommand('reverse')).toEqual({ kind: 'move', dir: 'backward' });
    expect(parseCommand('turn left')).toEqual({ kind: 'move', dir: 'left' });
    expect(parseCommand('turn right')).toEqual({ kind: 'move', dir: 'right' });
  });
  it('rejects junk', () => {
    expect(parseCommand('')).toBeNull();
    expect(parseCommand(null)).toBeNull();
    expect(parseCommand('what is the weather')).toBeNull();
  });
});

describe('toPayload', () => {
  const manual = { autoMode: false, isPaused: false };
  const auto = { autoMode: true, isPaused: false };

  it('stop-all payload turns manual first, then switches off, then stops (firmware key order)', () => {
    const { payload } = toPayload({ kind: 'estop' });
    expect(Object.keys(payload)).toEqual(['autoMode', 'vacuum', 'pump', 'movement']);
    expect(payload).toMatchObject({ autoMode: false, vacuum: false, pump: false, movement: 'stop' });
  });
  it('mode with start also starts autonomous cleaning', () => {
    expect(toPayload({ kind: 'mode', mode: 0, start: true }).payload).toEqual({
      cleaningMode: 0, autoMode: true, pause: false,
    });
    expect(toPayload({ kind: 'mode', mode: 1, start: false }).payload).toEqual({ cleaningMode: 1 });
  });
  it('movement needs a connected, manual, unpaused robot', () => {
    expect(toPayload({ kind: 'move', dir: 'forward' }, null).error).toMatch(/connected/);
    expect(toPayload({ kind: 'move', dir: 'forward' }, auto).error).toMatch(/manual/);
    expect(toPayload({ kind: 'move', dir: 'forward' }, { ...manual, isPaused: true }).error).toMatch(/paused/);
    expect(toPayload({ kind: 'move', dir: 'left' }, manual).nudge).toBe('left');
  });
});

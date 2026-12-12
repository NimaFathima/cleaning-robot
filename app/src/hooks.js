import { useCallback, useEffect, useRef, useState } from 'react';
import { getStatus, sendControl, normalizeBase } from './lib/robotApi.js';

// Polls /status once a second while `base` is set. Three failures in a row = disconnected.
export function useRobotStatus(base) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!base) { setStatus(null); return undefined; }
    let alive = true;
    let fails = 0;
    const tick = async () => {
      try {
        const s = await getStatus(base);
        if (!alive) return;
        fails = 0; setStatus(s); setError('');
      } catch (e) {
        if (!alive) return;
        fails += 1;
        if (fails >= 3) { setStatus(null); setError(e.name === 'AbortError' ? 'Timed out' : e.message); }
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => { alive = false; clearInterval(id); };
  }, [base]);
  return { status, error };
}

// Browser speech recognition (Chrome / Edge). Needs internet and a secure context (localhost is fine).
export function useVoice(onText) {
  const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  const recRef = useRef(null);
  const cbRef = useRef(onText);
  cbRef.current = onText;
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');

  const start = useCallback(() => {
    if (!SR) return;
    const rec = new SR();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onstart = () => { setListening(true); setVoiceError(''); };
    rec.onend = () => setListening(false);
    rec.onerror = (e) => { setListening(false); setVoiceError(e.error || 'voice error'); };
    rec.onresult = (e) => cbRef.current(e.results[0][0].transcript);
    recRef.current = rec;
    try { rec.start(); } catch { /* already started */ }
  }, [SR]);

  const stop = useCallback(() => recRef.current?.stop(), []);
  return { supported: !!SR, listening, voiceError, start, stop };
}

export { normalizeBase, sendControl };

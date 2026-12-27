import { useCallback, useEffect, useRef, useState } from 'react';
import { playCue } from './stadiumEffects.mjs';

const KEY = 'krikbuzz.stadiumSound';
function readPreference() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY));
    if (p && Number.isFinite(p.volume)) return { enabled: p.enabled === true, volume: Math.max(0, Math.min(100, p.volume)) };
  } catch { /* optional storage */ }
  return { enabled: false, volume: 45 };
}

export function useStadiumSound() {
  const [pref, setPref] = useState(readPreference);
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState('');
  const audio = useRef(null);
  const preference = useRef(pref);
  preference.current = pref;
  const enabledNow = useRef(false);
  const activation = useRef(0);
  const supported = typeof window !== 'undefined' && Boolean(window.AudioContext || window.webkitAudioContext);
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch { /* optional storage */ }
    if (audio.current) audio.current.output.gain.value = enabledNow.current ? pref.volume / 100 : 0;
  }, [pref]);
  useEffect(() => {
    function visibility() {
      if (audio.current) audio.current.output.gain.value = document.visibilityState === 'visible' && enabledNow.current ? preference.current.volume / 100 : 0;
    }
    document.addEventListener('visibilitychange', visibility);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      activation.current++; enabledNow.current = false;
      const old = audio.current; audio.current = null;
      if (old) void old.context.close().catch(() => {});
    };
  }, []);
  const play = useCallback(type => {
    const a = audio.current;
    if (!enabledNow.current || !a || !preference.current.volume || document.visibilityState !== 'visible' || window.speechSynthesis?.speaking) return;
    try { playCue(a.context, a.output, type); } catch { /* never interrupt scoring */ }
  }, []);
  async function toggle() {
    const request = ++activation.current;
    if (enabledNow.current) {
      enabledNow.current = false; setArmed(false); setPref(p => ({...p, enabled:false}));
      if (audio.current) audio.current.output.gain.value = 0;
      return;
    }
    if (!supported) return;
    setError('');
    try {
      if (!audio.current) {
        const Context = window.AudioContext || window.webkitAudioContext;
        const context = new Context();
        const output = context.createGain(); output.gain.value = 0; output.connect(context.destination);
        audio.current = {context, output};
      }
      const a = audio.current;
      await a.context.resume(); // must be initiated by a real user gesture
      if (request !== activation.current || audio.current !== a) return;
      if (a.context.state !== 'running') throw Error('Audio not available');
      enabledNow.current = true; a.output.gain.value = preference.current.volume / 100;
      setArmed(true); setPref(p => ({...p, enabled:true}));
      play('four');
    } catch { if (request === activation.current) setError('Sound could not start. Tap enable again.'); }
  }
  return { supported, pref, armed, error, toggle, play, setVolume: volume => setPref(p => ({...p, volume})) };
}

export function StadiumSoundControls({ sound }) {
  return <section className="stadium-sound" aria-label="Stadium sound effects">
    <div className="stadium-sound-title"><strong>Stadium sound</strong><small>{!sound.supported ? 'Unavailable in this browser' : sound.armed ? 'Live celebration sounds on' : sound.pref.enabled ? 'Tap to resume saved sound preference' : 'Optional live celebration sounds'}</small></div>
    <button type="button" className="fan-secondary" onClick={sound.toggle} disabled={!sound.supported} aria-pressed={sound.armed}>{sound.armed ? 'Mute sound' : 'Enable sound'}</button>
    <label className="stadium-volume">Volume <input type="range" min="0" max="100" step="5" value={sound.pref.volume} disabled={!sound.armed} onChange={e => sound.setVolume(Number(e.target.value))} aria-label="Stadium sound volume" /><span>{sound.pref.volume}%</span></label>
    <button type="button" className="fan-secondary" disabled={!sound.armed || !sound.pref.volume} onClick={() => sound.play('six')}>Test sound</button>
    <p className="stadium-feedback" role="status">{sound.error}</p>
  </section>;
}

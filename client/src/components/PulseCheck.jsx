import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, errorText } from '../api';
import { sampleFrame, estimatePulse } from '../rppg';

const SCAN_MS = 25000;
const MODE_KEY = 'raktsetu_pulse_mode';

/** Load the VitalLens browser library once (served by our own site, only when Real API is used). */
let vlModule = null;
function loadVitalLens() {
  if (window.VitalLens) return Promise.resolve({ VitalLens: window.VitalLens });
  if (!vlModule) {
    vlModule = new Promise((resolve, reject) => {
      const done = () => resolve({ VitalLens: window.VitalLens });
      window.addEventListener('vitallens-ready', done, { once: true });
      const el = document.createElement('script');
      el.type = 'module';
      el.src = '/vendor/vitallens/loader.js';
      el.onerror = () => { vlModule = null; reject(new Error('Could not load VitalLens')); };
      document.head.appendChild(el);
      setTimeout(() => { if (!window.VitalLens) { vlModule = null; reject(new Error('VitalLens load timeout')); } }, 30000);
    });
  }
  return vlModule;
}

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};
const lastConf = (v) => (Array.isArray(v?.confidence) ? v.confidence[v.confidence.length - 1] : v?.confidence ?? 0);

/**
 * Quick pulse check (general wellness, like the OTP choice: Demo or Real API).
 * Never used to decide who can donate: the blood bank checks haemoglobin and BP.
 */
export default function PulseCheck() {
  const { t } = useTranslation();
  const [real, setReal] = useState(false);
  const [mode, setModeState] = useState(() => localStorage.getItem(MODE_KEY) || 'demo');
  const [state, setState] = useState('idle'); // idle | starting | scanning | done | error
  const [progress, setProgress] = useState(0);
  const [hint, setHint] = useState('');
  const [live, setLive] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const videoRef = useRef(null);
  const stop = useRef(() => {});
  const diag = useRef('');
  const diagInfo = useRef(null);

  useEffect(() => { api.get('/vitals/options').then((r) => setReal(r.data.real)).catch(() => {}); }, []);
  useEffect(() => () => stop.current(), []);
  const setMode = (m) => { setModeState(m); localStorage.setItem(MODE_KEY, m); };
  const useMode = mode === 'real' && real ? 'real' : 'demo';

  const finish = (res) => { stop.current(); setResult(res); setState(res ? 'done' : 'error'); if (!res) setError(`${t('pulse.noReading')}${diag.current ? ` (${diag.current})` : ''}`); };

  async function start() {
    setError(''); setResult(null); setLive(null); setProgress(0); setHint(''); setState('starting'); diag.current = '';
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    } catch {
      setState('error'); setError(t('pulse.noCamera'));
      return;
    }
    const video = videoRef.current;
    video.srcObject = stream;
    await video.play().catch(() => {});
    const t0 = performance.now();
    let timer = null, raf = null, vl = null, stopped = false;
    stop.current = () => {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      cancelAnimationFrame(raf);
      if (video.cancelVideoFrameCallback) try { video.cancelVideoFrameCallback(raf); } catch { /* ignore */ }
      if (vl) { try { vl.stopVideoStream(); vl.close(); } catch { /* ignore */ } }
      stream.getTracks().forEach((tr) => tr.stop());
      video.srcObject = null;
    };

    if (useMode === 'demo') {
      // ---- Demo: read the skin colour rhythm here in the browser ----
      const canvas = document.createElement('canvas');
      canvas.width = 320; canvas.height = 240;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const samples = [];
      setState('scanning');
      // Sample once per new camera frame (not per screen refresh, which repeats frames)
      const perFrame = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
      let lastTime = -1;
      const loop = (_now, meta) => {
        if (stopped) return;
        const ct = meta?.mediaTime ?? video.currentTime;
        if (ct !== lastTime) {
          lastTime = ct;
          const s = sampleFrame(video, ctx);
          if (s.skin > 0.1) samples.push({ t: performance.now(), r: s.r, g: s.g, b: s.b });
          setHint(s.skin < 0.1 ? t('pulse.hintFace') : '');
        }
        raf = perFrame ? video.requestVideoFrameCallback(loop) : requestAnimationFrame(loop);
      };
      raf = perFrame ? video.requestVideoFrameCallback(loop) : requestAnimationFrame(loop);
      timer = setInterval(() => {
        const elapsed = performance.now() - t0;
        setProgress(Math.min(1, elapsed / SCAN_MS));
        if (elapsed > 8000) {
          const e = estimatePulse(samples.slice(-450));
          if (e?.reliable) setLive({ hr: e.bpm });
        }
        if (elapsed >= SCAN_MS) {
          const e = estimatePulse(samples);
          diag.current = e ? `signal ${Math.round(e.quality * 100)}% · ${e.agree}/3 · ${samples.length} frames` : `${samples.length} frames with face`;
          finish(e?.reliable ? { hr: e.bpm, mode: 'demo' } : null);
        }
      }, 1000);
      return;
    }

    // ---- Real API: VitalLens through our server (the key stays on the server) ----
    try {
      const [{ data }, mod] = await Promise.all([api.post('/vitals/session'), loadVitalLens()]);
      vl = new mod.VitalLens({ method: 'vitallens', proxyUrl: `${window.location.origin}${data.proxyUrl}` });
      const hrs = [], rrs = [], weak = [];
      const info = { results: 0, faces: 0, status: '', apiErrors: 0 };
      vl.addEventListener('faceDetected', () => { info.faces++; });
      vl.addEventListener('status', (st) => { if (st?.stage) info.status = `${st.stage}${st.reason ? `: ${String(st.reason).slice(0, 60)}` : ''}`; });
      vl.addEventListener('vitals', (r) => {
        info.results++;
        const v = r?.vitals || {};
        if (lastConf(r?.face) < 0.5) setHint(t('pulse.hintFace')); else setHint('');
        const hr = v.heart_rate?.value, c = lastConf(v.heart_rate);
        if (hr && c >= 0.5) { hrs.push(hr); setLive({ hr: Math.round(hr), rr: v.respiratory_rate?.value ? Math.round(v.respiratory_rate.value) : null }); }
        else if (hr && c >= 0.25) weak.push(hr);
        if (v.respiratory_rate?.value && lastConf(v.respiratory_rate) >= 0.5) rrs.push(v.respiratory_rate.value);
      });
      diagInfo.current = info;
      await vl.setVideoStream(stream, video);
      vl.startVideoStream();
      setState('scanning');
      timer = setInterval(() => {
        const elapsed = performance.now() - t0;
        setProgress(Math.min(1, elapsed / (SCAN_MS + 5000)));
        if (elapsed >= SCAN_MS + 5000) {
          const hr = median(hrs.slice(-30));
          const rr = median(rrs.slice(-30));
          const low = !hr && weak.length >= 5 ? median(weak.slice(-30)) : null;
          const i = diagInfo.current;
          diag.current = `VitalLens: ${i.results} updates · face seen ${i.faces}×${i.status ? ` · ${i.status}` : ''}`;
          finish(hr ? { hr: Math.round(hr), rr: rr ? Math.round(rr) : null, mode: 'real' } : low ? { hr: Math.round(low), rr: null, mode: 'real', low: true } : null);
        }
      }, 1000);
    } catch (e) {
      stop.current();
      setState('error');
      setError(e?.response ? errorText(e) : t('pulse.realFailed'));
    }
  }

  const unusual = result && (result.hr < 50 || result.hr > 100);
  const scanning = state === 'starting' || state === 'scanning';
  return (
    <div className="card pulse">
      <div className="spread">
        <h3>📷 {t('pulse.title')}</h3>
        <span className="pill p-purple">{t('pulse.wellness')}</span>
      </div>
      <p className="muted small" style={{ marginTop: 6 }}>{t('pulse.intro')}</p>

      <div style={{ marginTop: 12 }}>
        <span className="flabel">{t('pulse.modeLabel')}</span>
        <div className="chips">
          <button type="button" disabled={scanning} className={`chip ${useMode === 'demo' ? 'on' : ''}`} onClick={() => setMode('demo')}>{t('pulse.demo')}</button>
          <button type="button" disabled={scanning || !real} className={`chip ${useMode === 'real' ? 'on' : ''}`} onClick={() => setMode('real')}>✨ {t('pulse.real')}</button>
        </div>
        <p className="muted small" style={{ marginTop: 4 }}>{!real ? t('pulse.realOff') : useMode === 'real' ? t('pulse.realHelp') : t('pulse.demoHelp')}</p>
      </div>

      <div className={`pulse-cam ${scanning ? 'on' : ''}`}>
        <video ref={videoRef} playsInline muted />
        <div className="pulse-oval" />
        {scanning && (
          <div className="pulse-bar"><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>
        )}
        {scanning && <div className="pulse-status">{hint || (live ? `❤️ ${live.hr} bpm${live.rr ? ` · 🫁 ${live.rr}/min` : ''}` : t('pulse.holdStill'))}</div>}
      </div>

      {state === 'done' && result && (
        <div className={`notice ${unusual ? 'warn' : 'ok'}`} style={{ marginTop: 12 }}>
          <div className="pulse-result">❤️ <b>{result.hr}</b> bpm{result.rr ? <> · 🫁 <b>{result.rr}</b>/min</> : null}</div>
          <p className="small" style={{ marginTop: 4 }}>{unusual ? t('pulse.unusual') : t('pulse.normal')}</p>
          <p className="muted small" style={{ marginTop: 4 }}>{result.mode === 'real' ? t('pulse.byReal') : t('pulse.byDemo')}{result.low ? ` ${t('pulse.lowConf')}` : ''}</p>
        </div>
      )}
      {error && <div className="notice red small" style={{ marginTop: 12 }}>{error}</div>}

      <div className="row" style={{ marginTop: 12 }}>
        {scanning
          ? <button type="button" className="btn ghost" onClick={() => { stop.current(); setState('idle'); }}>{t('common.cancel')}</button>
          : <button type="button" className="btn" onClick={start}>{state === 'idle' ? t('pulse.start') : t('pulse.again')}</button>}
      </div>
      <p className="muted small" style={{ marginTop: 10 }}>⚠️ {t('pulse.disclaimer')}</p>
    </div>
  );
}

// Demo pulse estimate from face video, entirely in the browser (nothing is uploaded).
// Method: average skin colour in the face area per frame, then the POS algorithm
// (Wang et al., 2017) and the strongest frequency between 45 and 180 beats per minute.
// General wellness only: not a medical measurement.

/** Average skin colour inside the face area of the current video frame. */
export function sampleFrame(video, ctx, w = 320, h = 240) {
  ctx.drawImage(video, 0, 0, w, h);
  // Face area: middle of the oval guide (forehead and cheeks)
  const x0 = Math.round(w * 0.32), x1 = Math.round(w * 0.68), y0 = Math.round(h * 0.15), y1 = Math.round(h * 0.72);
  const { data } = ctx.getImageData(x0, y0, x1 - x0, y1 - y0);
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < data.length; i += 4) {
    const R = data[i], G = data[i + 1], B = data[i + 2];
    // Skin colour test in YCbCr (works across skin tones; skips eyes, hair, background)
    const cb = 128 - 0.168736 * R - 0.331264 * G + 0.5 * B;
    const cr = 128 + 0.5 * R - 0.418688 * G - 0.081312 * B;
    if (cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173 && R > 40) {
      r += R; g += G; b += B; n++;
    }
  }
  const total = data.length / 4;
  return n > 0 ? { r: r / n, g: g / n, b: b / n, skin: n / total } : { r: 0, g: 0, b: 0, skin: 0 };
}

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const std = (a) => {
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length) || 1e-9;
};

/** Resample timed samples [{t (ms), r, g, b}] to an even rate. */
function resample(samples, fs) {
  const t0 = samples[0].t, t1 = samples[samples.length - 1].t;
  const n = Math.floor(((t1 - t0) / 1000) * fs);
  const out = { r: [], g: [], b: [] };
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = t0 + (i * 1000) / fs;
    while (j < samples.length - 2 && samples[j + 1].t < t) j++;
    const a = samples[j], c = samples[j + 1];
    const k = c.t === a.t ? 0 : (t - a.t) / (c.t - a.t);
    for (const ch of ['r', 'g', 'b']) out[ch].push(a[ch] + (c[ch] - a[ch]) * k);
  }
  return out;
}

/** POS: combine the colour channels so the pulse stands out and lighting changes cancel. */
function pos({ r, g, b }, fs) {
  const n = r.length;
  const l = Math.round(1.6 * fs);
  const H = new Array(n).fill(0);
  for (let s = 0; s + l <= n; s++) {
    const R = r.slice(s, s + l), G = g.slice(s, s + l), B = b.slice(s, s + l);
    const mr = mean(R), mg = mean(G), mb = mean(B);
    const s1 = [], s2 = [];
    for (let i = 0; i < l; i++) {
      const rn = R[i] / mr, gn = G[i] / mg, bn = B[i] / mb;
      s1.push(gn - bn);
      s2.push(gn + bn - 2 * rn);
    }
    const alpha = std(s1) / std(s2);
    const h = s1.map((x, i) => x + alpha * s2[i]);
    const mh = mean(h);
    for (let i = 0; i < l; i++) H[s + i] += h[i] - mh;
  }
  return H;
}

/** Power spectrum by DFT at the given frequencies (signal is short, so this is fast enough). */
function power(signal, fs, freqs) {
  const m = mean(signal);
  return freqs.map((f) => {
    let re = 0, im = 0;
    for (let i = 0; i < signal.length; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (signal.length - 1)); // Hann window
      const x = (signal[i] - m) * w;
      re += x * Math.cos((2 * Math.PI * f * i) / fs);
      im -= x * Math.sin((2 * Math.PI * f * i) / fs);
    }
    return re * re + im * im;
  });
}

/** Strongest rhythm (45–180 bpm) in one POS signal: { bpm, quality }. */
function peak(sig, fs) {
  const freqs = [];
  for (let bpm = 45; bpm <= 180; bpm += 0.5) freqs.push(bpm / 60);
  const p = power(sig, fs, freqs);
  let best = 0;
  for (let i = 1; i < p.length; i++) if (p[i] > p[best]) best = i;
  const total = p.reduce((s, x) => s + x, 0) || 1;
  const near = p.reduce((s, x, i) => (Math.abs(freqs[i] - freqs[best]) * 60 <= 5 ? s + x : s), 0);
  return { bpm: freqs[best] * 60, quality: near / total };
}

/** Drop sudden jumps (head movement, auto-brightness): keep the colour trace smooth. */
function despike(ch) {
  const d = ch.slice(1).map((x, i) => Math.abs(x - ch[i])).filter((x) => x > 1e-9);
  const med = [...d].sort((a, b) => a - b)[Math.floor(d.length / 2)] || 0;
  // A pulse changes the average colour by well under 1 level per frame; exposure jumps are bigger
  const limit = Math.max(med * 8, 1.0);
  const out = [ch[0]];
  let offset = 0;
  for (let i = 1; i < ch.length; i++) {
    const step = ch[i] - ch[i - 1];
    if (Math.abs(step) > limit) offset -= step; // treat the jump as a level shift and remove it
    out.push(ch[i] + offset);
  }
  return out;
}

/**
 * Estimate pulse from samples. Returns { bpm, quality, reliable } or null if there is too little data.
 * A real webcam is noisy, so the answer must agree across three overlapping parts of the scan.
 * Tested on simulated signals: a pulse under heavy noise is found; pure noise is rejected.
 */
const QMIN = 0.15; // tuned on simulated noisy signals: few false readings, clear pulses accepted
export function estimatePulse(samples, fs = 30) {
  if (samples.length < 8 * 15) return null;
  const rs = resample(samples, fs);
  const clean = { r: despike(rs.r), g: despike(rs.g), b: despike(rs.b) };
  const raw = pos(clean, fs);
  // Remove slow drifts (breathing, lighting) that are not the pulse: subtract a 1-second moving average
  const k = Math.round(fs);
  const sig = raw.map((x, i) => {
    const a = Math.max(0, i - k), b = Math.min(raw.length, i + k + 1);
    let m = 0;
    for (let j = a; j < b; j++) m += raw[j];
    return x - m / (b - a);
  });
  const whole = peak(sig, fs);
  const n = sig.length;
  const win = Math.floor(n * 0.6);
  const parts = [0, Math.floor((n - win) / 2), n - win].map((s) => peak(sig.slice(s, s + win), fs).bpm);
  const agree = parts.filter((b) => Math.abs(b - whole.bpm) <= 6).length;
  const edge = whole.bpm < 48 || whole.bpm > 175;
  const reliable = agree === 3 && whole.quality >= QMIN && !edge;
  return { bpm: Math.round(whole.bpm), quality: whole.quality, agree, reliable };
}

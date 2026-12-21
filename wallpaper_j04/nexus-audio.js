'use strict';
// W01 Audio Visualizer. Reads only the native Wallpaper Engine system audio
// callback (window.wallpaperRegisterAudioListener, 128 bins: 0-63 left,
// 64-127 right, low to high, values >= 0). No microphone, no Web Audio graph,
// no background process. The callback is registered lazily and only while the
// SPECTRUM preset with a selected visualizer is active. Without a callback
// the state stays silent; no synthetic audio is generated in production.
const NexusAudio = (() => {
  const BINS = 64;
  const raw = new Float32Array(128);
  const target = new Float32Array(BINS);
  const levels = new Float32Array(BINS);
  let registered = false, supported = typeof window !== 'undefined' &&
    typeof window.wallpaperRegisterAudioListener === 'function';
  let enabled = false, activeType = 4, sens = 1;
  let received = false, age = 999, peak = 0.04, bass = 0, level = 0, phase = 0;
  let settled = true, wake = null, lastCssBass = -1;

  function register() {
    if (registered || !supported) return;
    registered = true;
    try {
      window.wallpaperRegisterAudioListener(function (audio) {
        if (!enabled || !audio || typeof audio.length !== 'number') return;
        let energy = 0;
        const n = Math.min(128, audio.length);
        for (let i = 0; i < 128; i++) {
          const v = i < n ? Number(audio[i]) : 0;
          const c = Number.isFinite(v) ? Math.min(4, Math.max(0, v)) : 0;
          raw[i] = c;
          if (c > energy) energy = c;
        }
        age = 0;
        received = true;
        if (energy > 0.0005) {
          settled = false;
          if (wake) wake();
        }
      });
    } catch {
      supported = false;
      registered = false;
    }
  }

  function resetBands() {
    for (let i = 0; i < BINS; i++) { levels[i] = 0; target[i] = 0; }
    bass = 0; level = 0; age = 999; settled = true; phase = 0;
    lastCssBass = -1;
  }

  // Called on every state change. Returns the effective audio state.
  function configure(settings, preset) {
    sens = Math.max(50, Math.min(300, Number(settings.audiosens) || 100)) / 100;
    const type = Math.max(0, Math.min(4, Math.round(Number(settings.audiotype))));
    const perfmode = Math.round(Number(settings.perfmode) || 0);
    const on = preset === 'spectrum' && type !== 4 && perfmode !== 2 &&
      (Number(settings.motion) || 0) > 0;
    activeType = type;
    if (on) {
      if (!enabled) { enabled = true; if (!registered) register(); }
    } else if (enabled) {
      enabled = false;
      resetBands();
    }
    return { enabled, type, supported, registered };
  }

  function update(dt) {
    if (!enabled) return false;
    const step = Math.max(0, Math.min(0.25, Number(dt) || 0));
    age += step;
    phase += step * (0.6 + level * 1.8);
    const receiving = received && age < 0.5;
    let loudest = 0;
    for (let i = 0; i < BINS; i++) {
      let v = 0;
      if (receiving) {
        const l = raw[i], r = raw[64 + i];
        v = l > r ? l : r;
        if (v > loudest) loudest = v;
      }
      target[i] = v;
    }
    peak = Math.max(loudest, peak * Math.exp(-0.8 * step), 0.04);
    const rise = 1 - Math.exp(-30 * step);
    const fall = 1 - Math.exp(-8 * step);
    const gain = sens * 0.86;
    let change = false, sum = 0, maxBand = 0;
    for (let i = 0; i < BINS; i++) {
      let t = 0;
      if (receiving) {
        t = Math.sqrt(target[i] / peak) * gain;
        if (t > 1) t = 1;
      }
      const d = t - levels[i];
      if (Math.abs(d) > 0.0015) {
        levels[i] += d * (d > 0 ? rise : fall);
        change = true;
      } else if (levels[i] !== t) {
        levels[i] = t;
        change = true;
      }
      const v = levels[i];
      sum += v;
      if (v > maxBand) maxBand = v;
    }
    const nextBass = (levels[0] + levels[1] + levels[2] + levels[3] + levels[4] + levels[5]) / 6;
    bass += (nextBass - bass) * (1 - Math.exp(-12 * step));
    level = sum / BINS;
    if (maxBand < 0.002 && bass < 0.002) {
      if (maxBand !== 0 || bass !== 0) {
        for (let i = 0; i < BINS; i++) levels[i] = 0;
        bass = 0; level = 0; change = true;
      }
      if (!settled) { settled = true; change = true; }
    } else {
      settled = false;
    }
    return change;
  }

  function statusText() {
    if (!enabled) return supported === false && activeType !== 4 ? 'AUDIO NICHT VERFÜGBAR' : 'AUDIO · AUS';
    if (!supported) return 'AUDIO NICHT VERFÜGBAR';
    if (!received) return 'AUDIO · WARTET';
    if (age >= 0.5 || level <= 0.012) return 'AUDIO · STILLE';
    return 'AUDIO · AKTIV';
  }

  function setWake(fn) { wake = typeof fn === 'function' ? fn : null; }
  function pause() { age = 999; }
  function settledNow() { return settled || !enabled; }

  function rgba(rgb, a) { return 'rgba(' + rgb + ',' + a + ')'; }

  function setBassVar(value) {
    if (Math.abs(value - lastCssBass) < 0.02) return;
    lastCssBass = value;
    document.documentElement.style.setProperty('--nx-bass', value.toFixed(3));
  }

  function draw(ctx, w, h, view) {
    if (!enabled || !ctx) return false;
    const { accent, motion, time } = view;
    const m = 0.35 + 0.65 * Math.max(0, Math.min(1, motion));
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.lineCap = 'round';
    setBassVar(bass);

    if (activeType === 0) {
      // Classic frequency equalizer: 64 vertical bars, low to high.
      const area = Math.min(w * 0.48, 900);
      const left = (w - area) / 2;
      const baseY = h * 0.80;
      const maxH = h * 0.16 * m;
      const barW = area / BINS;
      ctx.fillStyle = rgba(accent, 0.16);
      ctx.fillRect(left, baseY, area, 1);
      for (let i = 0; i < BINS; i++) {
        const v = levels[i];
        if (v <= 0.004) continue;
        const len = v * maxH;
        const x = left + i * barW;
        ctx.fillStyle = rgba(accent, 0.5 + 0.5 * v);
        ctx.fillRect(x + 0.5, baseY - len, Math.max(1, barW - 1), len);
        ctx.fillStyle = rgba(accent, 0.16);
        ctx.fillRect(x + 0.5, baseY + 2, Math.max(1, barW - 1), len * 0.22);
      }
    } else if (activeType === 1) {
      // Circular spectrum analyzer around the FERRUM reactor.
      const cx = w / 2, cy = h / 2;
      const baseR = Math.min(w * 0.22, h * 0.365);
      const unit = Math.min(w, h);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.strokeStyle = rgba(accent, 0.2 + bass * 0.45);
      ctx.lineWidth = 1.5 + bass * 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, baseR - 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = rgba(accent, 0.14);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, baseR + unit * 0.11 * m + 8, 0, Math.PI * 2);
      ctx.stroke();
      const outer = unit * 0.075 * m;
      for (let i = 0; i < BINS; i++) {
        const v = levels[i];
        if (v <= 0.006) continue;
        const a = -Math.PI / 2 + (i / BINS) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const len = unit * 0.008 + v * outer;
        ctx.strokeStyle = rgba(accent, 0.35 + 0.65 * v);
        ctx.lineWidth = 1.4 + v * 1.6;
        ctx.beginPath();
        ctx.moveTo(ca * baseR, sa * baseR);
        ctx.lineTo(ca * (baseR + len), sa * (baseR + len));
        ctx.stroke();
      }
      ctx.restore();
    } else if (activeType === 2) {
      // Horizontal wave visualization.
      const baseY = h * 0.74 + Math.sin(time * 0.7) * h * 0.004 * (0.3 + level);
      const amp = h * (0.045 + 0.065 * m + bass * 0.025 * m);
      const steps = 160;
      const inv = (BINS - 1) / (w - 1);
      const trace = (sign, scale, alpha, width) => {
        ctx.strokeStyle = rgba(accent, alpha);
        ctx.lineWidth = width;
        ctx.beginPath();
        for (let s = 0; s <= steps; s++) {
          const x = (s / steps) * w;
          const p = x * inv;
          const i = Math.floor(p);
          const f = p - i;
          const a = levels[i] || 0;
          const b = levels[Math.min(BINS - 1, i + 1)] || 0;
          const v = (a + (b - a) * f) * scale;
          const y = baseY + sign * v * amp;
          if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };
      ctx.strokeStyle = rgba(accent, 0.14);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(w * 0.08, baseY);
      ctx.lineTo(w * 0.92, baseY);
      ctx.stroke();
      trace(-1, 1, 0.78, 2);
      trace(1, 1, 0.42, 1.5);
      trace(-1, 0.55, 0.22, 3.5);
    } else if (activeType === 3) {
      // Pulsing FERRUM emblem: soft rings driven by bass. The emblem itself
      // is styled from --nx-bass in nexus.css.
      const cx = w / 2, cy = h / 2;
      const baseR = Math.min(w * 0.2, h * 0.34);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.strokeStyle = rgba(accent, 0.22 + bass * 0.58);
      ctx.lineWidth = 1.5 + bass * 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, baseR * (1.0 + bass * 0.12), 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = rgba(accent, 0.12 * (0.35 + bass));
      ctx.lineWidth = 6 + bass * 14;
      ctx.beginPath();
      ctx.arc(0, 0, baseR * (1.08 + bass * 0.18), 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = rgba(accent, 0.04 + bass * 0.09);
      ctx.beginPath();
      ctx.arc(0, 0, baseR * (0.94 + bass * 0.08), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    return true;
  }

  return {
    configure,
    update,
    draw,
    statusText,
    setWake,
    pause,
    settled: settledNow,
    bass: () => bass,
    level: () => level,
    bins: () => levels,
    type: () => activeType,
    supported: () => supported,
    registered: () => registered,
    enabled: () => enabled
  };
})();

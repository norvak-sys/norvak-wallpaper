'use strict';
// Standalone demo source: local synthetic hardware values for the public
// wallpaper. This module has no DOM, no network API, no timer and no receiver.
// Every value is fictional and marked DEMO by the page. It is never a signed
// frame and never enters the verified live path.
const J04Demo = (() => {
  const GiB = 1073741824;
  const LABEL = 'DEMO';
  const DETAIL = 'DEMO-MODUS · SYNTHETISCHE WERTE · KEINE ECHTEN MESSDATEN · KEINE CORE-VERBINDUNG';
  const BADGE = 'DEMO · SYNTHETISCHE WERTE';
  // Synthetic totals: 32 GiB RAM, 10 GiB VRAM (validated by the public test).
  const RAM_TOTAL = 32 * GiB;
  const VRAM_TOTAL = 10 * GiB;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function createSource({ seed = 0x4a3034 } = {}) {
    const base = (Number.isFinite(seed) ? Math.abs(Math.trunc(seed)) : 0x4a3034) >>> 0;
    // Fixed phases derived from the seed. Same seed and time give same values.
    const phase = n => (((base * ((n * 2654435761) >>> 0)) >>> 0) % 6283) / 1000;
    const waves = t => {
      // Smooth, slow variation with a small faster component; bounded to -1..1.
      const w = (p, period) => Math.sin((2 * Math.PI * t) / period + p);
      const mix = (p, period, q, period2) => (0.72 * w(p, period) + 0.28 * w(q, period2)) / 1.0;
      return { a: mix(phase(1), 47, phase(2), 11), b: mix(phase(3), 53, phase(4), 13),
        c: mix(phase(5), 61, phase(6), 17), d: mix(phase(7), 71, phase(8), 19),
        e: mix(phase(9), 37, phase(10), 9), f: mix(phase(11), 43, phase(12), 7) };
    };

    function sample(nowMs) {
      const t = (Number.isFinite(nowMs) ? nowMs : 0) / 1000;
      const w = waves(t);
      const cpu = Math.round(clamp(42 + 26 * w.a, 8, 75));
      const gpu = Math.round(clamp(46 + 32 * w.b, 5, 90));
      const cpuTemp = Math.round(clamp(46 + 0.5 * (cpu - 42) + 10 * w.c, 38, 72));
      const gpuTemp = Math.round(clamp(44 + 0.45 * (gpu - 46) + 11 * w.d, 35, 70));
      const ramUsed = Math.round(clamp((16 + 1.5 * w.e) * GiB, 14 * GiB, 18 * GiB));
      const vramUsed = Math.round(clamp((4 + 0.8 * w.f) * GiB, 3 * GiB, 5 * GiB));
      const fan = i => Math.round(clamp(980 + 120 * i + 140 * w.a * (i % 2 ? 1 : -1) + 60 * w.c, 700, 1500));
      return {
        cpu, gpu, cpuTemp, gpuTemp,
        ram: ramUsed, ramTotal: RAM_TOTAL,
        vram: vramUsed, vramTotal: VRAM_TOTAL,
        fan1: fan(0), fan2: fan(1), fan3: fan(2), fan4: fan(3),
        nvme: Math.round(clamp(40 + 6 * w.c, 32, 48)),
        gaming: 0,
        gpuPower: Math.round(clamp(120 + 70 * w.b, 40, 220)),
        gpuClock: Math.round(clamp(1400 + 400 * w.a, 800, 1900) / 10) * 10
      };
    }

    function reset() {
      // The source is stateless: sample() depends only on seed and time.
    }

    return { sample, reset, label: LABEL, synthetic: true };
  }

  function view() {
    return { code: 'demo', label: LABEL, hint: DETAIL };
  }

  function detail() { return DETAIL; }
  function badge() { return BADGE; }

  return { createSource, view, detail, badge, label: LABEL, synthetic: true,
    totals: { ram: RAM_TOTAL, vram: VRAM_TOTAL } };
})();
if (typeof module !== 'undefined') module.exports = J04Demo;
if (typeof window !== 'undefined') window.J04Demo = J04Demo;

'use strict';
// W01 Performance Governor: one pure decision function. It is the only place
// that decides whether the W01 render loop may run and at which frame rate.
const NexusGovernor = (() => {
  const PRESET_CAP = { command: 30, spectrum: 30, ambient: 20, gaming: 0 };

  // Input: { preset, motion, perfmode, fpslimit, hostFps, hidden, paused,
  //          audioSettled, jarvisDemo }
  function plan(s) {
    if (s.hidden || s.paused) return { run: false, fps: 0, reason: 'paused' };
    if (s.preset === 'gaming') return { run: false, fps: 0, reason: 'gaming' };
    const perfmode = Math.round(Number(s.perfmode) || 0);
    if (perfmode === 2) return { run: false, fps: 0, reason: 'static' };
    if (!(Number(s.motion) > 0)) return { run: false, fps: 0, reason: 'motion-off' };
    if (s.preset === 'spectrum' && s.audioSettled && !s.jarvisDemo) {
      return { run: false, fps: 0, reason: 'audio-idle' };
    }
    let fps = Math.min(30, Number(s.fpslimit) || 30);
    if (Number(s.hostFps) > 0) fps = Math.min(fps, Number(s.hostFps));
    fps = Math.min(fps, PRESET_CAP[s.preset] ?? 30);
    if (perfmode === 1) fps = Math.min(fps, 15);
    if (s.preset === 'ambient') fps = Math.min(fps, perfmode === 1 ? 12 : 20);
    fps = Math.max(1, Math.round(fps));
    return { run: true, fps, reason: 'run' };
  }

  return { plan, PRESET_CAP };
})();

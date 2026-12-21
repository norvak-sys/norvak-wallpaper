'use strict';
// W01 Animation Controller: one requestAnimationFrame loop for all W01 canvas
// work. Runs only when the Performance Governor allows it, follows the FPS
// limit through setTimeout + rAF, redraws a static frame once when stopped,
// and stops completely in GAMING, static mode, motion 0, pause and silence.
const NexusAnim = (() => {
  let bg = null, audio = null, audioCtx = null;
  let w = 0, h = 0, lastDpr = 0;
  let active = false, running = false, frame = 0, timer = 0, last = 0;
  let frames = 0, currentRate = 0, paused = false;
  let getView = null, onStatus = null, staticKey = '', statusAt = 0;
  let audioCleared = true;
  const planInput = { preset: 'command', motion: 1, perfmode: 0, fpslimit: 30,
    hostFps: 30, hidden: false, paused: false, audioSettled: true, jarvisDemo: false };

  function fit(force) {
    if (!bg && !audio) return false;
    const view = getView ? getView() : null;
    const cw = Math.max(1, Math.round(window.innerWidth || 1280));
    const ch = Math.max(1, Math.round(window.innerHeight || 720));
    const perf = view ? view.perfmode : 0;
    const cap = perf === 1 ? 1 : 1.5;
    const dpr = Math.max(0.75, Math.min(cap, Number(window.devicePixelRatio) || 1));
    if (!force && cw === w && ch === h && dpr === lastDpr) return false;
    w = cw; h = ch; lastDpr = dpr;
    if (bg) {
      bg.width = Math.max(1, Math.round(cw * dpr));
      bg.height = Math.max(1, Math.round(ch * dpr));
      NexusBackground.resize(cw, ch, dpr);
    }
    if (audio) {
      audio.width = Math.max(1, Math.round(cw * dpr));
      audio.height = Math.max(1, Math.round(ch * dpr));
      audioCtx = audio.getContext('2d');
      if (audioCtx) audioCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    staticKey = '';
    audioCleared = true;
    return true;
  }

  function planFor(view) {
    planInput.preset = view.preset;
    planInput.motion = view.motion;
    planInput.perfmode = view.perfmode;
    planInput.fpslimit = view.fpslimit;
    planInput.hostFps = view.hostFps;
    planInput.hidden = view.hidden;
    planInput.paused = view.paused || paused;
    planInput.audioSettled = view.audioSettled;
    planInput.jarvisDemo = view.jarvisDemo;
    return NexusGovernor.plan(planInput);
  }

  function clearAudio() {
    if (audioCtx && w && h) audioCtx.clearRect(0, 0, w, h);
    document.documentElement.style.setProperty('--nx-bass', '0');
    audioCleared = true;
  }

  function renderFrame(now, dt, view) {
    NexusBackground.render({
      time: now / 1000, dt,
      preset: view.preset, accent: view.accent, dim: view.dim, motion: view.motion,
      bass: view.bass, level: view.level, perfmode: view.perfmode
    });
    if (view.audioVisible && audioCtx) {
      const drew = NexusAudio.draw(audioCtx, w, h, {
        accent: view.accent, motion: view.motion, time: now / 1000
      });
      if (drew) audioCleared = false; else clearAudio();
    } else if (!audioCleared) {
      clearAudio();
    }
    if (onStatus && now - statusAt > 240) {
      statusAt = now;
      onStatus(view);
    }
  }

  function drawStatic(view, force) {
    fit(force);
    const key = view.preset + '|' + view.accent + '|' + view.dim + '|' + view.perfmode + '|' + w + 'x' + h;
    if (!force && key === staticKey) return;
    staticKey = key;
    renderFrame(0, 0, { ...view, bass: 0, level: 0 });
    clearAudio();
  }

  function scheduleNext(rate) {
    if (timer) { clearTimeout(timer); timer = 0; }
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    const delay = Math.max(0, 1000 / Math.max(1, rate) - 2);
    timer = setTimeout(() => {
      timer = 0;
      if (!active) return;
      frame = requestAnimationFrame(loop);
    }, delay);
  }

  function loop(now) {
    frame = 0;
    if (!active) return;
    let view = getView();
    const plan = planFor(view);
    if (!plan.run) {
      stop();
      if (plan.reason !== 'paused') drawStatic(view, false);
      return;
    }
    fit(false);
    const dt = last ? Math.min(0.1, Math.max(0.001, (now - last) / 1000)) : 0.016;
    last = now;
    NexusAudio.update(dt);
    view = getView();
    renderFrame(now, dt, view);
    frames++;
    running = true;
    const next = planFor(view);
    if (!next.run) {
      stop();
      return;
    }
    currentRate = next.fps;
    scheduleNext(next.fps);
  }

  function start() {
    if (active) return;
    active = true; last = 0;
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    frame = requestAnimationFrame(loop);
  }

  function stop() {
    active = false; running = false;
    if (timer) { clearTimeout(timer); timer = 0; }
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
  }

  function sync() {
    if (!getView) return null;
    const view = getView();
    const plan = planFor(view);
    if (plan.run) {
      fit(false);
      if (!active) start();
    } else {
      stop();
      if (plan.reason !== 'paused') drawStatic(view, false);
    }
    return plan;
  }

  function wake() {
    if (!getView || active) return;
    const view = getView();
    const plan = planFor(view);
    if (plan.run) {
      fit(false);
      start();
    }
  }

  function init(opts) {
    bg = opts.bg || null;
    audio = opts.audio || null;
    getView = opts.getView || null;
    onStatus = opts.onStatus || null;
    NexusAudio.setWake(wake);
  }

  function setPaused(value) { paused = Boolean(value); }

  return {
    init, sync, wake, stop, setPaused,
    stats: () => ({ w, h, dpr: lastDpr, active, running, frames, rate: currentRate, audioCleared }),
    isActive: () => active
  };
})();

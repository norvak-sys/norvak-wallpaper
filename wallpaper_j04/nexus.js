'use strict';
// W01 FERRUM NEXUS facade: wires the independent visual modules to the
// existing J04 page. J04 verification, freshness, status, ONLINE/ECO and the
// security boundaries stay in script.js / signed-*.js and are not modified
// here. Nexus consumes only validated display values passed by script.js.
const Nexus = (() => {
  const defaults = {
    theme: 0, custom: false, accent: [31, 222, 255], motion: 65, brightness: 100,
    preset: 0, audiotype: 1, audiosens: 100, bgdim: 60, showwidgets: true,
    perfmode: 0, autogaming: false, jarvisdemo: false, fpslimit: 30,
    showcpu: true, showgpu: true, showram: true, showvram: true
  };
  const view = {
    preset: 'command', presetLabel: 'COMMAND', presetAuto: false,
    motion: 0.65, perfmode: 0, fpslimit: 30, hostFps: 30,
    hidden: false, paused: false, jarvisDemo: false,
    audioEnabled: false, audioType: 1, audioSupported: false,
    audioSettled: true, audioVisible: false,
    accent: '52,221,255', dim: 0.6, bass: 0, level: 0
  };
  let getSettings = null, booted = false;
  let hostFps = 30, paused = false, verifiedGaming = false;
  let currentPreset = { id: 'command', label: 'COMMAND', index: 0, auto: false };
  let lastReactor = null, presetChip = null, audioChip = null, lastPlan = null;

  function initDom() {
    if (booted || typeof document === 'undefined' || !document.getElementById) return;
    const bg = document.getElementById('nexus-bg');
    const audioCanvas = document.getElementById('nexus-audio');
    const gauges = document.getElementById('nx-gauges');
    const jarvis = document.getElementById('nx-jarvis');
    presetChip = document.getElementById('nx-preset');
    audioChip = document.getElementById('nx-audio-state');
    if (bg && NexusBackground.init(bg) === false) { /* canvas unavailable */ }
    NexusTelemetry.init(gauges, () => getSettings ? getSettings() : defaults);
    NexusJarvis.init(jarvis);
    NexusAnim.init({
      bg: bg && bg.getContext ? bg : null,
      audio: audioCanvas && audioCanvas.getContext ? audioCanvas : null,
      getView: buildView,
      onStatus: updateStatus
    });
    booted = true;
  }

  function buildView() {
    const s = getSettings ? getSettings() : defaults;
    view.preset = currentPreset.id;
    view.presetLabel = currentPreset.label;
    view.presetAuto = currentPreset.auto;
    view.motion = Math.max(0, Math.min(100, Number(s.motion) || 0)) / 100;
    view.perfmode = Math.round(Number(s.perfmode) || 0);
    view.fpslimit = Math.max(5, Math.min(30, Number(s.fpslimit) || 30));
    view.hostFps = hostFps;
    view.hidden = Boolean(typeof document !== 'undefined' && document.hidden);
    view.paused = paused;
    view.jarvisDemo = Boolean(s.jarvisdemo);
    view.audioType = NexusAudio.type();
    view.audioEnabled = NexusAudio.enabled();
    view.audioSupported = NexusAudio.supported();
    view.audioSettled = NexusAudio.settled();
    view.audioVisible = currentPreset.id === 'spectrum' && view.audioEnabled &&
      view.audioType !== 4 && view.perfmode !== 2 && view.motion > 0;
    view.accent = NexusTheme.accent();
    view.dim = NexusTheme.dim();
    view.bass = NexusAudio.bass();
    view.level = NexusAudio.level();
    return view;
  }

  function updateStatus() {
    if (!currentPreset) return;
    const label = 'NEXUS · ' + currentPreset.label + (currentPreset.auto ? ' · AUTO' : '');
    if (presetChip && presetChip.textContent !== label) presetChip.textContent = label;
    if (audioChip) {
      const show = currentPreset.id === 'spectrum';
      if (audioChip.hidden === show) audioChip.hidden = !show;
      if (show) {
        const text = NexusAudio.statusText();
        if (audioChip.textContent !== text) audioChip.textContent = text;
      }
    }
    if (typeof document !== 'undefined' && document.body) {
      document.body.dataset.eq = String(NexusAudio.type());
      document.body.dataset.audioState = NexusAudio.statusText();
    }
  }

  function evaluate() {
    if (!getSettings) return;
    const s = getSettings();
    NexusTheme.apply(s);
    currentPreset = NexusPresets.resolve(s, verifiedGaming);
    NexusPresets.apply(currentPreset.id, currentPreset.auto);
    NexusAudio.configure(s, currentPreset.id);
    const motionOn = (Number(s.motion) || 0) > 0 && Math.round(Number(s.perfmode) || 0) !== 2 &&
      currentPreset.id !== 'gaming';
    if (document.body) document.body.dataset.motion = motionOn ? 'on' : 'off';
    NexusJarvis.setEnabled(Boolean(s.jarvisdemo));
    NexusTelemetry.refresh();
    updateStatus();
  }

  function attach(options) {
    if (!options || typeof options.getSettings !== 'function') return;
    getSettings = options.getSettings;
    initDom();
    evaluate();
    lastPlan = NexusAnim.sync();
  }

  function apply() {
    if (!getSettings) return;
    evaluate();
    lastPlan = NexusAnim.sync();
  }

  function telemetry(payload) {
    let game = false;
    if (payload) {
      if (payload.cells) game = Boolean(payload.cells.gaming && payload.cells.gaming.value === true);
      else if (payload.sample) game = payload.sample.gaming === 1;
    }
    const changed = game !== verifiedGaming;
    verifiedGaming = game;
    if (payload) NexusTelemetry.update(payload);
    if (changed) {
      evaluate();
      lastPlan = NexusAnim.sync();
    }
  }

  function state(reactorState) { lastReactor = reactorState; }

  function themeChanged() {
    if (!getSettings) return;
    NexusTheme.apply(getSettings());
    lastPlan = NexusAnim.sync();
  }

  function setHostFps(value) {
    hostFps = Number(value) > 0 ? Math.min(30, Number(value)) : 30;
    if (getSettings) lastPlan = NexusAnim.sync();
  }

  function sync(stopped) {
    paused = Boolean(stopped);
    NexusAnim.setPaused(paused);
    NexusJarvis.setPaused(paused);
    if (paused) NexusAudio.pause();
    if (!getSettings) return null;
    lastPlan = NexusAnim.sync();
    updateStatus();
    return lastPlan;
  }

  function isStill() {
    const s = getSettings ? getSettings() : defaults;
    const preset = getSettings ? NexusPresets.resolve(s, verifiedGaming).id : 'command';
    return preset === 'gaming' || Math.round(Number(s.perfmode) || 0) === 2 ||
      !(Number(s.motion) > 0);
  }

  function stats() {
    return {
      preset: currentPreset,
      verifiedGaming,
      still: isStill(),
      plan: lastPlan,
      audio: {
        enabled: NexusAudio.enabled(), type: NexusAudio.type(),
        supported: NexusAudio.supported(), registered: NexusAudio.registered(),
        settled: NexusAudio.settled(), level: NexusAudio.level(), bass: NexusAudio.bass(),
        status: NexusAudio.statusText()
      },
      anim: NexusAnim.stats(),
      jarvis: { demo: NexusJarvis.enabled(), state: NexusJarvis.state() },
      reactorMode: lastReactor ? lastReactor.mode : null
    };
  }

  return {
    attach, apply, telemetry, state, themeChanged, setHostFps, sync,
    isStill, stats, buildView, defaults
  };
})();
if (typeof window !== 'undefined') window.Nexus = Nexus;

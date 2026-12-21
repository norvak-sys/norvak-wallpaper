'use strict';
// J04-C2 receiver v1.1: signed snapshot, ECDSA P-256 only. No HMAC, no fallback.
// One fetch per second at most. The key is loaded once, explicitly, from
// a configured key URL. Two separate limits: packet validity (TTL) and the
// age of each sensor value. Values are not mapped to the display yet.
const J04Source = (() => {
  // Browser: J04Envelope is a global from signed-frame.js. Node: require it.
  const envelope = typeof J04Envelope !== 'undefined' ? J04Envelope
    : (typeof require === 'function' ? require('./signed-frame.js') : null);
  const dec = new TextDecoder('utf-8', { fatal: true });

  // One line of canonical Base64 (SPKI DER). Anything else is refused.
  function decodeKeyLine(text) {
    const line = String(text).trim().split(/\r?\n/)[0].trim();
    if (!line || line.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(line)) {
      throw Error('bad_key_encoding');
    }
    const bytes = Uint8Array.from(atob(line), c => c.charCodeAt(0));
    let back = '';
    for (const b of bytes) back += String.fromCharCode(b);
    if (btoa(back) !== line) throw Error('bad_key_encoding');
    return bytes;
  }

  // Value age tracker. Payload v1: values[key] = [value, unit, age_ms, changed_ms].
  // Each value keeps its own anchor: an unchanged value does not get younger.
  function createValueTracker({ limits = {} } = {}) {
    const tempS = Number.isFinite(limits.temperature) ? limits.temperature : 2;
    const loadS = Number.isFinite(limits.load) ? limits.load : 5;
    const restS = Number.isFinite(limits.default) ? limits.default : 5;
    const values = new Map(); // key -> { value, anchorMs }
    const limitMs = key => (/temp/i.test(key) ? tempS
      : /load|pct|used|rpm|fan|nvme/i.test(key) ? loadS : restS) * 1000;
    return {
      update(bytes, nowMs) {
        let obj;
        try { obj = JSON.parse(dec.decode(bytes)); } catch { return; }
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
        // A payload with an unknown inner version is never taken over by the V1
        // tracker. Legacy payloads without a version field stay readable.
        if (obj.version !== undefined && obj.version !== 1) return;
        // Signed lab payload: version, session, seq, at, profile, values.
        if (obj.values && typeof obj.values === 'object' && !Array.isArray(obj.values)) {
          for (const [key, raw] of Object.entries(obj.values)) {
            if (raw == null) { values.delete(key); continue; }
            if (!Array.isArray(raw) || raw.length < 3) continue;
            const value = raw[0], unit = raw[1], changed = raw[3];
            if (typeof value !== 'number' || !Number.isFinite(value)) continue;
            const prev = values.get(key);
            if (prev && prev.value === value) { prev.unit = typeof unit === 'string' ? unit : ''; continue; }
            const anchor = Number.isFinite(changed) ? Math.min(changed, nowMs) : nowMs;
            values.set(key, { value, unit: typeof unit === 'string' ? unit : '', anchorMs: anchor });
          }
          return;
        }
        // Older payload shape (schema/ts + nested numbers), still accepted.
        const base = Number.isFinite(obj.ts) ? obj.ts * 1000 : nowMs;
        const leaves = [];
        (function walk(o, path) {
          for (const [k, v] of Object.entries(o)) {
            if (k === 'schema' || k === 'note' || k === 'ts') continue;
            const key = path ? path + '.' + k : k;
            if (typeof v === 'number' && Number.isFinite(v)) leaves.push([key, v, base]);
            else if (v && typeof v === 'object' && !Array.isArray(v)) {
              if (typeof v.value === 'number' && Number.isFinite(v.value)) {
                leaves.push([key, v.value, Number.isFinite(v.ts) ? v.ts * 1000 : base]);
              } else walk(v, key);
            }
          }
        })(obj, '');
        for (const [key, value, ts] of leaves) {
          const prev = values.get(key);
          if (prev && prev.value === value) continue; // unchanged: keep the old anchor
          values.set(key, { value, unit: '', anchorMs: Math.min(ts, nowMs) });
        }
      },
      list(nowMs) {
        const out = [];
        for (const [key, e] of values) {
          const limit = limitMs(key);
          const age = Math.max(0, nowMs - e.anchorMs);
          out.push({ key, value: e.value, unit: e.unit, ageMs: age, limitMs: limit, stale: age > limit });
        }
        return out;
      },
      fresh(nowMs) { return this.list(nowMs).filter(v => !v.stale); },
      stale(nowMs) { return this.list(nowMs).filter(v => v.stale); },
      clear() { values.clear(); },
      size() { return values.size; }
    };
  }

  // V2 measurement age. raw = [value, unit, age_ms, changed_ms].
  // A0 = age + (receive - at) is formed once at receipt. Display age is
  // A0 + max(monotonic elapsed, UTC elapsed). Measurement progress counts only
  // above 250 ms; smaller progress keeps the larger age and the old anchor.
  // A re-signed old payload therefore never makes a value younger.
  const V2_GPU = new Set(['gpu', 'gpuTemp', 'vram', 'vramTotal', 'gpuPower', 'gpuClock']);
  const V2_ALL = new Set(['cpu', 'gpu', 'cpuTemp', 'gpuTemp', 'ram', 'ramTotal', 'vram',
    'vramTotal', 'fan1', 'fan2', 'fan3', 'fan4', 'nvme', 'gaming', 'gpuPower', 'gpuClock']);
  // C3B.1 target limits. V2 only; V1 keeps its C2 limits as the lab reference.
  const V2_GPU_LIMIT = 3000;
  const V2_HOST_LIMIT = 2000;
  const V2_ECO_LIMIT = 12000;
  const V2_SKEW_MS = 250;
  function createValueTrackerV2() {
    const values = new Map(); // key -> { value, unit, a0, measure, recvUtc, recvMono, changed }
    const seen = new Set(); // core sessions; a return to an old one is refused
    let session = null;
    let lastSeq = 0;
    let locked = false;
    let clockUtc = null;
    let clockMono = null;
    let listUtc = null;
    let profile = null;
    // Host: cpu, cpuTemp, ram, ramTotal, fan1-4, nvme, gaming. GPU: gpu,
    // gpuTemp, gpuPower, gpuClock, vram, vramTotal. Eco covers all groups.
    const limitMs = (key, kind) => kind === 'eco' ? V2_ECO_LIMIT
      : (V2_GPU.has(key) ? V2_GPU_LIMIT : V2_HOST_LIMIT);
    // Projection window of C3A. At the exact limit the projection sends null.
    const windowMs = (key, kind) => limitMs(key, kind);
    function clockJump(utc, mono) {
      if (clockUtc === null) return false;
      const du = utc - clockUtc;
      const dm = mono - clockMono;
      return du < 0 || dm < 0 || Math.abs(du - dm) > V2_SKEW_MS;
    }
    function syncClock(utc, mono) { clockUtc = utc; clockMono = mono; }

    return {
      // data is the object from the verified J04SIG2 payload.
      update(data, utcMs, monoMs) {
        if (!data || data.version !== 2) return false;
        if (!Number.isSafeInteger(utcMs) || utcMs <= 0) return false;
        if (!Number.isFinite(monoMs) || monoMs < 0) return false;
        // A future projection time is never repaired with the local clock.
        if (!Number.isSafeInteger(data.at) || data.at <= 0 || data.at > utcMs) {
          locked = true;
          return false;
        }
        const jump = clockJump(utcMs, monoMs);
        syncClock(utcMs, monoMs);
        if (jump) { locked = true; return false; }
        if (data.session !== session) {
          // Old core sessions stay blocked for the lifetime of this tracker.
          if (seen.has(data.session)) { locked = true; return false; }
          seen.add(data.session);
          session = data.session;
          lastSeq = 0;
          values.clear();
          locked = false;
        }
        if (!Number.isSafeInteger(data.seq) || data.seq <= lastSeq) return false;
        if (!data.values || typeof data.values !== 'object') return false;
        const currentProfile = data.profile === 'eco' ? 'eco' : 'normal';
        const next = new Map(values);
        const blocked = new Set();
        // RAM and VRAM are valid only as a pair with one age and integer bytes.
        for (const [used, total] of [['ram', 'ramTotal'], ['vram', 'vramTotal']]) {
          const u = data.values[used];
          const t = data.values[total];
          if (u === null && t === null) { next.delete(used); next.delete(total); continue; }
          if (u === null || t === null || !Array.isArray(u) || !Array.isArray(t) ||
            u[2] !== t[2] || !Number.isSafeInteger(u[0]) || !Number.isSafeInteger(t[0]) ||
            t[0] <= 0 || u[0] < 0 || u[0] > t[0]) {
            next.delete(used);
            next.delete(total);
            blocked.add(used);
            blocked.add(total);
          }
        }
        let advanced = false;
        for (const [key, raw] of Object.entries(data.values)) {
          if (!V2_ALL.has(key) || blocked.has(key)) continue;
          if (raw === null) { next.delete(key); continue; }
          if (!Array.isArray(raw) || raw.length !== 4) continue;
          const [value, unit, age, changed] = raw;
          if (typeof value !== 'number' || !Number.isFinite(value)) continue;
          if (typeof unit !== 'string') continue;
          if (!Number.isSafeInteger(age) || age < 0 || age >= windowMs(key, currentProfile)) continue;
          if (!Number.isSafeInteger(changed) || changed <= 0 || changed > data.at) continue;
          const measure = data.at - age;
          if (!Number.isSafeInteger(measure) || measure <= 0) continue;
          const transport = utcMs - data.at;
          if (!Number.isSafeInteger(transport) || transport < 0) continue;
          let a0 = age + transport;
          if (!Number.isSafeInteger(a0) || a0 < 0) continue;
          const prev = next.get(key);
          let keptAge = a0;
          let keptMeasure = measure;
          if (prev) {
            if (changed < prev.changed) continue;
            // A different value at an old measurement time is not new data.
            if (value !== prev.value && !(measure > prev.measure)) continue;
            if (measure - prev.measure > V2_SKEW_MS) {
              advanced = true;
            } else {
              // Conservative: keep the larger age, do not move the anchor.
              const du = utcMs - prev.recvUtc;
              const dm = monoMs - prev.recvMono;
              if (du < 0 || dm < 0) { locked = true; continue; }
              const oldAge = prev.a0 + Math.ceil(Math.max(du, dm));
              if (!Number.isSafeInteger(oldAge)) continue;
              keptAge = Math.max(a0, oldAge);
              keptMeasure = prev.measure;
            }
          } else {
            advanced = true;
          }
          next.set(key, { value, unit, a0: keptAge, measure: keptMeasure,
            recvUtc: utcMs, recvMono: monoMs, changed });
        }
        values.clear();
        for (const [k, v] of next) values.set(k, v);
        profile = currentProfile;
        lastSeq = data.seq;
        if (!locked || advanced) locked = false;
        return true;
      },
      list(nowUtcMs, nowMonoMs) {
        const utc = Number.isSafeInteger(nowUtcMs) ? nowUtcMs : Date.now();
        const mono = Number.isFinite(nowMonoMs) ? nowMonoMs : utc;
        if (listUtc !== null && utc < listUtc) locked = true;
        listUtc = utc;
        if (clockJump(utc, mono)) { locked = true; syncClock(utc, mono); }
        const out = [];
        for (const [key, e] of values) {
          const du = utc - e.recvUtc;
          const dm = mono - e.recvMono;
          if (du < 0 || dm < 0) locked = true;
          if (Math.abs(du - dm) > V2_SKEW_MS) locked = true;
          // A backward clock never drops the value; it stays visible as stale.
          // Monotonic time can be fractional. Round the elapsed part up, so a
          // fractional age never removes a valid value; the overflow check stays.
          const elapsed = Math.max(0, du, dm);
          const age = e.a0 + Math.ceil(elapsed);
          if (!Number.isSafeInteger(age)) continue;
          const limit = limitMs(key, profile);
          out.push({ key, value: e.value, unit: e.unit, ageMs: age, limitMs: limit,
            stale: locked || age >= limit });
        }
        return out;
      },
      fresh(nowUtcMs, nowMonoMs) {
        return this.list(nowUtcMs, nowMonoMs).filter(v => !v.stale);
      },
      stale(nowUtcMs, nowMonoMs) {
        return this.list(nowUtcMs, nowMonoMs).filter(v => v.stale);
      },
      clear() {
        values.clear();
        seen.clear();
        session = null;
        lastSeq = 0;
        locked = false;
        clockUtc = null;
        clockMono = null;
        listUtc = null;
        profile = null;
      },
      size() { return values.size; },
      // A rejected frame with a future signer clock must not leave old values
      // looking fresh. Only a new measurement anchor releases the lock.
      lock() { locked = true; },
      session() { return { session, lastSeq, seen: seen.size, locked }; },
      profile() { return profile; }
    };
  }

  function createReceiver({ url, keyUrl, now = () => Date.now(),
    monotonic = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
    ttlSeconds, storage = null, limits = {}, version = 1, trustedFingerprint = null } = {}) {
    const isV2 = Number(version) === 2;
    // Standard 5 s for V2, strict test variant 2 s. V1 keeps its 2 s default.
    const ttl = ttlSeconds === undefined ? (isV2 ? 5 : 2) : ttlSeconds;
    const options = { ttlSeconds: ttl, storage };
    if (trustedFingerprint) options.trustedFingerprint = trustedFingerprint;
    const verifier = isV2 ? envelope.createVerifierV2(options) : envelope.createVerifier(options);
    // V2 has fixed C3B.1 limits; limits stays a V1 display option.
    const values = isV2 ? createValueTrackerV2() : createValueTracker({ limits });
    let keyState = 'none'; // none | ok | missing | untrusted | bad
    let keySource = null; // null | file | property
    let keyFingerprint = null; // SHA-256 hex of the last key that was offered
    let lastKeyText = null; // key supplied by a property, for a reload
    let lastKeyTry = -Infinity;
    let kid = null;
    let inflight = false;
    let lastFetch = 0;
    let state = 'aus';
    let reason = null;
    let lastGood = null;
    let exp = null;
    let payload = null;
    let frame = null;
    const stats = { fetches: 0, accepted: 0, duplicates: 0, expired: 0, rejected: 0, lost: 0 };
    // No key, no values: frame, payload and every shown value go away.
    function dropKey(kind) {
      keyState = kind;
      kid = null;
      verifier.clearKey();
      values.clear();
      payload = null;
      exp = null;
      frame = null;
      lastGood = null;
      reason = 'unknown_key';
      state = 'invalid';
      return keyState;
    }
    async function useKeyBytes(bytes, source, text) {
      keyFingerprint = await envelope.sha256BytesHex(bytes);
      let id;
      try {
        id = await verifier.setKey(bytes);
      } catch (e) {
        return dropKey(e && e.message === 'untrusted_key' ? 'untrusted' : 'bad');
      }
      kid = id;
      keySource = source;
      lastKeyText = source === 'property' ? text : null;
      // A new key never keeps values, a frame or replay state from the old one.
      values.clear();
      payload = null;
      exp = null;
      frame = null;
      lastGood = null;
      reason = null;
      keyState = 'ok';
      state = 'wait';
      return keyState;
    }
    async function loadKey() {
      keyState = 'none';
      try {
        const r = await fetch(keyUrl, { cache: 'no-store' });
        if (!r.ok) return dropKey('missing');
        let bytes;
        try { bytes = decodeKeyLine(await r.text()); } catch { return dropKey('bad'); }
        return await useKeyBytes(bytes, 'file', null);
      } catch { return dropKey('bad'); }
    }
    // Same anchor check for a key that comes from a property, not from the file.
    async function setKeyText(text) {
      let bytes;
      try { bytes = decodeKeyLine(text); } catch { return dropKey('bad'); }
      return useKeyBytes(bytes, 'property', String(text));
    }
    function reloadKey() {
      if (keySource === 'property' && lastKeyText !== null) return setKeyText(lastKeyText);
      return loadKey();
    }
    async function tick(enabled = true) {
      if (!enabled) { state = 'aus'; return status(); }
      // A missing or refused key is retried, at most once per second. A trusted
      // key stays in memory: replacing the file cannot change it at runtime.
      if (keyState !== 'ok' && now() - lastKeyTry >= 1000) {
        lastKeyTry = now();
        if (keySource === 'property' && lastKeyText !== null) await setKeyText(lastKeyText);
        else await loadKey();
      }
      if (keyState !== 'ok') { state = 'invalid'; reason = 'unknown_key'; return status(); }
      if (inflight || now() - lastFetch < 1000) return status();
      inflight = true;
      lastFetch = now();
      try {
        const r = await fetch(url + '?t=' + now(), { cache: 'no-store' });
        if (!r.ok) throw Error('http');
        const text = new TextDecoder('utf-8', { fatal: true }).decode(await r.arrayBuffer());
        stats.fetches++;
        const received = now();
        const mono = monotonic();
        const out = await verifier.verify(text, received);
        if (out.result === 'accept') {
          payload = out.payload;
          exp = out.exp * 1000;
          lastGood = isV2 ? received : now();
          state = 'online';
          reason = null;
          stats.accepted++;
          frame = { kid: out.kid, sid: out.sid, seq: out.seq, iat: out.iat, exp: out.exp,
            ttl: out.ttl, at: lastGood, v: isV2 ? 2 : 1, profile: null };
          // Same payload bytes: no new measurement objects, no age reset.
          if (!out.payloadSame) {
            if (isV2) values.update(out.payloadData, received, mono);
            else values.update(out.payload, now());
          }
          // One owner: the tracker holds the profile that governs its limits.
          if (isV2) frame.profile = values.profile();
        } else if (out.result === 'ignore') {
          reason = null;
          stats.duplicates++;
          state = now() <= exp ? 'online' : 'stale';
        } else {
          payload = null;
          exp = null;
          reason = out.reason;
          if (isV2 && out.reason === 'clock_skew' && typeof values.lock === 'function') {
            values.lock();
          }
          if (out.reason === 'expired') stats.expired++; else stats.rejected++;
          state = out.reason === 'expired' && lastGood ? 'stale' : 'invalid';
        }
      } catch {
        state = 'lost';
        reason = 'fetch';
        stats.lost++;
      } finally { inflight = false; }
      return status();
    }
    function status() {
      const ttl = verifier.ttl();
      const frameTooLong = frame !== null && frame.ttl > ttl;
      if (state === 'online' && ((exp !== null && now() > exp) || frameTooLong)) {
        state = 'stale';
        if (frameTooLong) reason = 'policy_ttl';
      }
      const base = { lastGood, exp, reason, keyState, kid, keyFingerprint, keySource,
        profile: frame ? frame.profile : null, ttl, version: isV2 ? 2 : 1 };
      if (state === 'aus') return { ...base, state, online: false };
      return { ...base, state, online: state === 'online' };
    }
    return {
      loadKey,
      setKeyText,
      reloadKey,
      tick,
      status,
      reset() {
        verifier.reset();
        values.clear();
        payload = null; exp = null; lastGood = null; reason = null; frame = null;
        state = keyState === 'ok' ? 'wait' : 'aus';
      },
      trustedFingerprint: () => verifier.state().fingerprint,
      keyFingerprint: () => keyFingerprint,
      state: () => status(),
      hasPayload: () => payload !== null,
      values: (wall, mono) => values.list(wall, mono),
      freshValues: (wall, mono) => values.fresh(wall, mono),
      error: () => reason,
      keyid: () => kid,
      ttl: () => verifier.ttl(),
      frame: () => frame,
      stats: () => ({ ...stats, state, reason }),
      replayState: () => verifier.state()
    };
  }
  return { createReceiver, createValueTracker, createValueTrackerV2, decodeKeyLine };
})();
if (typeof module !== 'undefined') module.exports = J04Source;

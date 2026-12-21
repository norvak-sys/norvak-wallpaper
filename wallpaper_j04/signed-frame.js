'use strict';
// J04-C2 signature contract v1.1: ECDSA P-256 / SHA-256, P1363 r||s, SPKI DER.
// Checks in the order of section 5.4. No HMAC, no own crypto.
const J04Envelope = (() => {
  const FIELDS = ['v', 'alg', 'kid', 'sid', 'seq', 'iat', 'exp', 'payload', 'sig'];
  const MAX_ENVELOPE = 16384;
  const MAX_PAYLOAD = 4096;
  const MAX_PAYLOAD_B64 = 5462;
  const MAX_SIGN_INPUT = 8192;
  const SKEW_MS = 500;
  const MAX_SESSIONS = 16;
  // Trust anchor: SHA-256 over the SPKI DER bytes, lowercase hex. This is the
  // `kid` value in hex. It lives in the code, not in data/: whoever can replace
  // data/j04-pubkey.b64 could otherwise sign frames with a foreign key.
  // Rotation: change this value, raise the contract version, ship a new build.
  const TRUSTED_SPKI_SHA256 =
    'e56024156d95828839fe8714ae3d1a20fd7f24110c09202d72492c6f4b2b04c2';
  // P-256 SPKI DER is always 91 bytes: 30 59 .. 03 42 00 || 04 || X || Y.
  const SPKI_P256_LEN = 91;
  const SPKI_P256_PREFIX = new Uint8Array([
    0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
    0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00
  ]);
  const PREFIX = 'j04.v11.';
  // V2 is a separate lab path. V1 constants, code path and bytes stay unchanged.
  const V2_PREFIX = 'j04.v2.';
  const V2_KEYS = ['cpu', 'gpu', 'cpuTemp', 'gpuTemp', 'ram', 'ramTotal', 'vram', 'vramTotal',
    'fan1', 'fan2', 'fan3', 'fan4', 'nvme', 'gaming', 'gpuPower', 'gpuClock'];
  const V2_UNITS = {
    cpu: '%', gpu: '%', cpuTemp: 'C', gpuTemp: 'C', ram: 'B', ramTotal: 'B',
    vram: 'B', vramTotal: 'B', fan1: 'rpm', fan2: 'rpm', fan3: 'rpm', fan4: 'rpm',
    nvme: 'C', gaming: 'bool', gpuPower: 'W', gpuClock: 'MHz'
  };
  const V2_RANGES = {
    cpu: [0, 100], gpu: [0, 100], cpuTemp: [-30, 130], gpuTemp: [-30, 130],
    ram: [0, 2 ** 50], ramTotal: [1, 2 ** 50], vram: [0, 2 ** 50], vramTotal: [1, 2 ** 50],
    fan1: [0, 20000], fan2: [0, 20000], fan3: [0, 20000], fan4: [0, 20000],
    nvme: [-30, 130], gaming: [0, 1], gpuPower: [0, 2000], gpuClock: [0, 10000]
  };
  const V2_PAYLOAD_FIELDS = ['version', 'session', 'seq', 'at', 'profile', 'values'];
  const b64re = /^[A-Za-z0-9_-]+$/;
  const kidRe = /^[A-Za-z0-9_-]{43}$/;
  const enc = new TextEncoder();
  const dec = new TextDecoder('utf-8', { fatal: true });
  function b64urlBytes(s) {
    if (!b64re.test(s) || s.length % 4 === 1) throw Error('b64url');
    return base64Bytes(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  }
  function base64Bytes(s) {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function bytesToB64url(bytes) {
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  async function kidOf(spki) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', spki));
    return bytesToB64url(digest);
  }
  function hexOf(bytes) {
    let s = '';
    for (const b of bytes) s += b.toString(16).padStart(2, '0');
    return s;
  }
  async function sha256BytesHex(bytes) {
    return hexOf(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
  }
  async function sha256hex(text) {
    return sha256BytesHex(enc.encode(text));
  }
  function isP256Spki(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length !== SPKI_P256_LEN) return false;
    for (let i = 0; i < SPKI_P256_PREFIX.length; i++) {
      if (bytes[i] !== SPKI_P256_PREFIX[i]) return false;
    }
    return bytes[SPKI_P256_PREFIX.length] === 0x04;
  }
  function exact(o, keys) {
    return o && Object.getPrototypeOf(o) === Object.prototype &&
      Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));
  }
  // JSON.parse keeps only the last duplicate member. This scan rejects duplicate
  // object keys before parsing. Strings are skipped as a whole.
  function uniqueKeys(text) {
    const stack = [];
    let i = 0;
    while (i < text.length) {
      const c = text[i];
      if (c === '"') {
        let j = i + 1;
        let key = '';
        while (j < text.length && text[j] !== '"') {
          if (text[j] === '\\') { j += 2; continue; }
          key += text[j++];
        }
        if (j >= text.length) return false;
        let k = j + 1;
        while (k < text.length && ' \t\r\n'.includes(text[k])) k++;
        if (text[k] === ':' && stack.length) {
          const set = stack[stack.length - 1];
          if (set.has(key)) return false;
          set.add(key);
        }
        i = j + 1;
        continue;
      }
      if (c === '{') stack.push(new Set());
      else if (c === '}') stack.pop();
      i++;
    }
    return true;
  }
  function reject(reason) { return { result: 'reject', reason }; }
  function ttlOf(v) { return Number(v) === 5 ? 5 : 2; }

  // Strict V2 payload schema. Called only after a valid J04SIG2 signature.
  // Returns { reason } or { data }. Units and ranges are the existing C2 contract.
  function v2PayloadCheck(bytes) {
    let text, data;
    try { text = dec.decode(bytes); } catch { return { reason: 'bad_envelope' }; }
    if (!uniqueKeys(text)) return { reason: 'bad_envelope' };
    try { data = JSON.parse(text); } catch { return { reason: 'bad_envelope' }; }
    if (!data || Object.getPrototypeOf(data) !== Object.prototype || !exact(data, V2_PAYLOAD_FIELDS)) {
      return { reason: 'bad_envelope' };
    }
    if (data.version !== 2) return { reason: 'bad_version' };
    if (typeof data.session !== 'string' || !/^[0-9a-f]{32}$/.test(data.session)) {
      return { reason: 'bad_envelope' };
    }
    if (!Number.isSafeInteger(data.seq) || data.seq <= 0) return { reason: 'bad_envelope' };
    if (!Number.isSafeInteger(data.at) || data.at <= 0) return { reason: 'bad_envelope' };
    if (data.profile !== 'normal' && data.profile !== 'eco') return { reason: 'bad_envelope' };
    if (!data.values || Object.getPrototypeOf(data.values) !== Object.prototype ||
      Object.keys(data.values).length !== V2_KEYS.length) return { reason: 'bad_envelope' };
    for (const key of V2_KEYS) {
      if (!Object.hasOwn(data.values, key)) return { reason: 'bad_envelope' };
      const row = data.values[key];
      if (row === null) continue;
      if (!Array.isArray(row) || row.length !== 4) return { reason: 'bad_envelope' };
      const [value, unit, age, changed] = row;
      if (typeof value !== 'number' || !Number.isFinite(value)) return { reason: 'bad_envelope' };
      if (unit !== V2_UNITS[key]) return { reason: 'bad_envelope' };
      if (key === 'gaming' && value !== 0 && value !== 1) return { reason: 'bad_envelope' };
      const [min, max] = V2_RANGES[key];
      if (value < min || value > max) return { reason: 'bad_envelope' };
      if ((unit === 'B' || unit === 'MHz') && !Number.isSafeInteger(value)) {
        return { reason: 'bad_envelope' };
      }
      if (!Number.isSafeInteger(age) || age < 0) return { reason: 'bad_envelope' };
      if (!Number.isSafeInteger(changed) || changed <= 0) return { reason: 'bad_envelope' };
    }
    return { data };
  }

  // Replay rules of section 4. Pure so tests can exercise the limits.
  function replayCheck(sids, maxIat, sid, seq, iat) {
    const prev = sids.get(sid);
    if (prev !== undefined) return seq > prev ? { ok: true } : { ok: false, reason: 'stale_seq' };
    if (maxIat > 0 && iat < maxIat - 1) return { ok: false, reason: 'stale_seq' };
    return { ok: true };
  }
  function replayCommit(sids, sid, seq) {
    sids.set(sid, seq);
    while (sids.size > MAX_SESSIONS) sids.delete(sids.keys().next().value);
    return sids.size;
  }

  function createVerifier({ ttlSeconds = 2, storage = null,
    trustedFingerprint = TRUSTED_SPKI_SHA256 } = {}) {
    // A lab build may pin another key. The wallpaper page never passes this.
    const anchor = String(trustedFingerprint).toLowerCase();
    let key = null;
    let kid = null;
    let lastHash = null;
    let lastPayload = null;
    let sessions = new Map(); // sid -> last accepted seq, oldest first
    let maxIat = 0;
    const ttl = () => ttlOf(typeof ttlSeconds === 'function' ? ttlSeconds() : ttlSeconds);

    function readJson(name, fallback) {
      try { const raw = storage.getItem(PREFIX + name); return raw ? JSON.parse(raw) : fallback; }
      catch { return fallback; }
    }
    function writeJson(name, value) {
      try { storage.setItem(PREFIX + name, JSON.stringify(value)); } catch { /* profile may refuse */ }
    }
    function index() {
      const idx = readJson('index', []);
      return Array.isArray(idx) ? idx.filter(x => typeof x === 'string') : [];
    }
    function clearAll() {
      try {
        for (const k of index()) storage.removeItem(PREFIX + k);
        storage.removeItem(PREFIX + 'index');
        storage.removeItem(PREFIX + 'active');
      } catch { /* ignore */ }
    }
    // Loads the state for this kid. A different stored kid is a key change:
    // then every stored replay state is cleared (section 5.3).
    function hydrate(id) {
      sessions = new Map();
      maxIat = 0;
      lastHash = null;
      lastPayload = null;
      if (!storage) return;
      try {
        const active = storage.getItem(PREFIX + 'active');
        if (active && active !== id) clearAll();
        const idx = index();
        if (!idx.includes(id)) { idx.push(id); writeJson('index', idx); }
        storage.setItem(PREFIX + 'active', id);
        const raw = readJson(id, null);
        if (raw && Array.isArray(raw.sids)) {
          for (const pair of raw.sids) {
            if (Array.isArray(pair) && typeof pair[0] === 'string' && Number.isSafeInteger(pair[1])) {
              sessions.set(pair[0], pair[1]);
            }
          }
        }
        if (raw && Number.isSafeInteger(raw.maxIat) && raw.maxIat > 0) maxIat = raw.maxIat;
      } catch { /* ignore */ }
      while (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
    }
    function save() {
      if (!storage || !kid) return;
      writeJson(kid, { v: 1, sids: [...sessions], maxIat });
      const idx = index();
      if (!idx.includes(kid)) { idx.push(kid); writeJson('index', idx); }
    }

    return {
      // Fail closed: every failed check leaves no key behind. Order: type,
      // kid, code anchor. A wrong anchor never imports the key.
      async setKey(spki, expectedKid) {
        key = null;
        kid = null;
        lastHash = null;
        lastPayload = null;
        const bytes = spki instanceof Uint8Array ? spki : new Uint8Array(spki);
        if (!isP256Spki(bytes)) throw Error('bad_key_type');
        const id = await kidOf(bytes);
        if (expectedKid && expectedKid !== id) throw Error('kid_mismatch');
        if (await sha256BytesHex(bytes) !== anchor) throw Error('untrusted_key');
        const imported = await crypto.subtle.importKey(
          'spki', bytes, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        key = imported;
        kid = id;
        hydrate(id);
        return id;
      },
      // Drops key material and the in-memory replay copy. Shown values and the
      // loaded frame belong to the receiver (signed-source.js) and go there.
      clearKey() {
        key = null;
        kid = null;
        lastHash = null;
        lastPayload = null;
        sessions = new Map();
        maxIat = 0;
      },
      get kid() { return kid; },
      ttl,
      // result: accept | ignore | reject; reason per section 5.4.
      async verify(text, nowMs) {
        if (!key) return reject('unknown_key');
        if (typeof text !== 'string') text = dec.decode(text);
        // bad_envelope: size, BOM, JSON, field bytes.
        if (enc.encode(text).length > MAX_ENVELOPE) return reject('envelope_too_large');
        if (text.charCodeAt(0) === 0xFEFF) return reject('bad_envelope');
        let env;
        try { env = JSON.parse(text); } catch { return reject('bad_envelope'); }
        if (!env || typeof env !== 'object' || Array.isArray(env)) return reject('bad_envelope');
        // Byte-equal to the last accepted frame: silent, no signature check.
        const hash = await sha256hex(text);
        if (lastHash && hash === lastHash) return { result: 'ignore', reason: 'duplicate' };
        if (env.v !== 1) return reject('bad_version');
        if (env.alg !== 'ES256') return reject('bad_alg');
        if (!exact(env, FIELDS)) return reject('extra_field');
        // Field bytes must be ASCII base64url / decimal. No LF, no cleanup.
        if (typeof env.kid !== 'string' || !kidRe.test(env.kid)) return reject('bad_envelope');
        if (typeof env.sid !== 'string' || !b64re.test(env.sid)) return reject('bad_envelope');
        if (typeof env.payload !== 'string' || !b64re.test(env.payload)) return reject('bad_envelope');
        if (typeof env.sig !== 'string' || !b64re.test(env.sig)) return reject('bad_sig_length');
        for (const n of ['seq', 'iat', 'exp']) {
          if (!Number.isSafeInteger(env[n]) || env[n] <= 0) return reject('bad_envelope');
        }
        if (env.kid !== kid) return reject('unknown_key');
        if (env.exp !== env.iat + ttl()) return reject('bad_exp');
        if (env.iat * 1000 > nowMs + SKEW_MS) return reject('clock_skew');
        let sig;
        try { sig = b64urlBytes(env.sig); } catch { return reject('bad_sig_length'); }
        if (sig.length !== 64) return reject('bad_sig_length');
        if (env.payload.length > MAX_PAYLOAD_B64) return reject('payload_too_large');
        let payload;
        try {
          payload = b64urlBytes(env.payload);
          if (bytesToB64url(payload) !== env.payload) return reject('bad_envelope');
        } catch { return reject('bad_envelope'); }
        if (payload.length > MAX_PAYLOAD) return reject('payload_too_large');
        const signing = ['J04SIG1', env.alg, env.kid, env.sid, String(env.seq),
          String(env.iat), String(env.exp), env.payload].join('\n');
        if (enc.encode(signing).length > MAX_SIGN_INPUT) return reject('payload_too_large');
        let ok = false;
        try {
          ok = await crypto.subtle.verify(
            { name: 'ECDSA', hash: 'SHA-256' }, key, sig, enc.encode(signing));
        } catch { return reject('invalid_signature'); }
        if (!ok) return reject('invalid_signature');
        if (nowMs > env.exp * 1000) return reject('expired');
        const gate = replayCheck(sessions, maxIat, env.sid, env.seq, env.iat);
        if (!gate.ok) return reject(gate.reason);
        replayCommit(sessions, env.sid, env.seq);
        if (env.iat > maxIat) maxIat = env.iat;
        lastHash = hash;
        save();
        const samePayload = lastPayload !== null && lastPayload === env.payload;
        lastPayload = env.payload;
        return {
          result: 'accept', reason: null, payload, payloadB64: env.payload,
          kid: env.kid, sid: env.sid, seq: env.seq, iat: env.iat, exp: env.exp,
          ttl: ttl(), payloadSame: samePayload
        };
      },
      // Same key reload keeps the stored replay state; only a kid change clears.
      reset() {
        lastHash = null;
        if (kid) hydrate(kid);
      },
      state() {
        return { kid, sessions: sessions.size, maxIat, ttl: ttl(), fingerprint: anchor };
      }
    };
  }
  // J04SIG2 verifier. No fallback: v=1 and unknown versions are rejected.
  // Same key anchor, size limits and replay rules as V1, own state namespace.
  function createVerifierV2({ ttlSeconds = 5, storage = null,
    trustedFingerprint = TRUSTED_SPKI_SHA256 } = {}) {
    const anchor = String(trustedFingerprint).toLowerCase();
    let key = null;
    let kid = null;
    let lastHash = null;
    let lastPayload = null;
    let sessions = new Map();
    let maxIat = 0;
    // Local policy accepts only the agreed 2 s or 5 s. No silent coercion.
    const ttl = () => {
      const value = Number(typeof ttlSeconds === 'function' ? ttlSeconds() : ttlSeconds);
      if (value !== 2 && value !== 5) throw Error('bad_ttl');
      return value;
    };

    function readJson(name, fallback) {
      try { const raw = storage.getItem(V2_PREFIX + name); return raw ? JSON.parse(raw) : fallback; }
      catch { return fallback; }
    }
    function writeJson(name, value) {
      try { storage.setItem(V2_PREFIX + name, JSON.stringify(value)); } catch { /* profile may refuse */ }
    }
    function index() {
      const idx = readJson('index', []);
      return Array.isArray(idx) ? idx.filter(x => typeof x === 'string') : [];
    }
    function clearAll() {
      try {
        for (const k of index()) storage.removeItem(V2_PREFIX + k);
        storage.removeItem(V2_PREFIX + 'index');
        storage.removeItem(V2_PREFIX + 'active');
      } catch { /* ignore */ }
    }
    function hydrate(id) {
      sessions = new Map();
      maxIat = 0;
      lastHash = null;
      lastPayload = null;
      if (!storage) return;
      try {
        const active = storage.getItem(V2_PREFIX + 'active');
        if (active && active !== id) clearAll();
        const idx = index();
        if (!idx.includes(id)) { idx.push(id); writeJson('index', idx); }
        storage.setItem(V2_PREFIX + 'active', id);
        const raw = readJson(id, null);
        if (raw && raw.v === 2 && Array.isArray(raw.sids)) {
          for (const pair of raw.sids) {
            if (Array.isArray(pair) && typeof pair[0] === 'string' && Number.isSafeInteger(pair[1])) {
              sessions.set(pair[0], pair[1]);
            }
          }
        }
        if (raw && Number.isSafeInteger(raw.maxIat) && raw.maxIat > 0) maxIat = raw.maxIat;
      } catch { /* ignore */ }
      while (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
    }
    function save() {
      if (!storage || !kid) return;
      writeJson(kid, { v: 2, sids: [...sessions], maxIat });
      const idx = index();
      if (!idx.includes(kid)) { idx.push(kid); writeJson('index', idx); }
    }

    return {
      async setKey(spki, expectedKid) {
        key = null;
        kid = null;
        lastHash = null;
        lastPayload = null;
        const bytes = spki instanceof Uint8Array ? spki : new Uint8Array(spki);
        if (!isP256Spki(bytes)) throw Error('bad_key_type');
        const id = await kidOf(bytes);
        if (expectedKid && expectedKid !== id) throw Error('kid_mismatch');
        if (await sha256BytesHex(bytes) !== anchor) throw Error('untrusted_key');
        const imported = await crypto.subtle.importKey(
          'spki', bytes, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        key = imported;
        kid = id;
        hydrate(id);
        return id;
      },
      clearKey() {
        key = null;
        kid = null;
        lastHash = null;
        lastPayload = null;
        sessions = new Map();
        maxIat = 0;
      },
      get kid() { return kid; },
      ttl,
      async verify(text, nowMs) {
        if (!key) return reject('unknown_key');
        if (typeof text !== 'string') {
          try { text = dec.decode(text); } catch { return reject('bad_envelope'); }
        }
        if (enc.encode(text).length > MAX_ENVELOPE) return reject('envelope_too_large');
        if (text.charCodeAt(0) === 0xFEFF) return reject('bad_envelope');
        if (!uniqueKeys(text)) return reject('bad_envelope');
        let env;
        try { env = JSON.parse(text); } catch { return reject('bad_envelope'); }
        if (!env || typeof env !== 'object' || Array.isArray(env)) return reject('bad_envelope');
        const hash = await sha256hex(text);
        if (lastHash && hash === lastHash) return { result: 'ignore', reason: 'duplicate' };
        if (env.v !== 2) return reject('bad_version');
        if (env.alg !== 'ES256') return reject('bad_alg');
        if (!exact(env, FIELDS)) return reject('extra_field');
        if (typeof env.kid !== 'string' || !kidRe.test(env.kid)) return reject('bad_envelope');
        if (typeof env.sid !== 'string' || env.sid.length !== 22 || !b64re.test(env.sid)) {
          return reject('bad_envelope');
        }
        let sidBytes;
        try { sidBytes = b64urlBytes(env.sid); } catch { return reject('bad_envelope'); }
        if (sidBytes.length !== 16 || bytesToB64url(sidBytes) !== env.sid) {
          return reject('bad_envelope');
        }
        if (typeof env.payload !== 'string' || !b64re.test(env.payload)) return reject('bad_envelope');
        if (typeof env.sig !== 'string' || !b64re.test(env.sig)) return reject('bad_sig_length');
        for (const n of ['seq', 'iat', 'exp']) {
          if (!Number.isSafeInteger(env[n]) || env[n] <= 0) return reject('bad_envelope');
        }
        if (env.kid !== kid) return reject('unknown_key');
        // C3B.1: the local value is an upper bound. 5 s accepts 2 s and 5 s
        // frames; 2 s accepts only 2 s. Expiry always uses the frame's exp, so
        // a shorter frame is never extended to the local 5 s.
        const window = env.exp - env.iat;
        const limit = ttl();
        if ((window !== 2 && window !== 5) || window > limit) return reject('bad_exp');
        if (env.iat * 1000 > nowMs + SKEW_MS) return reject('clock_skew');
        let sig;
        try { sig = b64urlBytes(env.sig); } catch { return reject('bad_sig_length'); }
        if (sig.length !== 64) return reject('bad_sig_length');
        if (env.payload.length > MAX_PAYLOAD_B64) return reject('payload_too_large');
        let payload;
        try {
          payload = b64urlBytes(env.payload);
          if (bytesToB64url(payload) !== env.payload) return reject('bad_envelope');
        } catch { return reject('bad_envelope'); }
        if (payload.length > MAX_PAYLOAD) return reject('payload_too_large');
        const signing = ['J04SIG2', '2', env.alg, env.kid, env.sid, String(env.seq),
          String(env.iat), String(env.exp), env.payload].join('\n');
        if (enc.encode(signing).length > MAX_SIGN_INPUT) return reject('payload_too_large');
        let ok = false;
        try {
          ok = await crypto.subtle.verify(
            { name: 'ECDSA', hash: 'SHA-256' }, key, sig, enc.encode(signing));
        } catch { return reject('invalid_signature'); }
        if (!ok) return reject('invalid_signature');
        if (nowMs > env.exp * 1000) return reject('expired');
        const check = v2PayloadCheck(payload);
        if (check.reason) return reject(check.reason);
        const gate = replayCheck(sessions, maxIat, env.sid, env.seq, env.iat);
        if (!gate.ok) return reject(gate.reason);
        replayCommit(sessions, env.sid, env.seq);
        if (env.iat > maxIat) maxIat = env.iat;
        lastHash = hash;
        save();
        const samePayload = lastPayload !== null && lastPayload === env.payload;
        lastPayload = env.payload;
        return {
          result: 'accept', reason: null, payload, payloadB64: env.payload, payloadData: check.data,
          kid: env.kid, sid: env.sid, seq: env.seq, iat: env.iat, exp: env.exp,
          ttl: window, payloadSame: samePayload, version: 2
        };
      },
      reset() {
        lastHash = null;
        if (kid) hydrate(kid);
      },
      state() {
        return { kid, sessions: sessions.size, maxIat, ttl: ttl(), fingerprint: anchor, version: 2 };
      }
    };
  }

  return { createVerifier, createVerifierV2, v2PayloadCheck, uniqueKeys, kidOf, bytesToB64url,
    b64urlBytes, replayCheck, replayCommit, isP256Spki, sha256BytesHex, MAX_SESSIONS,
    TRUSTED_SPKI_SHA256 };
})();
if (typeof module !== 'undefined') module.exports = J04Envelope;

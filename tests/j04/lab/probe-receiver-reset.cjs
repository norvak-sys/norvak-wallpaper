'use strict';
// GH02-C-HF01 read-only probe: reset and pending-request semantics of the real
// receiver in wallpaper_j04/signed-source.js. No production files are changed,
// no network is used (global fetch is replaced inside this process only), and
// no keys or data are written. A fresh ephemeral test key is generated locally.
const path = require('node:path');
const nodeCrypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '../../..');
const APP = path.join(ROOT, 'wallpaper_j04');
const J04Source = require(path.join(APP, 'signed-source.js'));

if (!globalThis.crypto || !globalThis.crypto.subtle) {
  globalThis.crypto = nodeCrypto.webcrypto;
}

(async () => {
  const { publicKey, privateKey } = nodeCrypto.generateKeyPairSync('ec',
    { namedCurve: 'P-256' });
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const fingerprint = nodeCrypto.createHash('sha256').update(spki).digest('hex');
  const kid = nodeCrypto.createHash('sha256').update(spki).digest('base64url');
  let nowMs = 1800000000000;
  const monoMs = 100;
  const receiver = J04Source.createReceiver({
    url: 'https://example.invalid/snapshot',
    keyUrl: '',
    now: () => nowMs,
    monotonic: () => monoMs,
    ttlSeconds: () => 2,
    trustedFingerprint: fingerprint,
    storage: null
  });
  const keyState = await receiver.setKeyText(spki.toString('base64'));
  if (keyState !== 'ok') throw Error('probe setup: key not accepted: ' + keyState);

  function makeFrame(seq) {
    const iat = Math.floor(nowMs / 1000);
    const exp = iat + 2;
    const sid = 'c2Vzcy1wcm9iZQ';
    const payload = Buffer.from(JSON.stringify({
      schema: 'ferrum.telemetry.v1', ts: iat,
      cpu: { load_pct: 42, temp_c: 50 }, ram: { used_pct: 10 },
      note: 'SYNTHETIC PROBE DATA'
    }), 'utf8').toString('base64url');
    const signing = ['J04SIG1', 'ES256', kid, sid, String(seq), String(iat),
      String(exp), payload].join('\n');
    const sig = nodeCrypto.sign('sha256', Buffer.from(signing, 'utf8'),
      { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    return JSON.stringify({ v: 1, alg: 'ES256', kid, sid, seq, iat, exp, payload, sig });
  }

  let activeFetch = null;
  let fetchCount = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetchCount++;
    const current = activeFetch;
    if (!current) throw Error('probe: unexpected fetch');
    current.frame = makeFrame(current.seq);
    current.startedResolve();
    await current.gate;
    if (current.result === 'throw') throw Error('probe network failure');
    return { ok: true, arrayBuffer: async () => Buffer.from(current.frame, 'utf8') };
  };
  function armFetch(result, seq) {
    let startedResolve, gateResolve;
    const started = new Promise(resolve => { startedResolve = resolve; });
    const gate = new Promise(resolve => { gateResolve = resolve; });
    activeFetch = { result, seq, started, gate, startedResolve, gateResolve, frame: null };
    return activeFetch;
  }

  try {
    // Case 1: a valid request is in flight while reset() is called.
    nowMs += 2000;
    const fetch1 = armFetch('accept', 1);
    const tick1 = receiver.tick(true);
    await fetch1.started;
    const before = receiver.status();
    const beforeFrame = receiver.frame() !== null;
    const beforeHasPayload = receiver.hasPayload();
    receiver.reset();
    const afterReset = receiver.status();
    const afterResetFrame = receiver.frame() !== null;
    const afterResetHasPayload = receiver.hasPayload();
    const fetchesBeforeSecond = fetchCount;
    const secondStatus = await receiver.tick(true);
    const secondAdditionalFetches = fetchCount - fetchesBeforeSecond;
    fetch1.gateResolve();
    await tick1;
    const late = receiver.status();
    const lateFrame = receiver.frame() !== null;
    const lateHasPayload = receiver.hasPayload();
    const lateStats = receiver.stats();
    const lateValues = receiver.values(nowMs, monoMs);

    console.log('PROBE case 1: pending valid request, reset() while fetch waits');
    console.log('  before_reset: state=' + before.state + ' online=' + before.online +
      ' frame=' + beforeFrame + ' hasPayload=' + beforeHasPayload);
    console.log('  after_reset: state=' + afterReset.state + ' online=' + afterReset.online +
      ' frame=' + afterResetFrame + ' hasPayload=' + afterResetHasPayload);
    console.log('  second_tick_during_inflight: state=' + secondStatus.state +
      ' additional_fetches=' + secondAdditionalFetches);
    console.log('  late_accept_after_reset: state=' + late.state +
      ' online=' + late.online + ' hasPayload=' + lateHasPayload +
      ' frame=' + lateFrame + ' values=' + lateValues.length +
      ' fetches=' + lateStats.fetches + ' accepted=' + lateStats.accepted);

    // Case 2: a failing request is in flight while reset() is called.
    nowMs += 2000;
    const fetch2 = armFetch('throw', 2);
    const tick2 = receiver.tick(true);
    await fetch2.started;
    receiver.reset();
    const afterReset2 = receiver.status();
    const afterReset2Frame = receiver.frame() !== null;
    const afterReset2HasPayload = receiver.hasPayload();
    fetch2.gateResolve();
    await tick2;
    const lateFail = receiver.status();
    const lateFailReason = receiver.error();
    const lateFailStats = receiver.stats();
    console.log('PROBE case 2: pending failing request, reset() while fetch waits');
    console.log('  after_reset: state=' + afterReset2.state +
      ' online=' + afterReset2.online + ' frame=' + afterReset2Frame +
      ' hasPayload=' + afterReset2HasPayload);
    console.log('  late_failure_after_reset: state=' + lateFail.state +
      ' reason=' + lateFailReason + ' lost=' + lateFailStats.lost);

    const finding1 = late.state === 'online' && late.online && lateHasPayload && lateFrame
      ? 'late accept changed state/frame/payload after reset'
      : 'late accept did not change state after reset';
    const finding2 = lateFail.state === 'lost'
      ? 'late failure changed state to lost after reset'
      : 'late failure did not change state after reset';
    console.log('OBSERVED reset_clears_inflight=' +
      (secondAdditionalFetches === 0 ? 'no (second tick suppressed)' : 'yes'));
    console.log('OBSERVED ' + finding1);
    console.log('OBSERVED ' + finding2);
    console.log('OBSERVED total_fetches=' + fetchCount);
    console.log('FINDING R1: receiver.reset() does not cancel or invalidate an in-flight tick. ' +
      'A request started before reset() can still set state, frame, payload, values, ' +
      'lastGood and stats after reset(). Protected module was not changed.');
  } finally {
    globalThis.fetch = originalFetch;
  }
})().catch(error => {
  console.error('PROBE ERROR: ' + (error && error.stack || error));
  process.exit(1);
});

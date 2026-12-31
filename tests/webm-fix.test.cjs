'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { patchWebmHeaderBytes, fixWebmDuration } = require('../extension/webm-fix.js');

function encodeVint(val) {
  let len = 1;
  while (len <= 8 && val > Math.pow(2, 7 * len) - 2) len += 1;
  const out = new Uint8Array(len);
  let v = val;
  for (let i = len - 1; i >= 0; i -= 1) {
    out[i] = v % 256;
    v = Math.floor(v / 256);
  }
  out[0] |= 1 << (8 - len);
  return out;
}

function concat(...arrays) {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const a of arrays) {
    out.set(a, pos);
    pos += a.length;
  }
  return out;
}

function buildSyntheticWebm({
  unknownSegmentSize = true,
  timecodeScale = 1000000,
  existingDuration = null, // { bytes: 4|8, value: number }
  extraInfoPadding = 0,
  includeSeekHead = false,
} = {}) {
  // EBML header: 1A 45 DF A3 + 1-byte size + minimal payload
  const ebmlPayload = Uint8Array.from([0x42, 0x86, 0x81, 0x01]);
  const ebml = concat(Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3]), encodeVint(ebmlPayload.length), ebmlPayload);

  // Info children: TimecodeScale (2A D7 B1) + optional padding + optional Duration
  const scaleBytes = new Uint8Array(4);
  new DataView(scaleBytes.buffer).setUint32(0, timecodeScale, false);
  const tcScale = concat(Uint8Array.from([0x2a, 0xd7, 0xb1, 0x84]), scaleBytes);

  const infoParts = [tcScale];
  if (extraInfoPadding > 0) {
    // MuxingApp (4D 80) string padding to push Info size across 1-byte -> 2-byte VINT boundary
    const pad = new Uint8Array(extraInfoPadding).fill(0x41);
    infoParts.push(concat(Uint8Array.from([0x4d, 0x80]), encodeVint(pad.length), pad));
  }
  if (existingDuration) {
    const durBuf = new Uint8Array(existingDuration.bytes);
    const dv = new DataView(durBuf.buffer);
    if (existingDuration.bytes === 4) dv.setFloat32(0, existingDuration.value, false);
    else dv.setFloat64(0, existingDuration.value, false);
    infoParts.push(concat(Uint8Array.from([0x44, 0x89]), encodeVint(existingDuration.bytes), durBuf));
  }
  const infoPayload = concat(...infoParts);
  const info = concat(Uint8Array.from([0x15, 0x49, 0xa9, 0x66]), encodeVint(infoPayload.length), infoPayload);

  const seekHead = includeSeekHead
    ? Uint8Array.from([0x11, 0x4d, 0x9b, 0x74, 0x82, 0x00, 0x00])
    : new Uint8Array(0);

  // Dummy Cluster (1F 43 B6 75) + payload
  const cluster = Uint8Array.from([0x1f, 0x43, 0xb6, 0x75, 0x84, 0xde, 0xad, 0xbe, 0xef]);

  const segBody = concat(seekHead, info, cluster);
  const segSize = unknownSegmentSize
    ? Uint8Array.from([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff])
    : encodeVint(segBody.length);
  const segment = concat(Uint8Array.from([0x18, 0x53, 0x80, 0x67]), segSize, segBody);

  return { full: concat(ebml, segment), cluster };
}

function extractDurationFromWebm(bytes) {
  // Scan for 0x44 0x89 inside Info
  for (let i = 0; i < bytes.length - 10; i += 1) {
    if (bytes[i] === 0x44 && bytes[i + 1] === 0x89) {
      const sizeByte = bytes[i + 2];
      const len = sizeByte & 0x7f;
      const dv = new DataView(bytes.buffer, bytes.byteOffset + i + 3, len);
      return len === 4 ? dv.getFloat32(0, false) : dv.getFloat64(0, false);
    }
  }
  return null;
}

test('appends float64 Duration into unknown-size Segment WebM and preserves Cluster bytes', () => {
  const { full, cluster } = buildSyntheticWebm({ unknownSegmentSize: true });
  const res = patchWebmHeaderBytes(full, 12345.5);
  assert.equal(res.changed, true);
  const rebuilt = concat(res.patched, full.subarray(res.consumed));
  assert.equal(extractDurationFromWebm(rebuilt), 12345.5);
  assert.deepEqual(rebuilt.subarray(rebuilt.length - cluster.length), cluster);
});

test('handles Info size crossing 1-byte to 2-byte VINT boundary cleanly', () => {
  // 120 bytes padding + 8 bytes TimecodeScale = 128 bytes -> crosses 126-byte 1-byte VINT limit
  const { full, cluster } = buildSyntheticWebm({ extraInfoPadding: 112 });
  const res = patchWebmHeaderBytes(full, 42000);
  assert.equal(res.changed, true);
  const rebuilt = concat(res.patched, full.subarray(res.consumed));
  assert.equal(extractDurationFromWebm(rebuilt), 42000);
  assert.deepEqual(rebuilt.subarray(rebuilt.length - cluster.length), cluster);
});

test('respects custom TimecodeScale and updates finite Segment size', () => {
  const { full, cluster } = buildSyntheticWebm({
    unknownSegmentSize: false,
    timecodeScale: 500000, // 0.5 ms per tick -> 2 ticks/ms
  });
  const res = patchWebmHeaderBytes(full, 1000);
  assert.equal(res.changed, true);
  const rebuilt = concat(res.patched, full.subarray(res.consumed));
  assert.equal(extractDurationFromWebm(rebuilt), 2000);
  assert.deepEqual(rebuilt.subarray(rebuilt.length - cluster.length), cluster);
});

test('overwrites existing float32/float64 Duration in-place even when SeekHead exists', () => {
  const { full } = buildSyntheticWebm({
    includeSeekHead: true,
    existingDuration: { bytes: 8, value: 0 },
  });
  const res = patchWebmHeaderBytes(full, 9876.25);
  assert.equal(res.changed, true);
  const rebuilt = concat(res.patched, full.subarray(res.consumed));
  assert.equal(rebuilt.length, full.length);
  assert.equal(extractDurationFromWebm(rebuilt), 9876.25);
});

test('does not shift offsets when SeekHead exists without Duration', () => {
  const { full } = buildSyntheticWebm({ includeSeekHead: true, existingDuration: null });
  const res = patchWebmHeaderBytes(full, 5000);
  assert.equal(res.changed, false);
});

test('fixWebmDuration patches Blob cleanly and skips MP4 blobs', async () => {
  const { full } = buildSyntheticWebm();
  const webmBlob = new Blob([full], { type: 'video/webm;codecs=vp9,opus' });
  const fixed = await fixWebmDuration(webmBlob, 5432);
  const bytes = new Uint8Array(await fixed.arrayBuffer());
  assert.equal(extractDurationFromWebm(bytes), 5432);

  const mp4Blob = new Blob([Uint8Array.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70])], { type: 'video/mp4' });
  const untouched = await fixWebmDuration(mp4Blob, 5432);
  assert.equal(untouched, mp4Blob);
});

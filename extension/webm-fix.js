'use strict';

/**
 * Pure-JS zero-dependency WebM (EBML/Matroska) Duration header patcher.
 *
 * Browsers recording live MediaStreams into WebM omit the Duration element
 * inside Segment -> Info, causing players to display "--:--" / Infinity and
 * breaking timeline scrubbing. This inspects only the leading header slice
 * (<= 64 KiB) and patches or appends the 8-byte float64 Duration element
 * without copying or re-encoding any video frames.
 */
(function initWebmFix(root) {
  const HEADER_SCAN_LIMIT = 65536;
  const ID_EBML = 0x1a45dfa3;
  const ID_SEGMENT = 0x18538067;
  const ID_SEEK_HEAD = 0x114d9b74;
  const ID_INFO = 0x1549a966;
  const ID_CLUSTER = 0x1f43b675;
  const ID_TIMECODE_SCALE = 0x2ad7b1;
  const ID_DURATION = 0x4489;

  function readVintId(bytes, offset) {
    if (offset >= bytes.length) return null;
    const first = bytes[offset];
    if (first === 0) return null;
    let len = 1;
    let mask = 0x80;
    while (len <= 4 && (first & mask) === 0) {
      mask >>= 1;
      len += 1;
    }
    if (len > 4 || offset + len > bytes.length) return null;
    let id = 0;
    for (let i = 0; i < len; i += 1) {
      id = id * 256 + bytes[offset + i];
    }
    return { id, length: len };
  }

  function readVintSize(bytes, offset) {
    if (offset >= bytes.length) return null;
    const first = bytes[offset];
    if (first === 0) return null;
    let len = 1;
    let mask = 0x80;
    while (len <= 8 && (first & mask) === 0) {
      mask >>= 1;
      len += 1;
    }
    if (len > 8 || offset + len > bytes.length) return null;
    const firstVal = first & (mask - 1);
    let value = firstVal;
    let allOnes = firstVal === mask - 1;
    for (let i = 1; i < len; i += 1) {
      const b = bytes[offset + i];
      if (b !== 0xff) allOnes = false;
      value = value * 256 + b;
    }
    return { value: allOnes ? -1 : value, unknown: allOnes, length: len };
  }

  function encodeVintSize(size, minLength = 1) {
    let len = Math.max(1, minLength);
    while (len <= 8) {
      // Reserve all-1s value for "unknown size"
      const maxVal = Math.pow(2, 7 * len) - 2;
      if (size <= maxVal) break;
      len += 1;
    }
    if (len > 8) return null;
    const out = new Uint8Array(len);
    let v = size;
    for (let i = len - 1; i >= 0; i -= 1) {
      out[i] = v % 256;
      v = Math.floor(v / 256);
    }
    out[0] |= 1 << (8 - len);
    return out;
  }

  function readUint(bytes, offset, length) {
    let v = 0;
    for (let i = 0; i < length; i += 1) {
      v = v * 256 + bytes[offset + i];
    }
    return v;
  }

  /**
   * Patch a WebM header byte buffer in-memory.
   * Returns { patched: Uint8Array, consumed: number, changed: boolean }
   * where `consumed` is the byte offset into the original buffer after which
   * untouched bytes continue.
   */
  function patchWebmHeaderBytes(bytes, durationMs) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 24) {
      return { patched: bytes, consumed: bytes.length, changed: false };
    }
    if (!Number.isFinite(durationMs) || durationMs <= 0) {
      return { patched: bytes, consumed: bytes.length, changed: false };
    }

    // 1. Validate EBML header
    const ebmlId = readVintId(bytes, 0);
    if (!ebmlId || ebmlId.id !== ID_EBML) {
      return { patched: bytes, consumed: bytes.length, changed: false };
    }
    const ebmlSize = readVintSize(bytes, ebmlId.length);
    if (!ebmlSize || ebmlSize.unknown) {
      return { patched: bytes, consumed: bytes.length, changed: false };
    }
    let pos = ebmlId.length + ebmlSize.length + ebmlSize.value;
    if (pos >= bytes.length) {
      return { patched: bytes, consumed: bytes.length, changed: false };
    }

    // 2. Locate Segment element
    const segId = readVintId(bytes, pos);
    if (!segId || segId.id !== ID_SEGMENT) {
      return { patched: bytes, consumed: bytes.length, changed: false };
    }
    const segSizeOffset = pos + segId.length;
    const segSize = readVintSize(bytes, segSizeOffset);
    if (!segSize) {
      return { patched: bytes, consumed: bytes.length, changed: false };
    }
    const segDataStart = segSizeOffset + segSize.length;
    const segEnd = segSize.unknown
      ? bytes.length
      : Math.min(bytes.length, segDataStart + segSize.value);

    // 3. Scan top-level children of Segment to locate Info
    let cursor = segDataStart;
    let hasSeekHead = false;
    let infoStart = -1;
    let infoSizeOffset = -1;
    let infoSize = null;
    let infoDataStart = -1;
    let infoDataEnd = -1;

    while (cursor < segEnd) {
      const childId = readVintId(bytes, cursor);
      if (!childId) break;
      const childSize = readVintSize(bytes, cursor + childId.length);
      if (!childSize) break;
      const dataStart = cursor + childId.length + childSize.length;

      if (childId.id === ID_SEEK_HEAD) {
        hasSeekHead = true;
      } else if (childId.id === ID_INFO) {
        if (childSize.unknown || dataStart + childSize.value > bytes.length) {
          return { patched: bytes, consumed: bytes.length, changed: false };
        }
        infoStart = cursor;
        infoSizeOffset = cursor + childId.length;
        infoSize = childSize;
        infoDataStart = dataStart;
        infoDataEnd = dataStart + childSize.value;
        break;
      } else if (childId.id === ID_CLUSTER) {
        break;
      }

      if (childSize.unknown) break;
      cursor = dataStart + childSize.value;
    }

    if (infoStart < 0 || !infoSize) {
      return { patched: bytes, consumed: bytes.length, changed: false };
    }

    // 4. Inspect Info children for TimecodeScale & existing Duration
    let timecodeScale = 1000000;
    let existingDurDataOffset = -1;
    let existingDurLen = 0;

    let ic = infoDataStart;
    while (ic < infoDataEnd) {
      const fieldId = readVintId(bytes, ic);
      if (!fieldId) break;
      const fieldSize = readVintSize(bytes, ic + fieldId.length);
      if (!fieldSize || fieldSize.unknown) break;
      const fieldData = ic + fieldId.length + fieldSize.length;
      if (fieldData + fieldSize.value > infoDataEnd) break;

      if (fieldId.id === ID_TIMECODE_SCALE && fieldSize.value >= 1 && fieldSize.value <= 8) {
        const scale = readUint(bytes, fieldData, fieldSize.value);
        if (scale > 0) timecodeScale = scale;
      } else if (fieldId.id === ID_DURATION && (fieldSize.value === 4 || fieldSize.value === 8)) {
        existingDurDataOffset = fieldData;
        existingDurLen = fieldSize.value;
      }
      ic = fieldData + fieldSize.value;
    }

    const durationTicks = (durationMs * 1000000) / timecodeScale;

    // 5a. Overwrite existing Duration in-place (zero byte shift, safe even with SeekHead)
    if (existingDurDataOffset >= 0) {
      const out = bytes.slice(0, infoDataEnd);
      const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
      if (existingDurLen === 4) {
        view.setFloat32(existingDurDataOffset, durationTicks, false);
      } else {
        view.setFloat64(existingDurDataOffset, durationTicks, false);
      }
      return { patched: out, consumed: infoDataEnd, changed: true };
    }

    // Avoid shifting offsets if an existing SeekHead already indexed absolute positions
    if (hasSeekHead) {
      return { patched: bytes, consumed: bytes.length, changed: false };
    }

    // 5b. Append 11-byte Duration (ID 0x4489 + VINT size 0x88 + float64) inside Info
    const durationElem = new Uint8Array(11);
    durationElem[0] = 0x44;
    durationElem[1] = 0x89;
    durationElem[2] = 0x88; // VINT size = 8
    new DataView(durationElem.buffer).setFloat64(3, durationTicks, false);

    const newInfoPayloadSize = infoSize.value + durationElem.length;
    const newInfoSizeBytes = encodeVintSize(newInfoPayloadSize, infoSize.length);
    if (!newInfoSizeBytes) {
      return { patched: bytes, consumed: bytes.length, changed: false };
    }

    const infoDelta = (newInfoSizeBytes.length - infoSize.length) + durationElem.length;

    let newSegSizeBytes = null;
    if (!segSize.unknown) {
      newSegSizeBytes = encodeVintSize(segSize.value + infoDelta, segSize.length);
      if (!newSegSizeBytes) {
        return { patched: bytes, consumed: bytes.length, changed: false };
      }
    }

    const parts = [];
    if (newSegSizeBytes) {
      parts.push(bytes.subarray(0, segSizeOffset));
      parts.push(newSegSizeBytes);
      parts.push(bytes.subarray(segDataStart, infoSizeOffset));
    } else {
      parts.push(bytes.subarray(0, infoSizeOffset));
    }
    parts.push(newInfoSizeBytes);
    parts.push(bytes.subarray(infoDataStart, infoDataEnd));
    parts.push(durationElem);

    let totalLen = 0;
    for (const p of parts) totalLen += p.length;
    const patched = new Uint8Array(totalLen);
    let writeAt = 0;
    for (const p of parts) {
      patched.set(p, writeAt);
      writeAt += p.length;
    }
    return { patched, consumed: infoDataEnd, changed: true };
  }

  async function fixWebmDuration(blob, durationMs) {
    if (!blob || typeof blob.slice !== 'function') return blob;
    const type = (blob.type || '').toLowerCase();
    if (type && !type.includes('webm')) return blob;
    if (!Number.isFinite(durationMs) || durationMs <= 0) return blob;
    try {
      const scanLen = Math.min(blob.size, HEADER_SCAN_LIMIT);
      if (scanLen < 24) return blob;
      const slice = blob.slice(0, scanLen);
      const buf = typeof slice.arrayBuffer === 'function' ? await slice.arrayBuffer() : null;
      if (!buf) return blob;
      const bytes = new Uint8Array(buf);
      const { patched, consumed, changed } = patchWebmHeaderBytes(bytes, durationMs);
      if (!changed) return blob;
      return new Blob([patched, blob.slice(consumed)], { type: blob.type || 'video/webm' });
    } catch (_) {
      return blob;
    }
  }

  const exported = { patchWebmHeaderBytes, fixWebmDuration };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (root) {
    root.LocalRecorderWebmFix = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);

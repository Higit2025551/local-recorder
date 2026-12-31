'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const extDir = path.join(__dirname, '..', 'extension');
const i18nMod = require(path.join(extDir, 'i18n.js'));

function makeEl(id, extra = {}) {
  const classes = new Set();
  const attrs = {};
  return {
    id,
    hidden: ['download', 'preview', 'audioPreview', 'resultArea', 'recoverBanner', 'sizeBadge', 'courseArea'].includes(id),
    disabled: ['stop', 'pause', 'snapLive'].includes(id),
    checked: id === 'sourceAudio',
    textContent: '',
    style: {},
    handlers: {},
    clicks: 0,
    pause() {},
    play() { return Promise.resolve(); },
    getAttribute(k) { return attrs[k]; },
    setAttribute(k, v) { attrs[k] = String(v); },
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c); else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains(c) { return classes.has(c); },
    },
    addEventListener(type, fn) { this.handlers[type] = fn; },
    click() { this.clicks += 1; },
    ...extra,
  };
}

function setup({ extension = false, recoverable = null, supportedMimes = null } = {}) {
  const elements = {};
  for (const id of [
    'start', 'startLabel', 'pause', 'stop', 'snapLive', 'microphone', 'sourceAudio',
    'audioDot', 'audioMeterFill', 'stateDot', 'timer', 'sizeBadge', 'status',
    'courseArea', 'courseStart', 'binding', 'resultArea', 'dragCard', 'formatTag',
    'fileNameLabel', 'fileMetaLabel', 'download', 'snapFrame', 'clearResult',
    'preview', 'audioPreview', 'liveProbe', 'recoverBanner', 'recoverText',
    'recoverBtn', 'discardBtn', 'langToggle',
  ]) {
    elements[id] = makeEl(id);
  }
  const presetBtns = ['lite', 'standard', 'smooth', 'audio'].map(p => {
    const b = makeEl(`preset-${p}`);
    b.setAttribute('data-preset', p);
    return b;
  });

  let nowMs = 1000;
  let nextBlobId = 0;
  let runtimeListener = null;
  const revoked = [];
  const timeouts = [];
  const recorders = [];
  const connections = [];
  const badges = [];
  const createdDownloads = [];

  class Track {
    constructor(kind) { this.kind = kind; this.readyState = 'live'; this.stopped = 0; this.handlers = {}; this.applied = null; }
    stop() { this.stopped += 1; this.readyState = 'ended'; }
    addEventListener(type, fn) { this.handlers[type] = fn; }
    applyConstraints(c) { this.applied = c; return Promise.resolve(); }
    end() { this.readyState = 'ended'; this.handlers.ended?.(); }
  }

  class Stream {
    constructor(tracks) { this.tracks = tracks; }
    getTracks() { return this.tracks; }
    getVideoTracks() { return this.tracks.filter(t => t.kind === 'video'); }
    getAudioTracks() { return this.tracks.filter(t => t.kind === 'audio'); }
  }

  class Recorder {
    constructor(stream, opts = {}) {
      this.stream = stream;
      this.options = opts;
      this.state = 'inactive';
      this.mimeType = opts.mimeType || 'video/webm';
      this.handlers = {};
      recorders.push(this);
    }
    static isTypeSupported(type) {
      if (supportedMimes) return supportedMimes.includes(type);
      return true;
    }
    addEventListener(t, f) { this.handlers[t] = f; }
    start() { this.state = 'recording'; }
    pause() { this.state = 'paused'; }
    resume() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; this.handlers.stop?.(); }
    data(size, type = this.mimeType) {
      this.handlers.dataavailable?.({ data: { size, type } });
    }
  }

  class FakeBlob {
    constructor(chunks, opts = {}) {
      this.chunks = chunks;
      this.type = opts.type || '';
      this.size = chunks.reduce((acc, c) => acc + (c?.size || c?.length || 0), 0);
    }
  }

  class AudioContext {
    constructor() { this.state = 'running'; this.destination = { speaker: true }; }
    createMediaStreamDestination() { return { stream: new Stream([new Track('audio')]), mixedDest: true }; }
    createDynamicsCompressor() { return { compressor: true, connect(d) { connections.push({ from: 'compressor', dest: d }); } }; }
    createAnalyser() { return { fftSize: 256, frequencyBinCount: 128, analyser: true, getByteTimeDomainData(arr) { arr.fill(160); } }; }
    createMediaStreamSource(stream) {
      return { connect(dest) { connections.push({ track: stream.getTracks()[0], dest }); } };
    }
    close() { this.closed = true; return Promise.resolve(); }
  }

  const device = {
    getDisplayMedia: async () => new Stream([new Track('video'), new Track('audio')]),
    getUserMedia: async () => new Stream([new Track('audio')]),
  };

  const win = { handlers: {}, addEventListener(t, f) { this.handlers[t] = f; } };
  const doc = {
    documentElement: { lang: 'en' },
    querySelector: s => elements[s.slice(1)] || null,
    querySelectorAll: s => (s === '.preset-chip' ? presetBtns : []),
    createElement(tag) {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => ({ drawImage() {} }),
          toDataURL: () => 'data:image/png;base64,AAAA',
        };
      }
      if (tag === 'a') {
        const a = { href: '', download: '', click() { createdDownloads.push({ href: this.href, download: this.download }); } };
        return a;
      }
      return {};
    },
  };

  let opfsCleared = 0;
  const opfsMock = {
    async createSessionWriter() { return null; },
    async checkRecoverable() { return recoverable; },
    async clearVault() { opfsCleared += 1; },
  };

  const webmFixCalls = [];
  const context = {
    document: doc,
    window: win,
    navigator: { mediaDevices: device, language: 'en-US' },
    MediaRecorder: Recorder,
    MediaStream: Stream,
    AudioContext,
    Blob: FakeBlob,
    Uint8Array,
    URL: {
      createObjectURL() { return `blob:${++nextBlobId}`; },
      revokeObjectURL(u) { revoked.push(u); },
    },
    performance: { now: () => nowMs },
    setInterval: () => 1,
    clearInterval() {},
    setTimeout: (f, ms) => (timeouts.push({ f, ms }), timeouts.length),
    clearTimeout() {},
    Date,
    Promise,
    Math,
    console,
    LocalRecorderI18n: i18nMod,
    LocalRecorderOpfs: opfsMock,
    LocalRecorderWebmFix: {
      async fixWebmDuration(blob, ms) {
        webmFixCalls.push({ blob, ms });
        return blob;
      },
    },
  };

  if (extension) {
    context.location = { protocol: 'chrome-extension:' };
    context.crypto = { randomUUID: () => '12345678-1234-1234-1234-123456789abc' };
    context.chrome = {
      runtime: {
        id: 'id',
        onMessage: { addListener(f) { runtimeListener = f; } },
        async sendMessage(m) {
          if (m.type === 'badge-state') { badges.push(m.state); return { ok: true }; }
          if (m.type === 'binding-get') return { sourceTabId: 4, sourceTitle: 'Physics 101 / Lecture: 1', canSmartTab: true };
          if (m.type === 'course-start') return { ok: true, streamId: 'bound-stream', sourceTitle: 'Physics 101 / Lecture: 1' };
          return { ok: true };
        },
      },
    };
  }

  vm.runInNewContext(fs.readFileSync(path.join(extDir, 'recorder.js'), 'utf8'), context);
  const settle = () => new Promise(r => setImmediate(r));
  return {
    elements, presetBtns, device, recorders, Track, Stream, revoked, timeouts,
    win, connections, badges, webmFixCalls, createdDownloads, settle,
    advance(ms) { nowMs += ms; },
    get opfsCleared() { return opfsCleared; },
    event: (m, s = { id: 'id' }) => runtimeListener(m, s),
  };
}

test('codec priority prefers MP4 H.264, falls back to VP9 over VP8, and excludes paused time from duration', async () => {
  const t = setup({
    extension: true,
    supportedMimes: ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus'],
  });
  const e = t.elements;

  // Select Smooth (60fps) preset
  t.presetBtns[2].handlers.click();
  await e.start.handlers.click();
  assert.equal(t.recorders[0].mimeType, 'video/webm;codecs=vp9,opus');
  assert.equal(t.recorders[0].options.videoBitsPerSecond, 8000000);
  assert.deepEqual(t.badges.slice(-1), ['recording']);

  // Record 5s -> Pause 10s -> Resume 3s -> Stop => recorded duration must be 8000ms (not 18000ms!)
  t.advance(5000);
  e.pause.handlers.click();
  assert.equal(t.recorders[0].state, 'paused');
  assert.deepEqual(t.badges.slice(-1), ['paused']);
  t.advance(10000);
  e.pause.handlers.click();
  assert.equal(t.recorders[0].state, 'recording');
  t.advance(3000);
  t.recorders[0].data(4096);
  e.stop.handlers.click();
  await t.settle();

  assert.equal(t.webmFixCalls.length, 1);
  assert.equal(t.webmFixCalls[0].ms, 8000);
  assert.deepEqual(t.badges.slice(-1), ['idle']);
});

test('drag-out file card emits clean Chromium DownloadURL without codec parameters', async () => {
  const t = setup({ supportedMimes: ['video/mp4;codecs=avc1.42E01E,mp4a.40.2'] });
  const e = t.elements;
  await e.start.handlers.click();
  t.recorders[0].data(2048);
  e.stop.handlers.click();
  await t.settle();

  assert.equal(e.resultArea.hidden, false);
  assert.equal(e.formatTag.textContent, 'MP4');

  const transferred = {};
  e.dragCard.handlers.dragstart({
    dataTransfer: {
      effectAllowed: '',
      setData(k, v) { transferred[k] = v; },
    },
  });
  assert.ok(transferred.DownloadURL.startsWith('video/mp4:Screen_Recording_'));
  assert.ok(transferred.DownloadURL.endsWith('.mp4:blob:1'));
  assert.equal(transferred.DownloadURL.includes('codecs='), false);
});

test('audio-only preset with system audio unchecked records mic directly without screen picker', async () => {
  const t = setup({ supportedMimes: ['audio/webm;codecs=opus'] });
  const e = t.elements;
  let displayCalls = 0;
  t.device.getDisplayMedia = async () => { displayCalls += 1; return new t.Stream([]); };

  t.presetBtns[3].handlers.click(); // audio preset
  e.sourceAudio.checked = false;
  await e.start.handlers.click();

  assert.equal(displayCalls, 0);
  assert.equal(t.recorders.length, 1);
  assert.equal(t.recorders[0].stream.getVideoTracks().length, 0);
  assert.equal(t.recorders[0].stream.getAudioTracks().length, 1);
  t.recorders[0].data(1024);
  e.stop.handlers.click();
  await t.settle();
  assert.equal(e.audioPreview.hidden, false);
  assert.equal(e.preview.hidden, true);
});

test('cancel and empty recording preserve previous artifact; mic denial cleans up display track', async () => {
  const t = setup();
  const e = t.elements;
  await e.start.handlers.click();
  t.recorders[0].data(500);
  e.stop.handlers.click();
  await t.settle();
  assert.equal(e.download.href, 'blob:1');

  // Cancelled picker keeps blob:1
  t.device.getDisplayMedia = async () => { throw Object.assign(new Error('cancel'), { name: 'NotAllowedError' }); };
  await e.start.handlers.click();
  assert.equal(e.download.href, 'blob:1');

  // Mic denial stops display track cleanly
  const video = new t.Track('video');
  t.device.getDisplayMedia = async () => new t.Stream([video]);
  e.microphone.checked = true;
  t.device.getUserMedia = async () => { throw Object.assign(new Error('denied'), { name: 'NotAllowedError' }); };
  await e.start.handlers.click();
  assert.equal(video.stopped, 1);
  assert.equal(e.start.disabled, false);
});

test('two audio tracks mix through compressor without speaker echo; course mode monitors source only', async () => {
  const t = setup({ extension: true });
  const e = t.elements;
  e.microphone.checked = true;
  e.sourceAudio.checked = true;

  // Manual mode: NO speaker connection
  await e.start.handlers.click();
  assert.equal(t.connections.filter(c => c.dest.speaker).length, 0);
  assert.equal(t.connections.filter(c => c.dest.compressor).length, 2);
  t.recorders[0].data(100);
  e.stop.handlers.click();
  await t.settle();

  // Course mode: monitors source audio ONLY, never mic; sanitizes filename from tab title
  t.connections.length = 0;
  const video = new t.Track('video');
  const sourceAudio = new t.Track('audio');
  const mic = new t.Track('audio');
  let calls = 0;
  t.device.getUserMedia = async () => {
    calls += 1;
    return calls === 1 ? new t.Stream([video, sourceAudio]) : new t.Stream([mic]);
  };
  await e.courseStart.handlers.click();
  assert.equal(t.connections.filter(c => c.dest.speaker && c.track === sourceAudio).length, 1);
  assert.equal(t.connections.filter(c => c.dest.speaker && c.track === mic).length, 0);

  t.recorders[1].data(512);
  t.event({ type: 'course-event', token: '12345678-1234-1234-1234-123456789abc', kind: 'ended' });
  await t.settle();
  assert.ok(e.download.download.startsWith('Physics_101_Lecture_1_'));
  assert.equal(video.stopped, 1);
  assert.equal(mic.stopped, 1);
});

test('OPFS recovery banner restores interrupted clip and PNG snapshot downloads cleanly', async () => {
  const fakeFile = { size: 2048000, type: 'video/webm' };
  const t = setup({
    recoverable: { file: fakeFile, size: 2048000, mime: 'video/webm', filename: 'recovered.webm', durationMs: 15000 },
  });
  await t.settle();
  const e = t.elements;
  assert.equal(e.recoverBanner.hidden, false);

  await e.recoverBtn.handlers.click();
  assert.equal(e.recoverBanner.hidden, true);
  assert.equal(e.resultArea.hidden, false);
  assert.equal(e.fileNameLabel.textContent, 'recovered.webm');

  // Snap Frame PNG from preview
  e.preview.videoWidth = 1280;
  e.preview.videoHeight = 720;
  e.snapFrame.handlers.click();
  assert.equal(t.createdDownloads.length, 1);
  assert.ok(t.createdDownloads[0].download.endsWith('.png'));

  // Clear revokes URL and clears OPFS
  e.clearResult.handlers.click();
  assert.equal(e.resultArea.hidden, true);
  assert.equal(t.revoked.length, 1);
  assert.equal(t.opfsCleared, 1);
});

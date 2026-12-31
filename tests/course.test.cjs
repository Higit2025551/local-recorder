'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const extDir = path.join(__dirname, '..', 'extension');
const readExt = name => fs.readFileSync(path.join(extDir, name), 'utf8');

function makePlayer(paused = true) {
  const events = {};
  return {
    paused,
    ended: false,
    duration: 120,
    loop: false,
    events,
    addEventListener(t, f) { events[t] = f; },
    removeEventListener(t) { delete events[t]; },
    getBoundingClientRect() { return { width: 640, height: 360 }; },
    emit(t) {
      if (t === 'play') { this.paused = false; this.ended = false; }
      if (t === 'ended') this.ended = true;
      events[t]?.();
    },
  };
}

function mountSource(videos) {
  let listener;
  const sent = [];
  const winEvents = {};
  const chrome = {
    runtime: {
      id: 'id',
      onMessage: {
        addListener(f) { listener = f; },
        removeListener(f) { if (listener === f) listener = null; },
      },
      async sendMessage(m) { sent.push(m); },
    },
  };
  const ctx = {
    chrome,
    document: { querySelectorAll: () => videos },
    window: {
      addEventListener(t, f) { winEvents[t] = f; },
      removeEventListener(t) { delete winEvents[t]; },
    },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
  };
  vm.runInNewContext(readExt('course-source.js'), ctx);
  return {
    sent,
    winEvents,
    ask(m) {
      let result;
      listener(m, { id: 'id' }, r => { result = r; });
      return result;
    },
  };
}

test('bound player reports ended only after playback starts; live/loop/ambiguous players rejected', () => {
  const primary = makePlayer(true);
  const src = mountSource([primary]);
  assert.equal(src.ask({ type: 'course-arm', token: 'tok' }).ok, true);
  primary.emit('ended');
  assert.equal(src.sent.length, 0);
  primary.emit('play');
  primary.emit('ended');
  assert.equal(src.sent[0].kind, 'ended');
  src.ask({ type: 'course-disarm', token: 'tok' });
  assert.equal(primary.events.ended, undefined);

  for (const attr of [{ duration: Infinity }, { loop: true }]) {
    const v = Object.assign(makePlayer(), attr);
    assert.equal(mountSource([v]).ask({ type: 'course-arm', token: 'tok' }).ok, false);
  }
  assert.equal(mountSource([makePlayer(), makePlayer()]).ask({ type: 'course-arm', token: 'tok' }).ok, false);
});

function mountBackground({ firefox = false } = {}) {
  let action;
  let listener;
  let state = {};
  const calls = [];
  const badgeTexts = [];
  const url = `${firefox ? 'moz-extension' : 'chrome-extension'}://id/recorder.html`;

  const chrome = {
    storage: {
      ...(firefox ? {} : { session: { async get() { return { courseBinding: state }; }, async set(v) { state = v.courseBinding; } } }),
      local: { async get() { return { courseBinding: state }; }, async set(v) { state = v.courseBinding; } },
    },
    action: {
      onClicked: { addListener(f) { action = f; } },
      async setBadgeText({ text }) { badgeTexts.push(text); },
      async setBadgeBackgroundColor() {},
      async setBadgeTextColor() {},
    },
    runtime: {
      id: 'id',
      getURL: () => url,
      ...(firefox ? {} : { async getContexts() { return [{ tabId: 9, windowId: 2 }]; } }),
      async sendMessage(m) { calls.push(['message', m]); },
      onMessage: { addListener(f) { listener = f; } },
    },
    tabs: {
      async query() { return [{ id: 9, windowId: 2 }]; },
      async update(id) { calls.push(['focus', id]); },
      async create() { calls.push(['create']); },
      async sendMessage(id, m) { calls.push(['tab', id, m]); return { ok: true }; },
      onRemoved: { addListener() {} },
      onUpdated: { addListener() {} },
    },
    windows: { async update() {} },
    ...(firefox ? {} : {
      scripting: { async executeScript(arg) { calls.push(['inject', arg]); } },
      tabCapture: { async getMediaStreamId(arg) { calls.push(['capture', arg]); return 'stream-id'; } },
    }),
  };

  vm.runInNewContext(readExt('background.js'), { chrome, console, Promise });
  const settle = () => new Promise(r => setImmediate(r));
  const ask = (msg, sender) => new Promise(resolve => {
    if (listener(msg, sender, resolve) !== true) resolve(undefined);
  });
  return { action, ask, settle, calls, badgeTexts, url, get state() { return state; } };
}

test('Chromium background validates sender/token and updates toolbar badge cleanly', async () => {
  const b = mountBackground();
  const recorder = { id: 'id', url: b.url, tab: { id: 9 }, frameId: 0 };
  const token = '0123456789abcdef';

  b.action({ id: 4, url: 'https://course.test', title: 'Lesson 1' });
  await b.settle();
  assert.equal(b.state.sourceTabId, 4);

  // Non-recorder sender rejected
  assert.equal(await b.ask({ type: 'course-start', token }, { id: 'id', url: 'https://evil.test', tab: { id: 4 }, frameId: 0 }), undefined);

  const startRes = await b.ask({ type: 'course-start', token }, recorder);
  assert.equal(startRes.streamId, 'stream-id');

  await b.ask({ type: 'badge-state', state: 'recording' }, recorder);
  await b.ask({ type: 'badge-state', state: 'paused' }, recorder);
  await b.ask({ type: 'course-stop', token }, recorder);
  assert.deepEqual(b.badgeTexts, ['REC', 'II', '']);
});

test('Firefox fallback uses tabs.query and reports canSmartTab=false cleanly', async () => {
  const b = mountBackground({ firefox: true });
  const recorder = { id: 'id', url: b.url, tab: { id: 9 }, frameId: 0 };
  b.action({ id: 4, url: 'https://example.com', title: 'Demo' });
  await b.settle();
  assert.ok(b.calls.some(c => c[0] === 'focus' && c[1] === 9));

  const info = await b.ask({ type: 'binding-get' }, recorder);
  assert.equal(info.canSmartTab, false);
});

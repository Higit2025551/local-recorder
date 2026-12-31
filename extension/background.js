'use strict';

const KEY = 'courseBinding';
const recorderURL = () => chrome.runtime.getURL('recorder.html');

const storageArea = () => chrome.storage?.session || chrome.storage?.local;
const read = async () => {
  const area = storageArea();
  if (!area) return {};
  return (await area.get(KEY))[KEY] || {};
};
const write = async value => {
  const area = storageArea();
  if (!area) return;
  await area.set({ [KEY]: value });
};

const recorderSender = sender =>
  sender.id === chrome.runtime.id &&
  sender.url === recorderURL() &&
  Number.isInteger(sender.tab?.id) &&
  sender.frameId === 0;

let opening = Promise.resolve();
function serial(fn) {
  const work = opening.catch(() => {}).then(fn);
  opening = work.catch(() => {});
  return work;
}

async function setBadge(state) {
  if (!chrome.action?.setBadgeText) return;
  try {
    if (state === 'recording') {
      await chrome.action.setBadgeBackgroundColor?.({ color: '#e53935' });
      await chrome.action.setBadgeTextColor?.({ color: '#ffffff' });
      await chrome.action.setBadgeText({ text: 'REC' });
    } else if (state === 'paused') {
      await chrome.action.setBadgeBackgroundColor?.({ color: '#d97706' });
      await chrome.action.setBadgeTextColor?.({ color: '#ffffff' });
      await chrome.action.setBadgeText({ text: 'II' });
    } else {
      await chrome.action.setBadgeText({ text: '' });
    }
  } catch (_) {}
}

async function findExistingRecorderTab() {
  const url = recorderURL();
  if (typeof chrome.runtime?.getContexts === 'function') {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['TAB'],
      documentUrls: [url],
    });
    const found = contexts.find(c => c.tabId >= 0);
    if (found) return { tabId: found.tabId, windowId: found.windowId };
  }
  if (typeof chrome.tabs?.query === 'function') {
    const tabs = await chrome.tabs.query({ url });
    if (tabs && tabs.length > 0 && Number.isInteger(tabs[0].id)) {
      return { tabId: tabs[0].id, windowId: tabs[0].windowId };
    }
  }
  return null;
}

chrome.action.onClicked.addListener(tab => {
  serial(async () => {
    const current = await read();
    if (!current.runToken && Number.isInteger(tab?.id) && tab.url !== recorderURL()) {
      await write({
        sourceTabId: tab.id,
        sourceTitle: tab.title || 'Selected tab',
      });
    }
    const existing = await findExistingRecorderTab();
    if (existing) {
      await chrome.tabs.update(existing.tabId, { active: true });
      if (Number.isInteger(existing.windowId) && chrome.windows?.update) {
        await chrome.windows.update(existing.windowId, { focused: true });
      }
    } else {
      await chrome.tabs.create({ url: recorderURL() });
    }
    chrome.runtime.sendMessage({ type: 'binding-changed' }).catch(() => {});
  }).catch(error => console.error('Failed to open Local Recorder:', error.message));
});

async function clearRun(token, recorderTabId) {
  const b = await read();
  if (b.runToken !== token || b.recorderTabId !== recorderTabId) return;
  try {
    await chrome.tabs.sendMessage(b.sourceTabId, { type: 'course-disarm', token });
  } catch (_) {}
  const latest = await read();
  if (latest.runToken === token && latest.recorderTabId === recorderTabId) {
    await write({ sourceTabId: b.sourceTabId, sourceTitle: b.sourceTitle });
  }
  await setBadge('idle');
}

async function sourceEvent(tabId, token, kind) {
  const b = await read();
  if (
    !b.runToken ||
    b.runToken !== token ||
    b.sourceTabId !== tabId ||
    !['ended', 'pagehide', 'closed', 'navigation'].includes(kind)
  ) {
    return;
  }
  await chrome.runtime
    .sendMessage({ type: 'course-event', token, recorderTabId: b.recorderTabId, kind })
    .catch(() => {});
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!message || sender.id !== chrome.runtime.id) return;

  if (message.type === 'source-event') {
    if (!Number.isInteger(sender.tab?.id) || sender.frameId !== 0) return;
    serial(() => sourceEvent(sender.tab.id, message.token, message.kind))
      .then(() => respond({ ok: true }))
      .catch(() => respond({ ok: false }));
    return true;
  }

  if (!recorderSender(sender)) return;

  if (message.type === 'badge-state') {
    serial(() => setBadge(message.state))
      .then(() => respond({ ok: true }))
      .catch(() => respond({ ok: false }));
    return true;
  }

  if (message.type === 'binding-get') {
    const canSmartTab =
      typeof chrome.tabCapture?.getMediaStreamId === 'function' &&
      typeof chrome.scripting?.executeScript === 'function';
    serial(read)
      .then(b =>
        respond({
          sourceTabId: b.sourceTabId,
          sourceTitle: b.sourceTitle,
          busy: !!b.runToken,
          canSmartTab,
        })
      )
      .catch(() => respond({ canSmartTab }));
    return true;
  }

  if (message.type === 'course-stop') {
    serial(() => clearRun(message.token, sender.tab.id)).then(() => respond({ ok: true }));
    return true;
  }

  if (message.type !== 'course-start' || typeof message.token !== 'string' || message.token.length < 16) {
    return;
  }

  serial(async () => {
    if (
      typeof chrome.tabCapture?.getMediaStreamId !== 'function' ||
      typeof chrome.scripting?.executeScript !== 'function'
    ) {
      throw new Error('Smart tab auto-stop requires a Chromium browser (Chrome, Edge, Brave, Arc).');
    }
    const b = await read();
    if (!Number.isInteger(b.sourceTabId)) {
      throw new Error('Click the Local Recorder icon on a video tab first to bind it.');
    }
    if (b.runToken) {
      throw new Error('A bound tab recording is already running.');
    }
    const run = { ...b, runToken: message.token, recorderTabId: sender.tab.id };
    await write(run);
    try {
      await chrome.scripting.executeScript({
        target: { tabId: b.sourceTabId, frameIds: [0] },
        files: ['course-source.js'],
      });
      const result = await chrome.tabs.sendMessage(b.sourceTabId, {
        type: 'course-arm',
        token: message.token,
      });
      if (!result?.ok) {
        throw new Error(result?.error || 'Could not detect a single HTML5 video — use manual capture.');
      }
      const streamId = await chrome.tabCapture.getMediaStreamId({
        targetTabId: b.sourceTabId,
        consumerTabId: sender.tab.id,
      });
      return { ok: true, streamId, sourceTitle: b.sourceTitle };
    } catch (error) {
      await clearRun(message.token, sender.tab.id);
      throw error;
    }
  }).then(respond, error =>
    respond({ ok: false, error: error.message || 'Bound tab unavailable — use manual capture.' })
  );
  return true;
});

chrome.tabs.onRemoved.addListener(tabId => {
  serial(async () => {
    const b = await read();
    if (b.sourceTabId === tabId && b.runToken) {
      await sourceEvent(tabId, b.runToken, 'closed');
    } else if (b.recorderTabId === tabId) {
      if (b.runToken) await clearRun(b.runToken, tabId);
      else await setBadge('idle');
    }
  }).catch(() => {});
});

chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === 'loading') {
    serial(async () => {
      const b = await read();
      if (b.sourceTabId === tabId && b.runToken) {
        await sourceEvent(tabId, b.runToken, 'navigation');
      } else if (b.recorderTabId === tabId) {
        if (b.runToken) await clearRun(b.runToken, tabId);
        else await setBadge('idle');
      }
    }).catch(() => {});
  }
});

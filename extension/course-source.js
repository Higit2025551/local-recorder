'use strict';

// Runs in the isolated world of the explicitly bound top-level tab only.
(() => {
  if (globalThis.__localRecorderSource) globalThis.__localRecorderSource.dispose();

  let binding = null;

  function clearBinding() {
    if (!binding) return;
    binding.video.removeEventListener('play', binding.play);
    binding.video.removeEventListener('ended', binding.ended);
    window.removeEventListener('pagehide', binding.pagehide);
    binding = null;
  }

  function dispose() {
    clearBinding();
    chrome.runtime.onMessage.removeListener(listener);
  }

  const api = { dispose };
  globalThis.__localRecorderSource = api;

  function listener(message, sender, respond) {
    if (sender.id !== chrome.runtime.id || globalThis.__localRecorderSource !== api) return;

    if (message?.type === 'course-disarm') {
      if (!binding || binding.token === message.token) dispose();
      respond({ ok: true });
      return;
    }

    if (message?.type !== 'course-arm') return;
    clearBinding();

    const candidates = [...document.querySelectorAll('video')].filter(video => {
      const r = video.getBoundingClientRect();
      const style = getComputedStyle(video);
      return (
        r.width >= 160 &&
        r.height >= 90 &&
        style.visibility !== 'hidden' &&
        style.display !== 'none'
      );
    });

    const playing = candidates.filter(video => !video.paused && !video.ended);
    const video = playing.length === 1 ? playing[0] : candidates.length === 1 ? candidates[0] : null;

    if (!video) {
      respond({
        ok: false,
        error: 'No single visible HTML5 video found (cross-origin iframe or multiple players) — use manual capture.',
      });
      return;
    }

    if (video.duration === Infinity || video.loop) {
      respond({
        ok: false,
        error: 'Live or looping video has no clear end point — use manual capture.',
      });
      return;
    }

    const b = {
      video,
      token: message.token,
      played: !video.paused && !video.ended,
    };
    const send = kind =>
      chrome.runtime.sendMessage({ type: 'source-event', token: b.token, kind }).catch(() => {});

    b.play = () => { b.played = true; };
    b.ended = () => { if (b.played && video.ended) send('ended'); };
    b.pagehide = () => send('pagehide');

    video.addEventListener('play', b.play);
    video.addEventListener('ended', b.ended);
    window.addEventListener('pagehide', b.pagehide);

    binding = b;
    respond({ ok: true });
  }

  chrome.runtime.onMessage.addListener(listener);
})();

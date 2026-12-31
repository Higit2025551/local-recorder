'use strict';

(() => {
  const $ = id => document.querySelector(`#${id}`);
  const startButton = $('start');
  const startLabel = $('startLabel');
  const pauseButton = $('pause');
  const stopButton = $('stop');
  const snapLiveButton = $('snapLive');
  const micBox = $('microphone');
  const audioBox = $('sourceAudio');
  const audioDot = $('audioDot');
  const audioMeterFill = $('audioMeterFill');
  const stateDot = $('stateDot');
  const timerText = $('timer');
  const sizeBadge = $('sizeBadge');
  const statusText = $('status');
  const courseArea = $('courseArea');
  const courseButton = $('courseStart');
  const bindingText = $('binding');
  const resultArea = $('resultArea');
  const dragCard = $('dragCard');
  const formatTag = $('formatTag');
  const fileNameLabel = $('fileNameLabel');
  const fileMetaLabel = $('fileMetaLabel');
  const download = $('download');
  const snapFrameButton = $('snapFrame');
  const clearResultButton = $('clearResult');
  const preview = $('preview');
  const audioPreview = $('audioPreview');
  const liveProbe = $('liveProbe');
  const recoverBanner = $('recoverBanner');
  const recoverText = $('recoverText');
  const recoverBtn = $('recoverBtn');
  const discardBtn = $('discardBtn');
  const langToggle = $('langToggle');
  const presetButtons = [...(document.querySelectorAll?.('.preset-chip') || [])];

  const webmFix = globalThis.LocalRecorderWebmFix || { fixWebmDuration: async blob => blob };
  const opfs = globalThis.LocalRecorderOpfs || {
    createSessionWriter: async () => null,
    checkRecoverable: async () => null,
    clearVault: async () => {},
  };
  const i18nMod = globalThis.LocalRecorderI18n;
  const i18n = i18nMod
    ? i18nMod.createTranslator(i18nMod.detectLang())
    : { lang: 'en', setLang() {}, t: k => k };

  const PRESETS = {
    lite: { width: 1920, height: 1080, fps: 15, vbps: 1500000, abps: 96000, audioOnly: false },
    standard: { width: 1920, height: 1080, fps: 30, vbps: 3500000, abps: 128000, audioOnly: false },
    smooth: { width: 1920, height: 1080, fps: 60, vbps: 8000000, abps: 160000, audioOnly: false },
    audio: { width: 0, height: 0, fps: 0, vbps: 0, abps: 128000, audioOnly: true },
  };

  const MAX_BYTES = 1536 * 1024 * 1024; // 1.5 GiB safety guard
  const MAX_TIME = 120 * 60 * 1000; // 2 hours safety guard

  const extensionMode =
    typeof chrome !== 'undefined' &&
    !!chrome.runtime?.id &&
    (location.protocol === 'chrome-extension:' || location.protocol === 'moz-extension:');

  let currentPreset = 'standard';
  let boundTitle = '';
  let session = null;
  let objectURL = null;
  let currentArtifact = null; // { url, filename, mime, size, durationMs, audioOnly }
  let pendingRecovery = null;

  function formatDuration(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function formatBytes(bytes) {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function sanitizeBaseName(raw, fallback) {
    const cleaned = String(raw || '')
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
      .replace(/\s+/g, '_')
      .replace(/^[._]+|[._]+$/g, '')
      .slice(0, 48);
    return cleaned || fallback;
  }

  function pickMimeType(audioOnly) {
    const candidates = audioOnly
      ? [
          'audio/mp4;codecs=mp4a.40.2',
          'audio/mp4',
          'audio/webm;codecs=opus',
          'audio/webm',
        ]
      : [
          'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
          'video/mp4;codecs=avc1,mp4a',
          'video/mp4',
          'video/webm;codecs=vp9,opus',
          'video/webm;codecs=vp8,opus',
          'video/webm',
        ];
    if (typeof MediaRecorder?.isTypeSupported !== 'function') return '';
    return candidates.find(type => MediaRecorder.isTypeSupported(type)) || '';
  }

  function extensionForMime(mime, audioOnly) {
    const lower = (mime || '').toLowerCase();
    if (lower.includes('mp4')) return audioOnly ? '.m4a' : '.mp4';
    return '.webm';
  }

  function cleanMimeForDrag(mime, audioOnly) {
    const base = (mime || '').split(';')[0].trim().toLowerCase();
    if (base) return base;
    return audioOnly ? 'audio/webm' : 'video/webm';
  }

  function applyTranslations() {
    if (document.documentElement) {
      document.documentElement.lang = i18n.lang === 'zh' ? 'zh-CN' : 'en';
    }
    if (document.querySelectorAll) {
      for (const el of document.querySelectorAll('[data-i18n]')) {
        const key = el.getAttribute('data-i18n');
        if (key) el.textContent = i18n.t(key);
      }
    }
    if (langToggle) {
      langToggle.textContent = i18n.lang === 'zh' ? 'EN' : '中文';
    }
    updateStartLabel();
    if (pauseButton && session) {
      pauseButton.textContent = session.paused ? i18n.t('btnResume') : i18n.t('btnPause');
    }
    if (pendingRecovery && recoverText) {
      recoverText.textContent = i18n.t('recoverTitle', { size: formatBytes(pendingRecovery.size) });
    }
    refreshBinding();
  }

  function updateStartLabel() {
    if (!startLabel) return;
    startLabel.textContent =
      currentPreset === 'audio' ? i18n.t('btnStartAudio') : i18n.t('btnStart');
  }

  function say(message, error = false) {
    if (!statusText) return;
    statusText.textContent = message;
    statusText.classList?.toggle('error', error);
  }

  function setToolbarBadge(state) {
    if (stateDot) {
      stateDot.classList?.toggle('recording', state === 'recording');
      stateDot.classList?.toggle('paused', state === 'paused');
    }
    if (extensionMode && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'badge-state', state }).catch(() => {});
    }
  }

  function setBusy(busy) {
    if (startButton) startButton.disabled = busy;
    if (courseButton) courseButton.disabled = busy;
    if (micBox) micBox.disabled = busy;
    if (audioBox) audioBox.disabled = busy;
    for (const btn of presetButtons) btn.disabled = busy;
  }

  function selectPreset(name) {
    if (!PRESETS[name] || session) return;
    currentPreset = name;
    for (const btn of presetButtons) {
      const active = btn.getAttribute?.('data-preset') === name;
      btn.classList?.toggle('active', active);
      btn.setAttribute?.('aria-pressed', active ? 'true' : 'false');
    }
    updateStartLabel();
  }

  function elapsedMs(s) {
    if (!s || s.startedAt === undefined) return 0;
    if (s.paused) return s.accumulatedMs;
    return s.accumulatedMs + Math.max(0, performance.now() - s.resumedAt);
  }

  function tick(s) {
    const ms = elapsedMs(s);
    if (timerText) timerText.textContent = formatDuration(ms);
    if (sizeBadge) {
      sizeBadge.textContent = formatBytes(s.bytes);
      sizeBadge.hidden = s.bytes <= 0;
    }
  }

  function resetAudioMeter() {
    if (audioMeterFill) audioMeterFill.style.width = '0%';
    if (audioDot) audioDot.classList?.remove('live');
  }

  function startAudioMeter(s) {
    if (!s.analyser || !audioMeterFill) return;
    const data = new Uint8Array(s.analyser.frequencyBinCount);
    s.meterTimer = setInterval(() => {
      if (!s.analyser || s.paused) {
        audioMeterFill.style.width = '0%';
        audioDot?.classList?.remove('live');
        return;
      }
      s.analyser.getByteTimeDomainData(data);
      let peak = 0;
      for (let i = 0; i < data.length; i += 1) {
        const amp = Math.abs(data[i] - 128) / 128;
        if (amp > peak) peak = amp;
      }
      const pct = Math.min(100, Math.round(Math.pow(peak, 0.65) * 140));
      audioMeterFill.style.width = `${pct}%`;
      audioDot?.classList?.toggle('live', pct >= 6);
    }, 100);
  }

  function release(s) {
    clearInterval(s.clock);
    clearInterval(s.meterTimer);
    clearTimeout(s.deadline);
    resetAudioMeter();
    setToolbarBadge('idle');
    if (liveProbe) {
      try { liveProbe.srcObject = null; } catch (_) {}
    }
    if (s.token && extensionMode) {
      chrome.runtime.sendMessage({ type: 'course-stop', token: s.token }).then(refreshBinding).catch(() => {});
    }
    for (const stream of [s.display, s.mic, s.mixed]) {
      stream?.getTracks().forEach(track => track.stop());
    }
    if (s.context) {
      try { Promise.resolve(s.context.close()).catch(() => {}); } catch (_) {}
    }
  }

  function showArtifact(blob, filename, mime, durationMs, audioOnly, autoDownload, statusMessage) {
    const newURL = URL.createObjectURL(blob);
    const oldURL = objectURL;
    objectURL = newURL;
    currentArtifact = {
      url: newURL,
      filename,
      mime: cleanMimeForDrag(mime, audioOnly),
      size: blob.size,
      durationMs,
      audioOnly,
    };

    if (download) {
      download.href = newURL;
      download.download = filename;
      download.hidden = false;
    }
    if (formatTag) {
      formatTag.textContent = extensionForMime(mime, audioOnly).slice(1).toUpperCase();
    }
    if (fileNameLabel) fileNameLabel.textContent = filename;
    if (fileMetaLabel) {
      fileMetaLabel.textContent = `${formatBytes(blob.size)} · ${formatDuration(durationMs)}`;
    }
    if (resultArea) resultArea.hidden = false;

    if (audioOnly) {
      if (preview) { preview.pause?.(); preview.hidden = true; preview.src = ''; }
      if (audioPreview) { audioPreview.src = newURL; audioPreview.hidden = false; }
      if (snapFrameButton) snapFrameButton.hidden = true;
    } else {
      if (audioPreview) { audioPreview.pause?.(); audioPreview.hidden = true; audioPreview.src = ''; }
      if (preview) { preview.src = newURL; preview.hidden = false; }
      if (snapFrameButton) snapFrameButton.hidden = false;
    }

    if (oldURL) URL.revokeObjectURL(oldURL);
    say(statusMessage);
    if (autoDownload && download) download.click();
  }

  function clearArtifact() {
    if (objectURL) {
      URL.revokeObjectURL(objectURL);
      objectURL = null;
    }
    currentArtifact = null;
    if (preview) { preview.pause?.(); preview.src = ''; preview.hidden = true; }
    if (audioPreview) { audioPreview.pause?.(); audioPreview.src = ''; audioPreview.hidden = true; }
    if (resultArea) resultArea.hidden = true;
    if (sizeBadge) sizeBadge.hidden = true;
    if (timerText && !session) timerText.textContent = '00:00';
    opfs.clearVault().catch(() => {});
    say(i18n.t('statusReady'));
  }

  async function finish(s) {
    if (session !== s || s.done) return;
    s.done = true;
    const totalMs = elapsedMs(s);
    release(s);
    session = null;
    setBusy(false);
    if (stopButton) stopButton.disabled = true;
    if (pauseButton) {
      pauseButton.disabled = true;
      pauseButton.textContent = i18n.t('btnPause');
    }
    if (snapLiveButton) snapLiveButton.disabled = true;

    if (!s.bytes) {
      await s.writer?.abort();
      say(i18n.t('statusEmpty'), true);
      return;
    }

    const mime =
      s.recorder?.mimeType ||
      s.chunks[0]?.type ||
      (s.audioOnly ? 'audio/webm' : 'video/webm');

    let rawBlob = null;
    if (s.writer && !s.writer.hasFailed) {
      rawBlob = await s.writer.finalize(totalMs, mime);
    } else if (s.writer) {
      await s.writer.abort();
    }
    if (!rawBlob && s.chunks.length > 0) {
      rawBlob = new Blob(s.chunks, { type: mime });
    }
    s.chunks = [];

    if (!rawBlob || rawBlob.size === 0) {
      say(i18n.t('statusEmpty'), true);
      return;
    }

    // Patch WebM Duration header in <5ms so timeline scrubbing works everywhere
    const finalBlob = await webmFix.fixWebmDuration(rawBlob, totalMs);
    const stamp = new Date().toLocaleString('sv-SE').replaceAll(':', '-').replace(' ', '_');
    const base = sanitizeBaseName(s.titleHint, s.audioOnly ? 'Audio_Recording' : 'Screen_Recording');
    const filename = `${base}_${stamp}${extensionForMime(mime, s.audioOnly)}`;
    const prefix = s.note ? `${s.note} ` : '';
    showArtifact(finalBlob, filename, mime, totalMs, s.audioOnly, true, `${prefix}${i18n.t('statusSaved')}`);
  }

  function stop(s, reason = '') {
    if (session !== s || s.stopping || !s.recorder) return;
    s.stopping = true;
    s.note = reason;
    if (s.startedAt !== undefined && !s.paused) {
      s.accumulatedMs += Math.max(0, performance.now() - s.resumedAt);
      s.paused = true;
    }
    tick(s);
    if (stopButton) stopButton.disabled = true;
    if (pauseButton) pauseButton.disabled = true;
    if (snapLiveButton) snapLiveButton.disabled = true;
    say(i18n.t('statusFinalizing'));
    if (s.recorder.state !== 'inactive') {
      try {
        s.recorder.stop();
      } catch (_) {
        finish(s);
      }
    } else {
      finish(s);
    }
  }

  function togglePause() {
    if (!session || !session.recorder || session.stopping) return;
    if (typeof session.recorder.pause !== 'function' || typeof session.recorder.resume !== 'function') {
      return;
    }
    if (!session.paused && session.recorder.state === 'recording') {
      session.accumulatedMs += Math.max(0, performance.now() - session.resumedAt);
      session.paused = true;
      session.recorder.pause();
      if (pauseButton) pauseButton.textContent = i18n.t('btnResume');
      setToolbarBadge('paused');
      say(i18n.t('statusPaused'));
    } else if (session.paused && session.recorder.state === 'paused') {
      session.paused = false;
      session.resumedAt = performance.now();
      session.recorder.resume();
      if (pauseButton) pauseButton.textContent = i18n.t('btnPause');
      setToolbarBadge('recording');
      say(session.course ? i18n.t('statusRecordingTab') : i18n.t('statusRecording'));
    }
  }

  function snapVideoElement(videoEl) {
    if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight || typeof document.createElement !== 'function') {
      say(i18n.t('statusSnapUnavailable'), true);
      return false;
    }
    const canvas = document.createElement('canvas');
    canvas.width = videoEl.videoWidth;
    canvas.height = videoEl.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    const stamp = new Date().toLocaleString('sv-SE').replaceAll(':', '-').replace(' ', '_');
    const base = sanitizeBaseName(session?.titleHint || boundTitle, 'Snapshot');
    a.href = dataUrl;
    a.download = `${base}_${stamp}.png`;
    a.click();
    say(i18n.t('statusSnapOk'));
    return true;
  }

  async function startRecording(course) {
    if (session) return;
    const preset = PRESETS[currentPreset] || PRESETS.standard;
    const audioOnly = !course && preset.audioOnly;

    const s = {
      course,
      audioOnly,
      titleHint: course ? boundTitle : '',
      display: null,
      mic: null,
      mixed: null,
      context: null,
      analyser: null,
      recorder: null,
      writer: null,
      chunks: [],
      bytes: 0,
      accumulatedMs: 0,
      resumedAt: 0,
      paused: false,
      stopping: false,
      done: false,
      ended: false,
    };

    session = s;
    setBusy(true);
    if (recoverBanner) recoverBanner.hidden = true;
    say(course ? i18n.t('statusConnecting') : i18n.t('statusChoosing'));

    try {
      if (!navigator.mediaDevices || typeof MediaRecorder === 'undefined') {
        throw new Error(i18n.t('statusUnsupported'));
      }

      if (course) {
        s.token = crypto.randomUUID();
        if (audioBox) audioBox.checked = true;
        const result = await chrome.runtime.sendMessage({ type: 'course-start', token: s.token });
        if (!result?.ok) throw new Error(result?.error || 'Bound tab unavailable.');
        if (s.ended) throw new Error(s.endReason || i18n.t('reasonCourseClosed'));
        s.titleHint = result.sourceTitle || boundTitle;
        const mandatory = { chromeMediaSource: 'tab', chromeMediaSourceId: result.streamId };
        s.display = await navigator.mediaDevices.getUserMedia({
          audio: { mandatory },
          video: { mandatory },
        });
      } else if (audioOnly && !audioBox?.checked) {
        // Pure microphone recording without forcing screen picker!
        if (micBox) micBox.checked = true;
        s.mic = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
          video: false,
        });
      } else {
        if (!navigator.mediaDevices.getDisplayMedia) {
          throw new Error(i18n.t('statusUnsupported'));
        }
        const videoConstraints = audioOnly
          ? { frameRate: { ideal: 5, max: 10 } }
          : { frameRate: { ideal: preset.fps, max: preset.fps } };
        s.display = await navigator.mediaDevices.getDisplayMedia({
          video: videoConstraints,
          audio: !!audioBox?.checked,
          selfBrowserSurface: 'exclude',
          surfaceSwitching: 'include',
        });
      }

      const video = s.display?.getVideoTracks()[0] || null;
      if (!audioOnly && !video) throw new Error(i18n.t('reasonEndedEarly'));

      if (video) {
        video.addEventListener(
          'ended',
          () => {
            s.ended = true;
            if (s.recorder) stop(s, i18n.t('reasonSharedEnded'));
          },
          { once: true }
        );
        if (video.readyState === 'ended') s.ended = true;
        if (s.ended) throw new Error(i18n.t('reasonEndedEarly'));

        if (!audioOnly) {
          await video
            .applyConstraints?.({
              width: { max: preset.width },
              height: { max: preset.height },
              frameRate: { max: preset.fps },
            })
            .catch(() => {});
        }
      }

      if (micBox?.checked && !s.mic) {
        s.mic = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
          video: false,
        });
      }

      if (s.ended || video?.readyState === 'ended') {
        throw new Error(i18n.t('reasonEndedEarly'));
      }

      const displayAudio = s.display ? s.display.getAudioTracks() : [];
      const micAudio = s.mic ? s.mic.getAudioTracks() : [];
      const audioTracks = [...displayAudio, ...micAudio];

      if (audioOnly && audioTracks.length === 0) {
        throw new Error(i18n.t('statusRecordingNoAudio'));
      }

      let outputAudio = audioTracks;
      if (audioTracks.length > 0 && typeof AudioContext !== 'undefined') {
        s.context = new AudioContext();
        const needsMix = audioTracks.length > 1;
        const destination = needsMix ? s.context.createMediaStreamDestination() : null;
        const compressor =
          needsMix && typeof s.context.createDynamicsCompressor === 'function'
            ? s.context.createDynamicsCompressor()
            : null;
        if (compressor && destination) compressor.connect(destination);

        if (typeof s.context.createAnalyser === 'function') {
          s.analyser = s.context.createAnalyser();
          s.analyser.fftSize = 256;
        }

        for (const track of audioTracks) {
          const source = s.context.createMediaStreamSource(new MediaStream([track]));
          if (s.analyser) source.connect(s.analyser);
          if (destination) {
            source.connect(compressor || destination);
          }
          // Only route tab source audio back to speakers in bound-tab capture mode (never mic!)
          if (course && displayAudio.includes(track)) {
            source.connect(s.context.destination);
          }
        }
        if (destination) {
          s.mixed = destination.stream;
          outputAudio = s.mixed.getAudioTracks();
        }
        if (s.context.state === 'suspended') await s.context.resume();
      }

      if (s.ended || video?.readyState === 'ended') {
        throw new Error(i18n.t('reasonEndedEarly'));
      }

      // For Audio Only mode with system share, stop the unneeded video track?
      // Note: stopping the display video track in Chrome ends the display audio track too,
      // so we simply exclude the video track from MediaRecorder's output stream instead!
      const recordTracks = audioOnly ? [...outputAudio] : [video, ...outputAudio];
      const stream = new MediaStream(recordTracks);
      const mime = pickMimeType(audioOnly);
      const options = {
        ...(mime ? { mimeType: mime } : {}),
        audioBitsPerSecond: preset.abps,
        ...(!audioOnly && preset.vbps ? { videoBitsPerSecond: preset.vbps } : {}),
      };

      s.recorder = new MediaRecorder(stream, options);
      s.writer = await opfs.createSessionWriter({
        mime: s.recorder.mimeType || mime || (audioOnly ? 'audio/webm' : 'video/webm'),
        filename: `${sanitizeBaseName(s.titleHint, audioOnly ? 'Audio_Recording' : 'Screen_Recording')}${extensionForMime(mime, audioOnly)}`,
        audioOnly,
      });

      s.recorder.addEventListener('dataavailable', event => {
        if (event.data?.size) {
          s.bytes += event.data.size;
          if (s.writer && !s.writer.hasFailed) {
            s.writer.append(event.data, elapsedMs(s), s.recorder.mimeType || event.data.type);
          } else {
            s.chunks.push(event.data);
          }
          if (s.bytes >= MAX_BYTES) stop(s, i18n.t('reasonMaxBytes'));
        }
      });

      s.recorder.addEventListener('stop', () => { finish(s); }, { once: true });
      s.recorder.addEventListener('error', () => {
        s.note = i18n.t('reasonError');
        if (s.recorder.state !== 'inactive') stop(s, s.note);
      });

      if (s.ended || video?.readyState === 'ended') {
        throw new Error(i18n.t('reasonEndedEarly'));
      }

      if (!audioOnly && liveProbe && s.display) {
        try {
          liveProbe.srcObject = new MediaStream([video]);
          liveProbe.play?.().catch?.(() => {});
        } catch (_) {}
      }

      preview?.pause?.();
      audioPreview?.pause?.();

      s.recorder.start(1000);
      s.startedAt = performance.now();
      s.resumedAt = s.startedAt;
      tick(s);
      startAudioMeter(s);
      setToolbarBadge('recording');

      s.clock = setInterval(() => tick(s), 500);
      s.deadline = setTimeout(() => stop(s, i18n.t('reasonMaxTime')), MAX_TIME);

      if (stopButton) stopButton.disabled = false;
      if (pauseButton) pauseButton.disabled = typeof s.recorder.pause !== 'function';
      if (snapLiveButton) snapLiveButton.disabled = audioOnly;

      const noSource = !audioOnly && audioBox?.checked && displayAudio.length === 0;
      say(
        course
          ? i18n.t('statusRecordingTab')
          : noSource
          ? i18n.t('statusRecordingNoAudio')
          : i18n.t('statusRecording')
      );
    } catch (error) {
      if (session === s) {
        s.done = true;
        await s.writer?.abort();
        release(s);
        session = null;
        setBusy(false);
        if (stopButton) stopButton.disabled = true;
        if (pauseButton) pauseButton.disabled = true;
        if (snapLiveButton) snapLiveButton.disabled = true;
        say(
          error.name === 'NotAllowedError'
            ? i18n.t('statusCancelled')
            : error.message || i18n.t('statusUnsupported'),
          true
        );
      }
    }
  }

  async function refreshBinding() {
    if (!extensionMode || !courseArea) return;
    try {
      const b = await chrome.runtime.sendMessage({ type: 'binding-get' });
      if (b?.canSmartTab === false) {
        courseArea.hidden = true;
        return;
      }
      courseArea.hidden = false;
      boundTitle = b?.sourceTitle || '';
      if (bindingText) {
        if (b?.sourceTabId != null) {
          bindingText.textContent = i18n.t(
            b.busy ? 'smartTabRecording' : 'smartTabBound',
            { title: boundTitle || 'Tab' }
          );
        } else {
          bindingText.textContent = i18n.t('smartTabBindEmpty');
        }
      }
    } catch (_) {
      courseArea.hidden = true;
    }
  }

  async function initRecoveryCheck() {
    const rec = await opfs.checkRecoverable();
    if (!rec || !recoverBanner) return;
    pendingRecovery = rec;
    if (recoverText) {
      recoverText.textContent = i18n.t('recoverTitle', { size: formatBytes(rec.size) });
    }
    recoverBanner.hidden = false;
  }

  // Wire up events
  for (const btn of presetButtons) {
    btn.addEventListener('click', () => selectPreset(btn.getAttribute('data-preset')));
  }
  startButton?.addEventListener('click', () => startRecording(false));
  if (courseButton && extensionMode) {
    courseButton.addEventListener('click', () => startRecording(true));
  }
  pauseButton?.addEventListener('click', togglePause);
  stopButton?.addEventListener('click', () => { if (session) stop(session); });
  snapLiveButton?.addEventListener('click', () => snapVideoElement(liveProbe));
  snapFrameButton?.addEventListener('click', () => snapVideoElement(preview));
  clearResultButton?.addEventListener('click', clearArtifact);
  langToggle?.addEventListener('click', () => {
    i18n.setLang(i18n.lang === 'zh' ? 'en' : 'zh');
    applyTranslations();
  });

  // Native Chromium DownloadURL drag-and-drop right off the page!
  dragCard?.addEventListener('dragstart', event => {
    if (!currentArtifact || !event.dataTransfer) return;
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData(
      'DownloadURL',
      `${currentArtifact.mime}:${currentArtifact.filename}:${currentArtifact.url}`
    );
  });

  recoverBtn?.addEventListener('click', async () => {
    if (!pendingRecovery) return;
    const rec = pendingRecovery;
    pendingRecovery = null;
    if (recoverBanner) recoverBanner.hidden = true;
    const fixed = await webmFix.fixWebmDuration(rec.file, rec.durationMs);
    const audioOnly = (rec.mime || '').startsWith('audio/');
    showArtifact(fixed, rec.filename, rec.mime, rec.durationMs, audioOnly, false, i18n.t('statusRecovered'));
  });

  discardBtn?.addEventListener('click', async () => {
    pendingRecovery = null;
    if (recoverBanner) recoverBanner.hidden = true;
    await opfs.clearVault();
  });

  window.addEventListener('keydown', event => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const tag = (event.target?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    const key = (event.key || '').toLowerCase();
    if (key === 'p' && session) {
      event.preventDefault();
      togglePause();
    } else if (key === 's') {
      if (session && !session.audioOnly) {
        event.preventDefault();
        snapVideoElement(liveProbe);
      } else if (!session && currentArtifact && !currentArtifact.audioOnly) {
        event.preventDefault();
        snapVideoElement(preview);
      }
    }
  });

  window.addEventListener('beforeunload', event => {
    if (session) {
      event.preventDefault();
      event.returnValue = '';
    }
  });

  if (extensionMode) {
    chrome.runtime.onMessage.addListener((message, sender) => {
      if (sender.id !== chrome.runtime.id || sender.tab) return;
      if (message?.type === 'binding-changed') { refreshBinding(); return; }
      if (message?.type !== 'course-event' || !session || session.token !== message.token) return;
      session.ended = true;
      const reason =
        message.kind === 'ended' ? i18n.t('reasonCourseEnded') : i18n.t('reasonCourseClosed');
      session.endReason = reason;
      if (session.recorder) stop(session, reason);
    });
  }

  applyTranslations();
  initRecoveryCheck();

  if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === 'undefined') {
    if (startButton) startButton.disabled = true;
    say(i18n.t('statusUnsupported'), true);
  }
})();

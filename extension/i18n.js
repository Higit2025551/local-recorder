'use strict';

/**
 * Lightweight EN / 简体中文 i18n dictionary for Local Recorder.
 */
(function initI18n(root) {
  const STRINGS = {
    en: {
      eyebrow: 'LOCAL RECORDER · 100% OFFLINE',
      title: 'Record. Drop. Done.',
      subtitle: 'Capture any tab, window, screen, or audio locally — zero accounts, zero uploads, drag straight out when finished.',
      presetLite: 'Lite (15fps)',
      presetStandard: 'Standard (30fps)',
      presetSmooth: 'Smooth (60fps)',
      presetAudio: 'Audio Only',
      optSystemAudio: 'System / tab audio',
      optMic: 'Microphone',
      audioMeterLabel: 'Audio level',
      audioSilentHint: 'Waiting for audio…',
      btnStart: 'Record Screen / Window',
      btnStartAudio: 'Record Audio Only',
      btnPause: 'Pause',
      btnResume: 'Resume',
      btnStop: 'Stop & Save',
      btnSnap: 'Snap PNG',
      smartTabTitle: 'Smart Tab Auto-Stop',
      smartTabDesc: 'Auto-stops when the bound HTML5 video finishes playing (sound stays audible).',
      smartTabBindEmpty: 'Click the toolbar icon while on a video tab to bind it.',
      smartTabBound: 'Bound tab: {title}',
      smartTabRecording: 'Bound tab: {title} (recording)',
      btnCourseStart: 'Record Bound Tab (Auto-Stop)',
      dragTitle: 'Drag this file straight to Desktop, Finder/Explorer, or any app',
      dragBadge: 'DRAG OUT',
      btnDownload: 'Save Copy',
      btnSnapFrame: 'Snap Frame PNG',
      btnClear: 'Clear',
      recoverTitle: 'An interrupted recording was found on local disk ({size}).',
      btnRecover: 'Recover & Preview',
      btnDiscard: 'Discard',
      statusReady: 'Ready — one click to start.',
      statusChoosing: 'Pick a tab, window, or screen in the browser prompt…',
      statusConnecting: 'Connecting to bound tab…',
      statusRecording: 'Recording… press P to pause, S to snap PNG, or Stop when done.',
      statusRecordingNoAudio: 'Recording (no source audio selected — check "Share audio" in picker if needed).',
      statusRecordingTab: 'Recording bound tab — will stop automatically when playback ends.',
      statusPaused: 'Paused — click Resume or press P to continue.',
      statusFinalizing: 'Finalizing & making file seekable…',
      statusSaved: 'Saved! Drag the file card below into any folder/app, or click Save Copy.',
      statusRecovered: 'Recovered recording ready — drag it out or click Save Copy.',
      statusSnapOk: 'PNG snapshot saved.',
      statusSnapUnavailable: 'No video frame available to snapshot yet.',
      statusCancelled: 'Recording cancelled. Your previous clip is still available below.',
      statusEmpty: 'No media data received. Previous clip kept.',
      statusUnsupported: 'This browser does not support screen capture. Try Chrome, Edge, Brave, Arc, or Firefox.',
      reasonSharedEnded: 'Screen share ended.',
      reasonMaxBytes: 'Reached segment size limit.',
      reasonMaxTime: 'Reached 2-hour safety limit.',
      reasonCourseEnded: 'Bound video finished playing.',
      reasonCourseClosed: 'Bound tab closed or navigated away.',
      reasonError: 'Recording interrupted — captured content preserved.',
      reasonEndedEarly: 'Share ended before recording started. Please try again.',
      footerPrivacy: 'Local Recorder v2.0 · Strictly offline (CSP connect-src: none) · Zero telemetry. Respects browser DRM; please follow local copyright & recording consent laws.',
      shortcutHint: 'Shortcuts: Alt+Shift+R open/focus · P pause/resume · S snap PNG',
    },
    zh: {
      eyebrow: 'LOCAL RECORDER · 纯本地零联网',
      title: '一键录屏，拖出即用',
      subtitle: '录制任意标签页、窗口、屏幕或纯音频——免登录、绝不上传、停录自动修复进度条，直接把文件拖到桌面或微信就能用。',
      presetLite: '省流网课 15fps',
      presetStandard: '标准 30fps',
      presetSmooth: '丝滑高清 60fps',
      presetAudio: '仅录声音',
      optSystemAudio: '录制页面/系统声音',
      optMic: '同时录麦克风讲解',
      audioMeterLabel: '实时声音电平',
      audioSilentHint: '等待声音输入…',
      btnStart: '一键选择并录屏',
      btnStartAudio: '一键录制纯音频',
      btnPause: '暂停',
      btnResume: '继续',
      btnStop: '停止并保存',
      btnSnap: '截一张 PNG',
      smartTabTitle: '智能标签页（播完自动停止）',
      smartTabDesc: '监测已绑定网页的 HTML5 视频，播完自动停录并保存（录制时仍可正常听声音）。',
      smartTabBindEmpty: '先在视频/课程页面点击右上角扩展图标即可自动绑定。',
      smartTabBound: '已绑定：{title}',
      smartTabRecording: '已绑定：{title}（录制中）',
      btnCourseStart: '录制已绑定页面（播完自动停）',
      dragTitle: '按住这里直接拖到桌面、文件夹、微信或剪辑软件里使用',
      dragBadge: '可直接拖出',
      btnDownload: '另存副本',
      btnSnapFrame: '截取当前帧 PNG',
      btnClear: '清空',
      recoverTitle: '检测到上次意外中断的本地缓存录像（{size}），可一键找回。',
      btnRecover: '找回并预览',
      btnDiscard: '丢弃',
      statusReady: '准备就绪，点一下就能开始。',
      statusChoosing: '请在浏览器弹窗中选择要录制的标签页、窗口或屏幕…',
      statusConnecting: '正在连接已绑定的标签页…',
      statusRecording: '正在录制… 按 P 可暂停/继续，按 S 随时截 PNG。',
      statusRecordingNoAudio: '正在录制（未捕获到源声音——如需声音请在共享弹窗勾选“共享音频”）。',
      statusRecordingTab: '正在录制已绑定页面，视频播完后会自动停止并保存。',
      statusPaused: '已暂停 — 点“继续”或按 P 键接着录。',
      statusFinalizing: '正在整理并写入可拖动进度条…',
      statusSaved: '录像已保存！可直接按住下方文件卡拖到桌面/应用里，或点“另存副本”。',
      statusRecovered: '已找回上次录像，可直接拖出或另存。',
      statusSnapOk: '已保存当前画面 PNG 截图。',
      statusSnapUnavailable: '当前还没有可截取的视频画面。',
      statusCancelled: '已取消本次录制，上一段录像仍保留在下方。',
      statusEmpty: '没有收到音视频数据，已保留上一段录像。',
      statusUnsupported: '当前浏览器不支持录屏，请使用 Chrome、Edge、Brave、Arc 或 Firefox。',
      reasonSharedEnded: '共享已结束。',
      reasonMaxBytes: '已达到单段体积上限。',
      reasonMaxTime: '已录满 2 小时安全上限。',
      reasonCourseEnded: '视频已播完。',
      reasonCourseClosed: '原标签页已关闭或跳转。',
      reasonError: '录制意外中断，已尽可能保留已录内容。',
      reasonEndedEarly: '共享在开始录制前已结束，请重新选择。',
      footerPrivacy: 'Local Recorder v2.0 · 浏览器级硬断网（connect-src: none）· 零追踪零上传。遵循浏览器 DRM 保护；请仅用于个人学习与已授权录制并遵守当地法规。',
      shortcutHint: '快捷键：Alt+Shift+R 唤起 · P 暂停/继续 · S 截 PNG',
    },
  };

  function detectLang() {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('lr_lang') : null;
      if (saved === 'en' || saved === 'zh') return saved;
    } catch (_) {}
    const nav = typeof navigator !== 'undefined' ? (navigator.language || '') : '';
    return nav.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  }

  function createTranslator(lang) {
    let current = lang === 'zh' ? 'zh' : 'en';
    return {
      get lang() { return current; },
      setLang(next) {
        current = next === 'zh' ? 'zh' : 'en';
        try { if (typeof localStorage !== 'undefined') localStorage.setItem('lr_lang', current); } catch (_) {}
      },
      t(key, vars) {
        const dict = STRINGS[current] || STRINGS.en;
        let text = dict[key] ?? STRINGS.en[key] ?? key;
        if (vars) {
          for (const [k, v] of Object.entries(vars)) {
            text = text.replaceAll(`{${k}}`, String(v));
          }
        }
        return text;
      },
    };
  }

  const exported = { STRINGS, detectLang, createTranslator };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (root) {
    root.LocalRecorderI18n = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);

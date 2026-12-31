'use strict';

/**
 * Lightweight OPFS (Origin Private File System) crash-recovery vault.
 * Streams recorded chunks directly to browser-private disk storage so long
 * recordings don't balloon RAM, and recovers interrupted sessions on reopen.
 * Gracefully degrades to a no-op when OPFS is unavailable (e.g. incognito).
 */
(function initOpfsStore(root) {
  const DATA_FILE = 'local-recorder-active.bin';
  const META_FILE = 'local-recorder-meta.json';

  async function getRootDir() {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return null;
    try {
      return await navigator.storage.getDirectory();
    } catch (_) {
      return null;
    }
  }

  async function writeMeta(dir, meta) {
    if (!dir) return;
    try {
      const handle = await dir.getFileHandle(META_FILE, { create: true });
      const writable = await handle.createWritable();
      await writable.write(JSON.stringify(meta));
      await writable.close();
    } catch (_) {}
  }

  async function readMeta(dir) {
    if (!dir) return null;
    try {
      const handle = await dir.getFileHandle(META_FILE);
      const file = await handle.getFile();
      const text = await file.text();
      return JSON.parse(text);
    } catch (_) {
      return null;
    }
  }

  async function clearVault() {
    const dir = await getRootDir();
    if (!dir) return;
    for (const name of [DATA_FILE, META_FILE]) {
      try {
        await dir.removeEntry(name);
      } catch (_) {}
    }
  }

  async function checkRecoverable() {
    const dir = await getRootDir();
    if (!dir) return null;
    const meta = await readMeta(dir);
    if (!meta || !meta.active) return null;
    try {
      const handle = await dir.getFileHandle(DATA_FILE);
      const file = await handle.getFile();
      if (!file || file.size <= 0) {
        await clearVault();
        return null;
      }
      return {
        file,
        size: file.size,
        mime: meta.mime || 'video/webm',
        filename: meta.filename || 'recovered-recording.webm',
        durationMs: Number(meta.durationMs) || 0,
      };
    } catch (_) {
      await clearVault();
      return null;
    }
  }

  async function createSessionWriter(initialMeta) {
    const dir = await getRootDir();
    if (!dir) return null;
    let handle = null;
    let writable = null;
    try {
      handle = await dir.getFileHandle(DATA_FILE, { create: true });
      writable = await handle.createWritable();
      await writeMeta(dir, { ...initialMeta, active: true, durationMs: 0 });
    } catch (_) {
      return null;
    }

    let chain = Promise.resolve();
    let failed = false;
    let closed = false;
    let lastMetaWrite = 0;

    return {
      append(chunk, durationMs, mime) {
        if (failed || closed) return;
        chain = chain.then(async () => {
          if (failed || closed) return;
          try {
            await writable.write(chunk);
            const now = Date.now();
            if (now - lastMetaWrite >= 2500) {
              lastMetaWrite = now;
              await writeMeta(dir, {
                ...initialMeta,
                mime: mime || initialMeta.mime,
                durationMs: Math.max(0, Math.round(durationMs || 0)),
                active: true,
              });
            }
          } catch (_) {
            failed = true;
          }
        });
      },
      async finalize(durationMs, mime) {
        if (closed) return null;
        await chain;
        closed = true;
        try {
          await writable.close();
          if (failed) return null;
          const file = await handle.getFile();
          await writeMeta(dir, {
            ...initialMeta,
            mime: mime || initialMeta.mime,
            durationMs: Math.max(0, Math.round(durationMs || 0)),
            active: false,
          });
          return file && file.size > 0 ? file : null;
        } catch (_) {
          return null;
        }
      },
      async abort() {
        if (closed) return;
        await chain;
        closed = true;
        try {
          await writable.abort();
        } catch (_) {
          try { await writable.close(); } catch (_) {}
        }
        await clearVault();
      },
      get hasFailed() {
        return failed;
      },
    };
  }

  const exported = { createSessionWriter, checkRecoverable, clearVault };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (root) {
    root.LocalRecorderOpfs = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);

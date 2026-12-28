// Progress-aware binary/multipart uploader with bounded concurrency (2-3 lanes).
// Uses XMLHttpRequest in browsers for accurate upload progress bars and falls back to fetch in Node tests.

function encodeMetadataHeader(metadata) {
  const json = JSON.stringify(metadata || {});
  try {
    const bytes = new TextEncoder().encode(json);
    let raw = '';
    for (let i = 0; i < bytes.length; i += 1) raw += String.fromCharCode(bytes[i]);
    return 'base64:' + btoa(raw);
  } catch {
    return encodeURIComponent(json);
  }
}

/**
 * @param {{
 *   url: string,
 *   file: Blob & { name?: string, type?: string },
 *   metadata?: Record<string, any>,
 *   method?: string,
 *   rawBinary?: boolean,
 *   headers?: Record<string, string>,
 *   timeoutMs?: number,
 *   signal?: AbortSignal,
 *   onProgress?: (percent: number) => void,
 * }} options
 */
export function uploadImageWithProgress({
  url,
  file,
  metadata = {},
  method = 'POST',
  rawBinary = true,
  headers = {},
  timeoutMs = 90000,
  signal,
  onProgress,
}) {
  const mergedMeta = {
    declaredMime: file?.type || undefined,
    ...metadata,
  };

  if (typeof globalThis.XMLHttpRequest !== 'function') {
    const requestHeaders = { ...headers };
    let body;
    if (rawBinary) {
      requestHeaders['Content-Type'] = file.type || 'application/octet-stream';
      requestHeaders['X-Media-Metadata'] = encodeMetadataHeader(mergedMeta);
      body = file;
    } else {
      const form = new FormData();
      form.set('image', file, file.name || 'image');
      form.set('metadata', JSON.stringify(mergedMeta));
      body = form;
    }
    return fetch(url, { method, credentials: 'include', headers: requestHeaders, body, signal }).then(async (res) => {
      let data = {};
      try {
        data = await res.json();
      } catch {}
      if (!res.ok) {
        const message = data?.error?.message || data?.error || `上传失败 (${res.status})`;
        throw Object.assign(new Error(message), { status: res.status, code: data?.error?.code });
      }
      onProgress?.(100);
      return data;
    });
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.withCredentials = true;
    xhr.timeout = timeoutMs;

    for (const [k, v] of Object.entries(headers)) {
      if (v != null) xhr.setRequestHeader(k, String(v));
    }

    let payload;
    if (rawBinary) {
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      xhr.setRequestHeader('X-Media-Metadata', encodeMetadataHeader(mergedMeta));
      payload = file;
    } else {
      const form = new FormData();
      form.set('image', file, file.name || 'image');
      form.set('metadata', JSON.stringify(mergedMeta));
      payload = form;
    }

    const abortHandler = () => xhr.abort();
    if (signal) {
      if (signal.aborted) {
        reject(Object.assign(new Error('已取消上传'), { name: 'AbortError' }));
        return;
      }
      signal.addEventListener('abort', abortHandler, { once: true });
    }
    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', abortHandler);
    };

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const percent = Math.min(99, Math.max(1, Math.round((event.loaded / event.total) * 100)));
        onProgress?.(percent);
      }
    };

    xhr.onload = () => {
      cleanup();
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve(data);
      } else {
        const message = data?.error?.message || data?.error || `上传失败 (${xhr.status})`;
        reject(Object.assign(new Error(message), { status: xhr.status, code: data?.error?.code }));
      }
    };

    xhr.onerror = () => {
      cleanup();
      reject(new Error('网络中断，上传未能完成，请重试。'));
    };
    xhr.ontimeout = () => {
      cleanup();
      reject(new Error('上传超时，请检查网络后重试。'));
    };
    xhr.onabort = () => {
      cleanup();
      reject(Object.assign(new Error('已取消上传'), { name: 'AbortError' }));
    };

    xhr.send(payload);
  });
}

export function createMediaUploadQueue({ concurrency = 2 } = {}) {
  let active = 0;
  const pending = [];

  const pump = () => {
    while (active < concurrency && pending.length > 0) {
      const job = pending.shift();
      active += 1;
      Promise.resolve()
        .then(() => job.run())
        .then(job.resolve, job.reject)
        .finally(() => {
          active -= 1;
          pump();
        });
    }
  };

  return {
    enqueue(run) {
      return new Promise((resolve, reject) => {
        pending.push({ run, resolve, reject });
        pump();
      });
    },
    size() {
      return pending.length + active;
    },
  };
}

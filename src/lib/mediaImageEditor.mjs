// Lightweight zero-dependency image adjustment dialog:
// Rotate 90° L/R, Aspect-Ratio Crop (Free / 16:9 / 4:3 / 3:2 / 1:1), and Box Mosaic/Privacy Blur.

const COPY = {
  zh: {
    title: '轻量图片微调',
    hint: '仅在你点击「应用修改」时生成编辑副本；不编辑则保持原图字节直传。',
    rotateLeft: '左转 90°',
    rotateRight: '右转 90°',
    modeCrop: '框选裁剪',
    modeMosaic: '框选打码',
    ratioFree: '自由',
    undoMosaic: '撤销打码',
    resetCrop: '重置裁切',
    resetAll: '恢复原图',
    apply: '应用修改',
    cancel: '取消',
    sizeInfo: '输出尺寸',
  },
  ja: {
    title: '画像の簡易調整',
    hint: '「適用」を押した時のみ編集コピーを生成します。未編集時は原本をそのまま送信します。',
    rotateLeft: '左に 90°',
    rotateRight: '右に 90°',
    modeCrop: 'トリミング',
    modeMosaic: 'モザイク',
    ratioFree: '自由',
    undoMosaic: 'モザイク取消',
    resetCrop: '範囲リセット',
    resetAll: '元に戻す',
    apply: '適用',
    cancel: 'キャンセル',
    sizeInfo: '出力サイズ',
  },
  en: {
    title: 'Quick image edit',
    hint: 'Creates an edited copy only when you apply changes; otherwise the original file is kept untouched.',
    rotateLeft: 'Rotate L',
    rotateRight: 'Rotate R',
    modeCrop: 'Crop',
    modeMosaic: 'Mosaic',
    ratioFree: 'Free',
    undoMosaic: 'Undo mosaic',
    resetCrop: 'Reset crop',
    resetAll: 'Reset all',
    apply: 'Apply edit',
    cancel: 'Cancel',
    sizeInfo: 'Output',
  },
};

function getCopy(locale = 'zh') {
  if (locale === 'ja') return COPY.ja;
  if (locale === 'en') return COPY.en;
  return COPY.zh;
}

const RATIOS = [
  { id: 'free', value: null, labelKey: 'ratioFree' },
  { id: '16:9', value: 16 / 9, label: '16:9' },
  { id: '4:3', value: 4 / 3, label: '4:3' },
  { id: '3:2', value: 3 / 2, label: '3:2' },
  { id: '1:1', value: 1, label: '1:1' },
];

export async function openMediaImageEditor(file, { locale = 'zh', defaultRatio = 'free', mountParent = document.body } = {}) {
  if (!file || typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return null;
  }
  const c = getCopy(locale);
  const bitmap = await createImageBitmap(file);

  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 've-entry-dialog ve-image-adjust-dialog';
    dialog.innerHTML = `
      <header class="ve-image-adjust-head">
        <h2>${c.title}</h2>
        <button type="button" data-adj-cancel aria-label="${c.cancel}">✕</button>
      </header>
      <p class="ve-hint">${c.hint}</p>
      <div class="ve-image-adjust-toolbar" role="toolbar">
        <div class="ve-image-adjust-group">
          <button type="button" data-adj-mode="crop" aria-pressed="true">${c.modeCrop}</button>
          <button type="button" data-adj-mode="mosaic" aria-pressed="false">${c.modeMosaic}</button>
        </div>
        <div class="ve-image-adjust-group" data-adj-ratios>
          ${RATIOS.map(
            (r) =>
              `<button type="button" data-adj-ratio="${r.id}" aria-pressed="${String(r.id === defaultRatio)}">${r.label || c[r.labelKey]}</button>`,
          ).join('')}
        </div>
        <div class="ve-image-adjust-group">
          <button type="button" data-adj-rotate="-90">${c.rotateLeft}</button>
          <button type="button" data-adj-rotate="90">${c.rotateRight}</button>
          <button type="button" data-adj-undo-mosaic disabled>${c.undoMosaic}</button>
          <button type="button" data-adj-reset>${c.resetAll}</button>
        </div>
      </div>
      <div class="ve-image-adjust-stage">
        <canvas data-adj-canvas></canvas>
      </div>
      <footer class="ve-image-adjust-foot">
        <span class="ve-hint" data-adj-meta></span>
        <div class="ve-row-tools">
          <button type="button" data-adj-cancel>${c.cancel}</button>
          <button type="button" class="ve-primary" data-adj-apply>${c.apply}</button>
        </div>
      </footer>
    `;
    mountParent.append(dialog);

    const canvas = dialog.querySelector('[data-adj-canvas]');
    const ctx = canvas.getContext('2d');
    const metaEl = dialog.querySelector('[data-adj-meta]');
    const undoMosaicBtn = dialog.querySelector('[data-adj-undo-mosaic]');

    let rotation = 0; // 0, 90, 180, 270
    let mode = 'crop'; // 'crop' | 'mosaic'
    let ratioId = defaultRatio;
    let crop = { x: 0, y: 0, w: 1, h: 1 }; // normalized [0..1] on rotated image
    let mosaics = []; // normalized rects [{x,y,w,h}] on rotated image
    let dragStart = null;
    let draftRect = null;

    const rotatedDims = () =>
      rotation % 180 === 0
        ? { w: bitmap.width, h: bitmap.height }
        : { w: bitmap.height, h: bitmap.width };

    const applyAspectToCrop = (rId) => {
      const spec = RATIOS.find((r) => r.id === rId);
      if (!spec?.value) return;
      const { w, h } = rotatedDims();
      const targetRatio = spec.value;
      const currentRatio = w / h;
      if (currentRatio > targetRatio) {
        const cw = (h * targetRatio) / w;
        crop = { x: (1 - cw) / 2, y: 0, w: cw, h: 1 };
      } else {
        const ch = w / targetRatio / h;
        crop = { x: 0, y: (1 - ch) / 2, w: 1, h: ch };
      }
    };

    if (defaultRatio !== 'free') applyAspectToCrop(defaultRatio);

    const buildWorkCanvas = () => {
      const { w, h } = rotatedDims();
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const octx = off.getContext('2d');
      octx.save();
      octx.translate(w / 2, h / 2);
      octx.rotate((rotation * Math.PI) / 180);
      octx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
      octx.restore();
      // Apply mosaics onto work canvas
      for (const box of mosaics) {
        const px = Math.max(0, Math.floor(box.x * w));
        const py = Math.max(0, Math.floor(box.y * h));
        const pw = Math.max(4, Math.floor(box.w * w));
        const ph = Math.max(4, Math.floor(box.h * h));
        const blockSize = Math.max(8, Math.round(Math.min(w, h) / 48));
        const smallW = Math.max(1, Math.round(pw / blockSize));
        const smallH = Math.max(1, Math.round(ph / blockSize));
        const tiny = document.createElement('canvas');
        tiny.width = smallW;
        tiny.height = smallH;
        const tctx = tiny.getContext('2d');
        tctx.drawImage(off, px, py, pw, ph, 0, 0, smallW, smallH);
        octx.save();
        octx.imageSmoothingEnabled = false;
        octx.drawImage(tiny, 0, 0, smallW, smallH, px, py, pw, ph);
        octx.restore();
      }
      return off;
    };

    const render = () => {
      const { w, h } = rotatedDims();
      const maxW = Math.min(640, window.innerWidth - 72);
      const maxH = Math.min(420, window.innerHeight - 280);
      const scale = Math.min(1, maxW / w, maxH / h);
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));

      const work = buildWorkCanvas();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(work, 0, 0, canvas.width, canvas.height);

      // Dim outside crop region
      const cx = crop.x * canvas.width;
      const cy = crop.y * canvas.height;
      const cw = crop.w * canvas.width;
      const ch = crop.h * canvas.height;
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
      ctx.beginPath();
      ctx.rect(0, 0, canvas.width, canvas.height);
      ctx.rect(cx, cy, cw, ch);
      ctx.fill('evenodd');
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(cx + 1, cy + 1, Math.max(0, cw - 2), Math.max(0, ch - 2));
      ctx.restore();

      if (draftRect) {
        ctx.save();
        ctx.strokeStyle = mode === 'mosaic' ? '#f59e0b' : '#38bdf8';
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 2;
        ctx.strokeRect(
          draftRect.x * canvas.width,
          draftRect.y * canvas.height,
          draftRect.w * canvas.width,
          draftRect.h * canvas.height,
        );
        ctx.restore();
      }

      const outW = Math.max(1, Math.round(crop.w * w));
      const outH = Math.max(1, Math.round(crop.h * h));
      metaEl.textContent = `${c.sizeInfo}：${outW} × ${outH} px · ${rotation}°${mosaics.length ? ` · ${mosaics.length} 处打码` : ''}`;
      undoMosaicBtn.disabled = mosaics.length === 0;
    };

    const pointToNorm = (event) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width))),
        y: Math.min(1, Math.max(0, (event.clientY - rect.top) / Math.max(1, rect.height))),
      };
    };

    const computeRect = (start, current) => {
      let x1 = start.x;
      let y1 = start.y;
      let x2 = current.x;
      let y2 = current.y;
      if (mode === 'crop') {
        const spec = RATIOS.find((r) => r.id === ratioId);
        if (spec?.value) {
          const { w, h } = rotatedDims();
          const dx = x2 - x1;
          const dy = y2 - y1;
          const signX = dx >= 0 ? 1 : -1;
          const signY = dy >= 0 ? 1 : -1;
          const absPxW = Math.abs(dx) * w;
          const targetPxH = absPxW / spec.value;
          y2 = Math.min(1, Math.max(0, y1 + signY * (targetPxH / h)));
          const actualPxH = Math.abs(y2 - y1) * h;
          x2 = Math.min(1, Math.max(0, x1 + signX * ((actualPxH * spec.value) / w)));
        }
      }
      const x = Math.min(x1, x2);
      const y = Math.min(y1, y2);
      return { x, y, w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
    };

    canvas.addEventListener('pointerdown', (event) => {
      canvas.setPointerCapture(event.pointerId);
      dragStart = pointToNorm(event);
      draftRect = { x: dragStart.x, y: dragStart.y, w: 0, h: 0 };
      render();
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!dragStart) return;
      draftRect = computeRect(dragStart, pointToNorm(event));
      render();
    });
    const finishDrag = () => {
      if (!dragStart || !draftRect) return;
      if (draftRect.w > 0.02 && draftRect.h > 0.02) {
        if (mode === 'crop') crop = draftRect;
        else mosaics.push(draftRect);
      }
      dragStart = null;
      draftRect = null;
      render();
    };
    canvas.addEventListener('pointerup', finishDrag);
    canvas.addEventListener('pointercancel', finishDrag);

    dialog.querySelectorAll('[data-adj-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        mode = btn.dataset.adjMode;
        dialog.querySelectorAll('[data-adj-mode]').forEach((b) =>
          b.setAttribute('aria-pressed', String(b.dataset.adjMode === mode)),
        );
        dialog.querySelector('[data-adj-ratios]').hidden = mode !== 'crop';
      });
    });

    dialog.querySelectorAll('[data-adj-ratio]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ratioId = btn.dataset.adjRatio;
        dialog.querySelectorAll('[data-adj-ratio]').forEach((b) =>
          b.setAttribute('aria-pressed', String(b.dataset.adjRatio === ratioId)),
        );
        if (ratioId === 'free') crop = { x: 0, y: 0, w: 1, h: 1 };
        else applyAspectToCrop(ratioId);
        render();
      });
    });

    dialog.querySelectorAll('[data-adj-rotate]').forEach((btn) => {
      btn.addEventListener('click', () => {
        rotation = (rotation + Number(btn.dataset.adjRotate) + 360) % 360;
        crop = { x: 0, y: 0, w: 1, h: 1 };
        mosaics = [];
        if (ratioId !== 'free') applyAspectToCrop(ratioId);
        render();
      });
    });

    undoMosaicBtn.addEventListener('click', () => {
      mosaics.pop();
      render();
    });

    dialog.querySelector('[data-adj-reset]').addEventListener('click', () => {
      rotation = 0;
      ratioId = 'free';
      crop = { x: 0, y: 0, w: 1, h: 1 };
      mosaics = [];
      dialog.querySelectorAll('[data-adj-ratio]').forEach((b) =>
        b.setAttribute('aria-pressed', String(b.dataset.adjRatio === 'free')),
      );
      render();
    });

    const closeWith = (result) => {
      bitmap.close?.();
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(result);
    };

    dialog.querySelectorAll('[data-adj-cancel]').forEach((btn) => {
      btn.addEventListener('click', () => closeWith(null));
    });
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeWith(null);
    });

    dialog.querySelector('[data-adj-apply]').addEventListener('click', async () => {
      const unchanged =
        rotation === 0 &&
        mosaics.length === 0 &&
        crop.x <= 0.001 &&
        crop.y <= 0.001 &&
        crop.w >= 0.999 &&
        crop.h >= 0.999;
      if (unchanged) {
        closeWith({ file, edited: false, width: bitmap.width, height: bitmap.height });
        return;
      }
      const work = buildWorkCanvas();
      const sx = Math.round(crop.x * work.width);
      const sy = Math.round(crop.y * work.height);
      const sw = Math.max(1, Math.round(crop.w * work.width));
      const sh = Math.max(1, Math.round(crop.h * work.height));
      const out = document.createElement('canvas');
      out.width = sw;
      out.height = sh;
      out.getContext('2d').drawImage(work, sx, sy, sw, sh, 0, 0, sw, sh);
      const outMime = file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
      const blob = await new Promise((done) => out.toBlob(done, outMime, outMime === 'image/png' ? undefined : 0.93));
      if (!blob) {
        closeWith(null);
        return;
      }
      const ext = outMime === 'image/png' ? '.png' : outMime === 'image/webp' ? '.webp' : '.jpg';
      const nextName = (file.name || 'image').replace(/\.[^.]+$/, '') + `-edited${ext}`;
      const editedFile = new File([blob], nextName, { type: outMime });
      closeWith({ file: editedFile, edited: true, width: sw, height: sh });
    });

    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    render();
  });
}

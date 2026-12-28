import {
  MEDIA_MAX_BYTES,
  formatMediaBytes,
  preprocessImageFile,
  compressOversizedImage,
} from '../lib/mediaPreprocess.mjs';
import {
  mediaPresetCopy,
  buildMediaRightsPreset,
  missingMediaRefFields,
  isMediaRefComplete,
  formatMissingMediaFields,
  rememberLastMediaRights,
  loadLastMediaRights,
  lookupPublicGalleryByHashes,
} from '../lib/mediaRightsPresets.mjs';
import { uploadImageWithProgress, createMediaUploadQueue } from '../lib/mediaUploadXhr.mjs';
import { openMediaImageEditor } from '../lib/mediaImageEditor.mjs';
import { openEditorPopover } from '../lib/editorPopover.mjs';
import { escapeHtml, newBlock, safeUrl } from '../lib/visualEditor.mjs';

const COPY = {
  zh: {
    drawerTitle: '本文配图总览',
    drawerHint: '原图默认直传 R2 私有暂存；审核通过后自动公开并由 CDN 生成响应式 WebP。',
    uploadMore: '选择本地图片（支持多选）',
    openLibrary: '从公共图库选用',
    emptyList: '正文还没有插入图片。你可以直接拖拽、粘贴图片到画布，或点击上方上传。',
    statusPrivate: '私有暂存 · 待审',
    statusGallery: '公共图库复用',
    statusPublic: '已公开图片',
    statusOrphan: '未插入正文',
    completeBadge: '来源完整',
    missingBadge: '待补来源',
    syncGalleryLabel: '过审后同步收录到公共图库',
    batchApply: '将本图来源应用到全部未填新图',
    batchApplied: '已将来源批量填充到 {n} 张未填新图。',
    reuseLast: '沿用上次填写',
    gpsStripped: '已自动无损剥离手机照片 GPS 位置隐私。',
    convertedFormat: '已将 {from} 自动转换为兼容图片格式。',
    oversizedHint: '原图 {size} 超过 20 MB 上限',
    compressNow: '一键高质量瘦身并上传',
    galleryHit: '公共图库已收录此图（{meta}）',
    galleryHitUse: '一键复用（免上传免填版权）',
    uploading: '正在上传 {p}%…',
    uploadFailed: '上传失败',
    retry: '重试',
    editImage: '裁剪 / 打码',
    editRights: '来源与版权',
    replaceImage: '换图',
    setCover: '设为封面',
    locate: '定位',
    reinsert: '插回正文',
    cleanOrphan: '移除记录',
    mergeGrid: '与下图并排',
    splitGrid: '拆分为单图',
    addToGrid: '+ 加图',
    sizeCompact: '窄图',
    sizeDefault: '常规',
    sizeWide: '宽幅',
    sizeFloat: '右环绕',
    captionPlaceholder: '输入图片配文（可选）…',
    gridCaptionPlaceholder: '输入多图画廊合集图注（可选）…',
    creditPlaceholder: '来源署名角标（可选）',
    altLabel: '图片说明（alt，无障碍必填）',
    captionLabel: '图片配文',
    authorLabel: '作者 / 权利人',
    sourceTitleLabel: '来源名称',
    sourceUrlLabel: '来源链接',
    rightsBasisLabel: '使用依据',
    rightsEvidenceLabel: '授权说明（仅供审核）',
    basisOfficial: '官方公开素材',
    basisOriginal: '本人原创 / 实拍',
    basisAuthorized: '已获授权',
    syncCreditLabel: '同步生成正文署名角标',
    saveRights: '保存来源',
    cancel: '取消',
    close: '关闭',
    pendingUploadWarn: '仍有图片正在上传中，请稍候片刻再提交。',
    missingRightsWarn: '还有 {n} 张新图片未补齐来源与版权信息，请先在配图总览中补全。',
    loginRequired: '请先登录站内账号后再上传新图片。',
    dropHint: '松开鼠标即可插入并上传图片（支持多图）',
    topButton: '配图',
    presetsTitle: '快捷来源预设',
    allReady: '所有随稿图片版权来源均已齐全',
    missingSummary: '{n} 张待补来源',
  },
  ja: {
    drawerTitle: '本文の画像一覧',
    drawerHint: '原本を R2 非公開領域へ保存します。審査後に公開され、表示時は CDN で最適化されます。',
    uploadMore: '画像を選択（複数可）',
    openLibrary: '公開ライブラリから選ぶ',
    emptyList: '画像がまだありません。ドラッグ＆ドロップや貼り付けで直接挿入できます。',
    statusPrivate: '非公開一時保存',
    statusGallery: '公開ライブラリ再利用',
    statusPublic: '公開済み画像',
    statusOrphan: '本文未挿入',
    completeBadge: '出典入力済み',
    missingBadge: '出典未入力',
    syncGalleryLabel: '承認後に公開ギャラリーへも収録する',
    batchApply: '未入力の新規画像へ一括適用',
    batchApplied: '{n} 件の画像へ出典を一括適用しました。',
    reuseLast: '前回の入力を再利用',
    gpsStripped: '写真の位置情報（GPS EXIF）を自動で除去しました。',
    convertedFormat: '{from} を互換形式へ自動変換しました。',
    oversizedHint: '原本 ({size}) が 20 MB 上限を超えています',
    compressNow: '高画質圧縮してアップロード',
    galleryHit: '公開ライブラリに同一画像があります（{meta}）',
    galleryHitUse: 'そのまま再利用（出典入力不要）',
    uploading: 'アップロード中 {p}%…',
    uploadFailed: 'アップロード失敗',
    retry: '再試行',
    editImage: '切抜・モザイク',
    editRights: '出典・権利',
    replaceImage: '差し替え',
    setCover: 'カバー設定',
    locate: '本文へ移動',
    reinsert: '本文に挿入',
    cleanOrphan: '履歴から削除',
    mergeGrid: '下の画像と並べる',
    splitGrid: '単画像に分割',
    addToGrid: '+ 追加',
    sizeCompact: '小',
    sizeDefault: '標準',
    sizeWide: 'ワイド',
    sizeFloat: '右回り込み',
    captionPlaceholder: 'キャプションを入力（任意）…',
    gridCaptionPlaceholder: 'ギャラリー全体のキャプション（任意）…',
    creditPlaceholder: 'クレジット表記（任意）',
    altLabel: '代替テキスト（必須）',
    captionLabel: 'キャプション',
    authorLabel: '作者・権利者',
    sourceTitleLabel: '出典名',
    sourceUrlLabel: '出典 URL',
    rightsBasisLabel: '利用根拠',
    rightsEvidenceLabel: '許諾の説明（審査用）',
    basisOfficial: '公式公開素材',
    basisOriginal: '自作・本人撮影',
    basisAuthorized: '許諾済み',
    syncCreditLabel: '本文のクレジット表記も更新',
    saveRights: '保存',
    cancel: 'キャンセル',
    close: '閉じる',
    pendingUploadWarn: 'アップロード中の画像があります。完了後に提出してください。',
    missingRightsWarn: '{n} 件の画像で出典・権利情報が不足しています。',
    loginRequired: '新規画像のアップロードにはログインが必要です。',
    dropHint: 'ドロップして画像を挿入・アップロード（複数可）',
    topButton: '画像',
    presetsTitle: '出典プリセット',
    allReady: 'すべての画像の出典が揃っています',
    missingSummary: '出典未入力 {n} 件',
  },
  en: {
    drawerTitle: 'Document media',
    drawerHint: 'Originals upload to private R2 staging; after review they publish with responsive CDN WebP.',
    uploadMore: 'Choose local images (multi-select)',
    openLibrary: 'Pick from public gallery',
    emptyList: 'No images yet. Paste or drop images directly onto the canvas.',
    statusPrivate: 'Private staged · Pending review',
    statusGallery: 'Public gallery reuse',
    statusPublic: 'Published image',
    statusOrphan: 'Unreferenced',
    completeBadge: 'Sourced',
    missingBadge: 'Needs source',
    syncGalleryLabel: 'Also publish to public gallery on approval',
    batchApply: 'Apply source to all unsourced new images',
    batchApplied: 'Applied source details to {n} unsourced images.',
    reuseLast: 'Reuse last source',
    gpsStripped: 'Removed GPS location EXIF automatically without re-encoding.',
    convertedFormat: 'Converted {from} to a web-compatible format.',
    oversizedHint: 'Original ({size}) exceeds 20 MB limit',
    compressNow: 'Optimize & upload',
    galleryHit: 'Already in public gallery ({meta})',
    galleryHitUse: 'Reuse directly (skip upload & rights form)',
    uploading: 'Uploading {p}%…',
    uploadFailed: 'Upload failed',
    retry: 'Retry',
    editImage: 'Crop / Mosaic',
    editRights: 'Source & Rights',
    replaceImage: 'Replace',
    setCover: 'Set cover',
    locate: 'Locate',
    reinsert: 'Insert back',
    cleanOrphan: 'Remove',
    mergeGrid: 'Pair with next',
    splitGrid: 'Split grid',
    addToGrid: '+ Add image',
    sizeCompact: 'Compact',
    sizeDefault: 'Normal',
    sizeWide: 'Wide',
    sizeFloat: 'Float right',
    captionPlaceholder: 'Add caption (optional)…',
    gridCaptionPlaceholder: 'Add gallery caption (optional)…',
    creditPlaceholder: 'Credit badge (optional)',
    altLabel: 'Alt text (required)',
    captionLabel: 'Caption',
    authorLabel: 'Creator / rights holder',
    sourceTitleLabel: 'Source title',
    sourceUrlLabel: 'Source URL',
    rightsBasisLabel: 'Rights basis',
    rightsEvidenceLabel: 'Permission evidence (reviewers only)',
    basisOfficial: 'Official public material',
    basisOriginal: 'My original work / photo',
    basisAuthorized: 'Used with permission',
    syncCreditLabel: 'Sync credit badge into figure caption',
    saveRights: 'Save details',
    cancel: 'Cancel',
    close: 'Close',
    pendingUploadWarn: 'Images are still uploading. Please wait a moment before submitting.',
    missingRightsWarn: '{n} new image(s) still need source & rights details.',
    loginRequired: 'Please sign in before uploading new images.',
    dropHint: 'Drop images to insert & upload (multi-file supported)',
    topButton: 'Media',
    presetsTitle: 'Quick source presets',
    allReady: 'All media sources are complete',
    missingSummary: '{n} need source',
  },
};

function getCopy(locale = 'zh') {
  if (locale === 'ja') return COPY.ja;
  if (locale === 'en') return COPY.en;
  return COPY.zh;
}

export function mountEditorMediaWorkbench(
  root,
  {
    articleMode,
    locale,
    apiBase,
    galleryApiBase,
    getOwner,
    getAuthorName,
    getDraft,
    getSerializedBody,
    getActiveBlockId,
    checkpoint,
    renderBlocks,
    changed,
    selectBlock,
    openSharedLibrary,
    setCoverImage,
    onStatus,
  },
) {
  const c = getCopy(locale);
  const presetsCopy = mediaPresetCopy(locale);
  const queue = createMediaUploadQueue({ concurrency: 2 });
  const localPreviews = new Map(); // reference or tempId -> blob URL
  const uploadStates = new Map(); // tempOrRefKey -> { state, progress, error, file, originalFile, width, height, sha256, galleryMatch, oversized, blockId, gridIndex }
  const memoryScope = `${articleMode ? 'article' : 'entry'}:${locale}`;
  let currentRightsTarget = null; // { refKey, blockId, gridIndex }

  const refPrefix = articleMode ? '/_private/article-assets/' : '/_private/entry-assets/';
  const uploadEndpoint = () =>
    articleMode
      ? `${String(apiBase).replace(/\/$/, '')}/api/articles/assets`
      : `${String(apiBase).replace(/\/$/, '')}/api/editor/media`;

  const getRefs = () => {
    const draft = getDraft();
    const key = articleMode ? 'articleMediaRefs' : 'entryMediaRefs';
    draft.meta[key] ||= [];
    return draft.meta[key];
  };

  const setRefs = (next) => {
    const draft = getDraft();
    const key = articleMode ? 'articleMediaRefs' : 'entryMediaRefs';
    draft.meta[key] = next;
  };

  const findRefByUrl = (url) => {
    if (!url) return null;
    const refs = getRefs();
    if (url.startsWith(refPrefix)) {
      const id = url.slice(refPrefix.length);
      return refs.find((r) => r.assetId === id) || null;
    }
    return refs.find((r) => r.src === url) || null;
  };

  const upsertRef = (ref) => {
    const refs = getRefs();
    const id = ref.galleryId || ref.assetId || ref.src;
    const next = refs.filter((item) => (item.galleryId || item.assetId || item.src) !== id);
    next.push(ref);
    setRefs(next);
  };

  const allBodyImageUrls = () => {
    const urls = new Set();
    const draft = getDraft();
    for (const block of draft.blocks || []) {
      if (block.type === 'image' && block.url) urls.add(block.url);
      if (block.type === 'image-grid') {
        for (const item of block.items || []) if (item.url) urls.add(item.url);
      }
    }
    const cover = draft.meta?.presentation?.image || draft.meta?.image;
    if (cover) urls.add(cover);
    const body = getSerializedBody?.() || '';
    for (const m of body.matchAll(/\/_private\/(?:article|entry)-assets\/([a-f0-9]{64})/g)) {
      urls.add(m[0]);
    }
    return urls;
  };

  // Inject topbar badge button, Media Drawer dialog, Rights Editor dialog, and Canvas Drop Overlay
  const topActions = root.querySelector('.ve-top-actions');
  const drawerButton = document.createElement('button');
  drawerButton.type = 'button';
  drawerButton.className = 've-media-drawer-trigger';
  drawerButton.dataset.mediaDrawerOpen = '';
  drawerButton.innerHTML = `<span>${escapeHtml(c.topButton)}</span><span class="ve-media-count" data-media-count>0</span>`;
  if (topActions) topActions.prepend(drawerButton);

  const dropOverlay = document.createElement('div');
  dropOverlay.className = 've-canvas-drop-overlay';
  dropOverlay.hidden = true;
  dropOverlay.innerHTML = `<div class="ve-canvas-drop-box"><strong>${escapeHtml(c.dropHint)}</strong></div>`;
  root.querySelector('#ve-canvas')?.append(dropOverlay);

  const drawerDialog = document.createElement('dialog');
  drawerDialog.className = 've-entry-dialog ve-media-drawer-dialog';
  drawerDialog.setAttribute('aria-label', c.drawerTitle);
  drawerDialog.innerHTML = `
    <header class="ve-media-drawer-head">
      <div>
        <h2>${escapeHtml(c.drawerTitle)}</h2>
        <p class="ve-hint">${escapeHtml(c.drawerHint)}</p>
      </div>
      <button type="button" data-drawer-close aria-label="${escapeHtml(c.close)}">✕</button>
    </header>
    <div class="ve-media-drawer-actions">
      <label class="ve-media-upload-btn">
        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/heic,image/heif,.heic,.avif" multiple data-drawer-file-input hidden />
        <span>+ ${escapeHtml(c.uploadMore)}</span>
      </label>
      <button type="button" data-drawer-library>${escapeHtml(c.openLibrary)}</button>
      <span class="ve-media-drawer-summary" data-drawer-summary></span>
    </div>
    <p class="ve-hint" data-drawer-feedback role="status"></p>
    <div class="ve-media-drawer-list" data-drawer-list></div>
    <footer class="ve-row-tools">
      <button type="button" data-drawer-close>${escapeHtml(c.close)}</button>
    </footer>
  `;
  root.append(drawerDialog);

  const rightsDialog = document.createElement('dialog');
  rightsDialog.className = 've-entry-dialog ve-media-rights-dialog';
  rightsDialog.setAttribute('aria-label', c.editRights);
  rightsDialog.innerHTML = `
    <header class="ve-media-drawer-head">
      <h2>${escapeHtml(c.editRights)}</h2>
      <button type="button" data-rights-close aria-label="${escapeHtml(c.close)}">✕</button>
    </header>
    <div class="ve-media-rights-preview">
      <img data-rights-img alt="" hidden />
      <div class="ve-media-rights-presets">
        <small>${escapeHtml(c.presetsTitle)}</small>
        <div class="ve-media-preset-pills">
          <button type="button" data-rights-preset="originalPhoto">${escapeHtml(presetsCopy.originalPhoto.label)}</button>
          <button type="button" data-rights-preset="officialMv">${escapeHtml(presetsCopy.officialMv.label)}</button>
          <button type="button" data-rights-preset="officialArt">${escapeHtml(presetsCopy.officialArt.label)}</button>
          <button type="button" data-rights-preset="authorized">${escapeHtml(presetsCopy.authorized.label)}</button>
          <button type="button" data-rights-reuse-last hidden>${escapeHtml(c.reuseLast)}</button>
        </div>
      </div>
    </div>
    <form data-rights-form>
      <label>${escapeHtml(c.altLabel)}<input name="alt" required maxlength="300" /></label>
      <label>${escapeHtml(c.captionLabel)}<textarea name="caption" rows="2" maxlength="2000"></textarea></label>
      <div class="ve-media-rights-grid">
        <label>${escapeHtml(c.authorLabel)}<input name="author" maxlength="200" /></label>
        <label>${escapeHtml(c.sourceTitleLabel)}<input name="sourceTitle" maxlength="300" /></label>
      </div>
      <div class="ve-media-rights-grid">
        <label>${escapeHtml(c.rightsBasisLabel)}
          <select name="rightsBasis">
            <option value="">—</option>
            <option value="official">${escapeHtml(c.basisOfficial)}</option>
            <option value="original">${escapeHtml(c.basisOriginal)}</option>
            <option value="authorized">${escapeHtml(c.basisAuthorized)}</option>
          </select>
        </label>
        <label>${escapeHtml(c.sourceUrlLabel)}<input name="sourceUrl" type="url" maxlength="2000" placeholder="https://" /></label>
      </div>
      <label data-rights-evidence-wrap hidden>${escapeHtml(c.rightsEvidenceLabel)}<textarea name="rightsEvidence" rows="2" maxlength="2000"></textarea></label>
      <label class="ve-check"><input type="checkbox" name="syncToGallery" /><span>${escapeHtml(c.syncGalleryLabel)}</span></label>
      <label class="ve-check"><input type="checkbox" name="syncCredit" checked /><span>${escapeHtml(c.syncCreditLabel)}</span></label>
      <p data-rights-status role="status" class="ve-hint"></p>
      <div class="ve-row-tools">
        <button type="button" data-rights-batch-apply>${escapeHtml(c.batchApply)}</button>
        <button type="button" data-rights-close>${escapeHtml(c.cancel)}</button>
        <button type="submit" class="ve-primary">${escapeHtml(c.saveRights)}</button>
      </div>
    </form>
  `;
  root.append(rightsDialog);

  const hiddenReplaceInput = document.createElement('input');
  hiddenReplaceInput.type = 'file';
  hiddenReplaceInput.accept = 'image/png,image/jpeg,image/webp,image/gif,image/avif,image/heic,image/heif,.heic,.avif';
  hiddenReplaceInput.hidden = true;
  root.append(hiddenReplaceInput);
  let replaceTarget = null;

  function updateTopBadge() {
    const refs = getRefs();
    const usedUrls = allBodyImageUrls();
    const activeRefs = refs.filter((r) => usedUrls.has(r.src || (r.assetId ? refPrefix + r.assetId : '')));
    const missingCount = activeRefs.filter((r) => !isMediaRefComplete(r)).length;
    const uploadingCount = [...uploadStates.values()].filter((s) => s.state === 'uploading' || s.state === 'preprocessing').length;
    const total = Math.max(activeRefs.length, usedUrls.size);
    const badge = drawerButton.querySelector('[data-media-count]');
    if (badge) {
      badge.textContent = uploadingCount
        ? `${total} · ↑${uploadingCount}`
        : missingCount
          ? `${total} · !${missingCount}`
          : String(total);
      badge.dataset.warning = String(missingCount > 0);
      badge.dataset.uploading = String(uploadingCount > 0);
    }
  }

  function updateBlockUrl(blockId, gridIndex, nextUrl, patch = {}) {
    const draft = getDraft();
    const block = draft.blocks.find((b) => b.id === blockId);
    if (!block) return null;
    if (block.type === 'image') {
      block.url = nextUrl;
      if (patch.text !== undefined && !block.text) block.text = patch.text;
      if (patch.caption !== undefined && !block.caption) block.caption = patch.caption;
      if (patch.credit !== undefined) block.credit = patch.credit;
      if (patch.creditUrl !== undefined) block.creditUrl = patch.creditUrl;
      return block;
    }
    if (block.type === 'image-grid' && Array.isArray(block.items) && block.items[gridIndex]) {
      block.items[gridIndex].url = nextUrl;
      if (patch.text !== undefined && !block.items[gridIndex].text) block.items[gridIndex].text = patch.text;
      return block;
    }
    return null;
  }

  function registerTempPreview(urlKey, blob) {
    const existing = localPreviews.get(urlKey);
    if (existing) URL.revokeObjectURL(existing);
    const objectUrl = URL.createObjectURL(blob);
    localPreviews.set(urlKey, objectUrl);
    return objectUrl;
  }

  function resolvePreviewSrc(url) {
    if (!url) return '';
    if (localPreviews.has(url)) return localPreviews.get(url);
    return url;
  }

  async function executeUploadJob(tempKey, stateEntry) {
    const owner = getOwner();
    if (!owner || ['guest', 'unverified'].includes(owner)) {
      stateEntry.state = 'failed';
      stateEntry.error = c.loginRequired;
      renderBlocks();
      updateTopBadge();
      return;
    }

    stateEntry.state = 'uploading';
    stateEntry.progress = 3;
    stateEntry.error = '';
    renderBlocks();
    updateTopBadge();

    try {
      const response = await uploadImageWithProgress({
        url: uploadEndpoint(),
        file: stateEntry.file,
        rawBinary: true,
        metadata: {
          declaredMime: stateEntry.file.type,
          width: stateEntry.width || undefined,
          height: stateEntry.height || undefined,
        },
        onProgress: (percent) => {
          stateEntry.progress = percent;
          const bar = root.querySelector(`[data-upload-progress="${CSS.escape(tempKey)}"]`);
          const label = root.querySelector(`[data-upload-label="${CSS.escape(tempKey)}"]`);
          if (bar) bar.style.width = `${percent}%`;
          if (label) label.textContent = c.uploading.replace('{p}', String(percent));
        },
      });
      const asset = response?.asset;
      if (!asset?.id || !asset?.reference) throw new Error('服务端未返回有效媒体引用');

      const reference = asset.reference;
      const previewUrl = localPreviews.get(tempKey) || registerTempPreview(reference, stateEntry.file);
      localPreviews.set(reference, previewUrl);

      const defaultAlt = (stateEntry.originalFile?.name || stateEntry.file.name || '图片')
        .replace(/\.[^.]+$/, '')
        .slice(0, 120);
      const remembered = stateEntry.batchRights || loadLastMediaRights(memoryScope);

      const refRecord = {
        assetId: asset.id,
        alt: defaultAlt,
        caption: '',
        author: remembered?.author || '',
        sourceTitle: remembered?.sourceTitle || '',
        sourceUrl: remembered?.sourceUrl || '',
        rightsBasis: remembered?.rightsBasis || '',
        rightsEvidence: remembered?.rightsEvidence || '',
        syncToGallery: false,
        ...(stateEntry.width && stateEntry.height
          ? { width: stateEntry.width, height: stateEntry.height }
          : {}),
      };
      upsertRef(refRecord);
      updateBlockUrl(stateEntry.blockId, stateEntry.gridIndex, reference, { text: defaultAlt });

      uploadStates.delete(tempKey);
      uploadStates.set(reference, {
        ...stateEntry,
        state: 'staged',
        progress: 100,
        assetId: asset.id,
        reference,
      });

      renderBlocks();
      changed(true);
      updateTopBadge();
    } catch (error) {
      stateEntry.state = 'failed';
      stateEntry.error = error?.message || c.uploadFailed;
      renderBlocks();
      updateTopBadge();
    }
  }

  async function processAndUploadFiles(fileList, { targetBlockId = null, gridBlockId = null, replaceGridIndex = null } = {}) {
    const files = [...(fileList || [])].filter((f) => f instanceof File || f instanceof Blob);
    if (!files.length) return;

    const owner = getOwner();
    if (!owner || ['guest', 'unverified'].includes(owner)) {
      onStatus?.(c.loginRequired);
      return;
    }

    const draft = getDraft();
    checkpoint();
    const batchRights = loadLastMediaRights(memoryScope);
    const jobs = [];

    for (const rawFile of files) {
      const tempKey = `/_pending/${crypto.randomUUID()}`;
      registerTempPreview(tempKey, rawFile);
      let blockId = targetBlockId;
      let gridIndex = replaceGridIndex;

      if (gridBlockId) {
        const grid = draft.blocks.find((b) => b.id === gridBlockId && b.type === 'image-grid');
        if (grid) {
          grid.items ||= [];
          gridIndex = grid.items.length;
          grid.items.push({ url: tempKey, text: rawFile.name.replace(/\.[^.]+$/, ''), caption: '' });
          blockId = grid.id;
        }
      } else if (targetBlockId && replaceGridIndex !== null) {
        updateBlockUrl(targetBlockId, replaceGridIndex, tempKey);
      } else if (targetBlockId && files.length === 1 && draft.blocks.find((b) => b.id === targetBlockId)?.type === 'image') {
        updateBlockUrl(targetBlockId, null, tempKey);
      } else {
        const block = {
          ...newBlock('image'),
          url: tempKey,
          text: (rawFile.name || 'image').replace(/\.[^.]+$/, '').slice(0, 120),
        };
        const anchorId = targetBlockId || getActiveBlockId();
        const anchorIdx = draft.blocks.findIndex((b) => b.id === anchorId);
        const replaceEmpty =
          jobs.length === 0 &&
          anchorIdx >= 0 &&
          draft.blocks[anchorIdx].type === 'paragraph' &&
          !draft.blocks[anchorIdx].text.trim();
        if (replaceEmpty) {
          draft.blocks.splice(anchorIdx, 1, block);
        } else {
          draft.blocks.splice(anchorIdx < 0 ? draft.blocks.length : anchorIdx + 1 + jobs.length, 0, block);
        }
        blockId = block.id;
      }

      const entry = {
        tempKey,
        state: 'preprocessing',
        progress: 0,
        error: '',
        file: rawFile,
        originalFile: rawFile,
        blockId,
        gridIndex,
        batchRights,
        galleryMatch: null,
        oversized: false,
      };
      uploadStates.set(tempKey, entry);
      jobs.push(entry);
    }

    renderBlocks(jobs[0]?.blockId);
    changed(true);
    updateTopBadge();

    // Preprocess in parallel (EXIF GPS strip, format fallback, SHA-256, dimensions)
    const hashesToLookup = [];
    for (const job of jobs) {
      try {
        const info = await preprocessImageFile(job.file, {
          autoStripGps: true,
          autoConvertFormat: true,
          maxBytes: MEDIA_MAX_BYTES,
        });
        job.file = info.file;
        job.sha256 = info.sha256;
        job.width = info.width;
        job.height = info.height;
        job.oversized = info.oversized;
        if (info.strippedGps) onStatus?.(c.gpsStripped);
        if (info.convertedFrom) onStatus?.(c.convertedFormat.replace('{from}', String(info.convertedFrom)));
        if (info.sha256) hashesToLookup.push(info.sha256);
      } catch (error) {
        job.state = 'failed';
        job.error = error?.message || c.uploadFailed;
      }
    }

    // Batch SHA-256 lookup against public gallery
    const galleryMatches = hashesToLookup.length
      ? await lookupPublicGalleryByHashes(galleryApiBase || apiBase, hashesToLookup)
      : new Map();

    for (const job of jobs) {
      if (job.state === 'failed') continue;
      if (job.sha256 && galleryMatches.has(job.sha256)) {
        job.galleryMatch = galleryMatches.get(job.sha256);
      }
      if (job.oversized) {
        job.state = 'oversized';
        job.error = c.oversizedHint.replace('{size}', formatMediaBytes(job.file.size));
        continue;
      }
      void queue.enqueue(() => executeUploadJob(job.tempKey, job));
    }
    renderBlocks();
    updateTopBadge();
  }

  function applyGalleryMatchReuse(urlKey, match) {
    if (!match?.src) return;
    const state = uploadStates.get(urlKey);
    if (!state) return;
    checkpoint();
    const refRecord = {
      galleryId: match.id,
      src: match.src,
      alt: match.title || state.originalFile?.name?.replace(/\.[^.]+$/, '') || '图片',
      caption: '',
      author: match.author || '',
      sourceTitle: match.sourceTitle || '',
      sourceUrl: match.sourceUrl || '',
      rightsBasis: match.rightsBasis || '',
      rightsEvidence: '',
      ...(match.width && match.height ? { width: match.width, height: match.height } : {}),
    };
    upsertRef(refRecord);
    const creditText = [match.author, match.sourceTitle].filter(Boolean).join(' · ');
    updateBlockUrl(state.blockId, state.gridIndex, match.src, {
      text: refRecord.alt,
      credit: creditText,
      creditUrl: match.sourceUrl || '',
    });
    uploadStates.delete(urlKey);
    renderBlocks(state.blockId);
    changed(true);
    updateTopBadge();
  }

  async function compressAndRetryOversized(urlKey) {
    const state = uploadStates.get(urlKey);
    if (!state?.file) return;
    state.state = 'preprocessing';
    state.error = '';
    renderBlocks();
    try {
      const res = await compressOversizedImage(state.file, { maxBytes: MEDIA_MAX_BYTES });
      state.file = res.file;
      state.oversized = false;
      if (res.width && res.height) {
        state.width = res.width;
        state.height = res.height;
      }
      registerTempPreview(urlKey, res.file);
      void queue.enqueue(() => executeUploadJob(urlKey, state));
    } catch (error) {
      state.state = 'failed';
      state.error = error?.message || c.uploadFailed;
      renderBlocks();
    }
  }

  async function openQuickImageAdjust(urlKey, blockId, gridIndex = null) {
    const state = uploadStates.get(urlKey);
    let sourceFile = state?.originalFile || state?.file || null;
    if (!sourceFile) {
      const previewUrl = resolvePreviewSrc(urlKey);
      if (previewUrl) {
        try {
          const res = await fetch(previewUrl, { credentials: 'include' });
          if (res.ok) {
            const blob = await res.blob();
            sourceFile = new File([blob], 'image.' + (blob.type.split('/')[1] || 'png'), { type: blob.type || 'image/png' });
          }
        } catch {}
      }
    }
    if (!sourceFile) {
      onStatus?.('暂无法读取该图片原文件进行编辑，请重新选择本地图片。');
      return;
    }
    const edited = await openMediaImageEditor(sourceFile, { locale, mountParent: root });
    if (!edited?.edited || !edited.file) return;
    await processAndUploadFiles([edited.file], { targetBlockId: blockId, replaceGridIndex: gridIndex });
  }

  // Rights Modal
  function openRightsModal(url, { blockId = null, gridIndex = null } = {}) {
    const form = rightsDialog.querySelector('[data-rights-form]');
    const existing = findRefByUrl(url) || {};
    const draft = getDraft();
    const block = blockId ? draft.blocks.find((b) => b.id === blockId) : null;
    const item = block?.type === 'image-grid' && gridIndex != null ? block.items?.[gridIndex] : block;
    currentRightsTarget = { url, blockId, gridIndex, existing };

    const img = rightsDialog.querySelector('[data-rights-img]');
    const previewSrc = resolvePreviewSrc(url);
    if (previewSrc && !previewSrc.startsWith('/_private/')) {
      img.src = previewSrc;
      img.hidden = false;
    } else {
      img.hidden = true;
    }

    const isReusedGallery = Boolean(existing.galleryId);
    form.elements.alt.value = existing.alt || item?.text || '';
    form.elements.caption.value = existing.caption || item?.caption || '';
    form.elements.author.value = existing.author || '';
    form.elements.sourceTitle.value = existing.sourceTitle || '';
    form.elements.sourceUrl.value = existing.sourceUrl || '';
    form.elements.rightsBasis.value = existing.rightsBasis || '';
    form.elements.rightsEvidence.value = existing.rightsEvidence || '';
    form.elements.syncToGallery.checked = existing.syncToGallery === true;
    form.elements.syncToGallery.disabled = isReusedGallery;
    for (const name of ['author', 'sourceTitle', 'sourceUrl', 'rightsEvidence']) {
      form.elements[name].readOnly = isReusedGallery;
    }
    form.elements.rightsBasis.disabled = isReusedGallery;

    const toggleEvidence = () => {
      const isAuth = form.elements.rightsBasis.value === 'authorized';
      rightsDialog.querySelector('[data-rights-evidence-wrap]').hidden = !isAuth;
      form.elements.rightsEvidence.required = !isReusedGallery && isAuth;
      form.elements.sourceUrl.required = !isReusedGallery && form.elements.rightsBasis.value === 'official';
    };
    form.elements.rightsBasis.onchange = toggleEvidence;
    toggleEvidence();

    const last = loadLastMediaRights(memoryScope);
    const reuseBtn = rightsDialog.querySelector('[data-rights-reuse-last]');
    reuseBtn.hidden = isReusedGallery || !last;
    rightsDialog.querySelector('[data-rights-status]').textContent = '';
    openEditorPopover(root, rightsDialog);
    form.elements.alt.focus();
  }

  rightsDialog.querySelectorAll('[data-rights-close]').forEach((btn) =>
    btn.addEventListener('click', () => rightsDialog.close()),
  );
  rightsDialog.querySelectorAll('[data-rights-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const form = rightsDialog.querySelector('[data-rights-form]');
      const draft = getDraft();
      const preset = buildMediaRightsPreset(btn.dataset.rightsPreset, {
        locale,
        authorName: getAuthorName?.() || '',
        documentTitle: draft.meta?.title || draft.meta?.name || '',
      });
      for (const [k, v] of Object.entries(preset)) {
        if (form.elements[k] && !form.elements[k].readOnly && !form.elements[k].disabled) {
          form.elements[k].value = v;
        }
      }
      form.elements.rightsBasis.dispatchEvent(new Event('change'));
    });
  });
  rightsDialog.querySelector('[data-rights-reuse-last]').addEventListener('click', () => {
    const last = loadLastMediaRights(memoryScope);
    if (!last) return;
    const form = rightsDialog.querySelector('[data-rights-form]');
    for (const k of ['author', 'sourceTitle', 'sourceUrl', 'rightsBasis', 'rightsEvidence']) {
      if (form.elements[k] && !form.elements[k].readOnly && !form.elements[k].disabled) {
        form.elements[k].value = last[k] || '';
      }
    }
    form.elements.rightsBasis.dispatchEvent(new Event('change'));
  });
  rightsDialog.querySelector('[data-rights-batch-apply]').addEventListener('click', () => {
    const form = rightsDialog.querySelector('[data-rights-form]');
    const sourceMeta = {
      author: form.elements.author.value.trim(),
      sourceTitle: form.elements.sourceTitle.value.trim(),
      sourceUrl: form.elements.sourceUrl.value.trim(),
      rightsBasis: form.elements.rightsBasis.value.trim(),
      rightsEvidence: form.elements.rightsEvidence.value.trim(),
    };
    if (!sourceMeta.author && !sourceMeta.sourceTitle && !sourceMeta.rightsBasis) return;
    let count = 0;
    const refs = getRefs().map((ref) => {
      if (ref.galleryId || ref.src) return ref;
      if (!ref.author || !ref.sourceTitle || !ref.rightsBasis) {
        count += 1;
        return {
          ...ref,
          author: ref.author || sourceMeta.author,
          sourceTitle: ref.sourceTitle || sourceMeta.sourceTitle,
          sourceUrl: ref.sourceUrl || sourceMeta.sourceUrl,
          rightsBasis: ref.rightsBasis || sourceMeta.rightsBasis,
          rightsEvidence: ref.rightsEvidence || sourceMeta.rightsEvidence,
        };
      }
      return ref;
    });
    setRefs(refs);
    rememberLastMediaRights(memoryScope, sourceMeta);
    rightsDialog.querySelector('[data-rights-status]').textContent = c.batchApplied.replace('{n}', String(count));
    changed(true);
    updateTopBadge();
    if (drawerDialog.open) renderDrawer();
  });

  rightsDialog.querySelector('[data-rights-form]').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!currentRightsTarget) return;
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const { url, blockId, gridIndex, existing } = currentRightsTarget;
    const assetId = url.startsWith(refPrefix) ? url.slice(refPrefix.length) : existing.assetId;
    const nextRef = {
      ...existing,
      ...(assetId ? { assetId } : {}),
      ...(!assetId && url.startsWith('http') ? { src: url } : {}),
      alt: form.elements.alt.value.trim(),
      caption: form.elements.caption.value.trim(),
      author: form.elements.author.value.trim(),
      sourceTitle: form.elements.sourceTitle.value.trim(),
      sourceUrl: form.elements.sourceUrl.value.trim(),
      rightsBasis: form.elements.rightsBasis.value.trim(),
      rightsEvidence: form.elements.rightsEvidence.value.trim(),
      syncToGallery: form.elements.syncToGallery.checked,
    };
    checkpoint();
    if (nextRef.assetId || nextRef.galleryId) {
      upsertRef(nextRef);
    }
    if (!existing.galleryId) rememberLastMediaRights(memoryScope, nextRef);

    // Sync alt, caption, and optional structured credit back to the block
    const draft = getDraft();
    const syncCredit = form.elements.syncCredit.checked;
    const creditText = syncCredit ? [nextRef.author, nextRef.sourceTitle].filter(Boolean).join(' · ') : '';
    const applyToBlock = (b) => {
      if (b.type === 'image' && b.url === url) {
        b.text = nextRef.alt;
        b.caption = nextRef.caption;
        if (syncCredit) {
          b.credit = creditText;
          b.creditUrl = nextRef.sourceUrl || '';
        }
      } else if (b.type === 'image-grid') {
        for (const item of b.items || []) {
          if (item.url === url) {
            item.text = nextRef.alt;
            item.caption = nextRef.caption;
          }
        }
      }
    };
    if (blockId) {
      const target = draft.blocks.find((b) => b.id === blockId);
      if (target) applyToBlock(target);
    } else {
      draft.blocks.forEach(applyToBlock);
    }

    renderBlocks();
    changed(true);
    updateTopBadge();
    rightsDialog.close();
    if (drawerDialog.open) renderDrawer();
  });

  // Media Drawer rendering
  function renderDrawer() {
    const list = drawerDialog.querySelector('[data-drawer-list]');
    const summaryEl = drawerDialog.querySelector('[data-drawer-summary]');
    const usedUrls = allBodyImageUrls();
    const refs = getRefs();
    const draft = getDraft();

    // Collect every image across blocks + refs
    const items = [];
    const seen = new Set();
    for (const block of draft.blocks || []) {
      if (block.type === 'image' && block.url && !seen.has(block.url)) {
        seen.add(block.url);
        items.push({ url: block.url, blockId: block.id, gridIndex: null, ref: findRefByUrl(block.url), alt: block.text, inBody: true });
      }
      if (block.type === 'image-grid') {
        (block.items || []).forEach((it, idx) => {
          if (it.url && !seen.has(it.url)) {
            seen.add(it.url);
            items.push({ url: it.url, blockId: block.id, gridIndex: idx, ref: findRefByUrl(it.url), alt: it.text, inBody: true });
          }
        });
      }
    }
    for (const ref of refs) {
      const url = ref.src || (ref.assetId ? refPrefix + ref.assetId : '');
      if (url && !seen.has(url)) {
        seen.add(url);
        items.push({ url, blockId: null, gridIndex: null, ref, alt: ref.alt, inBody: usedUrls.has(url) });
      }
    }

    const missingTotal = items.filter((it) => it.inBody && it.ref && !isMediaRefComplete(it.ref)).length;
    summaryEl.textContent = missingTotal ? c.missingSummary.replace('{n}', String(missingTotal)) : c.allReady;
    summaryEl.dataset.warning = String(missingTotal > 0);

    if (!items.length) {
      list.innerHTML = `<p class="ve-hint">${escapeHtml(c.emptyList)}</p>`;
      return;
    }

    list.innerHTML = items
      .map((item) => {
        const ref = item.ref;
        const isPrivate = item.url.startsWith(refPrefix);
        const missing = ref ? missingMediaRefFields(ref, { locale }) : [];
        const statusLabel = !item.inBody
          ? c.statusOrphan
          : ref?.galleryId
            ? c.statusGallery
            : isPrivate
              ? c.statusPrivate
              : c.statusPublic;
        const badgeClass = !item.inBody
          ? 'is-orphan'
          : missing.length
            ? 'is-missing'
            : ref?.galleryId
              ? 'is-gallery'
              : 'is-ready';
        const preview = resolvePreviewSrc(item.url);
        const dims = ref?.width && ref?.height ? `${ref.width}×${ref.height}` : '';
        const sourceSummary = [ref?.author, ref?.sourceTitle].filter(Boolean).join(' · ') || '—';
        return `
          <article class="ve-media-drawer-card" data-drawer-url="${escapeHtml(item.url)}" data-drawer-block="${escapeHtml(item.blockId || '')}">
            <div class="ve-media-drawer-thumb">
              ${preview && !preview.startsWith('/_private/') ? `<img src="${escapeHtml(preview)}" alt="" loading="lazy"/>` : `<img data-article-reference="${escapeHtml(item.url)}" alt="" loading="lazy"/>`}
            </div>
            <div class="ve-media-drawer-info">
              <div class="ve-media-drawer-badges">
                <span class="ve-media-pill ${badgeClass}">${escapeHtml(statusLabel)}</span>
                ${missing.length ? `<span class="ve-media-pill is-missing">${escapeHtml(c.missingBadge)}：${escapeHtml(formatMissingMediaFields(missing, locale).join('、'))}</span>` : `<span class="ve-media-pill is-ready">${escapeHtml(c.completeBadge)}</span>`}
                ${dims ? `<small>${escapeHtml(dims)}</small>` : ''}
              </div>
              <strong>${escapeHtml(ref?.alt || item.alt || item.url.slice(-24))}</strong>
              <small>${escapeHtml(sourceSummary)}</small>
              ${
                isPrivate && ref
                  ? `<label class="ve-check ve-media-sync-toggle"><input type="checkbox" data-drawer-sync="${escapeHtml(ref.assetId || '')}" ${ref.syncToGallery ? 'checked' : ''} /><span>${escapeHtml(c.syncGalleryLabel)}</span></label>`
                  : ''
              }
              <div class="ve-row-tools">
                <button type="button" data-drawer-edit-rights="${escapeHtml(item.url)}">${escapeHtml(c.editRights)}</button>
                <button type="button" data-drawer-adjust="${escapeHtml(item.url)}">${escapeHtml(c.editImage)}</button>
                ${item.blockId ? `<button type="button" data-drawer-locate="${escapeHtml(item.blockId)}">${escapeHtml(c.locate)}</button>` : `<button type="button" data-drawer-reinsert="${escapeHtml(item.url)}">${escapeHtml(c.reinsert)}</button><button type="button" data-drawer-clean="${escapeHtml(item.url)}">${escapeHtml(c.cleanOrphan)}</button>`}
                ${!articleMode ? `<button type="button" data-drawer-cover="${escapeHtml(item.url)}">${escapeHtml(c.setCover)}</button>` : ''}
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  drawerButton.addEventListener('click', () => {
    renderDrawer();
    openEditorPopover(root, drawerDialog);
  });
  drawerDialog.querySelectorAll('[data-drawer-close]').forEach((btn) =>
    btn.addEventListener('click', () => drawerDialog.close()),
  );
  drawerDialog.querySelector('[data-drawer-library]').addEventListener('click', () => {
    drawerDialog.close();
    openSharedLibrary?.();
  });
  drawerDialog.querySelector('[data-drawer-file-input]').addEventListener('change', (event) => {
    const chosen = [...(event.target.files || [])];
    event.target.value = '';
    if (chosen.length) {
      drawerDialog.close();
      void processAndUploadFiles(chosen);
    }
  });
  drawerDialog.addEventListener('change', (event) => {
    const syncToggle = event.target.closest?.('[data-drawer-sync]');
    if (!syncToggle) return;
    const assetId = syncToggle.dataset.drawerSync;
    const refs = getRefs().map((r) => (r.assetId === assetId ? { ...r, syncToGallery: syncToggle.checked } : r));
    setRefs(refs);
    changed(true);
  });
  drawerDialog.addEventListener('click', (event) => {
    const btn = event.target.closest('button');
    if (!btn) return;
    if (btn.dataset.drawerEditRights) {
      const card = btn.closest('[data-drawer-url]');
      openRightsModal(btn.dataset.drawerEditRights, { blockId: card?.dataset.drawerBlock || null });
      return;
    }
    if (btn.dataset.drawerAdjust) {
      const card = btn.closest('[data-drawer-url]');
      drawerDialog.close();
      void openQuickImageAdjust(btn.dataset.drawerAdjust, card?.dataset.drawerBlock || null);
      return;
    }
    if (btn.dataset.drawerLocate) {
      drawerDialog.close();
      selectBlock?.(btn.dataset.drawerLocate, { scroll: true });
      return;
    }
    if (btn.dataset.drawerReinsert) {
      const url = btn.dataset.drawerReinsert;
      const ref = findRefByUrl(url);
      const draft = getDraft();
      checkpoint();
      const block = { ...newBlock('image'), url, text: ref?.alt || '', caption: ref?.caption || '' };
      draft.blocks.push(block);
      renderBlocks(block.id);
      changed(true);
      updateTopBadge();
      renderDrawer();
      return;
    }
    if (btn.dataset.drawerClean) {
      const url = btn.dataset.drawerClean;
      const assetId = url.startsWith(refPrefix) ? url.slice(refPrefix.length) : null;
      setRefs(getRefs().filter((r) => (assetId ? r.assetId !== assetId : r.src !== url)));
      changed(true);
      updateTopBadge();
      renderDrawer();
      return;
    }
    if (btn.dataset.drawerCover) {
      setCoverImage?.(btn.dataset.drawerCover);
      drawerDialog.close();
    }
  });

  // Canvas drag overlay for multi-file drop
  let dragDepth = 0;
  const canvas = root.querySelector('#ve-canvas');
  if (canvas) {
    canvas.addEventListener('dragenter', (event) => {
      if (!event.dataTransfer?.types?.includes('Files')) return;
      dragDepth += 1;
      dropOverlay.hidden = false;
    });
    canvas.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) dropOverlay.hidden = true;
    });
    canvas.addEventListener('drop', () => {
      dragDepth = 0;
      dropOverlay.hidden = true;
    });
  }

  // Hidden file input for replace or add-to-grid
  hiddenReplaceInput.addEventListener('change', (event) => {
    const files = [...(event.target.files || [])];
    event.target.value = '';
    if (!files.length || !replaceTarget) return;
    const t = replaceTarget;
    replaceTarget = null;
    void processAndUploadFiles(files, t);
  });

  // Render inline interactive image block card inside the visual canvas
  function renderImageCanvasBlock(b, index, totalBlocks) {
    const draft = getDraft();
    const state = uploadStates.get(b.url);
    const ref = findRefByUrl(b.url);
    const missing = ref ? missingMediaRefFields(ref, { locale }) : [];
    const isPrivate = b.url?.startsWith(refPrefix);
    const isPending = b.url?.startsWith('/_pending/');
    const previewSrc = resolvePreviewSrc(b.url);
    const nextBlock = draft.blocks?.[index + 1];
    const canMergeNext = nextBlock?.type === 'image' && Boolean(b.url) && Boolean(nextBlock.url);
    const size = ['compact', 'wide', 'float-right'].includes(b.size) ? b.size : 'default';

    const rightsPill =
      ref?.galleryId
        ? `<button type="button" class="ve-media-pill is-gallery" data-img-rights="${escapeHtml(b.id)}">${escapeHtml(c.statusGallery)}</button>`
        : isPrivate || ref
          ? `<button type="button" class="ve-media-pill ${missing.length ? 'is-missing' : 'is-ready'}" data-img-rights="${escapeHtml(b.id)}">${escapeHtml(missing.length ? c.missingBadge : c.completeBadge)}</button>`
          : `<button type="button" class="ve-media-pill" data-img-rights="${escapeHtml(b.id)}">${escapeHtml(c.editRights)}</button>`;

    const progressOverlay =
      state && (state.state === 'uploading' || state.state === 'preprocessing')
        ? `<div class="ve-img-progress"><div class="ve-img-progress-bar"><span data-upload-progress="${escapeHtml(b.url)}" style="width:${state.progress || 8}%"></span></div><small data-upload-label="${escapeHtml(b.url)}">${escapeHtml(c.uploading.replace('{p}', String(state.progress || 0)))}</small></div>`
        : state?.state === 'oversized'
          ? `<div class="ve-img-alert"><span>${escapeHtml(state.error)}</span><button type="button" data-img-compress="${escapeHtml(b.url)}">${escapeHtml(c.compressNow)}</button></div>`
          : state?.state === 'failed'
            ? `<div class="ve-img-alert is-error"><span>${escapeHtml(state.error || c.uploadFailed)}</span><button type="button" data-img-retry="${escapeHtml(b.url)}">${escapeHtml(c.retry)}</button></div>`
            : '';

    const galleryHitBanner = state?.galleryMatch
      ? `<div class="ve-img-dedup-banner"><span>✨ ${escapeHtml(c.galleryHit.replace('{meta}', [state.galleryMatch.author, state.galleryMatch.sourceTitle].filter(Boolean).join(' · ') || state.galleryMatch.title))}</span><button type="button" data-img-reuse-hit="${escapeHtml(b.url)}">${escapeHtml(c.galleryHitUse)}</button></div>`
      : '';

    const imgTag =
      b.url && safeUrl(b.url)
        ? isPrivate && !localPreviews.has(b.url)
          ? `<img data-article-reference="${escapeHtml(b.url)}" alt="${escapeHtml(b.text || '')}" />`
          : `<img src="${escapeHtml(previewSrc)}" alt="${escapeHtml(b.text || '')}" />`
        : `<button type="button" class="ve-img-empty-pick" data-img-replace="${escapeHtml(b.id)}">+ ${escapeHtml(c.uploadMore)}</button>`;

    return `
      <div class="ve-image-card ve-image-card--${escapeHtml(size)}" data-image-card="${escapeHtml(b.id)}">
        <div class="ve-image-card-bar" role="toolbar">
          <div class="ve-image-size-group">
            ${[
              ['compact', c.sizeCompact],
              ['default', c.sizeDefault],
              ['wide', c.sizeWide],
              ['float-right', c.sizeFloat],
            ]
              .map(
                ([val, label]) =>
                  `<button type="button" data-img-size="${escapeHtml(b.id)}:${val}" aria-pressed="${String(size === val)}">${escapeHtml(label)}</button>`,
              )
              .join('')}
          </div>
          <div class="ve-image-action-group">
            ${rightsPill}
            ${b.url && !isPending ? `<button type="button" data-img-adjust="${escapeHtml(b.id)}">${escapeHtml(c.editImage)}</button>` : ''}
            <button type="button" data-img-replace="${escapeHtml(b.id)}">${escapeHtml(c.replaceImage)}</button>
            ${canMergeNext ? `<button type="button" data-img-merge-next="${escapeHtml(b.id)}">${escapeHtml(c.mergeGrid)}</button>` : ''}
            ${!articleMode && b.url && !isPending ? `<button type="button" data-img-cover="${escapeHtml(b.id)}">${escapeHtml(c.setCover)}</button>` : ''}
          </div>
        </div>
        ${galleryHitBanner}
        <div class="ve-image-card-stage">
          ${imgTag}
          ${progressOverlay}
        </div>
        <div class="ve-image-card-footer">
          <input class="ve-image-inline-caption" data-img-inline-caption="${escapeHtml(b.id)}" value="${escapeHtml(b.caption || '')}" placeholder="${escapeHtml(c.captionPlaceholder)}" aria-label="${escapeHtml(c.captionLabel)}" />
          <input class="ve-image-inline-credit" data-img-inline-credit="${escapeHtml(b.id)}" value="${escapeHtml(b.credit || '')}" placeholder="${escapeHtml(c.creditPlaceholder)}" aria-label="${escapeHtml(c.creditPlaceholder)}" />
        </div>
      </div>
    `;
  }

  function renderImageGridCanvasBlock(b) {
    const cols = Math.max(2, Math.min(4, Number(b.cols) || 2));
    const items = Array.isArray(b.items) ? b.items : [];
    return `
      <div class="ve-image-grid-card" data-grid-card="${escapeHtml(b.id)}">
        <div class="ve-image-card-bar" role="toolbar">
          <div class="ve-image-size-group">
            ${[2, 3, 4]
              .map(
                (n) =>
                  `<button type="button" data-grid-cols="${escapeHtml(b.id)}:${n}" aria-pressed="${String(cols === n)}">${n} 列</button>`,
              )
              .join('')}
          </div>
          <div class="ve-image-action-group">
            <button type="button" data-grid-add="${escapeHtml(b.id)}">${escapeHtml(c.addToGrid)}</button>
            <button type="button" data-grid-split="${escapeHtml(b.id)}">${escapeHtml(c.splitGrid)}</button>
          </div>
        </div>
        <div class="ve-image-grid-canvas ve-image-grid-canvas--cols-${cols}">
          ${items
            .map((item, idx) => {
              const isPrivate = item.url?.startsWith(refPrefix);
              const previewSrc = resolvePreviewSrc(item.url);
              const imgTag =
                isPrivate && !localPreviews.has(item.url)
                  ? `<img data-article-reference="${escapeHtml(item.url)}" alt="${escapeHtml(item.text || '')}" />`
                  : `<img src="${escapeHtml(previewSrc)}" alt="${escapeHtml(item.text || '')}" />`;
              return `
                <figure class="ve-grid-cell">
                  <div class="ve-grid-cell-tools">
                    <button type="button" data-grid-move="${escapeHtml(b.id)}:${idx}:-1" ${idx === 0 ? 'disabled' : ''}>←</button>
                    <button type="button" data-grid-move="${escapeHtml(b.id)}:${idx}:1" ${idx === items.length - 1 ? 'disabled' : ''}>→</button>
                    <button type="button" data-grid-rights="${escapeHtml(b.id)}:${idx}">${escapeHtml(c.editRights)}</button>
                    <button type="button" data-grid-remove="${escapeHtml(b.id)}:${idx}">✕</button>
                  </div>
                  ${imgTag}
                  <input data-grid-item-caption="${escapeHtml(b.id)}:${idx}" value="${escapeHtml(item.caption || '')}" placeholder="${escapeHtml(c.captionPlaceholder)}" />
                </figure>
              `;
            })
            .join('')}
        </div>
        <input class="ve-image-inline-caption" data-grid-caption="${escapeHtml(b.id)}" value="${escapeHtml(b.caption || '')}" placeholder="${escapeHtml(c.gridCaptionPlaceholder)}" />
      </div>
    `;
  }

  // Event delegation for inline image & image-grid interactions inside the canvas
  root.addEventListener('input', (event) => {
    const el = event.target;
    if (!(el instanceof HTMLElement)) return;
    const draft = getDraft();
    if (el.dataset.imgInlineCaption) {
      const b = draft.blocks.find((x) => x.id === el.dataset.imgInlineCaption);
      if (b) {
        b.caption = el.value;
        changed();
      }
      return;
    }
    if (el.dataset.imgInlineCredit) {
      const b = draft.blocks.find((x) => x.id === el.dataset.imgInlineCredit);
      if (b) {
        b.credit = el.value;
        changed();
      }
      return;
    }
    if (el.dataset.gridCaption) {
      const b = draft.blocks.find((x) => x.id === el.dataset.gridCaption);
      if (b) {
        b.caption = el.value;
        changed();
      }
      return;
    }
    if (el.dataset.gridItemCaption) {
      const [id, idx] = el.dataset.gridItemCaption.split(':');
      const b = draft.blocks.find((x) => x.id === id);
      if (b?.items?.[Number(idx)]) {
        b.items[Number(idx)].caption = el.value;
        changed();
      }
    }
  });

  root.addEventListener('click', (event) => {
    const btn = event.target.closest('button');
    if (!btn) return;
    const draft = getDraft();

    if (btn.dataset.imgSize) {
      const [id, size] = btn.dataset.imgSize.split(':');
      const b = draft.blocks.find((x) => x.id === id);
      if (b) {
        checkpoint();
        b.size = size;
        renderBlocks(b.id);
        changed(true);
      }
      return;
    }
    if (btn.dataset.imgRights) {
      const b = draft.blocks.find((x) => x.id === btn.dataset.imgRights);
      if (b?.url) openRightsModal(b.url, { blockId: b.id });
      return;
    }
    if (btn.dataset.imgAdjust) {
      const b = draft.blocks.find((x) => x.id === btn.dataset.imgAdjust);
      if (b?.url) void openQuickImageAdjust(b.url, b.id);
      return;
    }
    if (btn.dataset.imgReplace) {
      replaceTarget = { targetBlockId: btn.dataset.imgReplace };
      hiddenReplaceInput.multiple = false;
      hiddenReplaceInput.click();
      return;
    }
    if (btn.dataset.imgCover) {
      const b = draft.blocks.find((x) => x.id === btn.dataset.imgCover);
      if (b?.url) setCoverImage?.(b.url);
      return;
    }
    if (btn.dataset.imgCompress) {
      void compressAndRetryOversized(btn.dataset.imgCompress);
      return;
    }
    if (btn.dataset.imgRetry) {
      const state = uploadStates.get(btn.dataset.imgRetry);
      if (state) void queue.enqueue(() => executeUploadJob(btn.dataset.imgRetry, state));
      return;
    }
    if (btn.dataset.imgReuseHit) {
      const state = uploadStates.get(btn.dataset.imgReuseHit);
      if (state?.galleryMatch) applyGalleryMatchReuse(btn.dataset.imgReuseHit, state.galleryMatch);
      return;
    }
    if (btn.dataset.imgMergeNext) {
      const idx = draft.blocks.findIndex((x) => x.id === btn.dataset.imgMergeNext);
      const a = draft.blocks[idx];
      const b = draft.blocks[idx + 1];
      if (a?.type === 'image' && b?.type === 'image') {
        checkpoint();
        const grid = {
          ...newBlock('image-grid'),
          cols: 2,
          caption: '',
          items: [
            { url: a.url, text: a.text || '', caption: a.caption || '' },
            { url: b.url, text: b.text || '', caption: b.caption || '' },
          ],
        };
        draft.blocks.splice(idx, 2, grid);
        renderBlocks(grid.id);
        changed(true);
      }
      return;
    }
    if (btn.dataset.gridCols) {
      const [id, cols] = btn.dataset.gridCols.split(':');
      const b = draft.blocks.find((x) => x.id === id);
      if (b) {
        checkpoint();
        b.cols = Number(cols);
        renderBlocks(b.id);
        changed(true);
      }
      return;
    }
    if (btn.dataset.gridAdd) {
      replaceTarget = { gridBlockId: btn.dataset.gridAdd };
      hiddenReplaceInput.multiple = true;
      hiddenReplaceInput.click();
      return;
    }
    if (btn.dataset.gridSplit) {
      const idx = draft.blocks.findIndex((x) => x.id === btn.dataset.gridSplit);
      const grid = draft.blocks[idx];
      if (grid?.type === 'image-grid') {
        checkpoint();
        const singles = (grid.items || []).map((it) => ({
          ...newBlock('image'),
          url: it.url,
          text: it.text || '',
          caption: it.caption || '',
        }));
        draft.blocks.splice(idx, 1, ...(singles.length ? singles : [newBlock('paragraph')]));
        renderBlocks(singles[0]?.id);
        changed(true);
      }
      return;
    }
    if (btn.dataset.gridMove) {
      const [id, rawIdx, rawDir] = btn.dataset.gridMove.split(':');
      const b = draft.blocks.find((x) => x.id === id);
      const i = Number(rawIdx);
      const j = i + Number(rawDir);
      if (b?.items?.[i] && b.items[j]) {
        checkpoint();
        [b.items[i], b.items[j]] = [b.items[j], b.items[i]];
        renderBlocks(b.id);
        changed(true);
      }
      return;
    }
    if (btn.dataset.gridRights) {
      const [id, rawIdx] = btn.dataset.gridRights.split(':');
      const b = draft.blocks.find((x) => x.id === id);
      const it = b?.items?.[Number(rawIdx)];
      if (it?.url) openRightsModal(it.url, { blockId: b.id, gridIndex: Number(rawIdx) });
      return;
    }
    if (btn.dataset.gridRemove) {
      const [id, rawIdx] = btn.dataset.gridRemove.split(':');
      const b = draft.blocks.find((x) => x.id === id);
      if (b?.items) {
        checkpoint();
        b.items.splice(Number(rawIdx), 1);
        renderBlocks(b.id);
        changed(true);
      }
    }
  });

  function validateBeforeSubmit() {
    const uploading = [...uploadStates.values()].some(
      (s) => s.state === 'uploading' || s.state === 'preprocessing',
    );
    if (uploading) {
      onStatus?.(c.pendingUploadWarn);
      return { ok: false, message: c.pendingUploadWarn };
    }
    const usedUrls = allBodyImageUrls();
    const refs = getRefs().filter((r) => usedUrls.has(r.src || (r.assetId ? refPrefix + r.assetId : '')));
    const incomplete = refs.filter((r) => !isMediaRefComplete(r));
    if (incomplete.length) {
      const msg = c.missingRightsWarn.replace('{n}', String(incomplete.length));
      onStatus?.(msg);
      renderDrawer();
      openEditorPopover(root, drawerDialog);
      return { ok: false, message: msg };
    }
    return { ok: true, mediaRefs: refs };
  }

  function registerPublicGalleryInsert(item) {
    if (!item?.src) return null;
    const refRecord = {
      galleryId: item.id,
      src: item.src,
      alt: item.title || item.id,
      caption: '',
      author: item.author || '',
      sourceTitle: item.sourceTitle || '',
      sourceUrl: item.sourceUrl || '',
      rightsBasis: item.rightsBasis || '',
      rightsEvidence: '',
      ...(Number.isInteger(item.width) && Number.isInteger(item.height)
        ? { width: item.width, height: item.height }
        : {}),
    };
    upsertRef(refRecord);
    updateTopBadge();
    return refRecord;
  }

  function dispose() {
    for (const url of localPreviews.values()) URL.revokeObjectURL(url);
    localPreviews.clear();
  }

  updateTopBadge();

  return {
    handleFiles: processAndUploadFiles,
    renderImageCanvasBlock,
    renderImageGridCanvasBlock,
    openDrawer: () => {
      renderDrawer();
      openEditorPopover(root, drawerDialog);
    },
    openRightsModal,
    registerPublicGalleryInsert,
    validateBeforeSubmit,
    getActiveMediaRefs: () => {
      const usedUrls = allBodyImageUrls();
      return getRefs().filter((r) => usedUrls.has(r.src || (r.assetId ? refPrefix + r.assetId : '')));
    },
    updateTopBadge,
    dispose,
  };
}

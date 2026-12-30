// High-performance Three.js 3D Physical Hardcover Observer Passport Stage
// with Splatoon-3-Locker-style direct on-book sticker selection & 60fps surface dragging!
// - Base-layer cache + 2ms sticker compositing onto live display canvases (zero texture thrashing during drags)
// - ZERO idle GPU/CPU drain: On-demand render loop pauses rAF completely whenever stationary
// - Analytic SDF dual-layer soft drop-shadow + physical 3D swallowtail bookmark ribbon
// - Smooth camera view-offset adaptation when the right-side Studio Inspector opens

import * as THREE from 'three';
import { resolveCoverPalette } from '../../lib/observerPassport3dData.mjs';
import { compositeExportFrame } from './backdrop.js';
import {
  PAGE_H,
  PAGE_W,
  createBookmarkRibbonCanvas,
  createDieCutStickerCanvas,
  createHelloNameStickerCanvas,
  createLeatherBumpCanvas,
  createPostcardStickerCanvas,
  renderCoverCanvas,
  renderSpreadCanvases,
} from './pageRenderer.js';
import {
  compositeSurfaceStickers,
  hitTestPlacedSticker,
  hitTestSelectedGizmo,
} from './stickerRenderer.js';

const BOOK_W = 2.62;
const BOOK_H = 3.6;
const SEG_X = 24;
const SEG_Y = 6;
const LEAF_THICKNESS = 0.014;
const COVER_EXTRA_Z = 0.024;
const COVER_OVERHANG = 0.032;

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function makeCanvasTexture(canvas, { srgb = true, anisotropy = 4 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = anisotropy;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createDisplayCanvas() {
  const c = document.createElement('canvas');
  c.width = PAGE_W;
  c.height = PAGE_H;
  return c;
}

function createPlaceholderPageCanvas() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 88;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f4f0e6';
    ctx.fillRect(0, 0, 64, 88);
  }
  return c;
}

function createSoftBookShadowTexture() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d');
  if (!ctx) return makeCanvasTexture(c);

  const img = ctx.createImageData(S, S);
  const data = img.data;
  const bx = 82;
  const by = 86;
  const radius = 18;

  for (let py = 0; py < S; py++) {
    const dy = Math.abs(py - S * 0.5) - (by - radius);
    for (let px = 0; px < S; px++) {
      const dx = Math.abs(px - S * 0.5) - (bx - radius);
      const outX = Math.max(dx, 0);
      const outY = Math.max(dy, 0);
      const dist = Math.hypot(outX, outY) + Math.min(Math.max(dx, dy), 0) - radius;

      const dPos = Math.max(0, dist);
      const contact = Math.exp(-dPos * 0.24) * 0.32;
      const t = Math.max(0, Math.min(1, 1 - dPos / 44));
      const smooth = t * t * (3 - 2 * t);
      const ambient = smooth * smooth * 0.22;
      const alpha = dist <= 0 ? 0.46 : Math.min(0.46, contact + ambient);

      const idx = (py * S + px) * 4;
      data[idx] = 6;
      data[idx + 1] = 14;
      data[idx + 2] = 12;
      data[idx + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return makeCanvasTexture(c);
}

function buildPagePlane(width, height, isBackFace) {
  const geom = new THREE.PlaneGeometry(width, height, SEG_X, SEG_Y);
  geom.translate(width / 2, 0, 0);

  if (isBackFace) {
    const idx = geom.getIndex();
    if (idx) {
      const arr = idx.array;
      for (let i = 0; i < arr.length; i += 3) {
        const tmp = arr[i + 1];
        arr[i + 1] = arr[i + 2];
        arr[i + 2] = tmp;
      }
      idx.needsUpdate = true;
    }
    const uv = geom.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      uv.setX(i, 1 - uv.getX(i));
    }
    uv.needsUpdate = true;
    geom.computeVertexNormals();
  }

  const pos = geom.getAttribute('position');
  const restX = new Float32Array(pos.count);
  const restY = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    restX[i] = pos.getX(i);
    restY[i] = pos.getY(i);
  }
  geom.userData.restX = restX;
  geom.userData.restY = restY;
  geom.userData.width = width;
  return geom;
}

function deformPageGeometry(geom, p, zOffset, faceNormalOffset, isCover) {
  const pos = geom.getAttribute('position');
  const { restX, restY, width } = geom.userData;
  const sinP = Math.sin(p * Math.PI);
  const baseTheta = p * Math.PI;
  const restArch = isCover ? 0.01 : 0.008;
  const curlLag = isCover ? 0.13 : 0.38;
  const liftZ = sinP * (isCover ? 0.08 : 0.15);

  for (let i = 0; i < pos.count; i++) {
    const rx = restX[i];
    const ry = restY[i];
    const u = rx / width;

    const phi = Math.max(0, Math.min(Math.PI, baseTheta - sinP * curlLag * u * u));
    const arch = Math.sin(u * Math.PI) * restArch * (1 - sinP * 0.4);
    const dynamicArc = sinP * 0.14 * Math.sin(u * Math.PI);

    const x = Math.cos(phi) * rx;
    const z = Math.sin(phi) * rx + arch + dynamicArc + zOffset + liftZ;

    const nx = -Math.sin(phi) * faceNormalOffset;
    const nz = Math.cos(phi) * faceNormalOffset;
    pos.setXYZ(i, x + nx, ry, z + nz);
  }
  pos.needsUpdate = true;
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
}

function samplePointOnLeaf(width, p, zOffset, u, yOffset, extraNormal = 0.012, isCover = false) {
  const rx = u * width;
  const sinP = Math.sin(p * Math.PI);
  const baseTheta = p * Math.PI;
  const restArch = isCover ? 0.01 : 0.008;
  const curlLag = isCover ? 0.13 : 0.38;
  const liftZ = sinP * (isCover ? 0.08 : 0.15);

  const phi = Math.max(0, Math.min(Math.PI, baseTheta - sinP * curlLag * u * u));
  const arch = Math.sin(u * Math.PI) * restArch * (1 - sinP * 0.4);
  const dynamicArc = sinP * 0.14 * Math.sin(u * Math.PI);

  const x = Math.cos(phi) * rx - Math.sin(phi) * extraNormal;
  const z = Math.sin(phi) * rx + arch + dynamicArc + zOffset + liftZ + Math.cos(phi) * extraNormal;
  return { x, y: yOffset, z, rotY: -phi };
}

function create2DFallbackStage(container, initialModel, copy, initialImages, onPageChange) {
  const wrap = document.createElement('div');
  wrap.className = 'p3d-fallback-stage';
  const canvas = document.createElement('canvas');
  canvas.className = 'p3d-fallback-canvas';
  wrap.appendChild(canvas);
  container.appendChild(wrap);

  let currentModel = initialModel;
  let currentImages = initialImages;
  let currentIndex = 0;
  let drawerInset = 0;
  let editMode = false;
  let selectedStickerId = null;

  const baseCache = new Map();
  const displayCache = new Map();

  function getComposed(surface, forceBase = false) {
    if (forceBase || !baseCache.has(surface)) {
      if (surface === 'cover') {
        baseCache.set(surface, renderCoverCanvas(currentModel, copy, { isBack: false, images: currentImages }).canvas);
      } else if (surface === 'back') {
        baseCache.set(surface, renderCoverCanvas(currentModel, copy, { isBack: true, images: currentImages }).canvas);
      } else {
        const spId = surface.split(':')[0];
        const sp = currentModel.spreads.find((s) => s.id === spId);
        if (sp) {
          const res = renderSpreadCanvases(sp, currentModel, copy, currentImages);
          baseCache.set(`${spId}:L`, res.leftCanvas);
          baseCache.set(`${spId}:R`, res.rightCanvas);
        }
      }
    }
    let disp = displayCache.get(surface);
    if (!disp) {
      disp = createDisplayCanvas();
      displayCache.set(surface, disp);
    }
    compositeSurfaceStickers(disp, baseCache.get(surface), {
      surface,
      model: currentModel,
      images: currentImages,
      selectedId: selectedStickerId,
      showSelection: editMode,
    });
    return disp;
  }

  function paint() {
    const rect = container.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width || window.innerWidth));
    const h = Math.max(320, Math.round(rect.height || window.innerHeight));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const effW = Math.max(300, w - drawerInset);
    const spread = currentModel.spreads[currentIndex];
    const pad = Math.min(effW, h) * 0.1;
    if (spread.kind === 'cover' || spread.kind === 'back') {
      const src = getComposed(spread.kind === 'cover' ? 'cover' : 'back');
      const aspect = PAGE_W / PAGE_H;
      let dh = h - pad * 2;
      let dw = dh * aspect;
      if (dw > effW - pad * 2) {
        dw = effW - pad * 2;
        dh = dw / aspect;
      }
      ctx.shadowColor = 'rgba(0,0,0,0.34)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 10;
      ctx.drawImage(src, (effW - dw) / 2, (h - dh) / 2, dw, dh);
    } else {
      const lc = getComposed(`${spread.id}:L`);
      const rc = getComposed(`${spread.id}:R`);
      const aspect = (PAGE_W * 2) / PAGE_H;
      let dw = effW - pad * 2;
      let dh = dw / aspect;
      if (dh > h - pad * 2) {
        dh = h - pad * 2;
        dw = dh * aspect;
      }
      const sx = (effW - dw) / 2;
      const sy = (h - dh) / 2;
      ctx.shadowColor = 'rgba(0,0,0,0.32)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 10;
      ctx.drawImage(lc, sx, sy, dw / 2, dh);
      ctx.drawImage(rc, sx + dw / 2, sy, dw / 2, dh);
    }
  }

  paint();

  return {
    isFallback: true,
    setPage(index) {
      currentIndex = Math.max(0, Math.min(currentModel.spreads.length - 1, index));
      paint();
      onPageChange?.(currentIndex);
    },
    getPage: () => currentIndex,
    setDrawerInset(px) {
      drawerInset = Math.max(0, Number(px) || 0);
      paint();
    },
    setEditMode(flag) {
      editMode = Boolean(flag);
      paint();
    },
    setSelectedSticker(id) {
      selectedStickerId = id || null;
      paint();
    },
    refreshStickersOnly() {
      paint();
    },
    updatePassport(nextModel, nextImages, scope = {}) {
      currentModel = nextModel;
      if (nextImages) currentImages = nextImages;
      if (scope.covers !== false) {
        baseCache.delete('cover');
        baseCache.delete('back');
      }
      if (scope.spreads === 'all') {
        for (const k of [...baseCache.keys()]) {
          if (k !== 'cover' && k !== 'back') baseCache.delete(k);
        }
      } else if (Array.isArray(scope.spreads)) {
        for (const id of scope.spreads) {
          baseCache.delete(`${id}:L`);
          baseCache.delete(`${id}:R`);
        }
      }
      paint();
    },
    resize: paint,
    async captureExportPng(targetIndex, backdropState, exportMeta = null) {
      const prevEdit = editMode;
      editMode = false;
      const EXP_W = 1920;
      const EXP_H = 1440;
      const bookBuf = document.createElement('canvas');
      bookBuf.width = EXP_W;
      bookBuf.height = EXP_H;
      const bctx = bookBuf.getContext('2d');
      const spread = currentModel.spreads[targetIndex];
      if (spread.kind === 'cover' || spread.kind === 'back') {
        const src = getComposed(spread.kind === 'cover' ? 'cover' : 'back');
        const dh = 980;
        const dw = (dh * PAGE_W) / PAGE_H;
        bctx.shadowColor = 'rgba(0,0,0,0.36)';
        bctx.shadowBlur = 36;
        bctx.shadowOffsetY = 16;
        bctx.drawImage(src, (EXP_W - dw) / 2, (EXP_H - dh) / 2, dw, dh);
      } else {
        const lc = getComposed(`${spread.id}:L`);
        const rc = getComposed(`${spread.id}:R`);
        const dh = 960;
        const dw = (dh * PAGE_W) / PAGE_H;
        bctx.shadowColor = 'rgba(0,0,0,0.34)';
        bctx.shadowBlur = 36;
        bctx.shadowOffsetY = 16;
        bctx.drawImage(lc, EXP_W / 2 - dw, (EXP_H - dh) / 2, dw, dh);
        bctx.drawImage(rc, EXP_W / 2, (EXP_H - dh) / 2, dw, dh);
      }
      editMode = prevEdit;
      paint();
      const out = document.createElement('canvas');
      out.width = EXP_W;
      out.height = EXP_H;
      compositeExportFrame(out.getContext('2d'), EXP_W, EXP_H, bookBuf, backdropState, exportMeta);
      return new Promise((resolve, reject) => {
        out.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png_encode_failed'))), 'image/png');
      });
    },
    destroy() {
      wrap.remove();
    },
  };
}

export function mountPassportBookScene(
  container,
  {
    model,
    copy,
    images,
    initialPage = 0,
    showcaseMode = false,
    onPageChange,
    onHitHover,
    onHitClick,
    onStickerSelect,
    onStickerMove,
    onStickerTransform,
    onStickerDelete,
    canMoveStickerToSurface,
  },
) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
  } catch {
    return create2DFallbackStage(container, model, copy, images, onPageChange);
  }

  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.domElement.className = 'p3d-webgl-canvas';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 16 / 10, 0.1, 80);
  camera.position.set(0, 0, 9.2);
  camera.lookAt(0, 0, 0);

  const ambientLight = new THREE.AmbientLight(0xffffff, 2.35);
  scene.add(ambientLight);

  const keyLight = new THREE.DirectionalLight(0xfffdf8, 0.72);
  keyLight.position.set(-2.2, 3.6, 8.5);
  scene.add(keyLight);

  const bookRoot = new THREE.Group();
  scene.add(bookRoot);

  let currentModel = model;
  let currentImages = images;
  let editMode = false;
  let selectedStickerId = null;
  let dragState = null; // { mode: 'move'|'scale'|'rotate', ... }

  const spreads = currentModel.spreads;
  const totalPages = spreads.length;
  const leafCount = totalPages - 1;

  const staticTextures = [];
  const disposableGeoms = [];
  const disposableMats = [];

  // Analytic SDF book drop-shadow plane
  const shadowTex = createSoftBookShadowTexture();
  staticTextures.push(shadowTex);
  const shadowGeom = new THREE.PlaneGeometry(1, 1);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.84,
  });
  const shadowPlane = new THREE.Mesh(shadowGeom, shadowMat);
  shadowPlane.position.set(0.04, -0.055, -0.05);
  bookRoot.add(shadowPlane);
  disposableGeoms.push(shadowGeom);
  disposableMats.push(shadowMat);

  const leatherBumpTex = makeCanvasTexture(createLeatherBumpCanvas(), { srgb: false });
  leatherBumpTex.wrapS = THREE.RepeatWrapping;
  leatherBumpTex.wrapT = THREE.RepeatWrapping;
  leatherBumpTex.repeat.set(3.2, 4.4);
  staticTextures.push(leatherBumpTex);

  const placeholderTex = makeCanvasTexture(createPlaceholderPageCanvas());
  staticTextures.push(placeholderTex);

  // --- Physical Peeking Ephemera (Postcard, Official Octagonal Sticker, HELLO Name Tag, 3D Swallowtail Ribbon) ---
  let topPostcardTex = makeCanvasTexture(
    createPostcardStickerCanvas(currentModel.primaryOshi?.name || 'KAMITSUBAKI', currentImages),
  );
  const topPostcardGeom = new THREE.PlaneGeometry(1.16, 0.77);
  const topPostcardMat = new THREE.MeshBasicMaterial({
    map: topPostcardTex,
    transparent: true,
    alphaTest: 0.05,
  });
  const topPostcardMesh = new THREE.Mesh(topPostcardGeom, topPostcardMat);
  topPostcardMesh.position.set(BOOK_W * 0.36, BOOK_H * 0.48, -0.018);
  topPostcardMesh.rotation.z = 0.055;
  bookRoot.add(topPostcardMesh);
  disposableGeoms.push(topPostcardGeom);
  disposableMats.push(topPostcardMat);

  const coverSidePeeksGroup = new THREE.Group();
  let flowerTex = makeCanvasTexture(
    createDieCutStickerCanvas(currentModel.identity.accentColor || '#e85d75', currentImages),
  );
  const flowerGeom = new THREE.PlaneGeometry(0.68, 0.68);
  const flowerMat = new THREE.MeshBasicMaterial({
    map: flowerTex,
    transparent: true,
    alphaTest: 0.06,
  });
  const flowerMesh = new THREE.Mesh(flowerGeom, flowerMat);
  flowerMesh.position.set(BOOK_W * 0.96, 0.04, -0.02);
  flowerMesh.rotation.z = -0.14;
  coverSidePeeksGroup.add(flowerMesh);

  let helloTex = makeCanvasTexture(
    createHelloNameStickerCanvas(currentModel.identity.helloName, 'KAMITSUBAKI OBSERVER'),
  );
  const coverHelloGeom = new THREE.PlaneGeometry(1.18, 0.75);
  const coverHelloMat = new THREE.MeshBasicMaterial({
    map: helloTex,
    transparent: true,
    alphaTest: 0.06,
  });
  const coverHelloMesh = new THREE.Mesh(coverHelloGeom, coverHelloMat);
  coverHelloMesh.position.set(BOOK_W * 0.84, -BOOK_H * 0.32, -0.022);
  coverHelloMesh.rotation.z = -0.12;
  coverSidePeeksGroup.add(coverHelloMesh);
  bookRoot.add(coverSidePeeksGroup);

  disposableGeoms.push(flowerGeom, coverHelloGeom);
  disposableMats.push(flowerMat, coverHelloMat);

  let spread1HelloMesh = null;
  let spread1HelloMat = null;
  if (leafCount >= 2) {
    const s1HelloGeom = new THREE.PlaneGeometry(1.22, 0.78);
    spread1HelloMat = new THREE.MeshLambertMaterial({
      map: helloTex,
      transparent: true,
      opacity: 1,
      alphaTest: 0.04,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      side: THREE.FrontSide,
    });
    spread1HelloMesh = new THREE.Mesh(s1HelloGeom, spread1HelloMat);
    spread1HelloMesh.rotation.z = 0.21;
    spread1HelloMesh.renderOrder = 3;
    bookRoot.add(spread1HelloMesh);
    disposableGeoms.push(s1HelloGeom);
    disposableMats.push(spread1HelloMat);
  }

  const initialCoverPal = resolveCoverPalette(
    currentModel.design.coverColor,
    currentModel.identity.accentColor,
  );
  const spineGeom = new THREE.CylinderGeometry(0.036, 0.036, BOOK_H + COVER_OVERHANG * 0.6, 14);
  const spineMat = new THREE.MeshStandardMaterial({
    color: initialCoverPal.spine,
    roughness: 0.68,
    metalness: 0.08,
  });
  const spineMesh = new THREE.Mesh(spineGeom, spineMat);
  spineMesh.position.set(0, 0, -0.008);
  bookRoot.add(spineMesh);
  disposableGeoms.push(spineGeom);
  disposableMats.push(spineMat);

  let ribbonTex = makeCanvasTexture(
    createBookmarkRibbonCanvas(
      currentModel.design.bookmarkRibbon || 'crimson',
      currentModel.identity.accentColor || '#e85d75',
    ),
  );
  const ribbonGeom = new THREE.PlaneGeometry(0.24, 0.72);
  const ribbonMat = new THREE.MeshLambertMaterial({
    map: ribbonTex,
    transparent: true,
    alphaTest: 0.08,
    side: THREE.DoubleSide,
  });
  const ribbonMesh = new THREE.Mesh(ribbonGeom, ribbonMat);
  ribbonMesh.position.set(0.32, -BOOK_H * 0.5 - 0.25, -0.024);
  ribbonMesh.rotation.z = 0.09;
  bookRoot.add(ribbonMesh);
  disposableGeoms.push(ribbonGeom);
  disposableMats.push(ribbonMat);

  // --- Surface Registry: Base Canvas Cache + Reusable Display Canvas + Reusable CanvasTexture ---
  // Keyed by surface id: 'cover', 'back', 'identity:L', 'identity:R', ...
  const surfaceRegistry = new Map();

  function getOrCreateSurfaceEntry(surfaceId, material) {
    let entry = surfaceRegistry.get(surfaceId);
    if (!entry) {
      const displayCanvas = createDisplayCanvas();
      const tex = makeCanvasTexture(displayCanvas, { anisotropy: 8 });
      entry = {
        id: surfaceId,
        baseCanvas: null,
        displayCanvas,
        tex,
        material,
      };
      surfaceRegistry.set(surfaceId, entry);
    }
    return entry;
  }

  function recompositeSurface(surfaceId, { showSelectionOverride } = {}) {
    const entry = surfaceRegistry.get(surfaceId);
    if (!entry || !entry.baseCanvas) return;
    const showSel = showSelectionOverride !== undefined ? showSelectionOverride : editMode;
    compositeSurfaceStickers(entry.displayCanvas, entry.baseCanvas, {
      surface: surfaceId,
      model: currentModel,
      images: currentImages,
      selectedId: selectedStickerId,
      showSelection: showSel,
      activeDragMode: dragState?.mode || null,
    });
    entry.tex.needsUpdate = true;
    if (entry.material.map !== entry.tex) {
      entry.material.map = entry.tex;
      entry.material.needsUpdate = true;
    }
  }

  // Build cover base textures immediately
  const coverFrontBase = renderCoverCanvas(currentModel, copy, { isBack: false, images: currentImages }).canvas;
  const coverBackBase = renderCoverCanvas(currentModel, copy, { isBack: true, images: currentImages }).canvas;

  const startPage = Math.max(0, Math.min(totalPages - 1, initialPage));
  const urgentSpreadIds = new Set();
  if (spreads[startPage]?.kind === 'spread') urgentSpreadIds.add(spreads[startPage].id);
  if (spreads[1]?.kind === 'spread') urgentSpreadIds.add(spreads[1].id);

  const renderedSpreads = new Map();
  for (const sp of spreads) {
    if (sp.kind === 'spread' && urgentSpreadIds.has(sp.id)) {
      renderedSpreads.set(sp.id, renderSpreadCanvases(sp, currentModel, copy, currentImages));
    }
  }

  const leaves = [];
  for (let i = 0; i < leafCount; i++) {
    const isFrontCover = i === 0;
    const isBackCover = i === leafCount - 1;
    const isHardcover = isFrontCover || isBackCover;
    const lw = isHardcover ? BOOK_W + COVER_OVERHANG : BOOK_W;
    const lh = isHardcover ? BOOK_H + COVER_OVERHANG : BOOK_H;

    let frontMat;
    let frontHits = [];
    let frontSpreadId = null;
    let frontSurfaceId = isFrontCover ? 'cover' : `${spreads[i].id}:R`;
    if (isFrontCover) {
      frontMat = new THREE.MeshStandardMaterial({
        map: placeholderTex,
        bumpMap: leatherBumpTex,
        bumpScale: 0.012,
        roughness: 0.68,
        metalness: 0.08,
        transparent: true,
        alphaTest: 0.08,
      });
      const entry = getOrCreateSurfaceEntry('cover', frontMat);
      entry.baseCanvas = coverFrontBase;
      recompositeSurface('cover');
    } else {
      frontSpreadId = spreads[i].id;
      frontMat = new THREE.MeshLambertMaterial({
        map: placeholderTex,
        transparent: true,
        alphaTest: 0.08,
      });
      const entry = getOrCreateSurfaceEntry(frontSurfaceId, frontMat);
      const ready = renderedSpreads.get(frontSpreadId);
      if (ready) {
        entry.baseCanvas = ready.rightCanvas;
        recompositeSurface(frontSurfaceId);
        frontHits = ready.rightHits || [];
      }
    }

    let backMat;
    let backHits = [];
    let backSpreadId = null;
    let backSurfaceId = isBackCover ? 'back' : `${spreads[i + 1].id}:L`;
    if (isBackCover) {
      backMat = new THREE.MeshStandardMaterial({
        map: placeholderTex,
        bumpMap: leatherBumpTex,
        bumpScale: 0.012,
        roughness: 0.68,
        metalness: 0.08,
        transparent: true,
        alphaTest: 0.08,
      });
      const entry = getOrCreateSurfaceEntry('back', backMat);
      entry.baseCanvas = coverBackBase;
      recompositeSurface('back');
    } else {
      backSpreadId = spreads[i + 1].id;
      backMat = new THREE.MeshLambertMaterial({
        map: placeholderTex,
        transparent: true,
        alphaTest: 0.08,
      });
      const entry = getOrCreateSurfaceEntry(backSurfaceId, backMat);
      const ready = renderedSpreads.get(backSpreadId);
      if (ready) {
        entry.baseCanvas = ready.leftCanvas;
        recompositeSurface(backSurfaceId);
        backHits = ready.leftHits || [];
      }
    }

    const frontGeom = buildPagePlane(lw, lh, false);
    const backGeom = buildPagePlane(lw, lh, true);
    const frontMesh = new THREE.Mesh(frontGeom, frontMat);
    const backMesh = new THREE.Mesh(backGeom, backMat);
    frontMesh.userData = { leafIndex: i, face: 'front', surface: frontSurfaceId, hits: frontHits };
    backMesh.userData = { leafIndex: i, face: 'back', surface: backSurfaceId, hits: backHits };

    const group = new THREE.Group();
    group.add(frontMesh, backMesh);
    bookRoot.add(group);

    disposableGeoms.push(frontGeom, backGeom);
    disposableMats.push(frontMat, backMat);

    leaves.push({
      index: i,
      isCover: isHardcover,
      frontSpreadId,
      backSpreadId,
      frontSurfaceId,
      backSurfaceId,
      frontGeom,
      backGeom,
      frontMesh,
      backMesh,
      frontMat,
      backMat,
      progress: 0,
      targetProgress: 0,
      startProgress: 0,
      animStart: 0,
      animDuration: 620,
      dirty: true,
    });
  }

  let currentPage = startPage;
  let viewportW = 1280;
  let viewportH = 800;
  let targetDrawerInset = 0;
  let currentDrawerInset = 0;
  let bookCenterX =
    currentPage === 0 ? -BOOK_W * 0.5 : currentPage === totalPages - 1 ? BOOK_W * 0.5 : 0;
  let cameraDist = 8.8;
  let pointerX = 0;
  let pointerY = 0;
  let tiltX = 0;
  let tiltY = 0;
  let rafId = 0;
  let isLoopRunning = false;
  let destroyed = false;
  const hydrationTimers = [];

  function ensureSpreadHydrated(spreadObj, force = false) {
    if (!spreadObj || spreadObj.kind !== 'spread') return;
    if (!force && renderedSpreads.has(spreadObj.id)) return;
    const assets = renderSpreadCanvases(spreadObj, currentModel, copy, currentImages);
    renderedSpreads.set(spreadObj.id, assets);

    const leftSurf = `${spreadObj.id}:L`;
    const rightSurf = `${spreadObj.id}:R`;
    const lEntry = surfaceRegistry.get(leftSurf);
    if (lEntry) {
      lEntry.baseCanvas = assets.leftCanvas;
      recompositeSurface(leftSurf);
    }
    const rEntry = surfaceRegistry.get(rightSurf);
    if (rEntry) {
      rEntry.baseCanvas = assets.rightCanvas;
      recompositeSurface(rightSurf);
    }

    for (const leaf of leaves) {
      if (leaf.frontSpreadId === spreadObj.id) leaf.frontMesh.userData.hits = assets.rightHits || [];
      if (leaf.backSpreadId === spreadObj.id) leaf.backMesh.userData.hits = assets.leftHits || [];
    }
    wakeLoop();
  }

  const pendingSpreads = spreads.filter((s) => s.kind === 'spread' && !renderedSpreads.has(s.id));
  pendingSpreads.forEach((sp, idx) => {
    const t = window.setTimeout(() => {
      if (!destroyed) ensureSpreadHydrated(sp);
    }, 60 + idx * 34);
    hydrationTimers.push(t);
  });

  function getVisibleSurfaceIds(pageIdx = currentPage) {
    const sp = spreads[pageIdx];
    if (!sp) return ['cover'];
    if (sp.kind === 'cover') return ['cover'];
    if (sp.kind === 'back') return ['back'];
    return [`${sp.id}:L`, `${sp.id}:R`];
  }

  function computeLeafZ(leafIndex, progress) {
    const zRight =
      (leafCount - 1 - leafIndex) * LEAF_THICKNESS +
      (leafIndex === 0 ? COVER_EXTRA_Z : 0);
    const zLeft =
      leafIndex * LEAF_THICKNESS +
      (leafIndex === leafCount - 1 ? COVER_EXTRA_Z : 0);
    return zRight * (1 - progress) + zLeft * progress;
  }

  function syncOverhangingEphemera() {
    const p0 = leaves[0]?.progress ?? 0;
    const p1 = leaves[1]?.progress ?? 0;
    const showPeeks = currentModel.design.showPeekingStickers !== false;

    coverSidePeeksGroup.visible = showPeeks && p0 < 0.05 && currentPage === 0;
    topPostcardMesh.visible = showPeeks && p1 < 0.15 && currentPage <= 1;

    const showRibbon = (currentModel.design.bookmarkRibbon || 'none') !== 'none';
    ribbonMesh.visible = showRibbon;
    if (showRibbon) {
      const closedShift = (1 - Math.min(1, p0)) * 0.28 - (leaves[leafCount - 1]?.progress ?? 0) * 0.28;
      ribbonMesh.position.x = 0.06 + closedShift;
      ribbonMesh.rotation.z = 0.08 + tiltY * 0.35;
    }

    if (spread1HelloMesh && spread1HelloMat && leaves[1]) {
      // Only show the rigid HELLO sticker once spread 01 is flat and open — eliminates all page-curl clipping!
      const openIn = Math.max(0, Math.min(1, (p0 - 0.92) / 0.07));
      const turnOut = Math.max(0, Math.min(1, (0.06 - p1) / 0.05));
      const helloAlpha = openIn * turnOut;
      const showHello = helloAlpha > 0.01;
      spread1HelloMesh.visible = showHello;
      if (showHello) {
        spread1HelloMat.opacity = helloAlpha;
        const z1 = computeLeafZ(1, p1);
        const pt = samplePointOnLeaf(BOOK_W, p1, z1, 0.82, -BOOK_H * 0.31, 0.026, false);
        spread1HelloMesh.position.set(pt.x, pt.y, pt.z);
        spread1HelloMesh.rotation.set(0, pt.rotY, 0.21);
      }
    }

    const openRatio =
      Math.min(1, p0 * 1.15) *
      (1 - Math.max(0, (leaves[leafCount - 1]?.progress ?? 0) - 0.1) / 0.9);
    const singleW = (BOOK_W + COVER_OVERHANG) * 1.44;
    const doubleW = (BOOK_W * 2 + COVER_OVERHANG * 2) * 1.24;
    const shadowW = singleW + (doubleW - singleW) * openRatio;
    const shadowCenterShift =
      (1 - Math.min(1, p0)) * (BOOK_W * 0.5) -
      (leaves[leafCount - 1]?.progress ?? 0) * (BOOK_W * 0.5);
    shadowPlane.scale.set(shadowW, (BOOK_H + COVER_OVERHANG) * 1.32, 1);
    shadowPlane.position.x = shadowCenterShift + 0.035;
  }

  function applyLeafGeometry(leaf) {
    const zOff = computeLeafZ(leaf.index, leaf.progress);
    const sep = leaf.isCover ? 0.007 : 0.003;
    deformPageGeometry(leaf.frontGeom, leaf.progress, zOff, sep, leaf.isCover);
    deformPageGeometry(leaf.backGeom, leaf.progress, zOff, -sep, leaf.isCover);
    leaf.dirty = false;
  }

  function fitCamera(width, height, insetPx = currentDrawerInset, chromePadY = showcaseMode ? 12 : 104) {
    const effW = Math.max(300, width - insetPx);
    const effH = Math.max(260, height - chromePadY);
    const isClosed = currentPage === 0 || currentPage === totalPages - 1;
    const targetSpanW = showcaseMode
      ? isClosed
        ? BOOK_W * 1.12
        : BOOK_W * 2.06
      : isClosed
        ? BOOK_W * 1.54
        : BOOK_W * 2.38;
    const targetSpanH = showcaseMode ? BOOK_H * 1.08 : BOOK_H * 1.36;
    const vFovRad = THREE.MathUtils.degToRad(camera.fov);
    const distH = (targetSpanH / (2 * Math.tan(vFovRad / 2))) * (height / effH);
    const distW = (targetSpanW / (2 * Math.tan(vFovRad / 2) * (width / Math.max(1, height)))) * (width / effW);
    return Math.max(distH, distW, showcaseMode ? 4.2 : 6.2);
  }

  function applyCameraProjection(insetPx = currentDrawerInset, verticalShiftPx = showcaseMode ? 0 : 4) {
    camera.aspect = viewportW / Math.max(1, viewportH);
    if (insetPx > 0.5 || Math.abs(verticalShiftPx) > 0.5) {
      camera.setViewOffset(viewportW, viewportH, insetPx * 0.5, -verticalShiftPx, viewportW, viewportH);
    } else {
      camera.clearViewOffset();
    }
    camera.updateProjectionMatrix();
  }

  function snapToPage(index, insetOverride = currentDrawerInset) {
    currentPage = Math.max(0, Math.min(totalPages - 1, index));
    if (spreads[currentPage]?.kind === 'spread') {
      ensureSpreadHydrated(spreads[currentPage]);
    }
    for (const leaf of leaves) {
      const target = leaf.index < currentPage ? 1 : 0;
      leaf.progress = target;
      leaf.targetProgress = target;
      leaf.startProgress = target;
      applyLeafGeometry(leaf);
    }
    bookCenterX =
      currentPage === 0
        ? -BOOK_W * 0.5
        : currentPage === totalPages - 1
          ? BOOK_W * 0.5
          : 0;
    bookRoot.position.x = bookCenterX;
    cameraDist = fitCamera(viewportW, viewportH, insetOverride);
    camera.position.z = cameraDist;
    applyCameraProjection(insetOverride);
    syncOverhangingEphemera();
  }

  function wakeLoop() {
    if (destroyed || isLoopRunning) return;
    isLoopRunning = true;
    rafId = requestAnimationFrame(tick);
  }

  function setPage(nextIndex, { instant = false } = {}) {
    const clamped = Math.max(0, Math.min(totalPages - 1, nextIndex));
    if (spreads[clamped]?.kind === 'spread') {
      ensureSpreadHydrated(spreads[clamped]);
    }
    if (instant || reducedMotion) {
      snapToPage(clamped);
      renderer.render(scene, camera);
      onPageChange?.(currentPage);
      return;
    }
    const prev = currentPage;
    currentPage = clamped;
    const now = performance.now();
    const diff = Math.abs(clamped - prev);
    for (const leaf of leaves) {
      const target = leaf.index < currentPage ? 1 : 0;
      if (Math.abs(leaf.progress - target) > 0.0005) {
        const order = clamped > prev ? leaf.index - prev : prev - 1 - leaf.index;
        leaf.startProgress = leaf.progress;
        leaf.targetProgress = target;
        leaf.animStart = now + Math.max(0, order) * (diff > 1 ? 75 : 0);
        leaf.animDuration = diff > 1 ? 480 : 620;
        leaf.dirty = true;
      }
    }
    onPageChange?.(currentPage);
    wakeLoop();
  }

  function setDrawerInset(px) {
    targetDrawerInset = Math.max(0, Number(px) || 0);
    if (reducedMotion) {
      currentDrawerInset = targetDrawerInset;
      cameraDist = fitCamera(viewportW, viewportH, currentDrawerInset);
      camera.position.z = cameraDist;
      applyCameraProjection(currentDrawerInset);
      renderer.render(scene, camera);
      return;
    }
    wakeLoop();
  }

  function refreshStickersOnly(targetSurfaces = null) {
    const list = Array.isArray(targetSurfaces) && targetSurfaces.length
      ? targetSurfaces
      : [...surfaceRegistry.keys()];
    for (const sid of list) {
      recompositeSurface(sid);
    }
    wakeLoop();
  }

  function setEditMode(enabled) {
    const next = Boolean(enabled);
    if (next === editMode) return;
    editMode = next;
    refreshStickersOnly(getVisibleSurfaceIds());
  }

  function setSelectedSticker(id) {
    const next = id || null;
    if (next === selectedStickerId) return;
    selectedStickerId = next;
    refreshStickersOnly(getVisibleSurfaceIds());
  }

  function resize() {
    const rect = container.getBoundingClientRect();
    viewportW = Math.max(320, Math.round(rect.width || window.innerWidth));
    viewportH = Math.max(320, Math.round(rect.height || window.innerHeight));
    renderer.setSize(viewportW, viewportH, false);
    cameraDist = fitCamera(viewportW, viewportH, currentDrawerInset);
    camera.position.z = cameraDist;
    applyCameraProjection(currentDrawerInset);
    wakeLoop();
  }

  function updatePassport(nextModel, nextImages, scope = {}) {
    currentModel = nextModel;
    if (nextImages) currentImages = nextImages;

    // Fast path: Only placed stickers changed -> skip expensive base leather/portrait re-render!
    if (scope.stickersOnly) {
      refreshStickersOnly(scope.surfaces || null);
      return;
    }

    const refreshCovers = scope.covers !== false;
    const refreshStickers = scope.stickers !== false;
    const targetSpreads = scope.spreads ?? 'all';

    if (refreshCovers) {
      const fEntry = surfaceRegistry.get('cover');
      if (fEntry) {
        fEntry.baseCanvas = renderCoverCanvas(currentModel, copy, { isBack: false, images: currentImages }).canvas;
        recompositeSurface('cover');
      }
      const bEntry = surfaceRegistry.get('back');
      if (bEntry) {
        bEntry.baseCanvas = renderCoverCanvas(currentModel, copy, { isBack: true, images: currentImages }).canvas;
        recompositeSurface('back');
      }

      const coverPal = resolveCoverPalette(
        currentModel.design.coverColor,
        currentModel.identity.accentColor,
      );
      spineMat.color.setHex(coverPal.spine);
    }

    if (refreshStickers) {
      const nextPostcard = makeCanvasTexture(
        createPostcardStickerCanvas(currentModel.primaryOshi?.name || 'KAMITSUBAKI', currentImages),
      );
      topPostcardTex.dispose();
      topPostcardTex = nextPostcard;
      topPostcardMat.map = topPostcardTex;
      topPostcardMat.needsUpdate = true;

      const nextFlower = makeCanvasTexture(
        createDieCutStickerCanvas(currentModel.identity.accentColor || '#e85d75', currentImages),
      );
      flowerTex.dispose();
      flowerTex = nextFlower;
      flowerMat.map = flowerTex;
      flowerMat.needsUpdate = true;

      const nextHello = makeCanvasTexture(
        createHelloNameStickerCanvas(currentModel.identity.helloName, 'KAMITSUBAKI OBSERVER'),
      );
      helloTex.dispose();
      helloTex = nextHello;
      coverHelloMat.map = helloTex;
      coverHelloMat.needsUpdate = true;
      if (spread1HelloMat) {
        spread1HelloMat.map = helloTex;
        spread1HelloMat.needsUpdate = true;
      }

      const nextRibbon = makeCanvasTexture(
        createBookmarkRibbonCanvas(
          currentModel.design.bookmarkRibbon || 'crimson',
          currentModel.identity.accentColor || '#e85d75',
        ),
      );
      ribbonTex.dispose();
      ribbonTex = nextRibbon;
      ribbonMat.map = ribbonTex;
      ribbonMat.needsUpdate = true;
    }

    const dirtyIds = new Set();
    if (targetSpreads === 'all') {
      for (const sp of spreads) {
        if (sp.kind === 'spread') dirtyIds.add(sp.id);
      }
    } else if (Array.isArray(targetSpreads)) {
      for (const id of targetSpreads) dirtyIds.add(id);
    }

    for (const id of dirtyIds) {
      renderedSpreads.delete(id);
    }

    const activeSpread = spreads[currentPage];
    if (activeSpread?.kind === 'spread' && dirtyIds.has(activeSpread.id)) {
      ensureSpreadHydrated(activeSpread, true);
    }

    // Always re-composite visible surfaces so hardware/band/sticker changes show immediately
    refreshStickersOnly(getVisibleSurfaceIds());
    syncOverhangingEphemera();
    wakeLoop();
  }

  // ---------- Raycasting + Direct 3D On-Page Sticker Dragging ----------
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const dragWorldPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const dragIntersectPt = new THREE.Vector3();

  function setRayFromClient(clientX, clientY) {
    if (!viewportW || !viewportH) return false;
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    return true;
  }

  function raycastVisiblePage(clientX, clientY) {
    if (!setRayFromClient(clientX, clientY)) return null;

    const targets = [];
    if (currentPage === 0) {
      targets.push(leaves[0].frontMesh);
    } else if (currentPage === totalPages - 1) {
      targets.push(leaves[leafCount - 1].backMesh);
    } else {
      if (currentPage - 1 >= 0 && currentPage - 1 < leaves.length) {
        targets.push(leaves[currentPage - 1].backMesh);
      }
      if (currentPage < leaves.length) {
        targets.push(leaves[currentPage].frontMesh);
      }
    }
    const hits = raycaster.intersectObjects(targets, false);
    if (!hits.length || !hits[0].uv) return null;
    const hit = hits[0];
    const meta = hit.object.userData;
    // Note: backGeom UVs are already horizontally mirrored in buildPagePlane, so hit.uv.x is already left-to-right [0..1]!
    const u = hit.uv.x;
    const v = 1 - hit.uv.y;
    return { surface: meta.surface, u, v, meta, point: hit.point };
  }

  /**
   * Continuous mathematical plane intersection onto a specific page surface.
   * Ensures dragging, rotating (360°), and scaling remain buttery-smooth even when the pointer leaves page edges!
   */
  function projectClientOntoSurface(clientX, clientY, surfaceId) {
    if (!setRayFromClient(clientX, clientY)) return null;
    const isLeft = surfaceId === 'back' || surfaceId.endsWith(':L');
    const isCoverSurf = surfaceId === 'cover' || surfaceId === 'back';
    const w = isCoverSurf ? BOOK_W + COVER_OVERHANG : BOOK_W;
    const h = isCoverSurf ? BOOK_H + COVER_OVERHANG : BOOK_H;
    const planeZ = computeLeafZ(Math.max(0, Math.min(leafCount - 1, currentPage)), 0);
    dragWorldPlane.set(new THREE.Vector3(0, 0, 1), -planeZ);
    if (!raycaster.ray.intersectPlane(dragWorldPlane, dragIntersectPt)) return null;
    const localPt = bookRoot.worldToLocal(dragIntersectPt.clone());
    const u = isLeft ? (localPt.x + w) / w : localPt.x / w;
    const v = 0.5 - localPt.y / h;
    return { surface: surfaceId, u, v };
  }

  let suppressNextClick = false;
  let lastHoverCheck = 0;

  const SNAP_ANGLES = [0, 15, -15, 30, -30, 45, -45, 90, -90, 180, -180];
  function snapRotationDeg(rawDeg) {
    let deg = ((rawDeg + 180) % 360 + 360) % 360 - 180;
    for (const anchor of SNAP_ANGLES) {
      if (Math.abs(deg - anchor) <= 4) {
        deg = anchor;
        break;
      }
    }
    return Math.round(deg);
  }

  const onPointerDown = (e) => {
    if (!editMode || e.button !== 0) return;
    const hit = raycastVisiblePage(e.clientX, e.clientY);
    if (!hit) return;

    // 1. Check direct manipulation Gizmo handles on currently selected sticker FIRST!
    if (selectedStickerId) {
      const gizmoHit = hitTestSelectedGizmo(
        currentModel.design.placedStickers,
        selectedStickerId,
        hit.surface,
        hit.u,
        hit.v,
      );
      if (gizmoHit) {
        e.preventDefault();
        const stk = gizmoHit.sticker;
        if (gizmoHit.handle === 'delete') {
          suppressNextClick = true;
          onStickerDelete?.(stk.id);
          return;
        }
        renderer.domElement.setPointerCapture?.(e.pointerId);
        const cx = stk.x * PAGE_W;
        const cy = stk.y * PAGE_H;
        const px = hit.u * PAGE_W;
        const py = hit.v * PAGE_H;
        if (gizmoHit.handle === 'scale') {
          dragState = {
            mode: 'scale',
            pointerId: e.pointerId,
            stickerId: stk.id,
            currentSurface: stk.surface,
            cx,
            cy,
            startDist: Math.max(24, Math.hypot(px - cx, py - cy)),
            startScale: stk.scale || 1,
            moved: false,
          };
          renderer.domElement.style.cursor = 'nwse-resize';
          refreshStickersOnly([stk.surface]);
          return;
        }
        if (gizmoHit.handle === 'rotate') {
          dragState = {
            mode: 'rotate',
            pointerId: e.pointerId,
            stickerId: stk.id,
            currentSurface: stk.surface,
            cx,
            cy,
            startAngle: Math.atan2(py - cy, px - cx),
            startRot: stk.rot || 0,
            moved: false,
          };
          renderer.domElement.style.cursor = 'grabbing';
          refreshStickersOnly([stk.surface]);
          return;
        }
      }
    }

    // 2. Otherwise check sticker body for selection & free dragging
    const sticker = hitTestPlacedSticker(currentModel.design.placedStickers, hit.surface, hit.u, hit.v);
    if (sticker) {
      e.preventDefault();
      renderer.domElement.setPointerCapture?.(e.pointerId);
      dragState = {
        mode: 'move',
        pointerId: e.pointerId,
        stickerId: sticker.id,
        originSurface: sticker.surface,
        currentSurface: sticker.surface,
        offsetX: sticker.x - hit.u,
        offsetY: sticker.y - hit.v,
        moved: false,
      };
      selectedStickerId = sticker.id;
      onStickerSelect?.(sticker.id);
      refreshStickersOnly([sticker.surface]);
      renderer.domElement.style.cursor = 'grabbing';
    } else if (selectedStickerId) {
      selectedStickerId = null;
      onStickerSelect?.(null);
      refreshStickersOnly(getVisibleSurfaceIds());
    }
  };

  const onPointerMove = (e) => {
    if (dragState) {
      const targetSticker = (currentModel.design.placedStickers || []).find((s) => s.id === dragState.stickerId);
      if (!targetSticker) return;

      if (dragState.mode === 'scale' || dragState.mode === 'rotate') {
        const directHit = raycastVisiblePage(e.clientX, e.clientY);
        const surfHit =
          directHit && directHit.surface === dragState.currentSurface
            ? directHit
            : projectClientOntoSurface(e.clientX, e.clientY, dragState.currentSurface);
        if (!surfHit) return;
        const px = surfHit.u * PAGE_W;
        const py = surfHit.v * PAGE_H;

        if (dragState.mode === 'scale') {
          const curDist = Math.max(16, Math.hypot(px - dragState.cx, py - dragState.cy));
          const nextScale = Math.max(
            0.45,
            Math.min(1.85, Math.round((dragState.startScale * (curDist / dragState.startDist)) * 100) / 100),
          );
          dragState.moved = true;
          targetSticker.scale = nextScale;
          refreshStickersOnly([dragState.currentSurface]);
          onStickerTransform?.(dragState.stickerId, { scale: nextScale }, false);
          return;
        }

        const curAngle = Math.atan2(py - dragState.cy, px - dragState.cx);
        const deltaDeg = ((curAngle - dragState.startAngle) * 180) / Math.PI;
        const nextRot = snapRotationDeg(dragState.startRot + deltaDeg);
        dragState.moved = true;
        targetSticker.rot = nextRot;
        refreshStickersOnly([dragState.currentSurface]);
        onStickerTransform?.(dragState.stickerId, { rot: nextRot }, false);
        return;
      }

      // Move mode (with spine crossing + continuous plane fallback + per-surface quota check!)
      const hit =
        raycastVisiblePage(e.clientX, e.clientY) ||
        projectClientOntoSurface(e.clientX, e.clientY, dragState.currentSurface);
      if (!hit) return;

      const prevSurf = dragState.currentSurface;
      let nextX = hit.u + dragState.offsetX;
      let nextY = hit.v + dragState.offsetY;
      if (hit.surface !== prevSurf) {
        if (canMoveStickerToSurface && !canMoveStickerToSurface(hit.surface, dragState.stickerId)) {
          return;
        }
        dragState.offsetX = 0;
        dragState.offsetY = 0;
        nextX = hit.u;
        nextY = hit.v;
        dragState.currentSurface = hit.surface;
      }
      nextX = Math.max(0.06, Math.min(0.94, Math.round(nextX * 1000) / 1000));
      nextY = Math.max(0.06, Math.min(0.94, Math.round(nextY * 1000) / 1000));
      dragState.moved = true;

      targetSticker.surface = dragState.currentSurface;
      targetSticker.x = nextX;
      targetSticker.y = nextY;
      const dirtySurfaces = prevSurf === dragState.currentSurface ? [prevSurf] : [prevSurf, dragState.currentSurface];
      refreshStickersOnly(dirtySurfaces);
      onStickerMove?.(dragState.stickerId, { surface: dragState.currentSurface, x: nextX, y: nextY }, false);
      return;
    }

    pointerX = (e.clientX / Math.max(1, viewportW)) * 2 - 1;
    pointerY = (e.clientY / Math.max(1, viewportH)) * 2 - 1;
    wakeLoop();

    const now = performance.now();
    if (now - lastHoverCheck < 40) return;
    lastHoverCheck = now;

    const hit = raycastVisiblePage(e.clientX, e.clientY);
    if (!hit) {
      renderer.domElement.style.cursor = 'default';
      onHitHover?.(null);
      return;
    }

    if (editMode) {
      if (selectedStickerId) {
        const gHit = hitTestSelectedGizmo(
          currentModel.design.placedStickers,
          selectedStickerId,
          hit.surface,
          hit.u,
          hit.v,
        );
        if (gHit) {
          renderer.domElement.style.cursor =
            gHit.handle === 'scale' ? 'nwse-resize' : gHit.handle === 'delete' ? 'pointer' : 'grab';
          onHitHover?.(null);
          return;
        }
      }
      const stk = hitTestPlacedSticker(currentModel.design.placedStickers, hit.surface, hit.u, hit.v);
      if (stk) {
        renderer.domElement.style.cursor = 'move';
        onHitHover?.(null);
        return;
      }
    }

    if (!editMode && currentPage === 0) {
      renderer.domElement.style.cursor = 'pointer';
      onHitHover?.(null);
      return;
    }

    const zones = hit.meta?.hits || [];
    for (const zone of zones) {
      if (hit.u >= zone.u0 && hit.u <= zone.u1 && hit.v >= zone.v0 && hit.v <= zone.v1) {
        renderer.domElement.style.cursor = 'pointer';
        onHitHover?.({ type: 'link', url: zone.url, label: zone.label });
        return;
      }
    }
    renderer.domElement.style.cursor = 'default';
    onHitHover?.(null);
  };

  const finishDrag = (e) => {
    if (!dragState) return;
    const ended = dragState;
    dragState = null;
    try {
      if (e?.pointerId !== undefined) renderer.domElement.releasePointerCapture?.(e.pointerId);
    } catch {}
    renderer.domElement.style.cursor = 'move';
    refreshStickersOnly([ended.currentSurface]);
    if (ended.moved) {
      suppressNextClick = true;
      const targetSticker = (currentModel.design.placedStickers || []).find((s) => s.id === ended.stickerId);
      if (targetSticker) {
        if (ended.mode === 'scale') {
          onStickerTransform?.(ended.stickerId, { scale: targetSticker.scale }, true);
        } else if (ended.mode === 'rotate') {
          onStickerTransform?.(ended.stickerId, { rot: targetSticker.rot }, true);
        } else {
          onStickerMove?.(
            ended.stickerId,
            { surface: targetSticker.surface, x: targetSticker.x, y: targetSticker.y },
            true,
          );
        }
      }
    }
  };

  const onPointerLeave = () => {
    if (dragState) return;
    pointerX = 0;
    pointerY = 0;
    renderer.domElement.style.cursor = 'default';
    onHitHover?.(null);
    wakeLoop();
  };

  const onClick = (e) => {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    const hit = raycastVisiblePage(e.clientX, e.clientY);
    if (!hit) return;

    if (editMode) {
      // In Studio Edit Mode, clicking the cover does not accidentally flip it so decorating stays calm
      const stk = hitTestPlacedSticker(currentModel.design.placedStickers, hit.surface, hit.u, hit.v);
      if (stk) return;
    } else if (currentPage === 0) {
      setPage(1);
      return;
    }

    const zones = hit.meta?.hits || [];
    for (const zone of zones) {
      if (hit.u >= zone.u0 && hit.u <= zone.u1 && hit.v >= zone.v0 && hit.v <= zone.v1) {
        onHitClick?.({ type: 'link', url: zone.url, label: zone.label });
        return;
      }
    }
  };

  const onWindowPointerMove = (e) => {
    if (dragState) onPointerMove(e);
  };
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointermove', onWindowPointerMove, { passive: true });
  window.addEventListener('pointerup', finishDrag);
  window.addEventListener('pointercancel', finishDrag);
  renderer.domElement.addEventListener('pointerleave', onPointerLeave);
  renderer.domElement.addEventListener('click', onClick);

  let touchStartX = 0;
  let touchStartY = 0;
  const onTouchStart = (e) => {
    if (dragState || e.touches.length !== 1) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
  };
  const onTouchEnd = (e) => {
    if (dragState || !touchStartX || !e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    const dy = e.changedTouches[0].clientY - touchStartY;
    touchStartX = 0;
    if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      if (dx < 0 && currentPage < totalPages - 1) setPage(currentPage + 1);
      else if (dx > 0 && currentPage > 0) setPage(currentPage - 1);
    }
  };
  renderer.domElement.addEventListener('touchstart', onTouchStart, { passive: true });
  renderer.domElement.addEventListener('touchend', onTouchEnd, { passive: true });

  const initRect = container.getBoundingClientRect();
  viewportW = Math.max(320, Math.round(initRect.width || window.innerWidth));
  viewportH = Math.max(320, Math.round(initRect.height || window.innerHeight));
  renderer.setSize(viewportW, viewportH, false);
  snapToPage(currentPage);
  renderer.render(scene, camera);

  function tick(now) {
    if (destroyed) {
      isLoopRunning = false;
      return;
    }

    let anyTurning = false;
    for (const leaf of leaves) {
      if (Math.abs(leaf.progress - leaf.targetProgress) > 0.0005) {
        anyTurning = true;
        if (now >= leaf.animStart) {
          const raw = Math.min(1, (now - leaf.animStart) / leaf.animDuration);
          const eased = easeInOutCubic(raw);
          leaf.progress = leaf.startProgress + (leaf.targetProgress - leaf.startProgress) * eased;
          if (raw >= 1) leaf.progress = leaf.targetProgress;
          applyLeafGeometry(leaf);
        }
      } else if (leaf.dirty) {
        applyLeafGeometry(leaf);
      }
    }

    const dInset = targetDrawerInset - currentDrawerInset;
    if (Math.abs(dInset) > 0.25) {
      currentDrawerInset += dInset * 0.18;
      applyCameraProjection(currentDrawerInset);
    } else if (currentDrawerInset !== targetDrawerInset) {
      currentDrawerInset = targetDrawerInset;
      applyCameraProjection(currentDrawerInset);
    }

    const targetX =
      currentPage === 0
        ? -BOOK_W * 0.5
        : currentPage === totalPages - 1
          ? BOOK_W * 0.5
          : 0;
    const dx = targetX - bookCenterX;
    bookCenterX += dx * 0.14;
    bookRoot.position.x = bookCenterX;

    const desiredDist = fitCamera(viewportW, viewportH, currentDrawerInset);
    const dCam = desiredDist - cameraDist;
    cameraDist += dCam * 0.14;
    camera.position.z = cameraDist;

    // Stabilize book completely flat while actively dragging a sticker so placement is pin-point accurate!
    const targetTiltX = reducedMotion || dragState ? 0 : pointerY * (editMode ? 0.012 : 0.028);
    const targetTiltY = reducedMotion || dragState ? 0 : pointerX * (editMode ? 0.018 : 0.038);
    const dTiltX = targetTiltX - tiltX;
    const dTiltY = targetTiltY - tiltY;
    tiltX += dTiltX * 0.14;
    tiltY += dTiltY * 0.14;
    bookRoot.rotation.x = tiltX;
    bookRoot.rotation.y = tiltY;

    syncOverhangingEphemera();
    renderer.render(scene, camera);

    const stillMoving =
      anyTurning ||
      Math.abs(dInset) > 0.25 ||
      Math.abs(dx) > 0.0006 ||
      Math.abs(dCam) > 0.001 ||
      Math.abs(dTiltX) > 0.0004 ||
      Math.abs(dTiltY) > 0.0004;

    if (stillMoving) {
      rafId = requestAnimationFrame(tick);
    } else {
      isLoopRunning = false;
      rafId = 0;
    }
  }

  async function captureExportPng(targetIndex, backdropState, exportMeta = null) {
    if (spreads[targetIndex]?.kind === 'spread') {
      ensureSpreadHydrated(spreads[targetIndex]);
    }

    // Hide edit selection reticle cleanly during export capture!
    const exportSurfaces = getVisibleSurfaceIds(targetIndex);
    for (const sid of exportSurfaces) {
      recompositeSurface(sid, { showSelectionOverride: false });
    }

    const EXP_W = 1920;
    const EXP_H = 1440;
    const prevPage = currentPage;
    const prevPixelRatio = renderer.getPixelRatio();
    const prevRotX = bookRoot.rotation.x;
    const prevRotY = bookRoot.rotation.y;
    const prevW = viewportW;
    const prevH = viewportH;

    viewportW = EXP_W;
    viewportH = EXP_H;
    snapToPage(targetIndex, 0);
    bookRoot.rotation.set(0, 0, 0);
    renderer.setPixelRatio(1);
    renderer.setSize(EXP_W, EXP_H, false);
    camera.clearViewOffset();
    camera.aspect = EXP_W / EXP_H;
    camera.position.z = fitCamera(EXP_W, EXP_H, 0, 0) * 1.062;
    camera.updateProjectionMatrix();

    renderer.render(scene, camera);

    const out = document.createElement('canvas');
    out.width = EXP_W;
    out.height = EXP_H;
    const ctx = out.getContext('2d');
    if (ctx) {
      compositeExportFrame(ctx, EXP_W, EXP_H, renderer.domElement, backdropState, exportMeta);
    }

    viewportW = prevW;
    viewportH = prevH;
    renderer.setPixelRatio(prevPixelRatio);
    renderer.setSize(prevW, prevH, false);
    snapToPage(prevPage, currentDrawerInset);
    bookRoot.rotation.set(prevRotX, prevRotY, 0);
    for (const sid of exportSurfaces) {
      recompositeSurface(sid);
    }
    renderer.render(scene, camera);

    return new Promise((resolve, reject) => {
      out.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png_encode_failed'))), 'image/png');
    });
  }

  return {
    isFallback: false,
    setPage,
    getPage: () => currentPage,
    setDrawerInset,
    setEditMode,
    setSelectedSticker,
    refreshStickersOnly,
    updatePassport,
    resize,
    captureExportPng,
    destroy() {
      destroyed = true;
      isLoopRunning = false;
      if (rafId) cancelAnimationFrame(rafId);
      for (const t of hydrationTimers) clearTimeout(t);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('click', onClick);
      renderer.domElement.removeEventListener('touchstart', onTouchStart);
      renderer.domElement.removeEventListener('touchend', onTouchEnd);

      for (const entry of surfaceRegistry.values()) {
        entry.tex.dispose();
      }
      topPostcardTex.dispose();
      flowerTex.dispose();
      helloTex.dispose();
      ribbonTex.dispose();
      for (const t of staticTextures) t.dispose();
      for (const g of disposableGeoms) g.dispose();
      for (const m of disposableMats) m.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

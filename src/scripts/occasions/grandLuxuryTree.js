/**
 * Adapted from Grand Luxury Tree (`Timo8848/gesture-Christmas_tree-3d_with_photo`)
 * Copyright (c) 2025 Pan Wang — MIT License (see /licenses/grand-luxury-tree.txt).
 *
 * Restyled & engineered for KAMITSUBAKI Fan Wiki Observatory aesthetic:
 * - Organic layered midnight-fir boughs + warm fairy lights + frosted ornaments (zero gaudy gold cubes)
 * - 3D relaxed organic Polaroid hanging with natural hand-clipped tilts, depth variation & gentle breeze sway
 * - Dual-layer high-visibility 3D snowfall (mid/far snow puffs + foreground 6-arm ice crystal flakes)
 * - Editorial monochrome KAMITSUBAKI Wiki promotional postcard exporter with scannable QR code
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

import { WIKI_QR_MATRIX } from '../../lib/occasions/registry.mjs';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

const QUALITY_TIERS = {
  high: { count: 1480, dustCount: 900, snowCount: 720, crystalCount: 120, pixelRatio: 1.5 },
  medium: { count: 1050, dustCount: 620, snowCount: 480, crystalCount: 84, pixelRatio: 1.25 },
  low: { count: 680, dustCount: 380, snowCount: 300, crystalCount: 52, pixelRatio: 1.0 },
};

function detectQualityTier() {
  const forced = new URLSearchParams(window.location.search).get('quality');
  if (forced && Object.prototype.hasOwnProperty.call(QUALITY_TIERS, forced)) {
    return QUALITY_TIERS[forced];
  }
  const isTouch = window.matchMedia?.('(pointer: coarse)').matches;
  const cores = navigator.hardwareConcurrency || 4;
  const narrow = Math.min(window.innerWidth, window.innerHeight) < 540;
  if (isTouch && (narrow || cores <= 4)) return QUALITY_TIERS.low;
  if (isTouch || cores <= 4) return QUALITY_TIERS.medium;
  return QUALITY_TIERS.high;
}

function damp(k, dt) {
  return 1 - Math.exp(-k * dt);
}

// Deterministic PRNG so organic photo placement always looks naturally hand-curated, never grid-aligned
function createSeededRandom(seed = 20261225) {
  let s = seed >>> 0;
  return function nextRand() {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createSoftSnowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 48;
  canvas.height = 48;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(24, 24, 0, 24, 24, 23);
  gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
  gradient.addColorStop(0.38, 'rgba(244, 248, 255, 0.82)');
  gradient.addColorStop(0.72, 'rgba(226, 238, 255, 0.28)');
  gradient.addColorStop(1, 'rgba(226, 238, 255, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 48, 48);
  return new THREE.CanvasTexture(canvas);
}

function createCrystalSnowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.translate(32, 32);

  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 28);
  glow.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
  glow.addColorStop(0.55, 'rgba(225, 238, 255, 0.18)');
  glow.addColorStop(1, 'rgba(225, 238, 255, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-32, -32, 64, 64);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.lineCap = 'round';
  for (let arm = 0; arm < 6; arm += 1) {
    ctx.save();
    ctx.rotate((arm * Math.PI) / 3);
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -23);
    ctx.stroke();

    ctx.lineWidth = 1.7;
    for (const [by, bl] of [[-9.5, 5.5], [-16.5, 6.8]]) {
      ctx.beginPath();
      ctx.moveTo(-bl, by - bl * 0.72);
      ctx.lineTo(0, by);
      ctx.lineTo(bl, by - bl * 0.72);
      ctx.stroke();
    }
    ctx.restore();
  }
  return new THREE.CanvasTexture(canvas);
}

function buildPolaroidCardTexture(image, captionText, { hd = false, maxAnisotropy = 4 } = {}) {
  const cardW = hd ? 512 : 256;
  const cardH = hd ? 604 : 302;
  const pad = hd ? 24 : 12;
  const photoSize = cardW - pad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = cardW;
  canvas.height = cardH;
  const ctx = canvas.getContext('2d');

  // Warm matte Instax / Polaroid paper stock (clean, authentic, no brass border)
  ctx.fillStyle = '#f4f1ea';
  ctx.fillRect(0, 0, cardW, cardH);

  // Subtle paper edge vignette
  ctx.strokeStyle = 'rgba(24, 24, 28, 0.1)';
  ctx.lineWidth = hd ? 2 : 1;
  ctx.strokeRect(0.5, 0.5, cardW - 1, cardH - 1);

  const iw = image.naturalWidth || image.width || cardW;
  const ih = image.naturalHeight || image.height || cardW;
  const side = Math.min(iw, ih);
  const sx = (iw - side) * 0.5;
  const sy = (ih - side) * 0.5;
  ctx.drawImage(image, sx, sy, side, side, pad, pad, photoSize, photoSize);

  // Hairline inner photo shadow
  ctx.strokeStyle = 'rgba(15, 18, 24, 0.14)';
  ctx.lineWidth = hd ? 2 : 1;
  ctx.strokeRect(pad, pad, photoSize, photoSize);

  if (captionText) {
    ctx.fillStyle = '#26272b';
    const fontSize = hd ? 20 : 10;
    ctx.font = `500 ${fontSize}px "Noto Sans JP", "Noto Sans SC", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const bottomCenterY = pad + photoSize + (cardH - (pad + photoSize)) * 0.52;
    ctx.fillText(captionText.slice(0, 24), cardW / 2, bottomCenterY);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

const decodedImageCache = new Map();

async function decodeImage(src, { cache = false } = {}) {
  if (!src) return null;
  if (cache && decodedImageCache.has(src)) {
    return decodedImageCache.get(src);
  }
  const promise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(() => resolve(img)).catch(() => resolve(img));
      } else {
        resolve(img);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
  if (cache) decodedImageCache.set(src, promise);
  return promise;
}

async function decodeImageWithFallback(sources, opts = {}) {
  for (const src of sources) {
    if (!src) continue;
    const img = await decodeImage(src, opts);
    if (img) return img;
  }
  return null;
}

let cachedGrainCanvas = null;
function getFilmGrainTile() {
  if (cachedGrainCanvas) return cachedGrainCanvas;
  const tile = document.createElement('canvas');
  tile.width = 96;
  tile.height = 96;
  const gCtx = tile.getContext('2d');
  const imgData = gCtx.createImageData(96, 96);
  const rand = createSeededRandom(20261224);
  for (let i = 0; i < imgData.data.length; i += 4) {
    const v = Math.floor(rand() * 255);
    imgData.data[i] = v;
    imgData.data[i + 1] = v;
    imgData.data[i + 2] = v;
    imgData.data[i + 3] = 255;
  }
  gCtx.putImageData(imgData, 0, 0);
  cachedGrainCanvas = tile;
  return tile;
}

function isInFinderPattern(row, col, modules) {
  const inTopLeft = row < 7 && col < 7;
  const inTopRight = row < 7 && col >= modules - 7;
  const inBottomLeft = row >= modules - 7 && col < 7;
  return inTopLeft || inTopRight || inBottomLeft;
}

function drawFinderEye(ctx, fx, fy, cell) {
  ctx.fillStyle = '#0b0d12';
  ctx.beginPath();
  ctx.roundRect(fx, fy, cell * 7, cell * 7, cell * 1.55);
  ctx.fill();

  ctx.fillStyle = '#f6f7f9';
  ctx.beginPath();
  ctx.roundRect(fx + cell, fy + cell, cell * 5, cell * 5, cell * 0.95);
  ctx.fill();

  ctx.fillStyle = '#0b0d12';
  ctx.beginPath();
  ctx.roundRect(fx + cell * 2, fy + cell * 2, cell * 3, cell * 3, cell * 0.6);
  ctx.fill();
}

function drawPromoQrCode(ctx, x, y, boxSize) {
  const modules = WIKI_QR_MATRIX.length;
  const quiet = 2.8;
  const total = modules + quiet * 2;
  const cell = boxSize / total;

  ctx.save();
  ctx.fillStyle = '#f6f7f9';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, boxSize, boxSize, 12);
  ctx.fill();
  ctx.stroke();

  const originX = x + quiet * cell;
  const originY = y + quiet * cell;

  drawFinderEye(ctx, originX, originY, cell);
  drawFinderEye(ctx, originX + (modules - 7) * cell, originY, cell);
  drawFinderEye(ctx, originX, originY + (modules - 7) * cell, cell);

  ctx.fillStyle = '#0b0d12';
  const dotPad = cell * 0.05;
  const dotSize = cell - dotPad * 2;
  const dotRadius = cell * 0.28;
  for (let row = 0; row < modules; row += 1) {
    const line = WIKI_QR_MATRIX[row];
    for (let col = 0; col < modules; col += 1) {
      if (isInFinderPattern(row, col, modules)) continue;
      if (line[col] === '1') {
        const px = originX + col * cell + dotPad;
        const py = originY + row * cell + dotPad;
        ctx.beginPath();
        ctx.roundRect(px, py, dotSize, dotSize, dotRadius);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

/**
 * Generates naturally scattered, relaxed 3D slots across the fir tree canopy:
 * - Cone-surface-area stratified distribution (richer lower/mid boughs, airy near crown, zero vertical ladders)
 * - 3D minimum-distance relaxation pass so no two Polaroids collide while breaking all spiral queue lines
 * - Unique organic hand-clipped tilts (roll, pitch, yaw), depth offsets, scale variation & breeze phase
 */
function buildOrganicPhotoSlots(total, treeHeight, treeRadius) {
  const rand = createSeededRandom(20261225);
  const minY = -treeHeight * 0.43;
  const maxY = treeHeight * 0.39;
  const spanY = maxY - minY;

  // Shuffle angle order deterministically so adjacent height bands never form diagonal lines
  const angleIndices = Array.from({ length: total }, (_, i) => i);
  for (let i = total - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = angleIndices[i];
    angleIndices[i] = angleIndices[j];
    angleIndices[j] = tmp;
  }

  const raw = [];
  for (let i = 0; i < total; i += 1) {
    // Balanced canopy distribution: fuller lower-mid boughs while keeping upper-mid branches lively
    const q = Math.min(0.995, (i + 0.18 + rand() * 0.64) / Math.max(1, total));
    const u = Math.pow(q, 0.78);
    const y = THREE.MathUtils.clamp(
      minY + u * spanY + (rand() - 0.5) * 1.25,
      minY - 0.35,
      maxY + 0.35,
    );
    const angle = angleIndices[i] * GOLDEN_ANGLE + (rand() - 0.5) * 0.95;
    // Clear the bough tips cleanly (zero branch clipping through portraits) while keeping depth variety
    const depthOffset = 0.98 + rand() * 0.92;
    raw.push({ y, angle, depthOffset });
  }

  const posFrom = (slot) => {
    const normH = THREE.MathUtils.clamp((slot.y + treeHeight / 2) / treeHeight, 0.04, 0.92);
    // Match natural tiered fir bough envelope
    const whorl = Math.sin(normH * Math.PI * 11) * 0.32;
    const r = Math.max(treeRadius * (1.0 - normH * 0.88) + whorl, 1.35) + slot.depthOffset;
    return new THREE.Vector3(Math.cos(slot.angle) * r, slot.y, Math.sin(slot.angle) * r);
  };

  // 20-iteration relaxation pass: gently push apart neighbours closer than 2.65 world units
  const minSep = 2.65;
  for (let iter = 0; iter < 20; iter += 1) {
    const pts = raw.map(posFrom);
    for (let i = 0; i < total; i += 1) {
      for (let j = i + 1; j < total; j += 1) {
        const dx = pts[i].x - pts[j].x;
        const dy = pts[i].y - pts[j].y;
        const dz = pts[i].z - pts[j].z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < minSep && dist > 1e-4) {
          const push = (minSep - dist) * 0.34;
          let dAngle = Math.atan2(pts[i].z, pts[i].x) - Math.atan2(pts[j].z, pts[j].x);
          while (dAngle > Math.PI) dAngle -= Math.PI * 2;
          while (dAngle < -Math.PI) dAngle += Math.PI * 2;
          const dirA = dAngle >= 0 ? 1 : -1;
          raw[i].angle += dirA * push * 0.11;
          raw[j].angle -= dirA * push * 0.11;

          const dirY = dy >= 0 ? 1 : -1;
          raw[i].y = THREE.MathUtils.clamp(raw[i].y + dirY * push * 0.38, minY - 0.5, maxY + 0.45);
          raw[j].y = THREE.MathUtils.clamp(raw[j].y - dirY * push * 0.38, minY - 0.5, maxY + 0.45);
        }
      }
    }
  }

  return raw.map((slot) => ({
    position: posFrom(slot),
    scale: 0.88 + rand() * 0.24,
    roll: (rand() - 0.5) * 0.52, // -15° .. +15° hand-hung sideways tilt
    pitch: -0.06 + (rand() - 0.42) * 0.28, // subtle branch-drape lean
    yaw: (rand() - 0.5) * 0.52, // natural irregular outward orientation
    clipOffsetX: (rand() - 0.5) * 0.22,
    swayPhase: rand() * Math.PI * 2,
    swaySpeed: 0.75 + rand() * 0.65,
  }));
}

export function createGrandLuxuryTreeStage(container, {
  initialPhotos = [],
  reducedMotion = false,
  onFocusChange,
  onModeChange,
} = {}) {
  const tier = detectQualityTier();
  const TREE_HEIGHT = 23.5;
  const TREE_RADIUS = 8.6;

  const disposables = [];
  const track = (obj) => {
    if (obj) disposables.push(obj);
    return obj;
  };

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0c10);
  scene.fog = new THREE.FogExp2(0x0a0c10, 0.0115);

  const getSize = () => ({
    w: Math.max(1, container.clientWidth || 920),
    h: Math.max(1, container.clientHeight || 620),
  });

  const initDim = getSize();
  const camera = new THREE.PerspectiveCamera(42, initDim.w / initDim.h, 0.5, 260);
  camera.position.set(0, 1.4, 47.5);

  const renderer = new THREE.WebGLRenderer({
    antialias: tier.pixelRatio <= 1.25,
    powerPreference: 'high-performance',
    stencil: false,
    depth: true,
  });
  renderer.setSize(initDim.w, initDim.h);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier.pixelRatio));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  container.appendChild(renderer.domElement);

  const maxAnisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy?.() || 2);

  const mainGroup = new THREE.Group();
  scene.add(mainGroup);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.045);
  scene.environment = envTarget.texture;
  pmrem.dispose();
  disposables.push(envTarget);

  // Crisp winter moonlight + warm inner hearth glow (rich deep fir shadows)
  scene.add(new THREE.AmbientLight(0xc8d8f0, 0.46));

  const keyLight = new THREE.DirectionalLight(0xffeed2, 1.55);
  keyLight.position.set(20, 32, 36);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x7da4e0, 0.95);
  rimLight.position.set(-24, 16, -24);
  scene.add(rimLight);

  const innerLight = new THREE.PointLight(0xffae48, 3.2, 24);
  innerLight.position.set(0, 1.5, 0);
  mainGroup.add(innerLight);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.enablePan = false;
  controls.minDistance = 16;
  controls.maxDistance = 92;
  controls.target.set(0, 0.9, 0);

  let userControllingCamera = false;
  controls.addEventListener('start', () => {
    userControllingCamera = true;
  });
  controls.addEventListener('end', () => {
    userControllingCamera = false;
  });
  controls.update();

  // Subtle cinema-grade bloom (only fairy lights & star shimmer; Polaroids stay crisp)
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.round(initDim.w * 0.75), Math.round(initDim.h * 0.75)),
    0.38,
    0.34,
    0.9,
  );
  const outputPass = new OutputPass();
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloomPass);
  composer.addPass(outputPass);

  const clock = new THREE.Clock();
  const particles = [];
  const instancedMeshes = [];
  const tmpScale = new THREE.Vector3();
  const tmpCamDir = new THREE.Vector3();
  const tmpWorldFocus = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const invMatrix = new THREE.Matrix4();
  const dummyLook = new THREE.Object3D();

  class TreeParticle {
    constructor(mesh, type, isDust = false, instanced = null, meta = null) {
      this.mesh = mesh;
      this.type = type;
      this.isDust = isDust;
      this.instanced = instanced;
      this.meta = meta;
      this.posTree = new THREE.Vector3();
      this.posScatter = new THREE.Vector3();
      this.rotTree = new THREE.Euler();
      this.quatTree = new THREE.Quaternion();
      this.baseScale = mesh.scale.x;
      this.swayPhase = Math.random() * Math.PI * 2;
      this.swaySpeed = 0.8 + Math.random() * 0.6;
      this.baseRoll = 0;

      const speedMult = type === 'PHOTO' ? 0.22 : 1.5;
      this.spinX = (Math.random() - 0.5) * speedMult;
      this.spinY = (Math.random() - 0.5) * speedMult;
      this.spinZ = (Math.random() - 0.5) * speedMult;
      this.initPositions();
    }

    initPositions() {
      const minR = this.isDust ? 12 : (this.type === 'PHOTO' ? 9 : 8.5);
      const spread = this.isDust ? 18 : 12.5;
      const rScatter = minR + Math.random() * spread;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      this.posScatter.set(
        rScatter * Math.sin(phi) * Math.cos(theta),
        rScatter * Math.sin(phi) * Math.sin(theta),
        rScatter * Math.cos(phi),
      );

      if (this.type === 'PHOTO') return;

      // Natural layered fir canopy profile with 11 subtle bough whorls
      const t = Math.pow(Math.random(), 0.86);
      const y = t * TREE_HEIGHT - TREE_HEIGHT / 2;
      const whorl = Math.sin(t * Math.PI * 11) * 0.42 * (1 - t * 0.65);
      const rEnvelope = Math.max(TREE_RADIUS * (1.0 - t * 0.94) + whorl, 0.28);

      const isBough = this.type === 'BOUGH_DEEP' || this.type === 'BOUGH_FROST';
      const depthMin = isBough ? 0.28 : 0.72;
      const depthSpan = isBough ? 0.78 : 0.34;
      const r = rEnvelope * (depthMin + Math.random() * depthSpan);
      const angle = Math.random() * Math.PI * 2;

      this.posTree.set(Math.cos(angle) * r, y, Math.sin(angle) * r);

      if (isBough) {
        // Point fir bough clusters outward and slightly drooping downward like real conifer branches
        dummyLook.position.copy(this.posTree);
        dummyLook.lookAt(Math.cos(angle) * (r + 4), y - 2.3, Math.sin(angle) * (r + 4));
        dummyLook.rotateZ((Math.random() - 0.5) * 0.7);
        this.quatTree.copy(dummyLook.quaternion);
      } else {
        this.rotTree.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
        this.quatTree.setFromEuler(this.rotTree);
      }
    }

    targetScale(currentMode, isFocused) {
      if (this.isDust) {
        if (currentMode === 'TREE') return 0;
        return this.baseScale * (0.8 + 0.35 * Math.sin(clock.elapsedTime * 3.2 + this.swayPhase));
      }
      if (currentMode === 'SCATTER' && this.type === 'PHOTO') return this.baseScale * 1.9;
      if (currentMode === 'FOCUS') {
        if (isFocused) return 3.75;
        return this.type === 'PHOTO' ? this.baseScale * 1.02 : this.baseScale * 0.76;
      }
      if (this.type === 'FAIRY') {
        return this.baseScale * (0.84 + 0.24 * Math.sin(clock.elapsedTime * 2.6 + this.swayPhase));
      }
      return this.baseScale;
    }

    update(dt, currentMode, focusMesh, elapsed) {
      const isFocused = currentMode === 'FOCUS' && this.mesh === focusMesh;
      let target;
      if (isFocused) {
        tmpCamDir.set(0, 0, -1).applyQuaternion(camera.quaternion);
        tmpWorldFocus
          .copy(camera.position)
          .addScaledVector(tmpCamDir, Math.min(18, camera.position.length() * 0.40));
        tmpWorldFocus.y -= 0.45;
        invMatrix.copy(mainGroup.matrixWorld).invert();
        target = tmpWorldFocus.applyMatrix4(invMatrix);
      } else if (currentMode === 'SCATTER' || currentMode === 'FOCUS') {
        target = this.posScatter;
      } else {
        target = this.posTree;
      }

      const kPos = reducedMotion ? 1 : damp(isFocused ? 5.4 : 2.4, dt);
      this.mesh.position.lerp(target, kPos);

      if (isFocused) {
        dummyLook.position.copy(this.mesh.position);
        invMatrix.copy(mainGroup.matrixWorld).invert();
        tmpWorldFocus.copy(camera.position).applyMatrix4(invMatrix);
        dummyLook.lookAt(tmpWorldFocus);
        this.mesh.quaternion.slerp(dummyLook.quaternion, reducedMotion ? 1 : damp(7.0, dt));
      } else if (currentMode === 'SCATTER' || (currentMode === 'FOCUS' && this.type !== 'PHOTO')) {
        if (!reducedMotion) {
          this.mesh.rotation.x += this.spinX * dt;
          this.mesh.rotation.y += this.spinY * dt;
          this.mesh.rotation.z += this.spinZ * dt;
        }
      } else if (this.type === 'PHOTO') {
        // Organic hand-clipped resting orientation + gentle winter breeze pendulum sway
        if (!reducedMotion) {
          const sway = Math.sin(elapsed * this.swaySpeed + this.swayPhase) * 0.032;
          tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, sway * 0.35);
          dummyLook.quaternion.copy(this.quatTree).multiply(tmpQuat);
          dummyLook.rotateZ(sway);
          this.mesh.quaternion.slerp(dummyLook.quaternion, damp(3.6, dt));
        } else {
          this.mesh.quaternion.copy(this.quatTree);
        }
      } else {
        this.mesh.quaternion.slerp(this.quatTree, reducedMotion ? 1 : damp(2.5, dt));
      }

      const s = this.targetScale(currentMode, isFocused);
      this.mesh.scale.lerp(tmpScale.setScalar(s), reducedMotion ? 1 : damp(4.4, dt));

      if (this.instanced) {
        this.mesh.updateMatrix();
        this.instanced.mesh.setMatrixAt(this.instanced.index, this.mesh.matrix);
      }
    }
  }

  function makeInstanced(geometry, material, count) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mainGroup.add(mesh);
    instancedMeshes.push(mesh);
    return mesh;
  }

  // Organic Noble Fir bough geometry (5-sided tapered conifer cluster pointing along +Z for lookAt)
  const geoBough = track(new THREE.ConeGeometry(0.62, 1.55, 5));
  geoBough.rotateX(Math.PI * 0.5);

  const geoFairy = track(new THREE.SphereGeometry(0.18, 10, 8));
  const geoOrnament = track(new THREE.SphereGeometry(0.34, 14, 12));

  const matFirDeep = track(new THREE.MeshStandardMaterial({
    color: 0x0a2416,
    metalness: 0.05,
    roughness: 0.82,
    envMapIntensity: 0.55,
    emissive: 0x020c06,
    emissiveIntensity: 0.12,
  }));
  const matFirFrost = track(new THREE.MeshStandardMaterial({
    color: 0x133923,
    metalness: 0.08,
    roughness: 0.74,
    envMapIntensity: 0.65,
    emissive: 0x041209,
    emissiveIntensity: 0.1,
  }));
  const matFairyLight = track(new THREE.MeshStandardMaterial({
    color: 0xfff5e2,
    emissive: 0xffcc78,
    emissiveIntensity: 1.55,
    metalness: 0.1,
    roughness: 0.2,
  }));
  const matBurgundy = track(new THREE.MeshStandardMaterial({
    color: 0x9b1c28,
    metalness: 0.36,
    roughness: 0.22,
    envMapIntensity: 1.35,
    emissive: 0x2a0307,
    emissiveIntensity: 0.2,
  }));
  const matSilverFrost = track(new THREE.MeshStandardMaterial({
    color: 0xded9ce,
    metalness: 0.72,
    roughness: 0.28,
    envMapIntensity: 1.25,
  }));

  const kinds = [
    { type: 'BOUGH_DEEP', geo: geoBough, mat: matFirDeep, weight: 0.34, scaleMin: 0.75, scaleSpan: 0.65 },
    { type: 'BOUGH_FROST', geo: geoBough, mat: matFirFrost, weight: 0.26, scaleMin: 0.68, scaleSpan: 0.58 },
    { type: 'FAIRY', geo: geoFairy, mat: matFairyLight, weight: 0.23, scaleMin: 0.65, scaleSpan: 0.55 },
    { type: 'BERRY', geo: geoOrnament, mat: matBurgundy, weight: 0.10, scaleMin: 0.62, scaleSpan: 0.48 },
    { type: 'FROST_BALL', geo: geoOrnament, mat: matSilverFrost, weight: 0.07, scaleMin: 0.58, scaleSpan: 0.44 },
  ];

  const counts = new Array(kinds.length).fill(0);
  for (let i = 0; i < tier.count; i += 1) {
    let r = Math.random();
    let k = 0;
    while (k < kinds.length - 1 && (r -= kinds[k].weight) >= 0) k += 1;
    counts[k] += 1;
  }

  kinds.forEach((kind, k) => {
    const total = counts[k];
    if (!total) return;
    const instanced = makeInstanced(kind.geo, kind.mat, total);
    for (let i = 0; i < total; i += 1) {
      const holder = new THREE.Object3D();
      holder.scale.setScalar(kind.scaleMin + Math.random() * kind.scaleSpan);
      const p = new TreeParticle(holder, kind.type, false, { mesh: instanced, index: i });
      holder.position.copy(p.posTree);
      holder.quaternion.copy(p.quatTree);
      particles.push(p);
    }
  });

  // Slender 8-Pointed Bethlehem Observatory Star at Crown
  const starShape = new THREE.Shape();
  for (let i = 0; i < 16; i += 1) {
    const angle = (i * Math.PI) / 8 + Math.PI / 2;
    let r = 0.28;
    if (i % 4 === 0) r = 1.55;
    else if (i % 2 === 0) r = 0.86;
    if (i === 0) starShape.moveTo(Math.cos(angle) * r, Math.sin(angle) * r);
    else starShape.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
  }
  starShape.closePath();
  const starGeo = track(new THREE.ExtrudeGeometry(starShape, {
    depth: 0.22,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 1,
  }));
  starGeo.center();
  const starMat = track(new THREE.MeshStandardMaterial({
    color: 0xfff5e4,
    emissive: 0xffd188,
    emissiveIntensity: 1.2,
    metalness: 0.85,
    roughness: 0.14,
  }));
  const starMesh = new THREE.Mesh(starGeo, starMat);
  starMesh.position.set(0, TREE_HEIGHT / 2 + 1.15, 0);
  mainGroup.add(starMesh);

  // Nebula Stardust (active in SCATTER / FOCUS)
  const dustGeo = track(new THREE.TetrahedronGeometry(0.075, 0));
  const dustMat = track(new THREE.MeshBasicMaterial({
    color: 0xeef3ff,
    transparent: true,
    opacity: 0.72,
  }));
  const dustInstanced = makeInstanced(dustGeo, dustMat, tier.dustCount);
  for (let i = 0; i < tier.dustCount; i += 1) {
    const holder = new THREE.Object3D();
    holder.scale.setScalar(0.5 + Math.random() * 0.85);
    particles.push(new TreeParticle(holder, 'DUST', true, { mesh: dustInstanced, index: i }));
  }

  // Dual-Layer High-Visibility 3D Snowfall (Mid/Far Soft Snow + Foreground Ice Crystals)
  function createSnowLayer(count, texture, size, opacity, spreadX, spreadZ, zOffset, speedMin, speedSpan) {
    const positions = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    const sways = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = THREE.MathUtils.randFloatSpread(spreadX);
      positions[i * 3 + 1] = THREE.MathUtils.randFloatSpread(56);
      positions[i * 3 + 2] = THREE.MathUtils.randFloatSpread(spreadZ) + zOffset;
      speeds[i] = speedMin + Math.random() * speedSpan;
      sways[i] = 0.35 + Math.random() * 0.95;
    }
    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = track(new THREE.PointsMaterial({
      color: 0xffffff,
      size,
      map: texture,
      transparent: true,
      opacity,
      depthWrite: false,
    }));
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    scene.add(points);
    return { geo, count, speeds, sways, spreadX, spreadZ, zOffset };
  }

  const softSnowLayer = createSnowLayer(
    tier.snowCount,
    track(createSoftSnowTexture()),
    0.92,
    0.88,
    84,
    56,
    0,
    3.6,
    5.8,
  );
  const crystalSnowLayer = createSnowLayer(
    tier.crystalCount,
    track(createCrystalSnowTexture()),
    1.78,
    0.92,
    54,
    24,
    18,
    2.6,
    3.8,
  );

  // 36 Matte-Paper Polaroid Ornaments with Tiny Silver Clips & Organic Scatter
  const photoMeshGroup = new THREE.Group();
  mainGroup.add(photoMeshGroup);

  const paperGeo = track(new THREE.BoxGeometry(1.36, 1.60, 0.028));
  const cardPlaneGeo = track(new THREE.PlaneGeometry(1.34, 1.58));
  const clipGeo = track(new THREE.BoxGeometry(0.11, 0.22, 0.065));

  const paperMat = track(new THREE.MeshStandardMaterial({
    color: 0xe8e4dc,
    roughness: 0.88,
    metalness: 0.02,
  }));
  const clipMat = track(new THREE.MeshStandardMaterial({
    color: 0xc8cdd6,
    roughness: 0.32,
    metalness: 0.78,
  }));

  const photoSlots = buildOrganicPhotoSlots(Math.max(1, initialPhotos.length), TREE_HEIGHT, TREE_RADIUS);
  const photoParticles = [];
  const pendingUploadQueue = [];

  function mountSinglePolaroid(img, meta, slotIndex) {
    const slot = photoSlots[slotIndex % photoSlots.length];
    const caption = meta.artistLabel ? `${meta.title} · ${meta.artistLabel}` : meta.title;
    const cardTex = track(buildPolaroidCardTexture(img, caption, { hd: false, maxAnisotropy }));
    const cardMat = track(new THREE.MeshBasicMaterial({
      map: cardTex,
      color: 0xdcd9d2,
    }));

    const paperMesh = new THREE.Mesh(paperGeo, paperMat);
    const frontCard = new THREE.Mesh(cardPlaneGeo, cardMat);
    frontCard.position.z = 0.017;

    const backCard = new THREE.Mesh(cardPlaneGeo, cardMat);
    backCard.rotation.y = Math.PI;
    backCard.position.z = -0.017;

    const clipMesh = new THREE.Mesh(clipGeo, clipMat);
    clipMesh.position.set(slot.clipOffsetX, 0.83, 0);

    const group = new THREE.Group();
    group.add(paperMesh, frontCard, backCard, clipMesh);
    group.scale.setScalar(slot.scale);

    photoMeshGroup.add(group);
    const p = new TreeParticle(group, 'PHOTO', false, null, meta);
    p.cardMat = cardMat;
    p.hdUpgraded = false;
    p.baseScale = slot.scale;
    p.swayPhase = slot.swayPhase;
    p.swaySpeed = slot.swaySpeed;
    p.posTree.copy(slot.position);

    // Compute natural irregular outward facing + hand-clipped roll/pitch/yaw tilt
    dummyLook.position.copy(slot.position);
    dummyLook.lookAt(0, slot.position.y, 0);
    dummyLook.rotateY(Math.PI + slot.yaw);
    dummyLook.rotateX(slot.pitch);
    dummyLook.rotateZ(slot.roll);
    p.quatTree.copy(dummyLook.quaternion);

    group.position.copy(p.posTree);
    group.quaternion.copy(p.quatTree);

    particles.push(p);
    photoParticles.push(p);
  }

  function upgradePolaroidToHd(photoParticle) {
    if (!photoParticle) return Promise.resolve();
    if (photoParticle.hdPromise) return photoParticle.hdPromise;
    photoParticle.hdUpgraded = true;
    photoParticle.hdPromise = decodeImageWithFallback(
      [photoParticle.meta?.hd, photoParticle.meta?.image],
      { cache: true },
    ).then((img) => {
      if (!img || destroyed) return;
      const meta = photoParticle.meta;
      const caption = meta.artistLabel ? `${meta.title} · ${meta.artistLabel}` : meta.title;
      const hdTex = track(buildPolaroidCardTexture(img, caption, { hd: true, maxAnisotropy }));
      const prevMap = photoParticle.cardMat.map;
      photoParticle.cardMat.map = hdTex;
      photoParticle.cardMat.needsUpdate = true;
      prevMap?.dispose?.();
    });
    return photoParticle.hdPromise;
  }

  async function upgradeCameraFacingPolaroids() {
    if (!photoParticles.length) return;
    mainGroup.updateMatrixWorld(true);
    const camPos = camera.position;
    const worldPos = new THREE.Vector3();
    const ranked = photoParticles
      .map((p) => {
        p.mesh.getWorldPosition(worldPos);
        return { p, distSq: worldPos.distanceToSquared(camPos) };
      })
      .sort((a, b) => a.distSq - b.distSq)
      .slice(0, 18);

    await Promise.race([
      Promise.all(ranked.map(({ p }) => upgradePolaroidToHd(p))),
      new Promise((resolve) => window.setTimeout(resolve, 850)),
    ]);
  }

  let destroyed = false;

  async function prefetchGalleryThumbnails() {
    await Promise.all(
      initialPhotos.map(async (item, index) => {
        const img = await decodeImageWithFallback([item.thumb, item.image]);
        if (!img || destroyed) return;
        pendingUploadQueue.push({ img, item, index });
      }),
    );
  }

  let mode = 'TREE';
  let focusIndex = -1;
  let focusTargetMesh = null;
  let treeRotationY = 0;

  function setMode(nextMode, nextFocusIndex = -1) {
    if (nextMode === 'FOCUS' && photoParticles.length > 0) {
      const idx = ((nextFocusIndex % photoParticles.length) + photoParticles.length) % photoParticles.length;
      mode = 'FOCUS';
      focusIndex = idx;
      const targetParticle = photoParticles[idx];
      focusTargetMesh = targetParticle.mesh;
      upgradePolaroidToHd(targetParticle);
      onModeChange?.(mode);
      onFocusChange?.(targetParticle.meta, idx, photoParticles.length);
      return;
    }
    mode = nextMode === 'SCATTER' ? 'SCATTER' : 'TREE';
    focusIndex = -1;
    focusTargetMesh = null;
    onModeChange?.(mode);
    onFocusChange?.(null, -1, photoParticles.length);
  }

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let downX = 0;
  let downY = 0;

  function pickPhotoAt(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return -1;
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(photoMeshGroup.children, true);
    if (!hits.length) return -1;
    let obj = hits[0].object;
    while (obj && obj.parent !== photoMeshGroup) obj = obj.parent;
    if (!obj) return -1;
    return photoParticles.findIndex((p) => p.mesh === obj);
  }

  function onPointerDown(event) {
    downX = event.clientX;
    downY = event.clientY;
  }

  function onPointerMove(event) {
    if (userControllingCamera) {
      renderer.domElement.style.cursor = 'grabbing';
      return;
    }
    const hoveredIdx = pickPhotoAt(event.clientX, event.clientY);
    renderer.domElement.style.cursor = hoveredIdx >= 0 ? 'pointer' : 'grab';
  }

  function onPointerUp(event) {
    if (Math.hypot(event.clientX - downX, event.clientY - downY) > 6) return;
    const hitIdx = pickPhotoAt(event.clientX, event.clientY);
    if (hitIdx >= 0) {
      if (mode === 'FOCUS' && hitIdx === focusIndex) setMode('TREE');
      else setMode('FOCUS', hitIdx);
    } else if (mode === 'FOCUS') {
      setMode('TREE');
    }
  }

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.addEventListener('pointerup', onPointerUp);

  let rafId = 0;
  let running = false;

  function updateSnowLayer(layer, dt, elapsed) {
    const arr = layer.geo.attributes.position.array;
    const breeze = Math.sin(elapsed * 0.35) * 0.85;
    for (let i = 0; i < layer.count; i += 1) {
      arr[i * 3 + 1] -= layer.speeds[i] * dt;
      arr[i * 3] += (Math.sin(elapsed * 1.4 + i) * layer.sways[i] + breeze) * dt;
      if (arr[i * 3 + 1] < -28) {
        arr[i * 3] = THREE.MathUtils.randFloatSpread(layer.spreadX);
        arr[i * 3 + 1] = 28;
        arr[i * 3 + 2] = THREE.MathUtils.randFloatSpread(layer.spreadZ) + layer.zOffset;
      }
    }
    layer.geo.attributes.position.needsUpdate = true;
  }

  function frame() {
    if (!running || destroyed) {
      rafId = 0;
      return;
    }
    rafId = window.requestAnimationFrame(frame);

    if (document.hidden) return;

    let uploadsThisFrame = 0;
    while (pendingUploadQueue.length > 0 && uploadsThisFrame < 3) {
      const next = pendingUploadQueue.shift();
      mountSinglePolaroid(next.img, next.item, next.index);
      uploadsThisFrame += 1;
    }

    const dt = Math.min(clock.getDelta(), 0.08);
    const elapsed = clock.elapsedTime;

    if (!reducedMotion && !userControllingCamera) {
      const spin = mode === 'TREE' ? 0.16 : 0.065;
      treeRotationY += spin * dt;
    }
    mainGroup.rotation.y = treeRotationY;
    mainGroup.updateMatrixWorld(true);

    for (let i = 0; i < particles.length; i += 1) {
      particles[i].update(dt, mode, focusTargetMesh, elapsed);
    }
    for (let i = 0; i < instancedMeshes.length; i += 1) {
      instancedMeshes[i].instanceMatrix.needsUpdate = true;
    }

    if (!reducedMotion) {
      updateSnowLayer(softSnowLayer, dt, elapsed);
      updateSnowLayer(crystalSnowLayer, dt, elapsed);
    }

    starMesh.lookAt(camera.position);
    starMat.emissiveIntensity = 1.05 + 0.25 * Math.sin(elapsed * 1.5);

    controls.update();
    composer.render();
  }

  function onResize() {
    if (destroyed) return;
    const { w, h } = getSize();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setSize(w, h);
    bloomPass.resolution.set(Math.round(w * 0.75), Math.round(h * 0.75));
  }

  const resizeObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => onResize())
    : null;
  resizeObserver?.observe(container);
  window.addEventListener('resize', onResize, { passive: true });

  const galleryReady = prefetchGalleryThumbnails();

  return {
    ready: galleryReady,
    start() {
      if (destroyed || running) return;
      onResize();
      clock.getDelta();
      running = true;
      rafId = window.requestAnimationFrame(frame);
    },
    stop() {
      running = false;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    },
    getMode: () => mode,
    getFocusedMeta: () => (focusIndex >= 0 && photoParticles[focusIndex] ? photoParticles[focusIndex].meta : null),
    setMode,
    stepFocus(delta = 1) {
      if (!photoParticles.length) return;
      const next = focusIndex < 0 ? 0 : focusIndex + delta;
      setMode('FOCUS', next);
    },
    /**
     * Renders an editorial monochrome KAMITSUBAKI Wiki postcard (Portrait 1200x1600 or Landscape 1600x1160)
     * with HD front-facing Polaroids, optional featured album mini-sleeve, optional sender credit, and QR code.
     */
    async renderPostcard({
      orientation = 'portrait',
      featuredPhoto = null,
      senderName = '',
      brandName = '神椿观测站',
      brandSub = 'KAMITSUBAKI STUDIO FAN WIKI',
      tagline = '收录神椿艺人、音乐、歌词与世界观的非官方粉丝百科',
      features = '艺人档案 · 全曲目歌词 · 活动编年史 · 世界观设定',
      scanHint = '扫码访问百科',
    } = {}) {
      while (pendingUploadQueue.length > 0) {
        const next = pendingUploadQueue.shift();
        mountSinglePolaroid(next.img, next.item, next.index);
      }

      // Upgrade front-facing Polaroids to crisp 480w HD + preload logo & featured cover in parallel
      const featuredSources = featuredPhoto
        ? [featuredPhoto.hd, featuredPhoto.thumb, featuredPhoto.image]
        : [];
      const [, logoImg, featuredImg] = await Promise.all([
        upgradeCameraFacingPolaroids(),
        decodeImage('/brand/main-logo-dark.svg', { cache: true }),
        featuredSources.length ? decodeImageWithFallback(featuredSources, { cache: true }) : Promise.resolve(null),
      ]);

      const isPortrait = orientation !== 'landscape';
      const W = isPortrait ? 1200 : 1600;
      const H = isPortrait ? 1600 : 1160;
      const artX = 44;
      const artY = 44;
      const artW = W - 88;
      const artH = isPortrait ? 1280 : 876;

      const out = document.createElement('canvas');
      out.width = W;
      out.height = H;
      const ctx = out.getContext('2d');

      // 1. Clean Graphite Art-Book Base
      ctx.fillStyle = '#090b0f';
      ctx.fillRect(0, 0, W, H);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
      ctx.lineWidth = 1;
      ctx.strokeRect(22.5, 22.5, W - 45, H - 45);

      // 2. Native aspect 1.6x offscreen capture with medium-telephoto framing (zero distortion, larger Polaroids)
      const prevPixelRatio = renderer.getPixelRatio();
      const prevCamPos = camera.position.clone();
      const prevCamQuat = camera.quaternion.clone();
      const prevAspect = camera.aspect;
      const prevFov = camera.fov;
      const prevTarget = controls.target.clone();

      renderer.setPixelRatio(1.6);
      renderer.setSize(artW, artH, false);
      composer.setSize(artW, artH);
      bloomPass.resolution.set(Math.round(artW * 0.75), Math.round(artH * 0.75));
      camera.aspect = artW / artH;

      if (mode === 'TREE' || mode === 'SCATTER') {
        camera.fov = isPortrait ? 34.5 : 36.5;
        const dx = prevCamPos.x - prevTarget.x;
        const dz = prevCamPos.z - prevTarget.z;
        const azimuth = (Math.abs(dx) < 1e-4 && Math.abs(dz) < 1e-4) ? 0 : Math.atan2(dx, dz);
        const captureTargetY = mode === 'TREE' ? (isPortrait ? 0.55 : 0.75) : 0.5;
        const captureDist = mode === 'TREE'
          ? (isPortrait ? 49.5 : 48.0)
          : Math.max(46, Math.hypot(dx, dz));
        camera.position.set(
          Math.sin(azimuth) * captureDist,
          captureTargetY + 0.5,
          Math.cos(azimuth) * captureDist,
        );
        camera.lookAt(0, captureTargetY, 0);
      }
      camera.updateProjectionMatrix();
      starMesh.lookAt(camera.position);
      composer.render();

      const gl = renderer.domElement;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(artX, artY, artW, artH, 14);
      ctx.clip();
      ctx.drawImage(gl, 0, 0, gl.width, gl.height, artX, artY, artW, artH);

      // Subtle atmospheric studio mist glow behind canopy + gentle bottom vignette so dark space feels tactile
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const mist = ctx.createRadialGradient(
        artX + artW * 0.5,
        artY + artH * 0.52,
        24,
        artX + artW * 0.5,
        artY + artH * 0.52,
        Math.max(artW, artH) * 0.56,
      );
      mist.addColorStop(0, 'rgba(38, 72, 56, 0.14)');
      mist.addColorStop(0.55, 'rgba(24, 34, 48, 0.07)');
      mist.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = mist;
      ctx.fillRect(artX, artY, artW, artH);
      ctx.restore();

      // 2.5% fine editorial paper grain to eliminate digital banding
      const grainPattern = ctx.createPattern(getFilmGrainTile(), 'repeat');
      if (grainPattern) {
        ctx.save();
        ctx.globalAlpha = 0.026;
        ctx.globalCompositeOperation = 'overlay';
        ctx.fillStyle = grainPattern;
        ctx.fillRect(artX, artY, artW, artH);
        ctx.restore();
      }
      ctx.restore();

      // Synchronously restore live viewport immediately so user sees zero flicker
      renderer.setPixelRatio(prevPixelRatio);
      camera.fov = prevFov;
      camera.position.copy(prevCamPos);
      camera.quaternion.copy(prevCamQuat);
      camera.aspect = prevAspect;
      controls.target.copy(prevTarget);
      onResize();
      starMesh.lookAt(camera.position);
      composer.render();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(artX, artY, artW, artH, 14);
      ctx.stroke();

      // Top-left gallery datestamp + optional top-right sender credit
      ctx.save();
      ctx.textAlign = 'left';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '2.4px';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
      ctx.font = '500 12px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText('DECEMBER 25 · KAMITSUBAKI OBSERVATORY', artX + 26, artY + 38);

      const cleanSender = String(senderName || '').trim().slice(0, 22);
      if (cleanSender) {
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        if ('letterSpacing' in ctx) ctx.letterSpacing = '1.2px';
        ctx.font = '500 13px "Noto Sans SC", "Noto Sans JP", ui-monospace, sans-serif';
        ctx.fillText(`FROM · ${cleanSender}`, artX + artW - 26, artY + 38);
      }
      ctx.restore();

      // Optional bottom-left Featured Album Mini-Sleeve inside artwork frame
      if (featuredPhoto) {
        const sleeveH = 68;
        const sleeveX = artX + 22;
        const sleeveY = artY + artH - sleeveH - 22;
        const titleLine = featuredPhoto.title || '';
        const artistLine = featuredPhoto.artistLabel || '';

        ctx.save();
        ctx.font = '600 15px "Noto Sans JP", "Noto Sans SC", system-ui, sans-serif';
        const titleW = ctx.measureText(titleLine).width;
        ctx.font = '400 13px "Noto Sans JP", "Noto Sans SC", system-ui, sans-serif';
        const artistW = artistLine ? ctx.measureText(` · ${artistLine}`).width : 0;
        const textSpan = Math.min(320, Math.max(128, titleW + artistW));
        const sleeveW = (featuredImg ? 64 : 16) + textSpan + 22;

        ctx.fillStyle = 'rgba(11, 13, 18, 0.78)';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(sleeveX, sleeveY, sleeveW, sleeveH, 10);
        ctx.fill();
        ctx.stroke();

        let labelX = sleeveX + 16;
        if (featuredImg) {
          const thumbSize = 48;
          const thumbX = sleeveX + 10;
          const thumbY = sleeveY + 10;
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(thumbX, thumbY, thumbSize, thumbSize, 6);
          ctx.clip();
          const iw = featuredImg.naturalWidth || featuredImg.width || thumbSize;
          const ih = featuredImg.naturalHeight || featuredImg.height || thumbSize;
          const side = Math.min(iw, ih);
          ctx.drawImage(
            featuredImg,
            (iw - side) * 0.5,
            (ih - side) * 0.5,
            side,
            side,
            thumbX,
            thumbY,
            thumbSize,
            thumbSize,
          );
          ctx.restore();
          labelX = thumbX + thumbSize + 14;
        }

        ctx.textAlign = 'left';
        if ('letterSpacing' in ctx) ctx.letterSpacing = '1.8px';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
        ctx.font = '500 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText('WINTER PICK', labelX, sleeveY + 25);

        if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
        const combined = artistLine ? `${titleLine} · ${artistLine}` : titleLine;
        ctx.fillStyle = '#f5f6f8';
        ctx.font = '500 14.5px "Noto Sans JP", "Noto Sans SC", system-ui, sans-serif';
        ctx.fillText(combined, labelX, sleeveY + 48, textSpan);
        ctx.restore();
      }

      // 3. Editorial Monochrome KAMITSUBAKI Wiki Promotional Colophon Footer
      const footY = artY + artH + (isPortrait ? 32 : 24);
      let textLeftX = 52;

      if (logoImg) {
        const boxS = isPortrait ? 112 : 108;
        const iconS = isPortrait ? 82 : 78;
        const padS = (boxS - iconS) * 0.5;
        ctx.save();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(48, footY + (isPortrait ? 18 : 12), boxS, boxS, 14);
        ctx.fill();
        ctx.stroke();
        ctx.drawImage(logoImg, 48 + padS, footY + (isPortrait ? 18 : 12) + padS, iconS, iconS);
        ctx.restore();
        textLeftX = 48 + boxS + 24;
      }

      const qrSize = isPortrait ? 124 : 114;
      const qrX = W - 48 - qrSize;
      const qrY = footY + (isPortrait ? 8 : 6);
      const maxCopyWidth = qrX - 44 - textLeftX;

      ctx.save();
      ctx.textAlign = 'left';
      ctx.fillStyle = '#f6f7f9';
      ctx.font = `600 ${isPortrait ? 30 : 28}px "Noto Serif SC", "Noto Serif JP", Georgia, serif`;
      ctx.fillText(brandName, textLeftX, footY + (isPortrait ? 38 : 36));

      const nameWidth = ctx.measureText(brandName).width;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.46)';
      ctx.font = '500 12px ui-monospace, SFMono-Regular, Menlo, sans-serif';
      ctx.fillText(
        brandSub,
        textLeftX + nameWidth + 14,
        footY + (isPortrait ? 35 : 33),
        Math.max(120, maxCopyWidth - nameWidth - 14),
      );

      ctx.fillStyle = 'rgba(232, 236, 244, 0.82)';
      ctx.font = `400 ${isPortrait ? 17.5 : 17}px "Noto Sans SC", "Noto Sans JP", system-ui, sans-serif`;
      ctx.fillText(tagline, textLeftX, footY + (isPortrait ? 72 : 68), maxCopyWidth);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.46)';
      ctx.font = '400 13px "Noto Sans SC", "Noto Sans JP", system-ui, sans-serif';
      ctx.fillText(features, textLeftX, footY + (isPortrait ? 98 : 93), maxCopyWidth);

      const domainText = 'kamitsubaki.wiki';
      ctx.font = '500 14px ui-monospace, SFMono-Regular, Menlo, monospace';
      const pillW = ctx.measureText(domainText).width + 26;
      const pillY = footY + (isPortrait ? 114 : 107);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(textLeftX, pillY, pillW, 26, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(domainText, textLeftX + 13, pillY + 18);
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(qrX - 24, footY + 14);
      ctx.lineTo(qrX - 24, footY + (isPortrait ? 140 : 128));
      ctx.stroke();
      ctx.restore();

      drawPromoQrCode(ctx, qrX, qrY, qrSize);

      ctx.save();
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
      ctx.font = '400 12px "Noto Sans SC", "Noto Sans JP", system-ui, sans-serif';
      ctx.fillText(scanHint, qrX + qrSize / 2, qrY + qrSize + 19);
      ctx.restore();

      const blob = await new Promise((resolve) => out.toBlob(resolve, 'image/png'));
      if (!blob) return null;
      const stamp = new Date().toISOString().slice(0, 10);
      const suffix = isPortrait ? 'portrait' : 'card';
      return {
        blob,
        width: W,
        height: H,
        filename: `kamitsubaki-wiki-christmas-${suffix}-${stamp}.png`,
      };
    },
    async exportPostcard(options = {}) {
      const rendered = await this.renderPostcard(options);
      if (!rendered?.blob) return false;
      const url = URL.createObjectURL(rendered.blob);
      const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
        || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
      if (isIOS) {
        window.open(url, '_blank');
      } else {
        const a = document.createElement('a');
        a.download = rendered.filename;
        a.href = url;
        a.click();
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      return true;
    },
    destroy() {
      destroyed = true;
      running = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      composer.dispose?.();
      disposables.forEach((d) => d?.dispose?.());
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

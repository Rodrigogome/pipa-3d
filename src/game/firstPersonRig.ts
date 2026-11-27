import * as THREE from 'three';
import {
  computeReelWoundFillRatio,
  woundFillToRadialScale,
} from './botCarretilha';
import type { BikeModelSpec } from './bikeCatalog';
import type { BikeRideState } from './bikePhysics';
import type { ReelAnchorInfo } from './kiteLine';
import type { KitePhysicsState } from './kitePhysics';
import { PLAYER_EYE_HEIGHT } from './physics';
import type { PlayerState } from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export interface FirstPersonRigInput {
  playerYaw: number;
  playerPitch: number;
  walkDistance: number;
  isGrounded: boolean;
  isSprinting: boolean;
  kiteMode: 'flying' | 'stowed' | 'lost';
  isPulling: boolean;
  desbiqueActive: boolean;
  desbiquePulse: number;
  tension: number;
  reelVelocity: number;
  letOutSlack: number;
  windingPhase: number;
  windingSpeed: number;
  isRetracting?: boolean;
  bareHandLineMode?: boolean;
  isZooming: boolean;
  elapsedTime: number;
  dt: number;
}

export interface FirstPersonRigState {
  initialized: boolean;
  bodyYaw: number;
  armPitch: number;
  zoomFactor: number;
  zoomDropY: number;
  bareHandMode: boolean;
  bareHandBlend: number;
  bareReelPullBlend: number;
  bareReelCyclePhase: number;
  giveLineBlend: number;
  reelInBlend: number;
  reelHoldTimer: number;
  lineReleasedToSpool: number;
  desbiqueBlend: number;
  puxaoBlend: number;
  rightPalmRollRad: number;
  rightPalmRollDeg: number;
  cuppedAmount: number;
  lineFlowPhase: number;
  desbiqueCyclePhase: number;
  spoolAngle: number;
  walkBobX: number;
  walkBobY: number;
  rightHandOffsetX: number;
  rightHandOffsetY: number;
  rightHandOffsetZ: number;
  leftHandOffsetY: number;
  carretilhaCounterPitch: number;
}

export function createInitialRigState(playerYaw = 0, playerPitch = 0): FirstPersonRigState {
  return {
    initialized: false,
    bodyYaw: playerYaw,
    armPitch: clamp(playerPitch * 0.72, -0.22, 0.72),
    zoomFactor: 0,
    zoomDropY: 0,
    bareHandMode: false,
    bareHandBlend: 0,
    bareReelPullBlend: 0,
    bareReelCyclePhase: 0,
    giveLineBlend: 0,
    reelInBlend: 0,
    reelHoldTimer: 0,
    lineReleasedToSpool: 0,
    desbiqueBlend: 0,
    puxaoBlend: 0,
    rightPalmRollRad: 0,
    rightPalmRollDeg: 0,
    cuppedAmount: 0,
    lineFlowPhase: 0,
    desbiqueCyclePhase: 0,
    spoolAngle: 0,
    walkBobX: 0,
    walkBobY: 0,
    rightHandOffsetX: 0,
    rightHandOffsetY: 0,
    rightHandOffsetZ: 0,
    leftHandOffsetY: 0,
    carretilhaCounterPitch: 0,
  };
}

/**
 * Pure deterministic rig kinematics solver (unit-tested in node:test).
 * Decouples torso yaw/carretilha horizon attitude from twitchy camera pitch/look,
 * drives "Enrolando" (finger-in-hole cranking + releasing line), "Dando Linha"
 * (palm-up cupped conchinha), "Desbique", "Puxão", spool rotation, and zoom exit.
 */
export function stepFirstPersonRigState(
  state: FirstPersonRigState,
  input: FirstPersonRigInput,
): FirstPersonRigState {
  const dt = clamp(input.dt, 0, 0.05);
  if (!state.initialized) {
    state.initialized = true;
    state.bodyYaw = input.playerYaw;
    state.armPitch = clamp(input.playerPitch * 0.72, -0.22, 0.72);
  }

  // 1. Torso-space yaw lag + horizon-friendly pitch tracking (carretilha does not spin 1:1 with camera)
  const yawErr = wrapAngle(input.playerYaw - state.bodyYaw);
  const yawRate = 1 - Math.exp(-9.2 * dt);
  state.bodyYaw = wrapAngle(state.bodyYaw + yawErr * yawRate);

  const targetArmPitch = clamp(input.playerPitch * 0.72, -0.22, 0.72);
  state.armPitch += (targetArmPitch - state.armPitch) * (1 - Math.exp(-10.5 * dt));

  // Counter-pitch carretilha against steep pitch so the reel remains naturally horizon-grounded
  state.carretilhaCounterPitch = -state.armPitch * 0.58;

  // 2. Smooth Zoom Transition (hands & arms exit cleanly below camera FOV during zoom)
  const zoomTarget = input.isZooming ? 1 : 0;
  state.zoomFactor += (zoomTarget - state.zoomFactor) * (1 - Math.exp(-9.5 * dt));
  const smoothZoom = state.zoomFactor * state.zoomFactor * (3 - 2 * state.zoomFactor);
  state.zoomDropY = -0.56 * smoothZoom;

  // 3. Reeling In ("Enrolando a Linha") vs Bare-Hand Line Mode ("segurando só a linha nas duas mãos"):
  const bareHand = Boolean(input.bareHandLineMode);
  state.bareHandMode = bareHand;
  state.bareHandBlend += ((bareHand ? 1 : 0) - state.bareHandBlend) * (1 - Math.exp(-16.0 * dt));

  const isReelingInRaw =
    (input.kiteMode === 'flying' && input.reelVelocity > 0.12) ||
    (input.kiteMode === 'lost' && Boolean(input.isRetracting));
  if (isReelingInRaw) {
    state.reelHoldTimer = 0.36;
  } else {
    state.reelHoldTimer = Math.max(0, state.reelHoldTimer - dt);
  }
  const isReelingIn = isReelingInRaw || state.reelHoldTimer > 0;
  const reelTarget = !bareHand && isReelingIn ? 1 : 0;
  const reelRate = reelTarget > 0 ? 15.0 : 8.5;
  state.reelInBlend += (reelTarget - state.reelInBlend) * (1 - Math.exp(-reelRate * dt));
  state.lineReleasedToSpool = bareHand ? 0 : clamp((state.reelInBlend - 0.12) / 0.52, 0, 1);

  const barePullTarget = bareHand && isReelingIn ? 1 : 0;
  state.bareReelPullBlend +=
    (barePullTarget - state.bareReelPullBlend) * (1 - Math.exp(-12.0 * dt));
  if (state.bareReelPullBlend > 0.02) {
    const pullCycleSpeed = clamp(Math.abs(input.reelVelocity) * 0.9, 4.2, 8.8);
    state.bareReelCyclePhase += pullCycleSpeed * dt;
  }

  // 4. Giving Line ("Dando Linha"): active when Scroll Up lets line out (reelVelocity < 0 or letOutSlack > 0.04)
  const isGivingLine =
    !isReelingIn &&
    input.kiteMode === 'flying' &&
    !input.isPulling &&
    (input.reelVelocity < -0.15 || input.letOutSlack > 0.035);
  const giveTarget = isGivingLine ? 1 : 0;
  const giveRate = isGivingLine ? 14.0 : 8.5;
  state.giveLineBlend += (giveTarget - state.giveLineBlend) * (1 - Math.exp(-giveRate * dt));

  if (state.giveLineBlend > 0.02) {
    const flowRate = Math.max(4.5, Math.abs(input.reelVelocity) * 1.45);
    state.lineFlowPhase += flowRate * dt;
  }

  // 5. Puxão vs Desbique blends
  const puxaoTarget = !isReelingIn && input.kiteMode === 'flying' && input.isPulling ? 1 : 0;
  state.puxaoBlend += (puxaoTarget - state.puxaoBlend) * (1 - Math.exp(-18.0 * dt));

  const desbiqueTarget =
    input.kiteMode === 'flying' && input.desbiqueActive && !input.isPulling && !isGivingLine && !isReelingIn
      ? 1
      : 0;
  state.desbiqueBlend += (desbiqueTarget - state.desbiqueBlend) * (1 - Math.exp(-11.0 * dt));

  if (state.desbiqueBlend > 0.02) {
    state.desbiqueCyclePhase += (5.8 + input.desbiquePulse * 4.0) * dt;
  }

  // 6. Right Palm Roll & Cupped Shape ("palma de lado" -> "palma para cima + conchinha")
  const baseSidewaysRoll = -0.04;
  const giveSupination = -1.45; // rotates inner palm skyward (+Y) into open "conchinha"
  const puxaoGripTilt = 0.14; // firmer vertical pull grip during Puxão
  const desbiqueWristTilt =
    state.desbiqueBlend * (-0.20 + Math.sin(state.desbiqueCyclePhase) * 0.15);

  state.rightPalmRollRad =
    (baseSidewaysRoll +
      state.giveLineBlend * giveSupination +
      state.puxaoBlend * puxaoGripTilt +
      desbiqueWristTilt) *
    (1 - state.reelInBlend * 0.65);
  state.rightPalmRollDeg = Math.round((-state.rightPalmRollRad * 180) / Math.PI);
  state.cuppedAmount = clamp(state.giveLineBlend * (1 - state.reelInBlend), 0, 1);

  // 7. Right Hand & Left Hand Spatial Choreography
  const tensionJitter =
    state.puxaoBlend > 0.25
      ? Math.sin(input.elapsedTime * 34.0) * 0.0022 * input.tension * state.puxaoBlend
      : 0;

  // Walk sway synced to footsteps
  const walkAmp = input.isGrounded ? (input.isSprinting ? 0.011 : 0.0055) : 0;
  state.walkBobX = Math.cos(input.walkDistance * 1.8) * walkAmp;
  state.walkBobY = Math.sin(input.walkDistance * 3.6) * walkAmp * 0.8;

  const desbiqueFlickZ =
    state.desbiqueBlend *
    (Math.sin(state.desbiqueCyclePhase) * 0.018 - input.desbiquePulse * 0.014);
  const desbiqueFlickY =
    state.desbiqueBlend * Math.cos(state.desbiqueCyclePhase) * 0.012;

  const giveSlideOffset =
    state.giveLineBlend * (Math.sin(state.lineFlowPhase) * 0.014);

  state.rightHandOffsetX =
    state.walkBobX * 0.7 -
    state.giveLineBlend * 0.025 +
    state.puxaoBlend * 0.018 +
    smoothZoom * 0.11 +
    tensionJitter;

  state.rightHandOffsetY =
    state.walkBobY +
    state.zoomDropY -
    state.puxaoBlend * 0.024 +
    state.giveLineBlend * 0.012 +
    desbiqueFlickY;

  state.rightHandOffsetZ =
    state.puxaoBlend * 0.055 -
    state.giveLineBlend * 0.02 +
    desbiqueFlickZ +
    giveSlideOffset +
    smoothZoom * 0.09;

  state.leftHandOffsetY =
    state.walkBobY * 0.85 +
    state.zoomDropY -
    state.puxaoBlend * 0.008;

  // 8. Carretilha Spool Angle (calm natural human cranking speed, proportional to reelVelocity)
  if (!bareHand) {
    if (Math.abs(input.windingPhase) > 1e-5) {
      state.spoolAngle = input.windingPhase;
    } else if (Math.abs(input.windingSpeed) > 0.05) {
      state.spoolAngle += input.windingSpeed * dt;
    } else if (isReelingIn) {
      const proportionalSpeed = clamp(Math.abs(input.reelVelocity) * 0.95, 4.5, 9.5);
      state.spoolAngle += proportionalSpeed * dt;
    }
  }

  return state;
}

interface SkinTextureSet {
  skinMap: THREE.CanvasTexture | null;
  palmMap: THREE.CanvasTexture | null;
  armBump: THREE.CanvasTexture | null;
  fingerBump: THREE.CanvasTexture | null;
  sleeveMap: THREE.CanvasTexture | null;
  sleeveBump: THREE.CanvasTexture | null;
  metalMap: THREE.CanvasTexture | null;
  dispose: () => void;
}

function createRigTextures(maxAnisotropy: number): SkinTextureSet {
  if (typeof document === 'undefined') {
    return {
      skinMap: null,
      palmMap: null,
      armBump: null,
      fingerBump: null,
      sleeveMap: null,
      sleeveBump: null,
      metalMap: null,
      dispose: () => {},
    };
  }

  const disposables: THREE.Texture[] = [];

  // 1. Uniform Brazilian Warm Skin Albedo (shared across arm, wrist, palm, fingers -> zero seam)
  const skinCanvas = document.createElement('canvas');
  skinCanvas.width = 256;
  skinCanvas.height = 256;
  const sCtx = skinCanvas.getContext('2d')!;
  sCtx.fillStyle = '#c88964';
  sCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) {
    const px = ((i * 73) % 256);
    const py = ((i * 139) % 256);
    sCtx.fillStyle = i % 2 === 0 ? 'rgba(165, 102, 70, 0.045)' : 'rgba(232, 180, 148, 0.04)';
    sCtx.fillRect(px, py, 2, 2);
  }
  const skinMap = new THREE.CanvasTexture(skinCanvas);
  skinMap.colorSpace = THREE.SRGBColorSpace;
  skinMap.anisotropy = maxAnisotropy;
  disposables.push(skinMap);

  // 2. Palm + Finger Crease Map (uniform #c88964 base across whole arm+hand;
  //    natural palm creases positioned at v ∈ [0.68..0.95], u ∈ [0.55..0.95] matching ventral palm UVs!)
  const palmCanvas = document.createElement('canvas');
  palmCanvas.width = 256;
  palmCanvas.height = 256;
  const pCtx = palmCanvas.getContext('2d')!;
  pCtx.drawImage(skinCanvas, 0, 0);

  // Subtle warm shading across ventral palm zone (theta in [PI, 2PI] -> u in [0.5, 1.0], v in [0.66, 0.96])
  // Note: Canvas y = (1 - v) * 256, so v in [0.66..0.96] -> y in [10..88], u in [0.55..0.95] -> x in [140..244]
  const palmGlow = pCtx.createRadialGradient(192, 48, 6, 192, 48, 44);
  palmGlow.addColorStop(0, 'rgba(222, 162, 130, 0.24)');
  palmGlow.addColorStop(1, 'rgba(168, 105, 74, 0.04)');
  pCtx.fillStyle = palmGlow;
  pCtx.fillRect(132, 8, 120, 86);

  // Natural palm creases (linhas naturais da palma) baked cleanly into the seamless palm UV region
  pCtx.strokeStyle = 'rgba(112, 58, 36, 0.28)';
  pCtx.lineCap = 'round';
  pCtx.lineWidth = 1.6;
  // Linha da vida
  pCtx.beginPath();
  pCtx.moveTo(162, 72);
  pCtx.quadraticCurveTo(176, 48, 170, 22);
  pCtx.stroke();
  // Linha da cabeça
  pCtx.lineWidth = 1.4;
  pCtx.beginPath();
  pCtx.moveTo(156, 54);
  pCtx.quadraticCurveTo(192, 46, 226, 38);
  pCtx.stroke();
  // Linha do coração
  pCtx.beginPath();
  pCtx.moveTo(228, 22);
  pCtx.quadraticCurveTo(194, 30, 168, 20);
  pCtx.stroke();
  // Vincos finos na palma
  pCtx.lineWidth = 1.0;
  pCtx.strokeStyle = 'rgba(112, 58, 36, 0.18)';
  pCtx.beginPath();
  pCtx.moveTo(186, 62);
  pCtx.lineTo(196, 28);
  pCtx.stroke();

  const palmMap = new THREE.CanvasTexture(palmCanvas);
  palmMap.colorSpace = THREE.SRGBColorSpace;
  palmMap.anisotropy = maxAnisotropy;
  disposables.push(palmMap);

  // 3a. Smooth Forearm/Palm Pore Bump (no wrist rings!)
  const armBumpCanvas = document.createElement('canvas');
  armBumpCanvas.width = 256;
  armBumpCanvas.height = 256;
  const abCtx = armBumpCanvas.getContext('2d')!;
  abCtx.fillStyle = '#808080';
  abCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) {
    const px = (i * 97) % 256;
    const py = (i * 53) % 256;
    abCtx.fillStyle = i % 2 === 0 ? 'rgba(116,116,116,0.16)' : 'rgba(140,140,140,0.14)';
    abCtx.fillRect(px, py, 2, 1);
  }
  const armBump = new THREE.CanvasTexture(armBumpCanvas);
  armBump.anisotropy = maxAnisotropy;
  disposables.push(armBump);

  // 3b. Finger Joint Crease Bump Map (vincos nos dedos)
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 256;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.drawImage(armBumpCanvas, 0, 0);
  bCtx.strokeStyle = 'rgba(42,42,42,0.75)';
  bCtx.lineWidth = 3;
  [72, 144, 204].forEach((gy) => {
    bCtx.beginPath();
    bCtx.moveTo(20, gy);
    bCtx.quadraticCurveTo(128, gy + 5, 236, gy);
    bCtx.stroke();
    bCtx.beginPath();
    bCtx.moveTo(28, gy + 7);
    bCtx.quadraticCurveTo(128, gy + 11, 228, gy + 7);
    bCtx.stroke();
  });
  const fingerBump = new THREE.CanvasTexture(bumpCanvas);
  fingerBump.anisotropy = maxAnisotropy;
  disposables.push(fingerBump);

  // 4. Cloth Sleeve Texture + Wrinkle/Fold Bump (manga de pano com franzidos e dobras)
  const sleeveCanvas = document.createElement('canvas');
  sleeveCanvas.width = 256;
  sleeveCanvas.height = 256;
  const slCtx = sleeveCanvas.getContext('2d')!;
  slCtx.fillStyle = '#273b52';
  slCtx.fillRect(0, 0, 256, 256);
  // Subtle cotton fabric weave + fold shading
  for (let y = 0; y < 256; y += 3) {
    slCtx.fillStyle = y % 6 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(8,15,24,0.055)';
    slCtx.fillRect(0, y, 256, 1.5);
  }
  for (let x = 0; x < 256; x += 4) {
    slCtx.fillStyle = 'rgba(255,255,255,0.02)';
    slCtx.fillRect(x, 0, 1, 256);
  }
  // Athletic stripe trim near cuff edge
  slCtx.fillStyle = '#eab308';
  slCtx.fillRect(0, 232, 256, 7);
  slCtx.fillStyle = '#182636';
  slCtx.fillRect(0, 239, 256, 17);

  const sleeveMap = new THREE.CanvasTexture(sleeveCanvas);
  sleeveMap.colorSpace = THREE.SRGBColorSpace;
  sleeveMap.anisotropy = maxAnisotropy;
  disposables.push(sleeveMap);

  const sleeveBumpCanvas = document.createElement('canvas');
  sleeveBumpCanvas.width = 256;
  sleeveBumpCanvas.height = 256;
  const sbCtx = sleeveBumpCanvas.getContext('2d')!;
  sbCtx.fillStyle = '#808080';
  sbCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 18; i++) {
    const y = 30 + i * 11;
    const grad = sbCtx.createLinearGradient(0, y - 5, 0, y + 6);
    grad.addColorStop(0, '#5a5a5a');
    grad.addColorStop(0.5, '#b8b8b8');
    grad.addColorStop(1, '#585858');
    sbCtx.fillStyle = grad;
    sbCtx.beginPath();
    sbCtx.moveTo(0, y);
    sbCtx.bezierCurveTo(80, y + (i % 2 === 0 ? 7 : -6), 175, y - (i % 2 === 0 ? 5 : -7), 256, y);
    sbCtx.lineTo(256, y + 8);
    sbCtx.lineTo(0, y + 8);
    sbCtx.closePath();
    sbCtx.fill();
  }
  const sleeveBump = new THREE.CanvasTexture(sleeveBumpCanvas);
  sleeveBump.anisotropy = maxAnisotropy;
  disposables.push(sleeveBump);

  // 5. Brushed Aluminum Texture for Carretilha
  const metalCanvas = document.createElement('canvas');
  metalCanvas.width = 256;
  metalCanvas.height = 256;
  const mCtx = metalCanvas.getContext('2d')!;
  mCtx.fillStyle = '#d8dee6';
  mCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) {
    const shade = 205 + Math.round(Math.sin(y * 0.7) * 14 + ((y * 37) % 16));
    mCtx.fillStyle = `rgb(${shade},${shade + 4},${shade + 9})`;
    mCtx.fillRect(0, y, 256, 1);
  }
  const metalMap = new THREE.CanvasTexture(metalCanvas);
  metalMap.colorSpace = THREE.SRGBColorSpace;
  metalMap.anisotropy = maxAnisotropy;
  disposables.push(metalMap);

  return {
    skinMap,
    palmMap,
    armBump,
    fingerBump,
    sleeveMap,
    sleeveBump,
    metalMap,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

interface ArmRingSpec {
  z: number;
  y: number;
  x: number;
  rx: number;
  ry: number;
  flattenPalm?: number;
}

/**
 * Builds a single seamless lofted mesh from upper forearm (behind eye plane) -> elbow -> slim forearm -> wrist -> palm.
 * Zero wrist seam, zero floating bicep gap!
 */
export function buildSeamlessArmAndPalmGeometry(side: 'left' | 'right'): THREE.BufferGeometry {
  const s = side === 'right' ? 1 : -1;
  // Local hand/wrist origin = (0, 0, 0) at center of palm base. +Z goes back toward player's elbow/shoulder!
  // Arm angles naturally toward outer bottom edge so rear end sits well behind camera z > 0.35.
  const rings: ArmRingSpec[] = [
    { z: 0.48, y: -0.145, x: s * 0.145, rx: 0.036, ry: 0.034 }, // Rear upper forearm (offscreen behind eye)
    { z: 0.37, y: -0.115, x: s * 0.112, rx: 0.034, ry: 0.032 }, // Elbow fold region
    { z: 0.27, y: -0.082, x: s * 0.078, rx: 0.031, ry: 0.029 }, // Mid-upper forearm (slim)
    { z: 0.18, y: -0.048, x: s * 0.048, rx: 0.027, ry: 0.024 }, // Lower forearm
    { z: 0.105, y: -0.020, x: s * 0.022, rx: 0.0235, ry: 0.0185 }, // Slim wrist
    { z: 0.055, y: -0.005, x: s * 0.006, rx: 0.026, ry: 0.0155 }, // Wrist-to-palm bridge
    { z: 0.022, y: 0.001, x: 0, rx: 0.0335, ry: 0.0145, flattenPalm: 0.35 }, // Palm heel (thenar/hypothenar)
    { z: -0.016, y: 0.002, x: 0, rx: 0.0375, ry: 0.0138, flattenPalm: 0.5 }, // Mid palm
    { z: -0.048, y: 0.001, x: 0, rx: 0.0365, ry: 0.0125, flattenPalm: 0.4 }, // Knuckle bridge
    { z: -0.062, y: -0.001, x: 0, rx: 0.028, ry: 0.009, flattenPalm: 0.3 }, // Rounded knuckle edge cap
  ];

  const radialSegs = 20;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    const v = r / (rings.length - 1);
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      let lx = cosT * ring.rx;
      let ly = sinT * ring.ry;

      // Subtle anatomical palm hollowing on ventral (+Y in palm-up / -Y in palm-down) face
      if (ring.flattenPalm && sinT < 0) {
        ly *= 1 - ring.flattenPalm * 0.28;
        // Slight thumb-side mound bulge
        if (cosT * s < -0.15) {
          ly -= 0.0028 * ring.flattenPalm;
        }
      }

      positions.push(ring.x + lx, ring.y + ly, ring.z);
      uvs.push(u, v);
    }
  }

  const stride = radialSegs + 1;
  for (let r = 0; r < rings.length - 1; r++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = r * stride + j;
      const b = a + 1;
      const c = (r + 1) * stride + j;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  // Close knuckle front tip cleanly so hand never shows open backface
  const tipCenterIdx = positions.length / 3;
  const last = rings[rings.length - 1];
  positions.push(last.x, last.y - 0.001, last.z - 0.004);
  uvs.push(0.5, 1.0);
  const lastRingStart = (rings.length - 1) * stride;
  for (let j = 0; j < radialSegs; j++) {
    indices.push(lastRingStart + j, tipCenterIdx, lastRingStart + j + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds sculpted cloth sleeve (manga de pano) with forearm/elbow folds (franzidos e dobras)
 * and a separate stitched cuff collar (barra no punho).
 */
export function buildClothSleeveGeometry(side: 'left' | 'right'): {
  sleeveGeo: THREE.BufferGeometry;
  cuffGeo: THREE.BufferGeometry;
} {
  const s = side === 'right' ? 1 : -1;
  // Follows exact forearm path from behind eye (z = 0.49) down to mid-forearm cuff (z = 0.145)
  const rings = [
    { z: 0.49, y: -0.148, x: s * 0.148, rx: 0.044, ry: 0.042, fold: 0.0025 },
    { z: 0.41, y: -0.126, x: s * 0.124, rx: 0.043, ry: 0.041, fold: 0.0042 },
    { z: 0.34, y: -0.104, x: s * 0.101, rx: 0.041, ry: 0.039, fold: 0.0052 }, // Elbow gathers
    { z: 0.27, y: -0.082, x: s * 0.078, rx: 0.0385, ry: 0.0365, fold: 0.0045 },
    { z: 0.21, y: -0.060, x: s * 0.058, rx: 0.0355, ry: 0.0335, fold: 0.0038 }, // Forearm creases
    { z: 0.16, y: -0.041, x: s * 0.041, rx: 0.033, ry: 0.030, fold: 0.0028 },
    { z: 0.145, y: -0.034, x: s * 0.035, rx: 0.0315, ry: 0.0285, fold: 0.0014 },
  ];

  const radialSegs = 22;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    const v = r / (rings.length - 1);
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      // Sculpted cloth gathers & folds around forearm & elbow
      const ripple =
        Math.sin(theta * 5 + r * 1.65) * ring.fold +
        Math.cos(theta * 3 - r * 2.1) * ring.fold * 0.65;
      // Extra hanging cloth drape underneath (-Y)
      const drapeY = Math.sin(theta) < 0 ? Math.abs(Math.sin(theta)) * 0.0035 : 0;

      const lx = Math.cos(theta) * (ring.rx + ripple);
      const ly = Math.sin(theta) * (ring.ry + ripple) - drapeY;
      positions.push(ring.x + lx, ring.y + ly, ring.z);
      uvs.push(u, v * 0.9);
    }
  }

  const stride = radialSegs + 1;
  for (let r = 0; r < rings.length - 1; r++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = r * stride + j;
      const b = a + 1;
      const c = (r + 1) * stride + j;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const sleeveGeo = new THREE.BufferGeometry();
  sleeveGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  sleeveGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  sleeveGeo.setIndex(indices);
  sleeveGeo.computeVertexNormals();

  // Rolled / stitched cuff band (barra no punho) hugging forearm cleanly
  const cuffRings = [
    { z: 0.162, y: -0.041, x: s * 0.041, rx: 0.0325, ry: 0.0295 },
    { z: 0.145, y: -0.034, x: s * 0.035, rx: 0.0335, ry: 0.0305 },
    { z: 0.132, y: -0.029, x: s * 0.031, rx: 0.0318, ry: 0.0285 },
    { z: 0.128, y: -0.027, x: s * 0.029, rx: 0.0275, ry: 0.0238 }, // Tucked inner edge meeting skin cleanly
  ];
  const cuffPos: number[] = [];
  const cuffUv: number[] = [];
  const cuffIdx: number[] = [];

  for (let r = 0; r < cuffRings.length; r++) {
    const ring = cuffRings[r];
    const v = 0.86 + (r / (cuffRings.length - 1)) * 0.14;
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const gather = Math.sin(theta * 7 + r) * 0.0008;
      cuffPos.push(
        ring.x + Math.cos(theta) * (ring.rx + gather),
        ring.y + Math.sin(theta) * (ring.ry + gather),
        ring.z,
      );
      cuffUv.push(u, v);
    }
  }
  for (let r = 0; r < cuffRings.length - 1; r++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = r * stride + j;
      const b = a + 1;
      const c = (r + 1) * stride + j;
      const d = c + 1;
      cuffIdx.push(a, c, b);
      cuffIdx.push(b, c, d);
    }
  }

  const cuffGeo = new THREE.BufferGeometry();
  cuffGeo.setAttribute('position', new THREE.Float32BufferAttribute(cuffPos, 3));
  cuffGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cuffUv, 2));
  cuffGeo.setIndex(cuffIdx);
  cuffGeo.computeVertexNormals();

  return { sleeveGeo, cuffGeo };
}

interface FingerRig {
  root: THREE.Group;
  proximal: THREE.Group;
  middle: THREE.Group;
  distal: THREE.Group;
}

function buildArticulatedFinger(
  lengths: [number, number, number],
  radii: [number, number, number, number],
  skinMat: THREE.MeshStandardMaterial,
  nailMat: THREE.MeshStandardMaterial,
  disposables: Array<{ dispose: () => void }>,
): FingerRig {
  const root = new THREE.Group();
  const proximal = new THREE.Group();
  const middle = new THREE.Group();
  const distal = new THREE.Group();

  const mkSegment = (len: number, rBase: number, rTip: number, addNail = false) => {
    const segGroup = new THREE.Group();
    const cylGeo = new THREE.CylinderGeometry(rTip, rBase, len, 10, 1);
    cylGeo.translate(0, 0, -len * 0.5);
    cylGeo.rotateX(Math.PI / 2); // align segment length along -Z
    // Re-orient cleanly: CylinderGeometry is along +Y, rotateX(-PI/2) puts +Y along -Z!
    const geo = new THREE.CylinderGeometry(rTip, rBase, len, 10, 1);
    geo.translate(0, len * 0.5, 0);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, skinMat);
    segGroup.add(mesh);

    // Joint knuckle sphere at base for seamless bending (zero joint gap)
    const jointGeo = new THREE.SphereGeometry(rBase * 1.03, 9, 8);
    const jointMesh = new THREE.Mesh(jointGeo, skinMat);
    segGroup.add(jointMesh);
    disposables.push(cylGeo, geo, jointGeo);

    if (addNail) {
      const tipGeo = new THREE.SphereGeometry(rTip * 0.98, 9, 8);
      const tipMesh = new THREE.Mesh(tipGeo, skinMat);
      tipMesh.position.z = -len;
      segGroup.add(tipMesh);

      const nailGeo = new THREE.BoxGeometry(rTip * 1.25, 0.0022, len * 0.44);
      const nailMesh = new THREE.Mesh(nailGeo, nailMat);
      nailMesh.position.set(0, rTip * 0.88, -len * 0.72);
      segGroup.add(nailMesh);
      disposables.push(tipGeo, nailGeo);
    }
    return segGroup;
  };

  const pMesh = mkSegment(lengths[0], radii[0], radii[1], false);
  proximal.add(pMesh);

  middle.position.z = -lengths[0];
  const mMesh = mkSegment(lengths[1], radii[1], radii[2], false);
  middle.add(mMesh);

  distal.position.z = -lengths[1];
  const dMesh = mkSegment(lengths[2], radii[2], radii[3], true);
  distal.add(dMesh);

  middle.add(distal);
  proximal.add(middle);
  root.add(proximal);

  return { root, proximal, middle, distal };
}

export interface AluminumCarretilhaInstance {
  group: THREE.Group;
  spoolGroup: THREE.Group;
  lineRollGroup: THREE.Group;
  cupLipAnchor: THREE.Object3D;
  spoolExitAnchor: THREE.Object3D;
  crankHoleAnchor: THREE.Object3D;
  manoplaLocalCenter: THREE.Vector3;
  setWoundFillRatio: (fillRatio: number) => void;
  dispose: () => void;
}

/**
 * Builds the classic Brazilian Red 5-Hole Carretilha (prato vermelho com 5 buracos,
 * miolo preto, copo traseiro preto, linha enrolada e cilindro preto central para a mão esquerda).
 */
export function buildAluminumCarretilha(
  _metalMap: THREE.Texture | null,
  disposables: Array<{ dispose: () => void }>,
): AluminumCarretilhaInstance {
  const group = new THREE.Group();
  group.name = 'carretilha_vermelha';

  const redWheelMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.26,
    metalness: 0.12,
  });
  const blackCupMat = new THREE.MeshStandardMaterial({
    color: 0x161920,
    roughness: 0.30,
    metalness: 0.20,
    side: THREE.DoubleSide,
  });
  const blackCylinderMat = new THREE.MeshStandardMaterial({
    color: 0x101318,
    roughness: 0.44,
    metalness: 0.16,
  });
  const lineRollMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.78,
    metalness: 0.02,
  });
  disposables.push(redWheelMat, blackCupMat, blackCylinderMat, lineRollMat);

  // 1. Dark Glossy Rear Flared Cup (copo traseiro preto da Imagem 2)
  const cupProfile = [
    new THREE.Vector2(0.019, -0.028), // back hub opening around black cylinder
    new THREE.Vector2(0.088, -0.036), // flared black rear rim
    new THREE.Vector2(0.091, -0.031), // rolled rear rim edge
    new THREE.Vector2(0.077, -0.022), // rear bevel
    new THREE.Vector2(0.073, 0.015),  // barrel wall
    new THREE.Vector2(0.079, 0.024),  // front collar meeting red 5-hole wheel
    new THREE.Vector2(0.072, 0.024),  // inner lip return
    new THREE.Vector2(0.068, -0.018), // inner hollow wall
    new THREE.Vector2(0.020, -0.022), // inner floor
  ];
  const cupGeo = new THREE.LatheGeometry(cupProfile, 32);
  cupGeo.rotateZ(-Math.PI / 2); // axis aligned along +X
  const cupMesh = new THREE.Mesh(cupGeo, blackCupMat);
  group.add(cupMesh);
  disposables.push(cupGeo);

  // 2. Black Central Bearing Cylinder (cilindro preto da Imagem 3, segurado pela mão esquerda)
  const manoplaLocalCenter = new THREE.Vector3(-0.064, 0.0, 0.0);
  const cylGeo = new THREE.CylinderGeometry(0.0175, 0.0175, 0.104, 20);
  cylGeo.rotateZ(-Math.PI / 2); // cylinder axis runs along X into the back cup
  const cylMesh = new THREE.Mesh(cylGeo, blackCylinderMat);
  cylMesh.position.set(-0.044, 0, 0); // extends from x = -0.096 (grip end) to x = +0.008 (cup hub)
  group.add(cylMesh);

  // Concentric molded bearing end cap ring (as seen in VERDECA_7b4eb2d3.jpg)
  const capRingGeo = new THREE.TorusGeometry(0.0145, 0.0022, 8, 18);
  capRingGeo.rotateY(Math.PI / 2);
  const capRingMesh = new THREE.Mesh(capRingGeo, blackCylinderMat);
  capRingMesh.position.set(-0.096, 0, 0);
  group.add(capRingMesh);
  disposables.push(cylGeo, capRingGeo);

  // 3. Rotating Red 5-Hole Front Wheel + Inner Wound Cotton Line Core
  const spoolGroup = new THREE.Group();
  spoolGroup.position.set(0.024, 0, 0);
  group.add(spoolGroup);

  const lineRollGroup = new THREE.Group();
  spoolGroup.add(lineRollGroup);

  // Wound white cotton line barrel inside the cup groove
  const coreGeo = new THREE.CylinderGeometry(0.044, 0.044, 0.040, 24);
  coreGeo.rotateZ(-Math.PI / 2);
  const coreMesh = new THREE.Mesh(coreGeo, lineRollMat);
  coreMesh.position.x = -0.020;
  lineRollGroup.add(coreMesh);

  const ridgeGeo = new THREE.TorusGeometry(0.0445, 0.0018, 6, 20);
  ridgeGeo.rotateY(Math.PI / 2);
  [-0.032, -0.020, -0.008].forEach((rx) => {
    const rMesh = new THREE.Mesh(ridgeGeo, lineRollMat);
    rMesh.position.x = rx;
    lineRollGroup.add(rMesh);
  });

  // Bright Glossy RED Circular Wheel with 5 REAL circular holes (ExtrudeGeometry)
  const outerRadius = 0.086;
  const holeRingRadius = 0.0535;
  const holeRadius = 0.0168;
  const wheelShape = new THREE.Shape();
  wheelShape.absarc(0, 0, outerRadius, 0, Math.PI * 2, false);
  for (let i = 0; i < 5; i++) {
    const ang = (i * Math.PI * 2) / 5;
    const hx = Math.cos(ang) * holeRingRadius;
    const hy = Math.sin(ang) * holeRingRadius;
    const hole = new THREE.Path();
    hole.absarc(hx, hy, holeRadius, 0, Math.PI * 2, true);
    wheelShape.holes.push(hole);
  }
  const wheelGeo = new THREE.ExtrudeGeometry(wheelShape, {
    depth: 0.007,
    bevelEnabled: true,
    bevelThickness: 0.0018,
    bevelSize: 0.0016,
    bevelSegments: 2,
    curveSegments: 24,
  });
  wheelGeo.rotateY(Math.PI / 2); // Shape XY maps to (0, Y, -X); extrude depth along +X
  const wheelMesh = new THREE.Mesh(wheelGeo, redWheelMat);
  spoolGroup.add(wheelMesh);

  // Black central bearing cap (tampa preta no centro do prato vermelho, Imagem 2)
  const hubCapGeo = new THREE.CylinderGeometry(0.021, 0.022, 0.012, 20);
  hubCapGeo.rotateZ(-Math.PI / 2);
  const hubCapMesh = new THREE.Mesh(hubCapGeo, blackCylinderMat);
  hubCapMesh.position.x = 0.004;
  spoolGroup.add(hubCapMesh);

  // Anchor right in the center of Hole #0 (ang = 0 -> (0.004, 0, -holeRingRadius) after rotateY(PI/2))
  const crankHoleAnchor = new THREE.Object3D();
  crankHoleAnchor.position.set(0.004, 0, -holeRingRadius);
  spoolGroup.add(crankHoleAnchor);

  disposables.push(coreGeo, ridgeGeo, wheelGeo, hubCapGeo);

  // Anchors for the SINGLE continuous physical line:
  // Spool wound tangent -> glides over top rim of red wheel -> right hand (or direct when reeling)
  const spoolExitAnchor = new THREE.Object3D();
  spoolExitAnchor.position.set(0.004, 0.044, -0.010);
  group.add(spoolExitAnchor);

  const cupLipAnchor = new THREE.Object3D();
  cupLipAnchor.position.set(0.026, 0.085, -0.010);
  group.add(cupLipAnchor);

  const setWoundFillRatio = (fillRatio: number) => {
    const radialScale = woundFillToRadialScale(fillRatio);
    lineRollGroup.scale.set(1, radialScale, radialScale);
  };

  return {
    group,
    spoolGroup,
    lineRollGroup,
    cupLipAnchor,
    spoolExitAnchor,
    crankHoleAnchor,
    manoplaLocalCenter,
    setWoundFillRatio,
    dispose: () => {},
  };
}

export interface FirstPersonHandlebarInstance {
  group: THREE.Group;
  steerPivot: THREE.Group;
  leftGripAnchor: THREE.Object3D;
  rightGripAnchor: THREE.Object3D;
  leftBrakeLever: THREE.Group;
  rightBrakeLever: THREE.Group;
  stemMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  gripMat: THREE.MeshStandardMaterial;
}

function buildFirstPersonHandlebar(
  disposables: Array<{ dispose: () => void }>,
): FirstPersonHandlebarInstance {
  const group = new THREE.Group();
  group.name = 'first_person_handlebar';
  const steerPivot = new THREE.Group();
  steerPivot.rotation.order = 'YXZ';
  group.add(steerPivot);

  const stemMat = new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.34, metalness: 0.65 });
  const barMat = new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.42, metalness: 0.55 });
  const gripMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.88, metalness: 0.05 });
  const accentMat = new THREE.MeshStandardMaterial({ color: '#2563EB', roughness: 0.45, metalness: 0.25 });
  const leverMat = new THREE.MeshStandardMaterial({ color: '#94A3B8', roughness: 0.35, metalness: 0.7 });
  disposables.push(stemMat, barMat, gripMat, accentMat, leverMat);

  // Top of steering column & headset cap (subtle 1st-person anchor — NO whole bike hull)
  const steererGeo = new THREE.CylinderGeometry(0.017, 0.019, 0.09, 12);
  const steerer = new THREE.Mesh(steererGeo, accentMat);
  steerer.position.set(0, -0.05, 0.02);
  steerer.rotation.x = 0.24;
  steerPivot.add(steerer);

  const topCapGeo = new THREE.CylinderGeometry(0.019, 0.019, 0.012, 12);
  const topCap = new THREE.Mesh(topCapGeo, stemMat);
  topCap.position.set(0, -0.005, 0.032);
  topCap.rotation.x = 0.24;
  steerPivot.add(topCap);

  // Forward stem ("mesa") reaching to handlebar clamp
  const stemGeo = new THREE.CylinderGeometry(0.015, 0.017, 0.085, 10);
  stemGeo.rotateX(Math.PI / 2 - 0.16);
  const stem = new THREE.Mesh(stemGeo, stemMat);
  stem.position.set(0, 0.006, 0.002);
  steerPivot.add(stem);

  // Center clamp
  const clampGeo = new THREE.CylinderGeometry(0.020, 0.020, 0.046, 12);
  clampGeo.rotateZ(Math.PI / 2);
  const clampMesh = new THREE.Mesh(clampGeo, stemMat);
  clampMesh.position.set(0, 0.015, -0.025);
  steerPivot.add(clampMesh);

  // Center handlebar tube + bend weld joints (zero seam/gap)
  const centerHalfW = 0.115;
  const centerBarGeo = new THREE.CylinderGeometry(0.0125, 0.0125, centerHalfW * 2, 12);
  centerBarGeo.rotateZ(Math.PI / 2);
  const centerBar = new THREE.Mesh(centerBarGeo, barMat);
  centerBar.position.set(0, 0.015, -0.025);
  steerPivot.add(centerBar);

  const jointGeo = new THREE.SphereGeometry(0.0128, 10, 8);
  for (const sx of [-centerHalfW, centerHalfW]) {
    const joint = new THREE.Mesh(jointGeo, barMat);
    joint.position.set(sx, 0.015, -0.025);
    steerPivot.add(joint);
  }

  // Colored BMX/MTB crossbar pad detail
  const padGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.135, 10);
  padGeo.rotateZ(Math.PI / 2);
  const padMesh = new THREE.Mesh(padGeo, accentMat);
  padMesh.position.set(0, 0.015, -0.025);
  steerPivot.add(padMesh);

  // Coaxial Left & Right swept wing + grip groups anchored directly at bend joints
  const wingLen = 0.195;
  const wingGeo = new THREE.CylinderGeometry(0.0122, 0.0125, wingLen, 10);
  wingGeo.rotateZ(Math.PI / 2);
  const gripGeo = new THREE.CylinderGeometry(0.0172, 0.0172, 0.122, 14);
  gripGeo.rotateZ(Math.PI / 2);
  const endCapGeo = new THREE.SphereGeometry(0.0175, 10, 8);
  const flangeGeo = new THREE.CylinderGeometry(0.0225, 0.0225, 0.008, 12);
  flangeGeo.rotateZ(Math.PI / 2);
  const perchGeo = new THREE.BoxGeometry(0.024, 0.020, 0.032);
  const leverGeo = new THREE.BoxGeometry(0.088, 0.009, 0.013);

  const buildWingSide = (side: -1 | 1) => {
    const wingGroup = new THREE.Group();
    wingGroup.position.set(side * centerHalfW, 0.015, -0.025);
    // Subtle backsweep & slight ergonomic rise
    wingGroup.rotation.set(0, side * 0.21, side * 0.09, 'YXZ');
    steerPivot.add(wingGroup);

    const wingTube = new THREE.Mesh(wingGeo, barMat);
    wingTube.position.set(side * (wingLen * 0.5), 0, 0);
    wingGroup.add(wingTube);

    const flange = new THREE.Mesh(flangeGeo, gripMat);
    flange.position.set(side * 0.072, 0, 0);
    wingGroup.add(flange);

    const grip = new THREE.Mesh(gripGeo, gripMat);
    grip.position.set(side * 0.136, 0, 0);
    wingGroup.add(grip);

    const endCap = new THREE.Mesh(endCapGeo, gripMat);
    endCap.scale.set(0.65, 1, 1);
    endCap.position.set(side * 0.197, 0, 0);
    wingGroup.add(endCap);

    // Brake lever clamp collar & pivot group in front of grip
    const perch = new THREE.Mesh(perchGeo, barMat);
    perch.position.set(side * 0.056, -0.002, -0.010);
    wingGroup.add(perch);

    const leverPivot = new THREE.Group();
    leverPivot.position.set(side * 0.064, -0.003, -0.024);
    leverPivot.rotation.y = side * 0.24;
    const leverMesh = new THREE.Mesh(leverGeo, leverMat);
    leverMesh.position.set(side * 0.042, 0, 0);
    leverPivot.add(leverMesh);
    wingGroup.add(leverPivot);

    const gripAnchor = new THREE.Object3D();
    gripAnchor.position.set(side * 0.132, 0, 0);
    wingGroup.add(gripAnchor);

    return { leverPivot, gripAnchor };
  };

  const leftSide = buildWingSide(-1);
  const rightSide = buildWingSide(1);
  const leftBrakeLever = leftSide.leverPivot;
  const rightBrakeLever = rightSide.leverPivot;
  const leftGripAnchor = leftSide.gripAnchor;
  const rightGripAnchor = rightSide.gripAnchor;

  disposables.push(
    steererGeo,
    topCapGeo,
    stemGeo,
    clampGeo,
    centerBarGeo,
    jointGeo,
    padGeo,
    wingGeo,
    gripGeo,
    endCapGeo,
    flangeGeo,
    perchGeo,
    leverGeo,
  );

  return {
    group,
    steerPivot,
    leftGripAnchor,
    rightGripAnchor,
    leftBrakeLever,
    rightBrakeLever,
    stemMat,
    accentMat,
    gripMat,
  };
}

export interface FirstPersonRigSnapshot {
  spoolWorld: { x: number; y: number; z: number };
  cupLipWorld: { x: number; y: number; z: number };
  rightHandLineWorld: { x: number; y: number; z: number };
  leftHandLineWorld: { x: number; y: number; z: number };
  leftManoplaWorld: { x: number; y: number; z: number };
  crankHoleWorld: { x: number; y: number; z: number };
  rightIndexTipWorld: { x: number; y: number; z: number };
  rightPalmRollDeg: number;
  cuppedAmount: number;
  reelInBlend: number;
  lineReleasedToSpool: number;
  zoomDropY: number;
  spoolAngle: number;
  bareHandMode: boolean;
  isRidingBike: boolean;
  visible: boolean;
}

const _tmpV1 = new THREE.Vector3();
const _tmpV2 = new THREE.Vector3();
const _tmpV3 = new THREE.Vector3();
const _tmpV4 = new THREE.Vector3();
const _tmpV5 = new THREE.Vector3();
const _tmpHoleWorld = new THREE.Vector3();
const _tmpTipWorld = new THREE.Vector3();
const _tmpQuatA = new THREE.Quaternion();
const _tmpQuatB = new THREE.Quaternion();

/**
 * First-person realistic arms, cloth sleeves, hands, carretilha rig, and 1st-person bicycle handlebar.
 */
export class FirstPersonRig {
  public readonly rootGroup = new THREE.Group();
  public readonly state: FirstPersonRigState = createInitialRigState();

  private readonly torsoPivot = new THREE.Group();
  private readonly rightArmGroup = new THREE.Group();
  private readonly leftArmGroup = new THREE.Group();

  private readonly rightPalmGroup = new THREE.Group();
  private readonly rightThumb: FingerRig;
  private readonly rightIndex: FingerRig;
  private readonly rightMiddle: FingerRig;
  private readonly rightRing: FingerRig;
  private readonly rightPinky: FingerRig;
  private readonly rightIndexTipMarker = new THREE.Object3D();
  private readonly rightLineAnchor = new THREE.Object3D();

  private readonly leftPalmGroup = new THREE.Group();
  private readonly leftThumb: FingerRig;
  private readonly leftFingers: FingerRig[] = [];
  private readonly leftLineAnchor = new THREE.Object3D();
  public readonly carretilha: AluminumCarretilhaInstance;
  public readonly bikeHandlebar: FirstPersonHandlebarInstance;

  private readonly textures: SkinTextureSet;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private lastSnapshot: FirstPersonRigSnapshot = {
    spoolWorld: { x: 0, y: 1.3, z: 0 },
    cupLipWorld: { x: 0, y: 1.35, z: 0 },
    rightHandLineWorld: { x: 0.18, y: 1.32, z: -0.34 },
    leftHandLineWorld: { x: -0.08, y: 1.28, z: -0.31 },
    leftManoplaWorld: { x: -0.18, y: 1.25, z: -0.34 },
    crankHoleWorld: { x: -0.14, y: 1.28, z: -0.34 },
    rightIndexTipWorld: { x: 0.14, y: 1.34, z: -0.38 },
    rightPalmRollDeg: -6,
    cuppedAmount: 0,
    reelInBlend: 0,
    lineReleasedToSpool: 0,
    zoomDropY: 0,
    spoolAngle: 0,
    bareHandMode: false,
    isRidingBike: false,
    visible: false,
  };

  constructor(maxAnisotropy = 4) {
    this.rootGroup.name = 'first_person_rig';
    this.rootGroup.rotation.order = 'YXZ';
    this.torsoPivot.rotation.order = 'YXZ';
    this.rootGroup.add(this.torsoPivot);

    this.textures = createRigTextures(maxAnisotropy);

    // Unified skin material across seamless arm-wrist-palm (pore-only bump) + fingers (joint creases)
    const armPalmSkinMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.palmMap,
      bumpMap: this.textures.armBump,
      bumpScale: 0.0014,
      roughness: 0.64,
      metalness: 0.01,
    });
    const leftArmSkinMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.skinMap,
      bumpMap: this.textures.armBump,
      bumpScale: 0.0014,
      roughness: 0.64,
      metalness: 0.01,
    });
    const armSkinMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.skinMap,
      bumpMap: this.textures.fingerBump,
      bumpScale: 0.0022,
      roughness: 0.64,
      metalness: 0.01,
    });
    const nailMat = new THREE.MeshStandardMaterial({
      color: 0xe6c3b2,
      roughness: 0.42,
      metalness: 0.02,
    });
    const sleeveMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.sleeveMap,
      bumpMap: this.textures.sleeveBump,
      bumpScale: 0.0055,
      roughness: 0.86,
      metalness: 0.02,
    });
    this.disposables.push(armPalmSkinMat, leftArmSkinMat, armSkinMat, nailMat, sleeveMat);

    // === RIGHT ARM & HAND (Mão da Linha - bottom-right Image 1 stance) ===
    this.rightArmGroup.position.set(0.138, -0.158, -0.348);
    this.rightArmGroup.rotation.order = 'YXZ';
    this.torsoPivot.add(this.rightArmGroup);

    this.rightPalmGroup.rotation.order = 'YXZ';
    this.rightArmGroup.add(this.rightPalmGroup);

    const rightArmGeo = buildSeamlessArmAndPalmGeometry('right');
    const rightArmMesh = new THREE.Mesh(rightArmGeo, armPalmSkinMat);
    rightArmMesh.name = 'right_seamless_arm_palm';
    this.rightPalmGroup.add(rightArmMesh);
    this.disposables.push(rightArmGeo);

    // Cloth sleeve & stitched cuff
    const rightSleeve = buildClothSleeveGeometry('right');
    const rightSleeveMesh = new THREE.Mesh(rightSleeve.sleeveGeo, sleeveMat);
    const rightCuffMesh = new THREE.Mesh(rightSleeve.cuffGeo, sleeveMat);
    this.rightPalmGroup.add(rightSleeveMesh, rightCuffMesh);
    this.disposables.push(rightSleeve.sleeveGeo, rightSleeve.cuffGeo);

    // Articulated right fingers
    this.rightIndex = buildArticulatedFinger(
      [0.034, 0.022, 0.017],
      [0.0085, 0.0074, 0.0064, 0.0052],
      armSkinMat,
      nailMat,
      this.disposables,
    );
    this.rightIndex.root.position.set(-0.023, 0.001, -0.056);
    this.rightIndexTipMarker.position.set(0, 0, -0.014);
    this.rightIndex.distal.add(this.rightIndexTipMarker);
    this.rightPalmGroup.add(this.rightIndex.root);

    this.rightMiddle = buildArticulatedFinger(
      [0.037, 0.024, 0.018],
      [0.0086, 0.0075, 0.0065, 0.0053],
      armSkinMat,
      nailMat,
      this.disposables,
    );
    this.rightMiddle.root.position.set(-0.007, 0.002, -0.059);
    this.rightPalmGroup.add(this.rightMiddle.root);

    this.rightRing = buildArticulatedFinger(
      [0.034, 0.022, 0.017],
      [0.0081, 0.0071, 0.0062, 0.005],
      armSkinMat,
      nailMat,
      this.disposables,
    );
    this.rightRing.root.position.set(0.009, 0.001, -0.057);
    this.rightPalmGroup.add(this.rightRing.root);

    this.rightPinky = buildArticulatedFinger(
      [0.027, 0.018, 0.014],
      [0.0073, 0.0064, 0.0055, 0.0046],
      armSkinMat,
      nailMat,
      this.disposables,
    );
    this.rightPinky.root.position.set(0.024, -0.001, -0.053);
    this.rightPalmGroup.add(this.rightPinky.root);

    this.rightThumb = buildArticulatedFinger(
      [0.028, 0.022, 0.017],
      [0.0098, 0.0086, 0.0074, 0.006],
      armSkinMat,
      nailMat,
      this.disposables,
    );
    this.rightThumb.root.position.set(-0.032, 0.003, -0.024);
    this.rightPalmGroup.add(this.rightThumb.root);

    // Line passage channel inside the right hand (between palm crease, index finger & thumb)
    this.rightLineAnchor.position.set(-0.017, -0.018, -0.056);
    this.rightPalmGroup.add(this.rightLineAnchor);

    // === LEFT ARM, FIST & RED 5-HOLE CARRETILHA (Bottom-Left Image 1 stance) ===
    this.leftArmGroup.position.set(-0.118, -0.150, -0.352);
    this.leftArmGroup.rotation.order = 'YXZ';
    this.torsoPivot.add(this.leftArmGroup);

    this.leftPalmGroup.rotation.order = 'YXZ';
    this.leftArmGroup.add(this.leftPalmGroup);

    const leftArmGeo = buildSeamlessArmAndPalmGeometry('left');
    const leftArmMesh = new THREE.Mesh(leftArmGeo, leftArmSkinMat);
    leftArmMesh.name = 'left_seamless_arm_palm';
    this.leftPalmGroup.add(leftArmMesh);
    this.disposables.push(leftArmGeo);

    const leftSleeve = buildClothSleeveGeometry('left');
    const leftSleeveMesh = new THREE.Mesh(leftSleeve.sleeveGeo, sleeveMat);
    const leftCuffMesh = new THREE.Mesh(leftSleeve.cuffGeo, sleeveMat);
    this.leftPalmGroup.add(leftSleeveMesh, leftCuffMesh);
    this.disposables.push(leftSleeve.sleeveGeo, leftSleeve.cuffGeo);

    // Left fingers curling firmly around the black central bearing cylinder (cilindro preto, Imagem 3)
    const leftSpecs: Array<{
      x: number;
      z: number;
      lens: [number, number, number];
      rads: [number, number, number, number];
    }> = [
      { x: 0.023, z: -0.056, lens: [0.033, 0.022, 0.017], rads: [0.0084, 0.0074, 0.0064, 0.0052] },
      { x: 0.007, z: -0.059, lens: [0.036, 0.024, 0.018], rads: [0.0086, 0.0075, 0.0065, 0.0053] },
      { x: -0.009, z: -0.057, lens: [0.033, 0.022, 0.017], rads: [0.0081, 0.0071, 0.0061, 0.005] },
      { x: -0.024, z: -0.053, lens: [0.027, 0.018, 0.014], rads: [0.0073, 0.0064, 0.0055, 0.0046] },
    ];
    for (const spec of leftSpecs) {
      const f = buildArticulatedFinger(spec.lens, spec.rads, armSkinMat, nailMat, this.disposables);
      f.root.position.set(spec.x, 0.001, spec.z);
      this.leftPalmGroup.add(f.root);
      this.leftFingers.push(f);
    }

    this.leftThumb = buildArticulatedFinger(
      [0.027, 0.021, 0.016],
      [0.0096, 0.0085, 0.0072, 0.0058],
      armSkinMat,
      nailMat,
      this.disposables,
    );
    this.leftThumb.root.position.set(0.031, -0.004, -0.010);
    this.leftPalmGroup.add(this.leftThumb.root);

    // Bare-hand left line pinch channel (between left index finger & thumb)
    this.leftLineAnchor.position.set(0.017, -0.014, -0.054);
    this.leftPalmGroup.add(this.leftLineAnchor);

    // Red 5-hole Carretilha mounted so black cylinder (x = -0.064) sits cleanly inside the left fist
    this.carretilha = buildAluminumCarretilha(this.textures.metalMap, this.disposables);
    this.leftPalmGroup.rotation.set(0.10, -0.14, Math.PI * 0.36, 'YXZ');
    // Place carretilha so manoplaLocalCenter (-0.064, 0, 0) aligns inside curled left palm (-0.002, -0.022, -0.038)
    this.carretilha.group.position.set(0.062, -0.022, -0.038);
    // Negative Y rotation (-0.68) turns the +X red 5-hole wheel face cleanly TOWARD camera & right hand!
    this.carretilha.group.rotation.set(0.14, -0.68, -0.04, 'YXZ');
    this.leftPalmGroup.add(this.carretilha.group);

    // First-person bicycle handlebar assembly (hidden until player mounts bicycle)
    this.bikeHandlebar = buildFirstPersonHandlebar(this.disposables);
    this.bikeHandlebar.group.visible = false;
    this.torsoPivot.add(this.bikeHandlebar.group);

    this.applyPoseToMeshes();
  }

  private applyBikePoseToMeshes(ride: BikeRideState, spec: BikeModelSpec, isZooming: boolean): void {
    this.carretilha.group.visible = false;
    this.bikeHandlebar.group.visible = true;
    this.bikeHandlebar.accentMat.color.set(spec.frameColor);
    this.bikeHandlebar.gripMat.color.set(spec.gripColor);
    this.bikeHandlebar.stemMat.color.set(spec.stemColor);

    const zoomDrop = isZooming ? -0.34 : 0;
    const pedalRockX = Math.sin(ride.pedalPhase) * (ride.isPedaling ? 0.012 : 0.002);
    const pedalRockY = Math.sin(ride.pedalPhase * 2) * (ride.isPedaling ? 0.008 : 0.001);

    this.bikeHandlebar.group.position.set(pedalRockX, -0.228 + pedalRockY + zoomDrop, -0.43);
    this.bikeHandlebar.group.rotation.set(0.05, 0, -ride.leanRoll * 0.65, 'YXZ');
    this.bikeHandlebar.steerPivot.rotation.set(0, ride.steerAngle, 0, 'YXZ');

    // Subtle brake lever squeeze when player presses S
    const leverPull = ride.isBraking ? 0.16 : 0;
    this.bikeHandlebar.leftBrakeLever.rotation.y = -0.24 - leverPull;
    this.bikeHandlebar.rightBrakeLever.rotation.y = 0.24 + leverPull;

    this.rootGroup.updateMatrixWorld(true);

    // Position left and right palms snugly over left & right rubber manoplas
    this.bikeHandlebar.leftGripAnchor.getWorldPosition(_tmpV1);
    this.torsoPivot.worldToLocal(_tmpV1);
    this.leftArmGroup.position.set(_tmpV1.x + 0.004, _tmpV1.y + 0.017, _tmpV1.z + 0.022);
    this.leftArmGroup.rotation.set(0.04, ride.steerAngle * 0.35, -ride.leanRoll * 0.35, 'YXZ');
    this.leftPalmGroup.rotation.set(-0.14, -0.20, -0.14, 'YXZ');

    this.bikeHandlebar.rightGripAnchor.getWorldPosition(_tmpV2);
    this.torsoPivot.worldToLocal(_tmpV2);
    this.rightArmGroup.position.set(_tmpV2.x - 0.004, _tmpV2.y + 0.017, _tmpV2.z + 0.022);
    this.rightArmGroup.rotation.set(0.04, ride.steerAngle * 0.35, -ride.leanRoll * 0.35, 'YXZ');
    this.rightPalmGroup.rotation.set(-0.14, 0.20, 0.14, 'YXZ');

    // Wrap all 4 fingers over front of grip + wrap thumb inward along underside of manopla
    const brakeReach = ride.isBraking ? 0.48 : 0;
    for (let i = 0; i < this.leftFingers.length; i++) {
      const f = this.leftFingers[i];
      const reach = i === 0 ? brakeReach : 0;
      f.proximal.rotation.x = -0.92 + reach * 0.52;
      f.middle.rotation.x = -1.28 + reach * 0.40;
      f.distal.rotation.x = -0.84 + reach * 0.25;
    }
    this.leftThumb.root.rotation.set(-0.08, -0.95, 0.16, 'YXZ');
    this.leftThumb.proximal.rotation.x = -0.32;
    this.leftThumb.middle.rotation.x = -0.44;
    this.leftThumb.distal.rotation.x = -0.26;

    this.rightIndex.root.rotation.set(0, 0.04, 0);
    this.rightIndex.proximal.rotation.x = -0.92 + brakeReach * 0.52;
    this.rightIndex.middle.rotation.x = -1.28 + brakeReach * 0.40;
    this.rightIndex.distal.rotation.x = -0.84 + brakeReach * 0.25;

    for (const f of [this.rightMiddle, this.rightRing, this.rightPinky]) {
      f.root.rotation.set(0, 0, 0);
      f.proximal.rotation.x = -0.95;
      f.middle.rotation.x = -1.28;
      f.distal.rotation.x = -0.86;
    }
    this.rightThumb.root.rotation.set(-0.08, 0.95, -0.16, 'YXZ');
    this.rightThumb.proximal.rotation.x = -0.32;
    this.rightThumb.middle.rotation.x = -0.44;
    this.rightThumb.distal.rotation.x = -0.26;
  }

  private applyPoseToMeshes(): void {
    this.bikeHandlebar.group.visible = false;
    const st = this.state;
    const bare = st.bareHandMode ? 1 : st.bareHandBlend;
    const reel = st.reelInBlend * (1 - bare);
    const reelEase = reel * reel * (3 - 2 * reel);

    // Never show carretilha or equipment when flying a caught kite strictly by the line
    this.carretilha.group.visible = !st.bareHandMode;

    // Alternating hand-over-hand line pull offsets when reeling in bare-handed
    const pullAmt = st.bareReelPullBlend * bare;
    const rightPullZ = pullAmt * Math.sin(st.bareReelCyclePhase) * 0.032;
    const rightPullY = pullAmt * Math.cos(st.bareReelCyclePhase) * 0.016;
    const leftPullZ = pullAmt * -Math.sin(st.bareReelCyclePhase) * 0.032;
    const leftPullY = pullAmt * -Math.cos(st.bareReelCyclePhase) * 0.016;

    // 1. Left Hand Pose:
    //    - bare = 0: Horizon-Grounded Red Carretilha (Bottom-Left Image 1 stance)
    //    - bare = 1: Bare left hand pinching & guiding the rear line smoothly toward right hand (no carretilha)
    const carLeftX = -0.118 - st.zoomFactor * 0.11 + st.walkBobX * 0.5 + reelEase * 0.024;
    const carLeftY = -0.150 + st.leftHandOffsetY + reelEase * 0.018;
    const carLeftZ = -0.352 + st.zoomFactor * 0.08;

    const bareLeftX = -0.084 - st.zoomFactor * 0.11 + st.walkBobX * 0.65 + st.puxaoBlend * 0.008;
    const bareLeftY =
      -0.168 + st.leftHandOffsetY + st.desbiqueBlend * Math.sin(st.desbiqueCyclePhase) * 0.006 + leftPullY;
    const bareLeftZ = -0.312 + st.zoomFactor * 0.08 + st.puxaoBlend * 0.032 + leftPullZ;

    this.leftArmGroup.position.set(
      carLeftX * (1 - bare) + bareLeftX * bare,
      carLeftY * (1 - bare) + bareLeftY * bare,
      carLeftZ * (1 - bare) + bareLeftZ * bare,
    );
    this.leftArmGroup.rotation.set(
      (st.carretilhaCounterPitch * 0.75 * (1 - bare) - st.zoomFactor * 0.22),
      0.10 + reelEase * 0.05 - bare * 0.12,
      0,
      'YXZ',
    );
    this.leftPalmGroup.rotation.set(
      0.10 * (1 - bare) + (0.18 + st.giveLineBlend * 0.08) * bare,
      -0.14 * (1 - bare) + -0.26 * bare,
      Math.PI * (0.36 * (1 - bare) + 0.44 * bare),
      'YXZ',
    );

    // Left fingers: grip black cylinder when carretilha is active, natural line pinch when bare-handed
    const bareLeftOpen = st.giveLineBlend * 0.26;
    for (let i = 0; i < this.leftFingers.length; i++) {
      const f = this.leftFingers[i];
      const carProx = -1.06 - i * 0.025;
      const carMid = -1.20;
      const carDist = -0.68;

      const bareProx = i === 0 ? -(0.54 - bareLeftOpen) : -(0.86 - bareLeftOpen + i * 0.05);
      const bareMid = i === 0 ? -(0.62 - bareLeftOpen) : -(0.96 - bareLeftOpen);
      const bareDist = i === 0 ? -0.34 : -0.54;

      f.proximal.rotation.x = carProx * (1 - bare) + bareProx * bare;
      f.middle.rotation.x = carMid * (1 - bare) + bareMid * bare;
      f.distal.rotation.x = carDist * (1 - bare) + bareDist * bare;
    }
    this.leftThumb.root.rotation.set(
      -0.18 * (1 - bare) - 0.22 * bare,
      -0.56 * (1 - bare) - (0.36 - bareLeftOpen * 0.6) * bare,
      0.26 * (1 - bare) + 0.18 * bare,
      'YXZ',
    );
    this.leftThumb.proximal.rotation.x = -0.48 * (1 - bare) - 0.42 * bare;
    this.leftThumb.middle.rotation.x = -0.44 * (1 - bare) - 0.36 * bare;
    this.leftThumb.distal.rotation.x = -0.22 * (1 - bare) - 0.18 * bare;

    // Spin red 5-hole wheel around its local +X axis
    this.carretilha.spoolGroup.rotation.x = st.spoolAngle;

    // 2. Right Hand Pose:
    //    - reelEase = 0: Image-1 bottom-right line holding (or Dando Linha conchinha / Desbique flick)
    //    - reelEase = 1: Right hand releases line and inserts index finger into Hole #0 to crank the wheel!
    const bareRightShiftX = -0.022 * bare;
    const bareRightShiftY = 0.010 * bare + rightPullY;
    const bareRightShiftZ = -0.018 * bare + rightPullZ;

    this.rightArmGroup.position.set(
      0.138 + bareRightShiftX + st.rightHandOffsetX * (1 - reelEase),
      -0.158 + bareRightShiftY + st.rightHandOffsetY * (1 - reelEase) + st.zoomDropY * reelEase,
      -0.348 + bareRightShiftZ + st.rightHandOffsetZ * (1 - reelEase),
    );

    const cup = st.cuppedAmount;
    const pinchTight = st.puxaoBlend * 0.22 * (1 - reelEase);
    const desbiqueRelax =
      st.desbiqueBlend * (0.28 + Math.sin(st.desbiqueCyclePhase) * 0.16) * (1 - reelEase);

    const baseSideTilt = -Math.PI * 0.46;
    const normalPitch =
      0.20 +
      st.giveLineBlend * 0.14 -
      st.puxaoBlend * 0.08 +
      st.desbiqueBlend * Math.sin(st.desbiqueCyclePhase) * 0.08 -
      st.zoomFactor * 0.25;
    const normalYaw = 0.22 - st.giveLineBlend * 0.18 + st.puxaoBlend * 0.06;
    const normalRoll = baseSideTilt + st.rightPalmRollRad;

    // Cranking orientation aims right index finger straight into the camera-facing red 5-hole disc
    const crankPitch = 0.08 - st.zoomFactor * 0.25;
    const crankYaw = 0.08;
    const crankRoll = -Math.PI * 0.36;

    this.rightPalmGroup.rotation.set(
      normalPitch * (1 - reelEase) + crankPitch * reelEase,
      normalYaw * (1 - reelEase) + crankYaw * reelEase,
      normalRoll * (1 - reelEase) + crankRoll * reelEase,
      'YXZ',
    );

    // Three lower fingers (Middle, Ring, Pinky): hold line normally, open in conchinha, curl neatly while cranking
    const threeCurlProx =
      -(0.96 + pinchTight - cup * 0.62 - desbiqueRelax * 0.42) * (1 - reelEase) + -1.26 * reelEase;
    const threeCurlMid =
      -(1.12 + pinchTight * 0.8 - cup * 0.72 - desbiqueRelax * 0.35) * (1 - reelEase) + -1.36 * reelEase;
    const threeCurlDist = -(0.65 + pinchTight * 0.4 - cup * 0.42) * (1 - reelEase) + -0.82 * reelEase;

    this.rightMiddle.root.rotation.set(0, 0.02 * cup * (1 - reelEase), 0);
    this.rightMiddle.proximal.rotation.x = threeCurlProx;
    this.rightMiddle.middle.rotation.x = threeCurlMid;
    this.rightMiddle.distal.rotation.x = threeCurlDist;

    this.rightRing.root.rotation.set(0, -0.05 * cup * (1 - reelEase), 0);
    this.rightRing.proximal.rotation.x = threeCurlProx - 0.06;
    this.rightRing.middle.rotation.x = threeCurlMid - 0.05;
    this.rightRing.distal.rotation.x = threeCurlDist;

    this.rightPinky.root.rotation.set(0, -0.10 * cup * (1 - reelEase), 0);
    this.rightPinky.proximal.rotation.x = threeCurlProx - 0.10;
    this.rightPinky.middle.rotation.x = threeCurlMid - 0.06;
    this.rightPinky.distal.rotation.x = threeCurlDist;

    // Index finger: guides line in Image-1 stance, extends straight into Hole #0 while cranking!
    const normalIdxProx = -(0.46 + pinchTight * 0.85 - cup * 0.25 - desbiqueRelax * 0.35);
    const normalIdxMid = -(0.54 + pinchTight * 0.7 - cup * 0.32 - desbiqueRelax * 0.25);
    const normalIdxDist = -(0.28 + pinchTight * 0.5 - cup * 0.16);

    const crankIdxProx = -0.14;
    const crankIdxMid = -0.16;
    const crankIdxDist = -0.08;

    this.rightIndex.root.rotation.set(0, (0.08 * cup + 0.04) * (1 - reelEase), 0);
    this.rightIndex.proximal.rotation.x = normalIdxProx * (1 - reelEase) + crankIdxProx * reelEase;
    this.rightIndex.middle.rotation.x = normalIdxMid * (1 - reelEase) + crankIdxMid * reelEase;
    this.rightIndex.distal.rotation.x = normalIdxDist * (1 - reelEase) + crankIdxDist * reelEase;

    // Thumb: opposes/guides line normally, tucks clear during cranking
    this.rightThumb.root.rotation.set(
      (-0.24 - cup * 0.12) * (1 - reelEase) - 0.32 * reelEase,
      (-0.32 + cup * 0.65) * (1 - reelEase) - 0.52 * reelEase,
      (-0.14 + cup * 0.36) * (1 - reelEase) + 0.12 * reelEase,
      'YXZ',
    );
    this.rightThumb.proximal.rotation.x = -(0.46 + pinchTight * 0.42 - cup * 0.30) * (1 - reelEase) - 0.68 * reelEase;
    this.rightThumb.middle.rotation.x = -(0.42 + pinchTight * 0.35 - cup * 0.24) * (1 - reelEase) - 0.58 * reelEase;
    this.rightThumb.distal.rotation.x = -0.18 * (1 - reelEase) - 0.28 * reelEase;

    // Line passage channel inside the right hand
    this.rightLineAnchor.position.set(
      -0.017 + cup * 0.014,
      -0.018 + cup * 0.004,
      -0.056 + cup * 0.026,
    );

    // 3. Exact Finger-In-Hole Circular Cranking Solver (locks index fingertip inside Hole #0!)
    if (reelEase > 0.005 && !st.bareHandMode) {
      this.rootGroup.updateMatrixWorld(true);
      this.carretilha.crankHoleAnchor.getWorldPosition(_tmpHoleWorld);
      this.rightIndexTipMarker.getWorldPosition(_tmpTipWorld);
      // Offset fingertip slightly inward (-X in carretilha space) so tip enters inside the red hole rim
      this.carretilha.group.getWorldQuaternion(_tmpQuatA);
      _tmpV1.set(-0.004, 0, 0).applyQuaternion(_tmpQuatA);
      _tmpHoleWorld.add(_tmpV1);
      _tmpTipWorld.subVectors(_tmpHoleWorld, _tmpTipWorld); // delta needed in world space
      // Convert world delta to torsoPivot local space & apply proportional to reelEase
      this.torsoPivot.getWorldQuaternion(_tmpQuatB).invert();
      _tmpTipWorld.applyQuaternion(_tmpQuatB);
      this.rightArmGroup.position.addScaledVector(_tmpTipWorld, reelEase);
    }
  }

  public update(
    player: PlayerState,
    kite: KitePhysicsState,
    reelAnchor: ReelAnchorInfo | null,
    isZooming: boolean,
    visible: boolean,
    elapsedTime: number,
    dt: number,
    bareHandLineMode = false,
    bikeRide?: { ride: BikeRideState; spec: BikeModelSpec } | null,
    woundFillRatio?: number,
  ): FirstPersonRigSnapshot {
    const isRidingBike = Boolean(bikeRide?.ride.isRiding);
    this.rootGroup.visible = visible;
    this.lastSnapshot.visible = visible;

    const fill =
      woundFillRatio ??
      computeReelWoundFillRatio({
        connected: kite.mode === 'flying',
        lineLength: kite.lineLength,
        maxLineLength: kite.maxLineLength ?? 1000,
        isRetracting: Boolean(reelAnchor?.isRetracting),
        retractProgress:
          reelAnchor?.isRetracting && kite.lineLength > 0
            ? Math.max(0, Math.min(1, 1 - reelAnchor.remainingLength / kite.lineLength))
            : 0,
      });
    this.carretilha.setWoundFillRatio(fill);

    if (isRidingBike && bikeRide) {
      this.state.bodyYaw = player.yaw;
      this.state.armPitch = clamp(player.pitch * 0.25, -0.18, 0.14);
      this.rootGroup.position.set(
        player.x,
        player.y + PLAYER_EYE_HEIGHT + bikeRide.ride.cameraBobY * 0.45,
        player.z,
      );
      this.rootGroup.rotation.set(0, player.yaw, 0, 'YXZ');
      this.torsoPivot.rotation.set(this.state.armPitch, 0, 0, 'YXZ');
      this.applyBikePoseToMeshes(bikeRide.ride, bikeRide.spec, isZooming);
      this.rootGroup.updateMatrixWorld(true);
    } else {
      stepFirstPersonRigState(this.state, {
        playerYaw: player.yaw,
        playerPitch: player.pitch,
        walkDistance: player.walkDistance,
        isGrounded: player.isGrounded,
        isSprinting: player.isSprinting,
        kiteMode: kite.mode,
        isPulling: kite.isPulling,
        desbiqueActive: kite.desbiqueActive,
        desbiquePulse: kite.desbiquePulse,
        tension: kite.tension,
        reelVelocity: kite.reelVelocity,
        letOutSlack: kite.letOutSlack,
        windingPhase: reelAnchor?.windingPhase ?? 0,
        windingSpeed: reelAnchor?.windingSpeed ?? 0,
        isRetracting: reelAnchor?.isRetracting ?? false,
        bareHandLineMode,
        isZooming,
        elapsedTime,
        dt,
      });

      // Anchor rig to player eye world position, rotated by smoothly damped torso bodyYaw + armPitch
      this.rootGroup.position.set(player.x, player.y + PLAYER_EYE_HEIGHT, player.z);
      this.rootGroup.rotation.set(0, this.state.bodyYaw, 0, 'YXZ');
      this.torsoPivot.rotation.set(this.state.armPitch, 0, 0, 'YXZ');

      this.applyPoseToMeshes();
      this.rootGroup.updateMatrixWorld(true);
    }

    this.carretilha.spoolExitAnchor.getWorldPosition(_tmpV1);
    this.carretilha.cupLipAnchor.getWorldPosition(_tmpV2);
    this.rightLineAnchor.getWorldPosition(_tmpV3);
    this.leftLineAnchor.getWorldPosition(_tmpV5);
    _tmpV4.copy(this.carretilha.manoplaLocalCenter).applyMatrix4(this.carretilha.group.matrixWorld);
    this.carretilha.crankHoleAnchor.getWorldPosition(_tmpHoleWorld);
    this.rightIndexTipMarker.getWorldPosition(_tmpTipWorld);

    this.lastSnapshot = {
      spoolWorld: { x: _tmpV1.x, y: _tmpV1.y, z: _tmpV1.z },
      cupLipWorld: { x: _tmpV2.x, y: _tmpV2.y, z: _tmpV2.z },
      rightHandLineWorld: { x: _tmpV3.x, y: _tmpV3.y, z: _tmpV3.z },
      leftHandLineWorld: { x: _tmpV5.x, y: _tmpV5.y, z: _tmpV5.z },
      leftManoplaWorld: { x: _tmpV4.x, y: _tmpV4.y, z: _tmpV4.z },
      crankHoleWorld: { x: _tmpHoleWorld.x, y: _tmpHoleWorld.y, z: _tmpHoleWorld.z },
      rightIndexTipWorld: { x: _tmpTipWorld.x, y: _tmpTipWorld.y, z: _tmpTipWorld.z },
      rightPalmRollDeg: this.state.rightPalmRollDeg,
      cuppedAmount: Math.round(this.state.cuppedAmount * 100) / 100,
      reelInBlend: Math.round(this.state.reelInBlend * 100) / 100,
      lineReleasedToSpool: Math.round(this.state.lineReleasedToSpool * 100) / 100,
      zoomDropY: Math.round(this.state.zoomDropY * 1000) / 1000,
      spoolAngle: Math.round(this.state.spoolAngle * 100) / 100,
      bareHandMode: this.state.bareHandMode,
      isRidingBike,
      visible,
    };

    return this.lastSnapshot;
  }

  public getSnapshot(): FirstPersonRigSnapshot {
    return this.lastSnapshot;
  }

  public dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.textures.dispose();
  }
}

import * as THREE from 'three';
import {
  cloneCustomization,
  createDefaultCustomizationForModel,
  type KiteCustomizationConfig,
  type KiteModelId,
} from './kiteCustomization';
import {
  buildCustomCarretilha,
  computeReelWoundFillRatio,
  getBotCarretilhaVariantById,
  pickBotCarretilhaVariant,
  type CustomCarretilhaInstance,
} from './botCarretilha';
import {
  canRecoverCutKite,
  computeCutLineSegments,
  createCutKiteFromPlayerState,
  createInitialCruzoState,
  createInitialRabiolaSnagState,
  CRUZO_CONSTANTS,
  enforceHookedRabiolaConstraints,
  findClosestLineCrossing,
  findLineToKiteBodyCrossing,
  findLineToRabiolaCrossing,
  findNearestGrabbableTrailingLine,
  getHookedKiteAttachWorld,
  measurePolylineSliceLengths,
  RABIOLA_SNAG_CONSTANTS,
  resetCruzoState,
  resetRabiolaSnagState,
  samplePolylineAtParam,
  stepCruzoSystem,
  stepCutKiteGlideFall,
  stepRabiolaSnagSystem,
  transferSnagToCutKite,
  type ClosestLineMatch,
  type CruzoContactState,
  type CruzoStepCandidate,
  type CruzoStepResult,
  type CutKiteEntityState,
  type GrabbableTrailingLineCandidate,
  type GrabbableTrailingLineMatch,
  type RabiolaSnagCandidate,
  type RabiolaSnagResult,
  type RabiolaSnagState,
  type Vec3,
} from './kiteCruzo';
import {
  KITE_CATALOG,
  kiteHasRabiola,
} from './kiteInventory';
import {
  computeLocalBridleKnot,
  createDelicateThreadMaterial,
  getPlayerReelExitPosition,
  KitePhysicalLine,
  KiteTrailingLine,
  type LineCruzoPin,
} from './kiteLine';
import { computeLineDuelRates } from './kiteLineTypes';
import { buildBrazilianKite, type BrazilianKiteInstance } from './kiteModel';
import {
  createInitialKiteState,
  getPlayerHandPosition,
  launchKite,
  loseKite,
  stepKitePhysics,
  type KiteControlInput,
  type KitePhysicsState,
} from './kitePhysics';
import { KiteRabiola, type RabiolaSnagPin } from './kiteRabiola';
import type { BoxCollider, CylinderCollider, PlayerState } from './types';
import { surfaceHeightAt, type ColliderQueryFn } from './worldLayout';

export const BOT_RESPAWN_COOLDOWN_SEC = 60.0;
export const BOT_LINE_LIMIT_MIN = 300;
export const BOT_LINE_LIMIT_MAX = 500;

export function rollBotMaxLineLength(rng: () => number = Math.random): number {
  const r = Math.max(0, Math.min(0.999999, rng()));
  return BOT_LINE_LIMIT_MIN + Math.round(r * (BOT_LINE_LIMIT_MAX - BOT_LINE_LIMIT_MIN));
}

export type BotAiPhase = 'desbique_calm' | 'desbique_aim' | 'puxao_sweep' | 'reeling';

export interface BotPreset {
  id: string;
  name: string;
  shirtHex: string;
  shortsHex: string;
  capHex: string;
  skinHex: string;
  homeX: number;
  homeZ: number;
  baseYaw: number;
  modelId: KiteModelId;
  kiteName: string;
  lineId: string;
  targetLineLength: number;
  rabiolaMeters: number;
  customization: KiteCustomizationConfig;
  region?: 'bairro' | 'favela' | 'favela_laje';
}

export interface BotSimState {
  id: string;
  name: string;
  shirtHex: string;
  shortsHex: string;
  capHex: string;
  skinHex: string;
  homeX: number;
  homeZ: number;
  player: PlayerState;
  kite: KitePhysicsState;
  modelId: KiteModelId;
  kiteName: string;
  lineId: string;
  rabiolaMeters: number;
  customization: KiteCustomizationConfig;
  aiPhase: BotAiPhase;
  aiTimer: number;
  aiDuration: number;
  aiSeed: number;
  desiredLineLength: number;
  maxLineLength: number;
  spinSign: number;
  walkPhase: number;
  cutCooldown: number; // >0 while waiting to relaunch a fresh kite after being cut
  kiteSerial: number;
  region: 'bairro' | 'favela' | 'favela_laje';
  carretilhaVariantId: string;
}

function makeBotCustomConfig(
  modelId: KiteModelId,
  opts: {
    useClassicSilk: boolean;
    silkBaseColor: string;
    accentColor?: string;
    secondaryColor?: string;
  },
): KiteCustomizationConfig {
  const cfg = createDefaultCustomizationForModel(modelId);
  cfg.useClassicSilk = opts.useClassicSilk;
  cfg.silkBaseColor = opts.silkBaseColor;
  if (!opts.useClassicSilk && opts.accentColor) {
    cfg.shapes = [
      {
        id: 'bot-band',
        kind: 'band',
        color: opts.accentColor,
        x: 0,
        y: 0.25,
        scale: 1,
        width: 2.0,
        height: 0.48,
        rotationDeg: 0,
      },
      {
        id: 'bot-diamond',
        kind: 'diamond',
        color: opts.secondaryColor ?? '#ffffff',
        x: 0,
        y: -0.1,
        scale: 0.85,
        width: 0.65,
        height: 0.65,
        rotationDeg: 0,
      },
    ];
  }
  return cfg;
}

export const BOT_PRESETS: BotPreset[] = [
  // === CORE BAIRRO BOTS (PRESERVED FIRST 4 FOR COMPATIBILITY & LIVELY SPAWN VIEW) ===
  {
    id: 'bot-juninho',
    name: 'Juninho',
    shirtHex: '#f59e0b',
    shortsHex: '#1e293b',
    capHex: '#dc2626',
    skinHex: '#c68b5e',
    homeX: 11.5,
    homeZ: 27.5,
    baseYaw: 0.05,
    modelId: 'flechinha',
    kiteName: 'Flechinha do Juninho',
    lineId: 'linha-comum',
    targetLineLength: 92.0,
    rabiolaMeters: 6,
    region: 'bairro',
    customization: makeBotCustomConfig('flechinha', {
      useClassicSilk: true,
      silkBaseColor: '#e64005',
    }),
  },
  {
    id: 'bot-biel',
    name: 'Biel',
    shirtHex: '#0ea5e9',
    shortsHex: '#334155',
    capHex: '#facc15',
    skinHex: '#8d5a3b',
    homeX: -6.0,
    homeZ: 25.5,
    baseYaw: -0.06,
    modelId: 'peixinho',
    kiteName: 'Peixinho do Biel',
    lineId: 'linha-comum',
    targetLineLength: 85.0,
    rabiolaMeters: 5,
    region: 'bairro',
    customization: makeBotCustomConfig('peixinho', {
      useClassicSilk: true,
      silkBaseColor: '#669ec2',
    }),
  },
  {
    id: 'bot-zequinha',
    name: 'Zequinha',
    shirtHex: '#22c55e',
    shortsHex: '#0f172a',
    capHex: '#0284c7',
    skinHex: '#d9a47c',
    homeX: -4.5,
    homeZ: -6.5,
    baseYaw: 0.08,
    modelId: 'raia',
    kiteName: 'Raia Verde do Zequinha',
    lineId: 'linha-pura-55',
    targetLineLength: 118.0,
    rabiolaMeters: 0,
    region: 'bairro',
    customization: makeBotCustomConfig('raia', {
      useClassicSilk: true,
      silkBaseColor: '#59c800',
    }),
  },
  {
    id: 'bot-pedrinho',
    name: 'Pedrinho',
    shirtHex: '#ef4444',
    shortsHex: '#1e3a8a',
    capHex: '#f8fafc',
    skinHex: '#b87d52',
    homeX: 9.0,
    homeZ: -8.5,
    baseYaw: -0.08,
    modelId: 'tradicional',
    kiteName: 'Pipa Clássica do Pedrinho',
    lineId: 'linha-encerada',
    targetLineLength: 135.0,
    rabiolaMeters: 10,
    region: 'bairro',
    customization: makeBotCustomConfig('tradicional', {
      useClassicSilk: true,
      silkBaseColor: '#d4d024',
    }),
  },

  // === EXPANDED BAIRRO PARKS & AVENUES ===
  {
    id: 'bot-cauanzinho',
    name: 'Cauanzinho',
    shirtHex: '#8b5cf6',
    shortsHex: '#0f172a',
    capHex: '#f97316',
    skinHex: '#9c6744',
    homeX: -42.0,
    homeZ: 84.0,
    baseYaw: 0.14,
    modelId: 'tradicional',
    kiteName: 'Pipa Roxa do Cauanzinho',
    lineId: 'linha-encerada',
    targetLineLength: 175.0,
    rabiolaMeters: 12,
    region: 'bairro',
    customization: makeBotCustomConfig('tradicional', {
      useClassicSilk: false,
      silkBaseColor: '#7c3aed',
      accentColor: '#facc15',
      secondaryColor: '#ffffff',
    }),
  },
  {
    id: 'bot-luan',
    name: 'Luan',
    shirtHex: '#10b981',
    shortsHex: '#1e293b',
    capHex: '#1e40af',
    skinHex: '#d49d75',
    homeX: -34.0,
    homeZ: 89.0,
    baseYaw: -0.15,
    modelId: 'raia',
    kiteName: 'Raia Azul do Luan',
    lineId: 'linha-pura-55',
    targetLineLength: 195.0,
    rabiolaMeters: 0,
    region: 'bairro',
    customization: makeBotCustomConfig('raia', {
      useClassicSilk: false,
      silkBaseColor: '#0ea5e9',
      accentColor: '#ffffff',
      secondaryColor: '#facc15',
    }),
  },
  {
    id: 'bot-renatinho',
    name: 'Renatinho',
    shirtHex: '#ec4899',
    shortsHex: '#1e293b',
    capHex: '#f8fafc',
    skinHex: '#c08256',
    homeX: 46.5,
    homeZ: 82.0,
    baseYaw: 0.12,
    modelId: 'flechinha',
    kiteName: 'Flechinha do Renatinho',
    lineId: 'linha-chilena',
    targetLineLength: 235.0,
    rabiolaMeters: 6,
    region: 'bairro',
    customization: makeBotCustomConfig('flechinha', {
      useClassicSilk: false,
      silkBaseColor: '#ec4899',
      accentColor: '#fde047',
      secondaryColor: '#1e293b',
    }),
  },
  {
    id: 'bot-thierry',
    name: 'Thierry',
    shirtHex: '#eab308',
    shortsHex: '#1e3a8a',
    capHex: '#dc2626',
    skinHex: '#7d4b2d',
    homeX: 54.0,
    homeZ: 87.5,
    baseYaw: -0.16,
    modelId: 'peixinho',
    kiteName: 'Peixinho do Thierry',
    lineId: 'linha-encerada',
    targetLineLength: 215.0,
    rabiolaMeters: 6,
    region: 'bairro',
    customization: makeBotCustomConfig('peixinho', {
      useClassicSilk: false,
      silkBaseColor: '#16a34a',
      accentColor: '#facc15',
      secondaryColor: '#ffffff',
    }),
  },
  {
    id: 'bot-gustavo',
    name: 'Gustavo',
    shirtHex: '#3b82f6',
    shortsHex: '#334155',
    capHex: '#ef4444',
    skinHex: '#cfa07a',
    homeX: -88.5,
    homeZ: -12.0,
    baseYaw: 0.05,
    modelId: 'raia',
    kiteName: 'Raia do Gustavo',
    lineId: 'linha-pura-55',
    targetLineLength: 280.0,
    rabiolaMeters: 0,
    region: 'bairro',
    customization: makeBotCustomConfig('raia', {
      useClassicSilk: true,
      silkBaseColor: '#59c800',
    }),
  },
  {
    id: 'bot-mateus',
    name: 'Mateus',
    shirtHex: '#f97316',
    shortsHex: '#0f172a',
    capHex: '#facc15',
    skinHex: '#a76e47',
    homeX: 4.0,
    homeZ: 129.0,
    baseYaw: 0.02,
    modelId: 'tradicional',
    kiteName: 'Pipa do Mateus',
    lineId: 'linha-chilena',
    targetLineLength: 340.0,
    rabiolaMeters: 14,
    region: 'bairro',
    customization: makeBotCustomConfig('tradicional', {
      useClassicSilk: false,
      silkBaseColor: '#0ea5e9',
      accentColor: '#ffffff',
      secondaryColor: '#ef4444',
    }),
  },

  // === FAVELA ENTRANCE PLAZA & HILLSIDE STREETS ===
  {
    id: 'bot-menorzera',
    name: 'Menorzera',
    shirtHex: '#dc2626',
    shortsHex: '#0f172a',
    capHex: '#f8fafc',
    skinHex: '#8d5a3b',
    homeX: -4.5,
    homeZ: -241.0,
    baseYaw: 0.12,
    modelId: 'tradicional',
    kiteName: 'Pipa da Laje do Menorzera',
    lineId: 'linha-chilena',
    targetLineLength: 185.0,
    rabiolaMeters: 12,
    region: 'favela',
    customization: makeBotCustomConfig('tradicional', {
      useClassicSilk: false,
      silkBaseColor: '#ef4444',
      accentColor: '#facc15',
      secondaryColor: '#0f172a',
    }),
  },
  {
    id: 'bot-vitinho',
    name: 'Vitinho',
    shirtHex: '#0284c7',
    shortsHex: '#1e293b',
    capHex: '#eab308',
    skinHex: '#c68b5e',
    homeX: 6.0,
    homeZ: -245.5,
    baseYaw: -0.14,
    modelId: 'flechinha',
    kiteName: 'Flechinha do Vitinho',
    lineId: 'linha-encerada',
    targetLineLength: 210.0,
    rabiolaMeters: 6,
    region: 'favela',
    customization: makeBotCustomConfig('flechinha', {
      useClassicSilk: true,
      silkBaseColor: '#e64005',
    }),
  },
  {
    id: 'bot-ryan',
    name: 'Ryan',
    shirtHex: '#16a34a',
    shortsHex: '#1e293b',
    capHex: '#ffffff',
    skinHex: '#b37a52',
    homeX: 11.5,
    homeZ: -296.0,
    baseYaw: 0.04,
    modelId: 'peixinho',
    kiteName: 'Peixinho do Ryan',
    lineId: 'linha-pura-55',
    targetLineLength: 265.0,
    rabiolaMeters: 5,
    region: 'favela',
    customization: makeBotCustomConfig('peixinho', {
      useClassicSilk: true,
      silkBaseColor: '#669ec2',
    }),
  },
  {
    id: 'bot-paulinho',
    name: 'Paulinho',
    shirtHex: '#f59e0b',
    shortsHex: '#0f172a',
    capHex: '#dc2626',
    skinHex: '#d9a47c',
    homeX: -18.5,
    homeZ: -342.0,
    baseYaw: -0.05,
    modelId: 'raia',
    kiteName: 'Raia do Paulinho',
    lineId: 'linha-chilena',
    targetLineLength: 315.0,
    rabiolaMeters: 0,
    region: 'favela',
    customization: makeBotCustomConfig('raia', {
      useClassicSilk: true,
      silkBaseColor: '#59c800',
    }),
  },

  // === BOTS EMPINANDO PIPA NO ALTO DAS LAJES DA FAVELA ===
  {
    id: 'bot-dudu-laje',
    name: 'Dudu da Laje',
    shirtHex: '#facc15',
    shortsHex: '#1e293b',
    capHex: '#0284c7',
    skinHex: '#8d5a3b',
    homeX: -11.0,
    homeZ: -268.0, // favela-laje-0
    baseYaw: 0.1,
    modelId: 'tradicional',
    kiteName: 'Pipa do Dudu',
    lineId: 'linha-chilena',
    targetLineLength: 225.0,
    rabiolaMeters: 12,
    region: 'favela_laje',
    customization: makeBotCustomConfig('tradicional', {
      useClassicSilk: false,
      silkBaseColor: '#f59e0b',
      accentColor: '#1e293b',
      secondaryColor: '#ffffff',
    }),
  },
  {
    id: 'bot-kauan-laje',
    name: 'Kauan da Laje',
    shirtHex: '#a855f7',
    shortsHex: '#0f172a',
    capHex: '#facc15',
    skinHex: '#c68b5e',
    homeX: 14.5,
    homeZ: -275.0, // favela-laje-1
    baseYaw: -0.1,
    modelId: 'raia',
    kiteName: 'Raia do Kauan',
    lineId: 'linha-encerada',
    targetLineLength: 255.0,
    rabiolaMeters: 0,
    region: 'favela_laje',
    customization: makeBotCustomConfig('raia', {
      useClassicSilk: false,
      silkBaseColor: '#7c3aed',
      accentColor: '#facc15',
      secondaryColor: '#ffffff',
    }),
  },
  {
    id: 'bot-igor-laje',
    name: 'Igor da Laje',
    shirtHex: '#06b6d4',
    shortsHex: '#1e3a8a',
    capHex: '#ef4444',
    skinHex: '#a66e46',
    homeX: -4.0,
    homeZ: -322.0, // favela-laje-4
    baseYaw: 0.06,
    modelId: 'flechinha',
    kiteName: 'Flechinha do Igor',
    lineId: 'linha-chilena',
    targetLineLength: 310.0,
    rabiolaMeters: 6,
    region: 'favela_laje',
    customization: makeBotCustomConfig('flechinha', {
      useClassicSilk: false,
      silkBaseColor: '#0ea5e9',
      accentColor: '#ffffff',
      secondaryColor: '#f43f5e',
    }),
  },
  {
    id: 'bot-erick-laje',
    name: 'Erick do Alto',
    shirtHex: '#fb7185',
    shortsHex: '#0f172a',
    capHex: '#f8fafc',
    skinHex: '#d49d75',
    homeX: 2.0,
    homeZ: -378.0, // favela-laje-9
    baseYaw: 0.0,
    modelId: 'peixinho',
    kiteName: 'Peixinho do Erick',
    lineId: 'linha-encerada',
    targetLineLength: 385.0,
    rabiolaMeters: 6,
    region: 'favela_laje',
    customization: makeBotCustomConfig('peixinho', {
      useClassicSilk: false,
      silkBaseColor: '#ec4899',
      accentColor: '#fde047',
      secondaryColor: '#1e293b',
    }),
  },
];

export interface BotKiteVariantSpec {
  modelId: KiteModelId;
  kiteName: string;
  rabiolaMeters: number;
  customization: KiteCustomizationConfig;
}

const ALL_BOT_MODELS: readonly KiteModelId[] = ['raia', 'peixinho', 'flechinha', 'tradicional'];

const BOT_MODEL_DISPLAY_NAMES: Record<KiteModelId, string> = {
  raia: 'Raia',
  peixinho: 'Peixinho',
  flechinha: 'Flechinha',
  tradicional: 'Pipa',
};

const BOT_COLOR_PALETTES: Array<{
  useClassic: boolean;
  base: string;
  accent: string;
  secondary: string;
}> = [
  { useClassic: true, base: '#59c800', accent: '#facc15', secondary: '#ffffff' },
  { useClassic: true, base: '#669ec2', accent: '#f8fafc', secondary: '#0f172a' },
  { useClassic: true, base: '#e64005', accent: '#fde047', secondary: '#ffffff' },
  { useClassic: false, base: '#7c3aed', accent: '#facc15', secondary: '#f43f5e' },
  { useClassic: false, base: '#0ea5e9', accent: '#ffffff', secondary: '#ef4444' },
  { useClassic: false, base: '#ec4899', accent: '#fde047', secondary: '#1e293b' },
  { useClassic: true, base: '#d4d024', accent: '#dc2626', secondary: '#ffffff' },
  { useClassic: false, base: '#16a34a', accent: '#facc15', secondary: '#ffffff' },
];

export function pickNextBotKiteSpec(
  botName: string,
  prevModelId: KiteModelId,
  activeOtherModels: readonly KiteModelId[] = [],
  rng: () => number = Math.random,
): BotKiteVariantSpec {
  const nonPrev = ALL_BOT_MODELS.filter((m) => m !== prevModelId);
  const underrepresented = nonPrev.filter((m) => !activeOtherModels.includes(m));
  const pool = underrepresented.length > 0 ? underrepresented : nonPrev;

  const r1 = Math.max(0, Math.min(0.999999, rng()));
  const nextModelId = pool[Math.floor(r1 * pool.length)];

  const r2 = Math.max(0, Math.min(0.999999, rng()));
  const palette = BOT_COLOR_PALETTES[Math.floor(r2 * BOT_COLOR_PALETTES.length)];

  const defaultCfg = createDefaultCustomizationForModel(nextModelId);
  const baseColor = palette.useClassic ? defaultCfg.silkBaseColor : palette.base;

  const customization = makeBotCustomConfig(nextModelId, {
    useClassicSilk: palette.useClassic,
    silkBaseColor: baseColor,
    accentColor: palette.accent,
    secondaryColor: palette.secondary,
  });

  const hasRab = kiteHasRabiola(nextModelId);
  const rabiolaMeters = hasRab ? KITE_CATALOG[nextModelId].baseRabiolaMeters : 0;

  return {
    modelId: nextModelId,
    kiteName: `${BOT_MODEL_DISPLAY_NAMES[nextModelId]} do ${botName}`,
    rabiolaMeters,
    customization,
  };
}

function createBotPlayer(preset: BotPreset): PlayerState {
  const y = surfaceHeightAt(preset.homeX, preset.homeZ);
  return {
    x: preset.homeX,
    y,
    z: preset.homeZ,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: Math.PI + preset.baseYaw,
    pitch: 0.35,
    isGrounded: true,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    walkDistance: 0,
    isSprinting: false,
  };
}

export function createInitialBotSims(rng: () => number = Math.random): BotSimState[] {
  return BOT_PRESETS.map((preset, idx) => {
    const player = createBotPlayer(preset);
    const kite = createInitialKiteState(player);
    const maxLineLength = rollBotMaxLineLength(rng);
    const initialLen = Math.min(maxLineLength, preset.targetLineLength);
    kite.maxLineLength = maxLineLength;
    kite.lineLength = initialLen;
    kite.targetLineLength = initialLen;
    kite.desbiqueSide = idx % 2 === 0 ? 1 : -1;

    // Place initial bot kites downwind (+Z, Favela -> Bairro) high and far at natural ~42-52 deg flight angle
    const hand = getPlayerHandPosition(player);
    const elevAngle = 0.74 + (idx % 4) * 0.045;
    const lateralAngle = preset.baseYaw * 1.4;
    const horizDist = Math.cos(elevAngle) * initialLen * 0.94;
    kite.x = hand.x + Math.sin(lateralAngle) * horizDist;
    kite.y = hand.y + Math.sin(elevAngle) * initialLen * 0.94;
    kite.z = hand.z + Math.cos(lateralAngle) * horizDist;
    kite.vx = 0.4;
    kite.vy = 0.6;
    kite.vz = 1.8;

    const sim: BotSimState = {
      id: preset.id,
      name: preset.name,
      shirtHex: preset.shirtHex,
      shortsHex: preset.shortsHex,
      capHex: preset.capHex,
      skinHex: preset.skinHex,
      homeX: preset.homeX,
      homeZ: preset.homeZ,
      player,
      kite,
      modelId: preset.modelId,
      kiteName: preset.kiteName,
      lineId: preset.lineId,
      rabiolaMeters: preset.rabiolaMeters,
      customization: cloneCustomization(preset.customization),
      aiPhase: idx % 2 === 0 ? 'desbique_calm' : 'desbique_aim',
      aiTimer: 0,
      aiDuration: 1.4 + (idx % 5) * 0.45,
      aiSeed: (idx + 1) * 1.73,
      desiredLineLength: Math.min(maxLineLength, preset.targetLineLength),
      maxLineLength,
      spinSign: idx % 2 === 0 ? 1 : -1,
      walkPhase: idx * 1.4,
      cutCooldown: 0,
      kiteSerial: 1,
      region: preset.region ?? 'bairro',
      carretilhaVariantId: pickBotCarretilhaVariant(rng).id,
    };

    // Pre-step 60 ticks so bot kites start aloft naturally at varied heights & positions
    for (let i = 0; i < 60; i++) {
      stepBotSim(sim, i * 0.03, 0.03, false, surfaceHeightAt, [], rng);
    }

    return sim;
  });
}

function nextPhase(sim: BotSimState, inCruzo: boolean, elapsedTime: number): void {
  const wave = Math.sin(elapsedTime * 2.1 + sim.aiSeed);
  if (inCruzo) {
    if (sim.aiPhase === 'puxao_sweep') {
      sim.aiPhase = 'desbique_aim';
      sim.aiDuration = 0.45 + Math.abs(wave) * 0.45;
    } else {
      sim.aiPhase = 'puxao_sweep';
      sim.aiDuration = 0.4 + Math.abs(wave) * 0.45;
      sim.kite.desbiqueSide = wave >= 0 ? 1 : -1;
    }
    sim.aiTimer = 0;
    return;
  }

  switch (sim.aiPhase) {
    case 'desbique_calm':
      sim.aiPhase = 'desbique_aim';
      sim.aiDuration = 0.65 + Math.abs(wave) * 0.65;
      sim.spinSign = wave >= 0 ? 1 : -1;
      sim.kite.desbiqueSide = sim.spinSign;
      break;
    case 'desbique_aim':
      sim.aiPhase = 'puxao_sweep';
      sim.aiDuration = 0.35 + Math.abs(wave) * 0.42;
      break;
    case 'puxao_sweep':
      sim.aiPhase = Math.abs(wave) > 0.62 ? 'reeling' : 'desbique_calm';
      sim.aiDuration = sim.aiPhase === 'reeling' ? 0.9 + Math.abs(wave) * 0.6 : 1.5 + Math.abs(wave) * 1.1;
      break;
    case 'reeling':
      sim.aiPhase = 'desbique_calm';
      sim.aiDuration = 1.4 + Math.abs(wave) * 0.9;
      break;
  }
  sim.aiTimer = 0;
}

/**
 * Steps one bot's ground micro-movement, AI state machine, and kite flight physics.
 */
export function stepBotSim(
  sim: BotSimState,
  elapsedTime: number,
  rawDt: number,
  inCruzo: boolean,
  groundHeightFn: (x: number, z: number) => number,
  activeOtherModels: readonly KiteModelId[] = [],
  rng: () => number = Math.random,
): void {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  if (dt <= 0) return;

  // 1. Handle 60s cut-cooldown & relaunching a fresh different kite model after losing one
  if (sim.kite.mode !== 'flying') {
    if (sim.cutCooldown > 0) {
      sim.cutCooldown = Math.max(0, sim.cutCooldown - dt);
    }
    if (sim.cutCooldown <= 0 && sim.kite.mode === 'lost') {
      const nextSpec = pickNextBotKiteSpec(
        sim.name,
        sim.modelId,
        activeOtherModels,
        rng,
      );
      sim.modelId = nextSpec.modelId;
      sim.kiteName = nextSpec.kiteName;
      sim.rabiolaMeters = nextSpec.rabiolaMeters;
      sim.customization = cloneCustomization(nextSpec.customization);
      sim.kiteSerial += 1;
      sim.maxLineLength = rollBotMaxLineLength(rng);
      sim.desiredLineLength = Math.min(
        sim.maxLineLength,
        140 + rng() * Math.min(280, Math.max(40, sim.maxLineLength - 140)),
      );
      launchKite(sim.kite, sim.player);
      sim.kite.maxLineLength = sim.maxLineLength;
      sim.kite.lineLength = Math.min(sim.maxLineLength, 45);
      sim.kite.targetLineLength = Math.min(sim.maxLineLength, sim.desiredLineLength);
      sim.aiPhase = 'desbique_calm';
      sim.aiTimer = 0;
      sim.aiDuration = 1.6;
    } else if (sim.kite.mode === 'lost') {
      sim.kite.lostTimer += dt;
    }
    return;
  }

  // 2. Natural footwork around home spot (tighter sway radius on rooftops/lajes)
  sim.walkPhase += dt * (sim.aiPhase === 'puxao_sweep' ? 1.45 : 0.75);
  const swayAmpX = sim.region === 'favela_laje' ? 0.95 : 1.45;
  const swayAmpZ = sim.region === 'favela_laje' ? 0.65 : 0.95;
  const targetX = sim.homeX + Math.sin(sim.walkPhase) * swayAmpX;
  const targetZ = sim.homeZ + Math.cos(sim.walkPhase * 0.7) * swayAmpZ;
  const prevX = sim.player.x;
  const prevZ = sim.player.z;
  const stepBlend = 1 - Math.exp(-2.8 * dt);
  sim.player.x += (targetX - sim.player.x) * stepBlend;
  sim.player.z += (targetZ - sim.player.z) * stepBlend;
  sim.player.y = groundHeightFn(sim.player.x, sim.player.z);
  sim.player.vx = (sim.player.x - prevX) / dt;
  sim.player.vz = (sim.player.z - prevZ) / dt;
  sim.player.walkDistance += Math.hypot(sim.player.x - prevX, sim.player.z - prevZ);

  // Orient bot smoothly toward its flying kite
  const dxK = sim.kite.x - sim.player.x;
  const dzK = sim.kite.z - sim.player.z;
  const targetYaw = Math.atan2(-dxK, -dzK);
  let yawDiff = targetYaw - sim.player.yaw;
  while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
  while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
  sim.player.yaw += yawDiff * (1 - Math.exp(-4.5 * dt));

  // 3. Autonomous AI kite control
  sim.aiTimer += dt;
  if (sim.aiTimer >= sim.aiDuration) {
    nextPhase(sim, inCruzo, elapsedTime);
  }

  const groundBelowKite = groundHeightFn(sim.kite.x, sim.kite.z);
  const horizDistFromBot = Math.max(4, Math.hypot(sim.kite.x - sim.player.x, sim.kite.z - sim.player.z));
  const altAboveBot = sim.kite.y - sim.player.y;
  const tooLowAngle = altAboveBot < horizDistFromBot * 0.65; // climb whenever below ~33 deg elevation
  const lowSafety = sim.kite.y < groundBelowKite + 22.0 || tooLowAngle;
  const bicoUpright = Math.abs(sim.kite.bicoAngle) < 0.72;

  const isPulling = lowSafety ? bicoUpright : sim.aiPhase === 'puxao_sweep';
  const isSpinning = lowSafety ? !bicoUpright : sim.aiPhase === 'desbique_aim';

  // Guarantee individualized 300..500m line cap remains enforced on the bot's physics state
  sim.kite.maxLineLength = sim.maxLineLength;
  sim.desiredLineLength = Math.min(sim.maxLineLength, Math.max(80, sim.desiredLineLength));

  let reelInSteps = 0;
  let letOutSteps = 0;
  if (sim.aiPhase === 'reeling') {
    if (sim.kite.lineLength > sim.desiredLineLength - 1.5) {
      reelInSteps = dt * 1.4;
    } else if (sim.kite.lineLength < sim.maxLineLength - 1.5) {
      letOutSteps = dt * 3.8;
    }
  } else if (sim.kite.lineLength < Math.min(sim.maxLineLength, sim.desiredLineLength) - 1.5) {
    letOutSteps = dt * 3.8;
  } else if (sim.kite.lineLength > sim.desiredLineLength + 2.5) {
    reelInSteps = dt * 1.0;
  }

  const ctrl: KiteControlInput = {
    isPulling,
    isSpinning,
    reelInSteps,
    letOutSteps,
  };

  stepKitePhysics(sim.kite, sim.player, ctrl, elapsedTime, dt, groundHeightFn);
}

/**
 * Transitions a bot into cut state and creates an independent CutKiteEntityState
 * for natural slow gliding fall and recovery/aparo.
 */
export function severBotKite(sim: BotSimState, cutSeq: number): CutKiteEntityState {
  const cutId = `cut-${sim.id}-${sim.kiteSerial}-${cutSeq}`;
  const initSpeed = Math.hypot(sim.kite.vx, sim.kite.vy, sim.kite.vz);
  const invSpd = initSpeed > 1e-4 ? 1 / initSpeed : 1;
  const cutKite: CutKiteEntityState = {
    cutId,
    botId: sim.id,
    botName: sim.name,
    modelId: sim.modelId,
    kiteName: sim.kiteName,
    customization: cloneCustomization(sim.customization),
    rabiolaMeters: kiteHasRabiola(sim.modelId) ? sim.rabiolaMeters : 0,
    x: sim.kite.x,
    y: sim.kite.y,
    z: sim.kite.z,
    vx: sim.kite.vx,
    vy: sim.kite.vy,
    vz: sim.kite.vz,
    yaw: sim.kite.yaw,
    pitch: sim.kite.pitch,
    roll: sim.kite.roll,
    cutElapsed: 0,
    hasLanded: false,
    collected: false,
    swayPhase: sim.aiSeed + cutSeq * 1.1,
    ageAfterLanding: 0,
    hookedToPlayer: false,
    hookedToBotId: null,
    cutInitSpeed: initSpeed,
    cutInitDirX: initSpeed > 0.5 ? sim.kite.vx * invSpd : 0,
    cutInitDirY: initSpeed > 0.5 ? sim.kite.vy * invSpd : 0,
    cutInitDirZ: initSpeed > 0.5 ? sim.kite.vz * invSpd : 0,
  };

  loseKite(sim.kite);
  sim.cutCooldown = BOT_RESPAWN_COOLDOWN_SEC;
  return cutKite;
}

// === BOT-VS-BOT CRUZO & BOT-VS-CUT APARO PURE SOLVERS ===

export interface BotVsBotCruzoPairState {
  pairKey: string;
  botAId: string;
  botBId: string;
  sA: number;
  sB: number;
  contactPoint: Vec3;
  hookNormalA: Vec3;
  hookNormalB: Vec3;
  damageToA: number;
  damageToB: number;
  relativeSlideSpeed: number;
  hasPrevContact: boolean;
  prevContactPoint: Vec3;
}

export interface BotVsBotCruzoParticipant {
  botId: string;
  lineId: string;
  kite: KitePhysicsState;
  linePositions: Float32Array;
  startNode: number;
  nodeCount: number;
}

export interface BotVsBotCruzoStepResult {
  active: boolean;
  pinA: LineCruzoPin | null;
  pinB: LineCruzoPin | null;
  loserBotId: string | null;
  winnerBotId: string | null;
  cutParamLoser: number;
}

export function makeBotPairKey(idA: string, idB: string): string {
  return idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
}

export function createBotVsBotPairState(botAId: string, botBId: string): BotVsBotCruzoPairState {
  return {
    pairKey: makeBotPairKey(botAId, botBId),
    botAId,
    botBId,
    sA: 0.5,
    sB: 0.5,
    contactPoint: { x: 0, y: 0, z: 0 },
    hookNormalA: { x: 0, y: 1, z: 0 },
    hookNormalB: { x: 0, y: -1, z: 0 },
    damageToA: 0,
    damageToB: 0,
    relativeSlideSpeed: 0,
    hasPrevContact: false,
    prevContactPoint: { x: 0, y: 0, z: 0 },
  };
}

export function stepBotVsBotCruzoPair(
  pair: BotVsBotCruzoPairState,
  botA: BotVsBotCruzoParticipant,
  botB: BotVsBotCruzoParticipant,
  dt: number,
): BotVsBotCruzoStepResult {
  const inactive: BotVsBotCruzoStepResult = {
    active: false,
    pinA: null,
    pinB: null,
    loserBotId: null,
    winnerBotId: null,
    cutParamLoser: 0.5,
  };

  if (botA.kite.mode !== 'flying' || botB.kite.mode !== 'flying' || dt <= 0) {
    pair.damageToA = 0;
    pair.damageToB = 0;
    pair.hasPrevContact = false;
    return inactive;
  }

  const m = findClosestLineCrossing(
    botA.linePositions,
    botA.startNode,
    botA.nodeCount,
    botB.linePositions,
    botB.startNode,
    botB.nodeCount,
  );
  if (!m || m.dist > CRUZO_CONSTANTS.breakDistanceM) {
    pair.damageToA = 0;
    pair.damageToB = 0;
    pair.hasPrevContact = false;
    return inactive;
  }

  // Need initial tight engage distance before pair activates
  if (!pair.hasPrevContact && m.dist > CRUZO_CONSTANTS.engageDistanceM) {
    return inactive;
  }

  const paramBlend = 1 - Math.exp(-14 * dt);
  pair.sA += (m.paramA - pair.sA) * paramBlend;
  pair.sB += (m.paramB - pair.sB) * paramBlend;

  const tA = Math.max(0.1, Math.min(1.25, botA.kite.tension + (botA.kite.isPulling ? 0.25 : 0)));
  const tB = Math.max(0.1, Math.min(1.25, botB.kite.tension + (botB.kite.isPulling ? 0.25 : 0)));
  const weightA = tA / (tA + tB);

  const sharedX = m.ptB.x + (m.ptA.x - m.ptB.x) * weightA;
  const sharedY = m.ptB.y + (m.ptA.y - m.ptB.y) * weightA;
  const sharedZ = m.ptB.z + (m.ptA.z - m.ptB.z) * weightA;

  const kiteRelSpeed = Math.hypot(
    botA.kite.vx - botB.kite.vx,
    botA.kite.vy - botB.kite.vy,
    botA.kite.vz - botB.kite.vz,
  );
  if (pair.hasPrevContact) {
    const moveDist = Math.hypot(
      sharedX - pair.prevContactPoint.x,
      sharedY - pair.prevContactPoint.y,
      sharedZ - pair.prevContactPoint.z,
    );
    pair.relativeSlideSpeed = moveDist / Math.max(0.004, dt) + kiteRelSpeed * 0.45;
  } else {
    pair.relativeSlideSpeed = kiteRelSpeed * 0.45;
  }
  pair.prevContactPoint = { x: sharedX, y: sharedY, z: sharedZ };
  pair.hasPrevContact = true;
  pair.contactPoint = { x: sharedX, y: sharedY, z: sharedZ };

  let nx = m.dirA.y * m.dirB.z - m.dirA.z * m.dirB.y;
  let ny = m.dirA.z * m.dirB.x - m.dirA.x * m.dirB.z;
  let nz = m.dirA.x * m.dirB.y - m.dirA.y * m.dirB.x;
  const nLen = Math.hypot(nx, ny, nz);
  if (nLen < 1e-4) {
    nx = 0;
    ny = 1;
    nz = 0;
  } else {
    nx /= nLen;
    ny /= nLen;
    nz /= nLen;
  }
  if (ny < -0.25) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  pair.hookNormalA = { x: nx, y: ny, z: nz };
  pair.hookNormalB = { x: -nx, y: -ny, z: -nz };

  const pinA: LineCruzoPin = {
    paramU: pair.sA,
    contactPoint: { ...pair.contactPoint },
    hookNormal: { ...pair.hookNormalA },
    hookOffset: Math.max(0.03, Math.min(0.22, (1 - weightA) * 0.22 + 0.04)),
    strength: 0.9,
  };
  const pinB: LineCruzoPin = {
    paramU: pair.sB,
    contactPoint: { ...pair.contactPoint },
    hookNormal: { ...pair.hookNormalB },
    hookOffset: Math.max(0.03, Math.min(0.22, weightA * 0.22 + 0.04)),
    strength: 0.9,
  };

  // Physical snag coupling between both bots
  const snagFactor = Math.max(0.2, Math.min(1.0, 1 - m.dist / CRUZO_CONSTANTS.breakDistanceM));
  botA.kite.vx *= Math.exp(-(1.5 + tB * 1.3) * snagFactor * dt);
  botA.kite.vz *= Math.exp(-(1.5 + tB * 1.3) * snagFactor * dt);
  botB.kite.vx *= Math.exp(-(1.5 + tA * 1.3) * snagFactor * dt);
  botB.kite.vz *= Math.exp(-(1.5 + tA * 1.3) * snagFactor * dt);

  const hasValidContact = m.dist <= CRUZO_CONSTANTS.contactDistanceM;
  const hasValidContest =
    botA.kite.isPulling ||
    botB.kite.isPulling ||
    (pair.relativeSlideSpeed >= 0.42 &&
      botA.kite.tension >= 0.2 &&
      botB.kite.tension >= 0.2);

  if (hasValidContact && hasValidContest) {
    const rates = computeLineDuelRates({
      playerLineId: botA.lineId,
      botLineId: botB.lineId,
      playerTension: botA.kite.tension,
      botTension: botB.kite.tension,
      playerPulling: botA.kite.isPulling,
      botPulling: botB.kite.isPulling,
      relativeSlideSpeed: pair.relativeSlideSpeed,
    });
    pair.damageToB = Math.min(1, pair.damageToB + rates.botDamagePerSec * dt);
    pair.damageToA = Math.min(1, pair.damageToA + rates.playerDamagePerSec * dt);
  } else {
    pair.damageToA = Math.max(0, pair.damageToA - dt * 0.25);
    pair.damageToB = Math.max(0, pair.damageToB - dt * 0.25);
  }

  if (hasValidContact && hasValidContest && pair.damageToB >= 1.0) {
    const cutParam = pair.sB;
    pair.damageToA = 0;
    pair.damageToB = 0;
    pair.hasPrevContact = false;
    return {
      active: false,
      pinA: null,
      pinB: null,
      loserBotId: botB.botId,
      winnerBotId: botA.botId,
      cutParamLoser: cutParam,
    };
  }
  if (hasValidContact && hasValidContest && pair.damageToA >= 1.0) {
    const cutParam = pair.sA;
    pair.damageToA = 0;
    pair.damageToB = 0;
    pair.hasPrevContact = false;
    return {
      active: false,
      pinA: null,
      pinB: null,
      loserBotId: botA.botId,
      winnerBotId: botB.botId,
      cutParamLoser: cutParam,
    };
  }

  return {
    active: true,
    pinA,
    pinB,
    loserBotId: null,
    winnerBotId: null,
    cutParamLoser: 0.5,
  };
}

export interface BotCutAparoLinkState {
  botId: string;
  cutId: string;
  sLine: number;
  sRabiola: number;
  attachMode: 'rabiola' | 'kite_body';
  localAttachOffset: Vec3;
  contactPoint: Vec3;
  elapsedSec: number;
}

export interface BotCutAparoCandidate {
  botId: string;
  botPos: Vec3;
  botKite: KitePhysicsState;
  linePositions: Float32Array;
  startNode: number;
  nodeCount: number;
}

export interface BotCutAparoStepResult {
  hooked: boolean;
  capturedByBotId: string | null;
  botPin: LineCruzoPin | null;
  rabiolaPin: RabiolaSnagPin | null;
}

/**
 * Steps Bot Aparo against an uncollected airborne CutKiteEntityState:
 * When a flying bot's line intercepts the voada kite's rabiola (or frame),
 * the bot hooks and slowly reels/tows the cut kite in until capturing it.
 */
export function stepBotVsCutKiteAparo(
  link: BotCutAparoLinkState | null,
  cut: CutKiteEntityState,
  cutRabiolaPositions: Float32Array,
  cutRabiolaCount: number,
  bots: readonly BotCutAparoCandidate[],
  dt: number,
  groundHeightFn: (x: number, z: number) => number,
): { link: BotCutAparoLinkState | null; result: BotCutAparoStepResult } {
  const empty: BotCutAparoStepResult = {
    hooked: false,
    capturedByBotId: null,
    botPin: null,
    rabiolaPin: null,
  };
  if (cut.collected || cut.hasLanded || cut.hookedToPlayer || dt <= 0) {
    cut.hookedToBotId = null;
    return { link: null, result: empty };
  }

  let activeLink = link;
  let holder: BotCutAparoCandidate | undefined;

  if (activeLink && activeLink.cutId === cut.cutId) {
    holder = bots.find((b) => b.botId === activeLink!.botId && b.botKite.mode === 'flying');
    if (!holder) {
      cut.hookedToBotId = null;
      activeLink = null;
    }
  } else {
    activeLink = null;
  }

  if (!activeLink) {
    let bestMatch: ClosestLineMatch | null = null;
    let bestHolder: BotCutAparoCandidate | null = null;
    let bestAttachMode: 'rabiola' | 'kite_body' = 'rabiola';
    let bestLocalOffset: Vec3 = { x: 0, y: -0.66, z: 0 };

    for (let i = 0; i < bots.length; i++) {
      const b = bots[i];
      if (b.botKite.mode !== 'flying' || b.nodeCount < 2) continue;
      // Fast XZ distance pre-filter against the bot's full line span (hand -> kite, supports 300-500m lines)
      const s0 = b.startNode * 3;
      const s1 = (b.startNode + b.nodeCount - 1) * 3;
      const ax = b.linePositions[s0];
      const az = b.linePositions[s0 + 2];
      const bx = b.linePositions[s1];
      const bz = b.linePositions[s1 + 2];
      const segDx = bx - ax;
      const segDz = bz - az;
      const segLenSq = segDx * segDx + segDz * segDz;
      const segT = segLenSq > 1e-4 ? Math.max(0, Math.min(1, ((cut.x - ax) * segDx + (cut.z - az) * segDz) / segLenSq)) : 0;
      const nearX = ax + segDx * segT;
      const nearZ = az + segDz * segT;
      if (Math.hypot(cut.x - nearX, cut.z - nearZ) > 32) continue;

      if (cutRabiolaCount >= 4) {
        const rabM = findLineToRabiolaCrossing(
          b.linePositions,
          b.startNode,
          b.nodeCount,
          cutRabiolaPositions,
          cutRabiolaCount,
        );
        if (rabM && rabM.dist <= RABIOLA_SNAG_CONSTANTS.engageDistanceM && (!bestMatch || rabM.dist < bestMatch.dist)) {
          bestMatch = rabM;
          bestHolder = b;
          bestAttachMode = 'rabiola';
          bestLocalOffset = { x: 0, y: -0.66, z: 0 };
        }
      }

      const bodyM = findLineToKiteBodyCrossing(
        b.linePositions,
        b.startNode,
        b.nodeCount,
        cut,
        cut.yaw,
        cut.pitch,
        cut.roll,
      );
      if (bodyM && bodyM.dist <= 1.05 && (!bestMatch || bodyM.dist < bestMatch.dist)) {
        bestMatch = bodyM;
        bestHolder = b;
        bestAttachMode = 'kite_body';
        bestLocalOffset = bodyM.localAttachOffset;
      }
    }

    if (!bestMatch || !bestHolder) {
      cut.hookedToBotId = null;
      return { link: null, result: empty };
    }

    activeLink = {
      botId: bestHolder.botId,
      cutId: cut.cutId,
      sLine: bestMatch.paramA,
      sRabiola: bestMatch.paramB,
      attachMode: bestAttachMode,
      localAttachOffset: bestLocalOffset,
      contactPoint: { ...bestMatch.ptA },
      elapsedSec: 0,
    };
    holder = bestHolder;
  }

  if (!holder || !activeLink) {
    cut.hookedToBotId = null;
    return { link: null, result: empty };
  }

  cut.hookedToBotId = holder.botId;
  activeLink.elapsedSec += dt;

  // Move contact knot smoothly along bot's line as the bot reels in the hooked kite
  activeLink.sLine = Math.max(0.08, activeLink.sLine - dt * 0.14);
  const sample = samplePolylineAtParam(
    holder.linePositions,
    holder.startNode,
    holder.nodeCount,
    activeLink.sLine,
  );
  activeLink.contactPoint = sample.point;

  // Gently tow the cut kite toward the moving knot on the bot's line
  const attachWorld = getHookedKiteAttachWorld(
    cut,
    cut.yaw,
    cut.pitch,
    cut.roll,
    activeLink.attachMode,
    activeLink.localAttachOffset,
  );
  const dx = sample.point.x - attachWorld.x;
  const dy = sample.point.y - attachWorld.y;
  const dz = sample.point.z - attachWorld.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist > 0.25) {
    const pullFactor = Math.min(1, dt * 4.5);
    cut.x += dx * pullFactor;
    cut.y = Math.max(groundHeightFn(cut.x, cut.z) + 0.5, cut.y + dy * pullFactor);
    cut.z += dz * pullFactor;
  }
  cut.vx *= Math.exp(-3.2 * dt);
  cut.vz *= Math.exp(-3.2 * dt);
  cut.roll += dt * 1.4;

  const botDist = Math.hypot(cut.x - holder.botPos.x, cut.z - holder.botPos.z);
  if (activeLink.elapsedSec >= 3.2 || (botDist < 4.5 && activeLink.elapsedSec >= 1.1)) {
    cut.collected = true;
    cut.hookedToBotId = null;
    return {
      link: null,
      result: {
        hooked: false,
        capturedByBotId: holder.botId,
        botPin: null,
        rabiolaPin: null,
      },
    };
  }

  const botPin: LineCruzoPin = {
    paramU: activeLink.sLine,
    contactPoint: { ...activeLink.contactPoint },
    hookNormal: { x: 0, y: -1, z: 0 },
    hookOffset: 0.08,
    strength: 0.68,
    softBend: true,
  };
  const rabiolaPin: RabiolaSnagPin | null =
    activeLink.attachMode === 'rabiola'
      ? {
          paramU: activeLink.sRabiola,
          contactPoint: { ...activeLink.contactPoint },
          hookNormal: { x: 0, y: 1, z: 0 },
          hookOffset: 0.1,
          strength: 0.92,
          lineTangent: sample.tangent,
          tangleTightness: 0.65,
        }
      : null;

  return {
    link: activeLink,
    result: {
      hooked: true,
      capturedByBotId: null,
      botPin,
      rabiolaPin,
    },
  };
}

// === 3D VISUAL CONTROLLERS ===

interface BotCharacterRig {
  group: THREE.Group;
  rightArm: THREE.Group;
  leftArm: THREE.Group;
  headGroup: THREE.Group;
  carretilha: CustomCarretilhaInstance;
  handLineLocal: THREE.Vector3;
  handLineWorld: THREE.Vector3;
  spoolWorld: THREE.Vector3;
  cupLipWorld: THREE.Vector3;
  dispose: () => void;
}

function buildBotCharacterRig(sim: BotSimState): BotCharacterRig {
  const group = new THREE.Group();
  group.name = `bot_char_${sim.id}`;
  const disposables: Array<{ dispose: () => void }> = [];

  const skinMat = new THREE.MeshStandardMaterial({ color: sim.skinHex, roughness: 0.72 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: sim.shirtHex, roughness: 0.65 });
  const shortsMat = new THREE.MeshStandardMaterial({ color: sim.shortsHex, roughness: 0.78 });
  const capMat = new THREE.MeshStandardMaterial({ color: sim.capHex, roughness: 0.58 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.8 });
  disposables.push(skinMat, shirtMat, shortsMat, capMat, shoeMat);

  const legGeo = new THREE.CylinderGeometry(0.068, 0.056, 0.44, 8);
  const shortLegGeo = new THREE.CylinderGeometry(0.088, 0.082, 0.28, 8);
  const shoeGeo = new THREE.BoxGeometry(0.11, 0.07, 0.2);
  disposables.push(legGeo, shortLegGeo, shoeGeo);

  for (const side of [-1, 1]) {
    const lx = side * 0.11;
    const shin = new THREE.Mesh(legGeo, skinMat);
    shin.position.set(lx, 0.28, 0);
    group.add(shin);

    const thigh = new THREE.Mesh(shortLegGeo, shortsMat);
    thigh.position.set(lx, 0.62, 0);
    group.add(thigh);

    const shoe = new THREE.Mesh(shoeGeo, shoeMat);
    shoe.position.set(lx, 0.04, -0.03);
    group.add(shoe);
  }

  const pelvisGeo = new THREE.BoxGeometry(0.32, 0.16, 0.2);
  const torsoGeo = new THREE.BoxGeometry(0.38, 0.48, 0.22);
  disposables.push(pelvisGeo, torsoGeo);
  const pelvis = new THREE.Mesh(pelvisGeo, shortsMat);
  pelvis.position.set(0, 0.8, 0);
  group.add(pelvis);

  const torso = new THREE.Mesh(torsoGeo, shirtMat);
  torso.position.set(0, 1.12, 0);
  group.add(torso);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.44, 0);
  const headGeo = new THREE.SphereGeometry(0.14, 12, 10);
  const capCrownGeo = new THREE.SphereGeometry(0.148, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const capBrimGeo = new THREE.BoxGeometry(0.22, 0.025, 0.16);
  disposables.push(headGeo, capCrownGeo, capBrimGeo);

  const head = new THREE.Mesh(headGeo, skinMat);
  head.position.y = 0.08;
  headGroup.add(head);

  const crown = new THREE.Mesh(capCrownGeo, capMat);
  crown.position.y = 0.095;
  headGroup.add(crown);

  const brim = new THREE.Mesh(capBrimGeo, capMat);
  brim.position.set(0, 0.12, -0.13);
  brim.rotation.x = -0.15;
  headGroup.add(brim);
  group.add(headGroup);

  const armGeo = new THREE.CylinderGeometry(0.048, 0.042, 0.46, 8);
  const handGeo = new THREE.SphereGeometry(0.048, 10, 8);
  disposables.push(armGeo, handGeo);

  const leftArm = new THREE.Group();
  leftArm.rotation.order = 'YXZ';
  leftArm.position.set(-0.25, 1.32, 0);
  const leftLimb = new THREE.Mesh(armGeo, skinMat);
  leftLimb.position.set(0, -0.18, -0.14);
  leftLimb.rotation.x = 0.72;
  leftArm.add(leftLimb);

  const leftHand = new THREE.Mesh(handGeo, skinMat);
  leftHand.position.set(0.0, -0.34, -0.30);
  leftArm.add(leftHand);

  const carretilha = buildCustomCarretilha(
    getBotCarretilhaVariantById(sim.carretilhaVariantId),
    disposables,
    1.22,
  );
  carretilha.group.position.set(0.055, -0.32, -0.34);
  carretilha.group.rotation.set(-0.22, 0.34, 0.06, 'YXZ');
  leftArm.add(carretilha.group);
  group.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.rotation.order = 'YXZ';
  rightArm.position.set(0.25, 1.32, 0);
  const rightLimb = new THREE.Mesh(armGeo, skinMat);
  rightLimb.position.set(0, 0.08, -0.2);
  rightLimb.rotation.x = -1.1;
  rightArm.add(rightLimb);

  const rightHand = new THREE.Mesh(handGeo, skinMat);
  rightHand.position.set(0.0, 0.18, -0.38);
  rightArm.add(rightHand);
  group.add(rightArm);

  return {
    group,
    rightArm,
    leftArm,
    headGroup,
    carretilha,
    handLineLocal: new THREE.Vector3(0.0, 0.18, -0.38),
    handLineWorld: new THREE.Vector3(),
    spoolWorld: new THREE.Vector3(),
    cupLipWorld: new THREE.Vector3(),
    dispose: () => {
      carretilha.dispose();
      disposables.forEach((d) => d.dispose());
    },
  };
}

interface BotVisualEntry {
  sim: BotSimState;
  rig: BotCharacterRig;
  kite: BrazilianKiteInstance;
  rabiola: KiteRabiola | null;
  line: KitePhysicalLine;
  lineStartNode: number;
  cutBaseFill: number;
  cabrestoGeo: THREE.BufferGeometry;
  cabrestoPos: Float32Array;
  cabrestoMat: THREE.ShaderMaterial;
  cabrestoMesh: THREE.Line;
}

interface CutKiteVisualEntry {
  state: CutKiteEntityState;
  kite: BrazilianKiteInstance;
  rabiola: KiteRabiola | null;
  cabrestoGeo: THREE.BufferGeometry;
  cabrestoPos: Float32Array;
  cabrestoMat: THREE.ShaderMaterial;
  cabrestoMesh: THREE.Line;
  trailingLine: KiteTrailingLine;
}

const _tmpV1 = new THREE.Vector3();
const _tmpV2 = new THREE.Vector3();
const _tmpV3 = new THREE.Vector3();

export class KiteBotWorldManager {
  private scene: THREE.Scene;
  private maxAnisotropy: number;
  private castShadows: boolean;

  public bots: BotVisualEntry[] = [];
  public cutKites: CutKiteVisualEntry[] = [];
  public cruzo: CruzoContactState = createInitialCruzoState();
  public rabiolaSnag: RabiolaSnagState = createInitialRabiolaSnagState();
  private botCruzoPairs = new Map<string, BotVsBotCruzoPairState>();
  private botPairCooldowns = new Map<string, number>();
  private botAparoLinks = new Map<string, BotCutAparoLinkState>();
  private cutCounter = 0;

  constructor(scene: THREE.Scene, maxAnisotropy: number, castShadows: boolean) {
    this.scene = scene;
    this.maxAnisotropy = maxAnisotropy;
    this.castShadows = castShadows;

    const sims = createInitialBotSims();
    for (const sim of sims) {
      const rig = buildBotCharacterRig(sim);
      this.scene.add(rig.group);

      const kite = buildBrazilianKite({
        scale: 2.2,
        maxAnisotropy: this.maxAnisotropy,
        castShadow: this.castShadows,
        customization: sim.customization,
      });
      this.scene.add(kite.group);

      const hasRab = kiteHasRabiola(sim.modelId);
      const rabiola = hasRab
        ? new KiteRabiola({ totalLengthMeters: sim.rabiolaMeters })
        : null;
      if (rabiola) {
        this.scene.add(rabiola.group);
      }

      const line = new KitePhysicalLine(26);
      this.scene.add(line.lineMesh);

      const cabrestoPos = new Float32Array(9);
      const cabrestoGeo = new THREE.BufferGeometry();
      cabrestoGeo.setAttribute('position', new THREE.BufferAttribute(cabrestoPos, 3));
      const cabrestoMat = createDelicateThreadMaterial({
        color: 0xe8eff7,
        nearAlpha: 0.38,
        farAlpha: 0.12,
        attenRate: 0.034,
      });
      const cabrestoMesh = new THREE.Line(cabrestoGeo, cabrestoMat);
      cabrestoMesh.frustumCulled = false;
      this.scene.add(cabrestoMesh);

      const entry: BotVisualEntry = {
        sim,
        rig,
        kite,
        rabiola,
        line,
        lineStartNode: 2,
        cutBaseFill: 0.36,
        cabrestoGeo,
        cabrestoPos,
        cabrestoMat,
        cabrestoMesh,
      };
      this.bots.push(entry);
      this.syncBotVisuals(entry, 0, 0.016, true, null, null);
    }
  }

  private rebuildBotKiteAndRabiola(entry: BotVisualEntry): void {
    this.scene.remove(entry.kite.group);
    entry.kite.dispose();
    entry.kite = buildBrazilianKite({
      scale: 2.2,
      maxAnisotropy: this.maxAnisotropy,
      castShadow: this.castShadows,
      customization: entry.sim.customization,
    });
    this.scene.add(entry.kite.group);

    if (entry.rabiola) {
      this.scene.remove(entry.rabiola.group);
      entry.rabiola.dispose();
      entry.rabiola = null;
    }
    if (kiteHasRabiola(entry.sim.modelId)) {
      entry.rabiola = new KiteRabiola({ totalLengthMeters: entry.sim.rabiolaMeters });
      this.scene.add(entry.rabiola.group);
    }
  }

  public update(
    elapsedTime: number,
    dt: number,
    playerKite: KitePhysicsState,
    playerLine: KitePhysicalLine | null,
    playerLineId: string,
    isPlaying: boolean,
    boxColliders: BoxCollider[],
    cylinderColliders: CylinderCollider[],
    playerPos?: Vec3,
    playerReelingIn = false,
    colliderQuery?: ColliderQueryFn,
  ): {
    cruzoResult: CruzoStepResult;
    rabiolaSnagResult: RabiolaSnagResult;
    playerPin: LineCruzoPin | null;
    justCutBotName: string | null;
    justCutKiteName: string | null;
    aparoCapturedCut: CutKiteEntityState | null;
  } {
    // Tick down Bot-vs-Bot pair cooldowns
    if (dt > 0) {
      for (const [k, cd] of this.botPairCooldowns) {
        if (cd <= dt) this.botPairCooldowns.delete(k);
        else this.botPairCooldowns.set(k, cd - dt);
      }
    }

    // 1. Step all bot AIs and kite physics
    for (let i = 0; i < this.bots.length; i++) {
      const b = this.bots[i];
      const wasFlying = b.sim.kite.mode === 'flying';
      const inPlayerCruzo = this.cruzo.active && this.cruzo.botId === b.sim.id;
      let inBotCruzo = false;
      if (!inPlayerCruzo) {
        for (const p of this.botCruzoPairs.values()) {
          if (p.hasPrevContact && (p.botAId === b.sim.id || p.botBId === b.sim.id)) {
            inBotCruzo = true;
            break;
          }
        }
      }
      const inCruzo = inPlayerCruzo || inBotCruzo;
      const otherModels: KiteModelId[] = [];
      if (!wasFlying && b.sim.cutCooldown <= dt && b.sim.kite.mode === 'lost') {
        for (let j = 0; j < this.bots.length; j++) {
          if (j !== i && this.bots[j].sim.kite.mode === 'flying') {
            otherModels.push(this.bots[j].sim.modelId);
          }
        }
      }

      stepBotSim(b.sim, elapsedTime, dt, inCruzo, surfaceHeightAt, otherModels);
      const isFlyingNow = b.sim.kite.mode === 'flying';
      if (!wasFlying && isFlyingNow) {
        this.rebuildBotKiteAndRabiola(b);
        this.syncBotVisuals(b, elapsedTime, dt, true, null, null);
      }
    }

    // 2. Evaluate Player Rabiola Snag / Aparo AND Player Line Cruzo interaction
    let cruzoResult: CruzoStepResult = {
      active: false,
      engagedBotId: null,
      playerPin: null,
      botPin: null,
      botCut: false,
      playerCut: false,
      botCutProgress: 0,
      playerCutProgress: 0,
      cutParamPlayer: null,
      cutParamBot: null,
      cutPoint: null,
    };
    let rabiolaSnagResult: RabiolaSnagResult = {
      active: false,
      mode: null,
      targetId: null,
      targetName: null,
      playerPin: null,
      rabiolaPin: null,
      aparoProgress: 0,
      remainingSec: 0,
      aparoCapturedCutId: null,
      snagBotCutId: null,
      justReleased: false,
      durabilityOverrideBotId: null,
      durabilityOverrideMult: 1.0,
    };
    let justCutBotName: string | null = null;
    let justCutKiteName: string | null = null;
    let aparoCapturedCut: CutKiteEntityState | null = null;

    if (isPlaying && playerLine && playerKite.mode === 'flying') {
      const pStart = Math.min(2, playerLine.sim.nodeCount - 4);

      const rabiolaCandidates: RabiolaSnagCandidate[] = [];
      for (let i = 0; i < this.cutKites.length; i++) {
        const c = this.cutKites[i];
        if (!c.state.collected && !c.state.hasLanded) {
          const hasRab = Boolean(c.rabiola && c.rabiola.isInitialized());
          rabiolaCandidates.push({
            mode: 'cut_voada',
            targetId: c.state.cutId,
            targetName: c.state.kiteName,
            cutKite: c.state,
            rabiolaPositions: hasRab ? c.rabiola!.getSpinePositions() : new Float32Array(0),
            rabiolaCount: hasRab ? c.rabiola!.getSpineCount() : 0,
          });
        }
      }
      for (let i = 0; i < this.bots.length; i++) {
        const b = this.bots[i];
        if (b.sim.kite.mode === 'flying') {
          const hasRab = Boolean(
            b.rabiola && b.rabiola.isInitialized() && kiteHasRabiola(b.sim.modelId),
          );
          rabiolaCandidates.push({
            mode: 'bot_flying',
            targetId: b.sim.id,
            targetName: b.sim.name,
            botLineId: b.sim.lineId,
            botKite: b.sim.kite,
            rabiolaPositions: hasRab ? b.rabiola!.getSpinePositions() : new Float32Array(0),
            rabiolaCount: hasRab ? b.rabiola!.getSpineCount() : 0,
          });
        }
      }

      const refWind = this.bots[0]?.sim.kite ?? playerKite;
      rabiolaSnagResult = stepRabiolaSnagSystem(
        this.rabiolaSnag,
        this.cruzo,
        playerKite,
        playerLine.sim.positions,
        pStart,
        playerLine.sim.nodeCount,
        playerLineId,
        rabiolaCandidates,
        dt,
        {
          playerPos,
          playerReelingIn,
          wind: { x: refWind.windX, y: refWind.windY, z: refWind.windZ },
        },
      );

      if (rabiolaSnagResult.aparoCapturedCutId) {
        const foundCut = this.cutKites.find(
          (c) => c.state.cutId === rabiolaSnagResult.aparoCapturedCutId,
        );
        if (foundCut) {
          aparoCapturedCut = foundCut.state;
        }
      }

      const transferActiveSnagToSeveredKite = (
        targetEntry: BotVisualEntry,
        cutParamBot: number,
      ) => {
        const cutState = this.spawnCutKiteFromBot(targetEntry, cutParamBot);
        transferSnagToCutKite(this.rabiolaSnag, cutState, playerPos);

        const lineSample = samplePolylineAtParam(
          playerLine.sim.positions,
          pStart,
          playerLine.sim.nodeCount,
          this.rabiolaSnag.sLine,
        );
        const preservedPlayerPin: LineCruzoPin = rabiolaSnagResult.playerPin ?? {
          paramU: this.rabiolaSnag.sLine,
          contactPoint: { ...lineSample.point },
          hookNormal: { ...this.rabiolaSnag.hookNormalLine },
          hookOffset: 0.08,
          strength: 0.88,
        };
        const preservedRabPin: RabiolaSnagPin = rabiolaSnagResult.rabiolaPin ?? {
          paramU: this.rabiolaSnag.sRabiola,
          contactPoint: { ...lineSample.point },
          hookNormal: { ...this.rabiolaSnag.hookNormalRabiola },
          hookOffset: 0.12,
          strength: 0.96,
          lineTangent: { ...lineSample.tangent },
          tangleTightness: 0.72,
        };
        rabiolaSnagResult = {
          active: true,
          mode: 'cut_voada',
          targetId: cutState.cutId,
          targetName: cutState.kiteName,
          playerPin: preservedPlayerPin,
          rabiolaPin: preservedRabPin,
          aparoProgress: this.rabiolaSnag.aparoProgress,
          remainingSec: RABIOLA_SNAG_CONSTANTS.voadaAparoReleaseSec,
          aparoCapturedCutId: null,
          snagBotCutId: null,
          justReleased: false,
          durabilityOverrideBotId: null,
          durabilityOverrideMult: 1.0,
        };
      };

      const candidates: CruzoStepCandidate[] = [];
      for (let i = 0; i < this.bots.length; i++) {
        const b = this.bots[i];
        if (b.sim.kite.mode === 'flying' && b.line.sim.initialized) {
          candidates.push({
            botId: b.sim.id,
            botLineId: b.sim.lineId,
            botKite: b.sim.kite,
            linePositions: b.line.sim.positions,
            startNode: b.lineStartNode,
            nodeCount: b.line.sim.nodeCount,
          });
        }
      }

      cruzoResult = stepCruzoSystem(
        this.cruzo,
        playerKite,
        playerLine.sim.positions,
        pStart,
        playerLine.sim.nodeCount,
        playerLineId,
        candidates,
        dt,
      );

      if (cruzoResult.botCut && cruzoResult.engagedBotId) {
        const targetEntry = this.bots.find((b) => b.sim.id === cruzoResult.engagedBotId);
        if (targetEntry && targetEntry.sim.kite.mode === 'flying') {
          justCutBotName = targetEntry.sim.name;
          justCutKiteName = targetEntry.sim.kiteName;
          const cutParamBot = cruzoResult.cutParamBot ?? 0.5;
          if (
            this.rabiolaSnag.active &&
            this.rabiolaSnag.mode === 'bot_flying' &&
            this.rabiolaSnag.targetId === targetEntry.sim.id
          ) {
            transferActiveSnagToSeveredKite(targetEntry, cutParamBot);
          } else {
            this.spawnCutKiteFromBot(targetEntry, cutParamBot);
          }
        }
      }
    } else if (!isPlaying || playerKite.mode !== 'flying') {
      resetCruzoState(this.cruzo);
      resetRabiolaSnagState(this.rabiolaSnag);
      for (let i = 0; i < this.cutKites.length; i++) {
        this.cutKites[i].state.hookedToPlayer = false;
      }
    }

    // 2c. Bot-vs-Bot Real Line Cruzo & Cutting across Bairro & Favela
    const botPinsById = new Map<string, LineCruzoPin>();
    if (cruzoResult.active && cruzoResult.engagedBotId && cruzoResult.botPin) {
      botPinsById.set(cruzoResult.engagedBotId, cruzoResult.botPin);
    }

    if (dt > 0) {
      for (let i = 0; i < this.bots.length; i++) {
        const bA = this.bots[i];
        if (bA.sim.kite.mode !== 'flying' || !bA.line.sim.initialized) continue;
        if (this.cruzo.active && this.cruzo.botId === bA.sim.id) continue;

        for (let j = i + 1; j < this.bots.length; j++) {
          const bB = this.bots[j];
          if (bB.sim.kite.mode !== 'flying' || !bB.line.sim.initialized) continue;
          if (this.cruzo.active && this.cruzo.botId === bB.sim.id) continue;

          // Spatial quick reject for performance across 18 bots
          const handDist = Math.hypot(
            bA.sim.player.x - bB.sim.player.x,
            bA.sim.player.z - bB.sim.player.z,
          );
          if (handDist > 68) continue;
          const kiteDist = Math.hypot(
            bA.sim.kite.x - bB.sim.kite.x,
            bA.sim.kite.z - bB.sim.kite.z,
          );
          if (kiteDist > 64) continue;

          const key = makeBotPairKey(bA.sim.id, bB.sim.id);
          if ((this.botPairCooldowns.get(key) ?? 0) > 0) continue;

          let pair = this.botCruzoPairs.get(key);
          if (!pair) {
            pair = createBotVsBotPairState(bA.sim.id, bB.sim.id);
            this.botCruzoPairs.set(key, pair);
          }

          const res = stepBotVsBotCruzoPair(
            pair,
            {
              botId: bA.sim.id,
              lineId: bA.sim.lineId,
              kite: bA.sim.kite,
              linePositions: bA.line.sim.positions,
              startNode: bA.lineStartNode,
              nodeCount: bA.line.sim.nodeCount,
            },
            {
              botId: bB.sim.id,
              lineId: bB.sim.lineId,
              kite: bB.sim.kite,
              linePositions: bB.line.sim.positions,
              startNode: bB.lineStartNode,
              nodeCount: bB.line.sim.nodeCount,
            },
            dt,
          );

          if (res.loserBotId) {
            const loserEntry = res.loserBotId === bA.sim.id ? bA : bB;
            if (loserEntry.sim.kite.mode === 'flying') {
              this.spawnCutKiteFromBot(loserEntry, res.cutParamLoser);
            }
            this.botCruzoPairs.delete(key);
            this.botPairCooldowns.set(key, 3.0);
          } else if (res.active) {
            if (res.pinA && !botPinsById.has(bA.sim.id)) {
              botPinsById.set(bA.sim.id, res.pinA);
            }
            if (res.pinB && !botPinsById.has(bB.sim.id)) {
              botPinsById.set(bB.sim.id, res.pinB);
            }
          } else {
            this.botCruzoPairs.delete(key);
          }
        }
      }
    }

    // 3. Step & sync severed falling/voada kites + Bot-vs-Bot Aparo + cabresto + trailing cut line + rabiolas
    const botAparoCandidates: BotCutAparoCandidate[] = [];
    for (let i = 0; i < this.bots.length; i++) {
      const b = this.bots[i];
      if (b.sim.kite.mode === 'flying' && b.line.sim.initialized) {
        botAparoCandidates.push({
          botId: b.sim.id,
          botPos: b.sim.player,
          botKite: b.sim.kite,
          linePositions: b.line.sim.positions,
          startNode: b.lineStartNode,
          nodeCount: b.line.sim.nodeCount,
        });
      }
    }

    const botRabiolaAparoPins = new Map<string, LineCruzoPin>();

    for (let i = this.cutKites.length - 1; i >= 0; i--) {
      const c = this.cutKites[i];
      if (c.state.collected || (!c.state.fromPlayer && c.state.ageAfterLanding > 65)) {
        this.botAparoLinks.delete(c.state.cutId);
        this.removeCutKiteVisual(i);
        continue;
      }

      const isHookedCutKite = Boolean(
        rabiolaSnagResult.active &&
          rabiolaSnagResult.mode === 'cut_voada' &&
          rabiolaSnagResult.targetId === c.state.cutId,
      );
      c.state.hookedToPlayer = isHookedCutKite;

      const refWind = this.bots[0]?.sim.kite ?? playerKite;
      stepCutKiteGlideFall(
        c.state,
        { x: refWind.windX, y: refWind.windY, z: refWind.windZ },
        dt,
        surfaceHeightAt,
      );

      let botAparoRabPin: RabiolaSnagPin | null = null;
      if (isHookedCutKite) {
        c.state.hookedToBotId = null;
        this.botAparoLinks.delete(c.state.cutId);
        c.state.hasLanded = false;
        const minAirY = surfaceHeightAt(c.state.x, c.state.z) + 0.55;
        const knot = this.rabiolaSnag.contactPoint;

        if (this.rabiolaSnag.attachMode === 'rabiola' && playerLine) {
          const pStart = Math.min(2, playerLine.sim.nodeCount - 4);
          enforceHookedRabiolaConstraints(
            c.state,
            knot,
            playerLine.sim.positions,
            pStart,
            playerLine.sim.nodeCount,
            surfaceHeightAt,
            dt,
          );
        } else {
          const attachWorld = getHookedKiteAttachWorld(
            c.state,
            c.state.yaw,
            c.state.pitch,
            c.state.roll,
            this.rabiolaSnag.attachMode,
            this.rabiolaSnag.localAttachOffset,
          );
          const dx = attachWorld.x - knot.x;
          const dy = attachWorld.y - knot.y;
          const dz = attachWorld.z - knot.z;
          const dist = Math.hypot(dx, dy, dz);
          const maxTether = 0.45;
          if (dist > maxTether && dist > 1e-4) {
            const targetDist = dist + (maxTether - dist) * (1 - Math.exp(-6.2 * dt));
            const ratio = targetDist / dist;
            const desiredAttachX = knot.x + dx * ratio;
            const desiredAttachY = knot.y + dy * ratio;
            const desiredAttachZ = knot.z + dz * ratio;
            c.state.x += desiredAttachX - attachWorld.x;
            c.state.y = Math.max(minAirY, c.state.y + (desiredAttachY - attachWorld.y));
            c.state.z += desiredAttachZ - attachWorld.z;
            const radialVel = (c.state.vx * dx + c.state.vy * dy + c.state.vz * dz) / dist;
            if (radialVel > 0) {
              c.state.vx -= (dx / dist) * radialVel * 0.72;
              c.state.vy -= (dy / dist) * radialVel * 0.72;
              c.state.vz -= (dz / dist) * radialVel * 0.72;
            }
          }
        }
      } else if (!c.state.hasLanded && !c.state.fromPlayer && botAparoCandidates.length > 0 && dt > 0) {
        // Bot-vs-Bot Aparo: nearby flying bots can catch drifting cut kites via rabiola/frame!
        const hasRab = Boolean(c.rabiola && c.rabiola.isInitialized());
        const rabPos = hasRab ? c.rabiola!.getSpinePositions() : new Float32Array(0);
        const rabCount = hasRab ? c.rabiola!.getSpineCount() : 0;
        const prevLink = this.botAparoLinks.get(c.state.cutId) ?? null;
        const aparoStep = stepBotVsCutKiteAparo(
          prevLink,
          c.state,
          rabPos,
          rabCount,
          botAparoCandidates,
          dt,
          surfaceHeightAt,
        );
        if (aparoStep.link) {
          this.botAparoLinks.set(c.state.cutId, aparoStep.link);
          if (aparoStep.result.botPin && !botPinsById.has(aparoStep.link.botId)) {
            botRabiolaAparoPins.set(aparoStep.link.botId, aparoStep.result.botPin);
          }
          botAparoRabPin = aparoStep.result.rabiolaPin;
        } else {
          this.botAparoLinks.delete(c.state.cutId);
        }
        if (aparoStep.result.capturedByBotId) {
          this.removeCutKiteVisual(i);
          continue;
        }
      }

      c.kite.group.position.set(c.state.x, c.state.y, c.state.z);
      c.kite.group.rotation.order = 'YXZ';
      c.kite.group.rotation.set(c.state.pitch, c.state.yaw, c.state.roll, 'YXZ');
      c.kite.setWingFlex(0);
      c.kite.group.updateMatrixWorld(true);

      _tmpV1.copy(c.kite.anchors.bridleTop).applyMatrix4(c.kite.group.matrixWorld);
      _tmpV2.copy(c.kite.anchors.bridleBottom).applyMatrix4(c.kite.group.matrixWorld);
      computeLocalBridleKnot(
        c.kite.anchors.bridleTop,
        c.kite.anchors.bridleBottom,
        c.kite.scale,
        _tmpV3,
      ).applyMatrix4(c.kite.group.matrixWorld);

      c.cabrestoPos[0] = _tmpV1.x;
      c.cabrestoPos[1] = _tmpV1.y;
      c.cabrestoPos[2] = _tmpV1.z;
      c.cabrestoPos[3] = _tmpV3.x;
      c.cabrestoPos[4] = _tmpV3.y;
      c.cabrestoPos[5] = _tmpV3.z;
      c.cabrestoPos[6] = _tmpV2.x;
      c.cabrestoPos[7] = _tmpV2.y;
      c.cabrestoPos[8] = _tmpV2.z;
      (c.cabrestoGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

      c.trailingLine.update(
        { x: _tmpV3.x, y: _tmpV3.y, z: _tmpV3.z },
        { x: refWind.windX, y: refWind.windY, z: refWind.windZ },
        elapsedTime,
        dt,
        surfaceHeightAt,
        c.state.hasLanded,
      );

      if (c.rabiola) {
        const cutRabPin = isHookedCutKite ? rabiolaSnagResult.rabiolaPin : botAparoRabPin;
        _tmpV1.copy(c.kite.anchors.tailAnchor).applyMatrix4(c.kite.group.matrixWorld);
        c.rabiola.update(
          _tmpV1,
          {
            windX: refWind.windX,
            windY: refWind.windY,
            windZ: refWind.windZ,
            kiteVx: c.state.vx,
            kiteVy: c.state.vy,
            kiteVz: c.state.vz,
            desbiquePulse: c.state.hasLanded ? 0.05 : 0.35,
            isPulling: Boolean(cutRabPin),
            desbiqueActive: !c.state.hasLanded,
          },
          elapsedTime,
          dt,
          surfaceHeightAt,
          cutRabPin,
        );
      }
    }

    // 4. Sync bot characters, bot kites, bot rabiolas, and bot physical lines
    for (let i = 0; i < this.bots.length; i++) {
      const b = this.bots[i];
      const botPin = botPinsById.get(b.sim.id) ?? botRabiolaAparoPins.get(b.sim.id) ?? null;
      const botRabiolaPin =
        rabiolaSnagResult.active &&
        rabiolaSnagResult.mode === 'bot_flying' &&
        rabiolaSnagResult.targetId === b.sim.id
          ? rabiolaSnagResult.rabiolaPin
          : null;
      this.syncBotVisuals(
        b,
        elapsedTime,
        dt,
        false,
        botPin,
        botRabiolaPin,
        boxColliders,
        cylinderColliders,
        colliderQuery,
      );
    }

    return {
      cruzoResult,
      rabiolaSnagResult,
      playerPin: cruzoResult.playerPin ?? rabiolaSnagResult.playerPin,
      justCutBotName,
      justCutKiteName,
      aparoCapturedCut,
    };
  }

  private buildCutKiteCabrestoAndTrailingLine(
    cutState: CutKiteEntityState,
    kite: BrazilianKiteInstance,
    sourcePos: Float32Array | null,
    sourceStartNode: number,
    sourceNodeCount: number,
    cutParamU: number,
    trailingLengthMeters: number,
    wind: Vec3,
  ): {
    cabrestoGeo: THREE.BufferGeometry;
    cabrestoPos: Float32Array;
    cabrestoMat: THREE.ShaderMaterial;
    cabrestoMesh: THREE.Line;
    trailingLine: KiteTrailingLine;
  } {
    _tmpV1.copy(kite.anchors.bridleTop).applyMatrix4(kite.group.matrixWorld);
    _tmpV2.copy(kite.anchors.bridleBottom).applyMatrix4(kite.group.matrixWorld);
    computeLocalBridleKnot(
      kite.anchors.bridleTop,
      kite.anchors.bridleBottom,
      kite.scale,
      _tmpV3,
    ).applyMatrix4(kite.group.matrixWorld);

    const cabrestoPos = new Float32Array(9);
    cabrestoPos[0] = _tmpV1.x;
    cabrestoPos[1] = _tmpV1.y;
    cabrestoPos[2] = _tmpV1.z;
    cabrestoPos[3] = _tmpV3.x;
    cabrestoPos[4] = _tmpV3.y;
    cabrestoPos[5] = _tmpV3.z;
    cabrestoPos[6] = _tmpV2.x;
    cabrestoPos[7] = _tmpV2.y;
    cabrestoPos[8] = _tmpV2.z;
    const cabrestoGeo = new THREE.BufferGeometry();
    cabrestoGeo.setAttribute('position', new THREE.BufferAttribute(cabrestoPos, 3));
    const cabrestoMat = createDelicateThreadMaterial({
      color: 0xe8eff7,
      nearAlpha: 0.38,
      farAlpha: 0.12,
      attenRate: 0.034,
    });
    const cabrestoMesh = new THREE.Line(cabrestoGeo, cabrestoMat);
    cabrestoMesh.frustumCulled = false;
    this.scene.add(cabrestoMesh);

    const trailingLine = new KiteTrailingLine(28, cutState.swayPhase);
    const knotWorld = { x: _tmpV3.x, y: _tmpV3.y, z: _tmpV3.z };
    if (sourcePos && sourceNodeCount >= 4) {
      trailingLine.resetFromLineSlice(
        sourcePos,
        sourceStartNode,
        sourceNodeCount,
        cutParamU,
        knotWorld,
        trailingLengthMeters,
      );
    } else {
      trailingLine.resetHanging(knotWorld, wind, trailingLengthMeters);
    }
    this.scene.add(trailingLine.lineMesh);

    return { cabrestoGeo, cabrestoPos, cabrestoMat, cabrestoMesh, trailingLine };
  }

  private spawnCutKiteFromBot(
    entry: BotVisualEntry,
    cutParamBot = 0.5,
  ): CutKiteEntityState {
    const prevRabiola = entry.rabiola;
    const totalLineLen = entry.sim.kite.lineLength;
    const lineSnap = entry.line.sim.initialized
      ? new Float32Array(entry.line.sim.positions)
      : null;
    const lineNodeCount = entry.line.sim.nodeCount;
    const startNode = Math.min(entry.lineStartNode, Math.max(0, lineNodeCount - 4));
    const { normalizedCutParam, reelStubMeters, trailingKiteMeters } = lineSnap
      ? measurePolylineSliceLengths(lineSnap, startNode, lineNodeCount, cutParamBot)
      : computeCutLineSegments(totalLineLen, cutParamBot);
    const wind = {
      x: entry.sim.kite.windX,
      y: entry.sim.kite.windY,
      z: entry.sim.kite.windZ,
    };

    entry.cutBaseFill = computeReelWoundFillRatio({
      connected: true,
      lineLength: entry.sim.kite.lineLength,
      maxLineLength: entry.sim.maxLineLength,
      isRetracting: false,
      retractProgress: 0,
    });

    this.cutCounter += 1;
    const cutState = severBotKite(entry.sim, this.cutCounter);
    cutState.cutParamU = normalizedCutParam;
    cutState.trailingLineMeters = trailingKiteMeters;

    entry.line.beginRetract(reelStubMeters, normalizedCutParam, startNode);

    const kite = buildBrazilianKite({
      scale: 2.2,
      maxAnisotropy: this.maxAnisotropy,
      castShadow: this.castShadows,
      customization: cutState.customization,
    });
    kite.group.position.set(cutState.x, cutState.y, cutState.z);
    kite.group.rotation.order = 'YXZ';
    kite.group.rotation.set(cutState.pitch, cutState.yaw, cutState.roll, 'YXZ');
    kite.group.updateMatrixWorld(true);
    this.scene.add(kite.group);

    let rabiola: KiteRabiola | null = null;
    if (kiteHasRabiola(cutState.modelId)) {
      rabiola = new KiteRabiola({ totalLengthMeters: cutState.rabiolaMeters });
      if (prevRabiola && prevRabiola.isInitialized()) {
        rabiola.copyStateFrom(prevRabiola);
      } else {
        _tmpV1.copy(kite.anchors.tailAnchor).applyMatrix4(kite.group.matrixWorld);
        _tmpV2.set(wind.x, -0.25, wind.z);
        rabiola.resetAt(_tmpV1, _tmpV2);
      }
      this.scene.add(rabiola.group);
    }

    const { cabrestoGeo, cabrestoPos, cabrestoMat, cabrestoMesh, trailingLine } =
      this.buildCutKiteCabrestoAndTrailingLine(
        cutState,
        kite,
        lineSnap,
        startNode,
        lineNodeCount,
        normalizedCutParam,
        trailingKiteMeters,
        wind,
      );

    this.cutKites.push({
      state: cutState,
      kite,
      rabiola,
      cabrestoGeo,
      cabrestoPos,
      cabrestoMat,
      cabrestoMesh,
      trailingLine,
    });
    return cutState;
  }

  public spawnCutKiteFromPlayer(params: {
    playerKite: KitePhysicsState;
    playerLine: KitePhysicalLine | null;
    playerRabiola: KiteRabiola | null;
    modelId: KiteModelId;
    kiteName: string;
    customization: KiteCustomizationConfig;
    rabiolaMeters: number;
    cutParamPlayer: number;
  }): CutKiteEntityState {
    const {
      playerKite,
      playerLine,
      playerRabiola,
      modelId,
      kiteName,
      customization,
      rabiolaMeters,
      cutParamPlayer,
    } = params;

    this.cutCounter += 1;
    const cutState = createCutKiteFromPlayerState({
      playerKite,
      modelId,
      kiteName,
      customization,
      rabiolaMeters,
      cutParamPlayer,
      cutSeq: this.cutCounter,
    });

    const kite = buildBrazilianKite({
      scale: 2.2,
      maxAnisotropy: this.maxAnisotropy,
      castShadow: this.castShadows,
      customization: cutState.customization,
    });
    kite.group.position.set(cutState.x, cutState.y, cutState.z);
    kite.group.rotation.order = 'YXZ';
    kite.group.rotation.set(cutState.pitch, cutState.yaw, cutState.roll, 'YXZ');
    kite.group.updateMatrixWorld(true);
    this.scene.add(kite.group);

    let rabiola: KiteRabiola | null = null;
    if (kiteHasRabiola(cutState.modelId)) {
      rabiola = new KiteRabiola({ totalLengthMeters: cutState.rabiolaMeters });
      if (playerRabiola && playerRabiola.isInitialized()) {
        rabiola.copyStateFrom(playerRabiola);
      } else {
        _tmpV1.copy(kite.anchors.tailAnchor).applyMatrix4(kite.group.matrixWorld);
        _tmpV2.set(playerKite.windX, -0.25, playerKite.windZ);
        rabiola.resetAt(_tmpV1, _tmpV2);
      }
      this.scene.add(rabiola.group);
    }

    const pStart = playerLine ? Math.min(2, playerLine.sim.nodeCount - 4) : 0;
    const sourcePos =
      playerLine && playerLine.sim.initialized
        ? new Float32Array(playerLine.sim.positions)
        : null;
    const sourceCount = playerLine ? playerLine.sim.nodeCount : 0;
    if (sourcePos && sourceCount >= 4) {
      const measured = measurePolylineSliceLengths(
        sourcePos,
        pStart,
        sourceCount,
        cutParamPlayer,
      );
      cutState.cutParamU = measured.normalizedCutParam;
      cutState.trailingLineMeters = measured.trailingKiteMeters;
    }
    const { cabrestoGeo, cabrestoPos, cabrestoMat, cabrestoMesh, trailingLine } =
      this.buildCutKiteCabrestoAndTrailingLine(
        cutState,
        kite,
        sourcePos,
        pStart,
        sourceCount,
        cutState.cutParamU ?? 0.5,
        cutState.trailingLineMeters ?? Math.max(0.4, playerKite.lineLength * 0.5),
        { x: playerKite.windX, y: playerKite.windY, z: playerKite.windZ },
      );

    this.cutKites.push({
      state: cutState,
      kite,
      rabiola,
      cabrestoGeo,
      cabrestoPos,
      cabrestoMat,
      cabrestoMesh,
      trailingLine,
    });
    return cutState;
  }

  private removeCutKiteVisual(index: number): void {
    const entry = this.cutKites[index];
    this.scene.remove(entry.kite.group);
    entry.kite.dispose();
    if (entry.rabiola) {
      this.scene.remove(entry.rabiola.group);
      entry.rabiola.dispose();
    }
    this.scene.remove(entry.cabrestoMesh);
    entry.cabrestoGeo.dispose();
    entry.cabrestoMat.dispose();
    this.scene.remove(entry.trailingLine.lineMesh);
    entry.trailingLine.dispose();
    this.cutKites.splice(index, 1);
  }

  public findNearestCollectibleCutKite(player: PlayerState): CutKiteEntityState | null {
    let best: CutKiteEntityState | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.cutKites.length; i++) {
      const st = this.cutKites[i].state;
      if (!canRecoverCutKite(st, player)) continue;
      const d = Math.hypot(st.x - player.x, st.z - player.z);
      if (d < bestDist) {
        bestDist = d;
        best = st;
      }
    }
    return best;
  }

  public markCutKiteCollected(cutId: string): void {
    const idx = this.cutKites.findIndex((c) => c.state.cutId === cutId);
    if (idx >= 0) {
      this.cutKites[idx].state.collected = true;
      this.removeCutKiteVisual(idx);
    }
  }

  public findNearestGrabbableTrailingLine(
    player: PlayerState,
  ): GrabbableTrailingLineMatch | null {
    const candidates: GrabbableTrailingLineCandidate[] = [];
    for (let i = 0; i < this.cutKites.length; i++) {
      const c = this.cutKites[i];
      if (!c.trailingLine.sim.initialized) continue;
      candidates.push({
        cutState: c.state,
        trailingPositions: c.trailingLine.sim.positions,
        trailingNodeCount: c.trailingLine.sim.nodeCount,
        trailingLengthMeters: c.state.trailingLineMeters ?? c.trailingLine.sim.totalLengthMeters,
      });
    }
    return findNearestGrabbableTrailingLine(player, candidates);
  }

  public extractCutKiteForHandFlight(
    cutId: string,
    targetRabiola?: KiteRabiola | null,
  ): {
    state: CutKiteEntityState;
    rabiolaSpinePositions: Float32Array | null;
    trailingPositions: Float32Array;
    trailingNodeCount: number;
    trailingLengthMeters: number;
  } | null {
    const idx = this.cutKites.findIndex((c) => c.state.cutId === cutId);
    if (idx < 0) return null;
    const entry = this.cutKites[idx];
    const state: CutKiteEntityState = {
      ...entry.state,
      customization: cloneCustomization(entry.state.customization),
    };
    const rabiolaSpinePositions =
      entry.rabiola && entry.rabiola.isInitialized()
        ? new Float32Array(entry.rabiola.getSpinePositions())
        : null;
    if (
      targetRabiola &&
      entry.rabiola &&
      entry.rabiola.isInitialized() &&
      kiteHasRabiola(state.modelId)
    ) {
      targetRabiola.setTotalLengthMeters(state.rabiolaMeters);
      targetRabiola.copyStateFrom(entry.rabiola);
    }
    const trailingPositions = new Float32Array(entry.trailingLine.sim.positions);
    const trailingNodeCount = entry.trailingLine.sim.nodeCount;
    const trailingLengthMeters = Math.max(
      0.5,
      state.trailingLineMeters ?? entry.trailingLine.sim.totalLengthMeters,
    );
    entry.state.collected = true;
    this.removeCutKiteVisual(idx);
    return {
      state,
      rabiolaSpinePositions,
      trailingPositions,
      trailingNodeCount,
      trailingLengthMeters,
    };
  }

  public getFlyingBotsCount(): number {
    return this.bots.filter((b) => b.sim.kite.mode === 'flying').length;
  }

  public getCutKiteStates(): CutKiteEntityState[] {
    return this.cutKites.map((c) => c.state);
  }

  public getBotMaxLineRange(): { min: number; max: number } {
    if (this.bots.length === 0) {
      return { min: BOT_LINE_LIMIT_MIN, max: BOT_LINE_LIMIT_MAX };
    }
    let min = Infinity;
    let max = -Infinity;
    for (const b of this.bots) {
      const cap = b.sim.maxLineLength;
      if (cap < min) min = cap;
      if (cap > max) max = cap;
    }
    return { min: Math.round(min), max: Math.round(max) };
  }

  private syncBotVisuals(
    entry: BotVisualEntry,
    elapsedTime: number,
    dt: number,
    resetAll: boolean,
    cruzoPin: LineCruzoPin | null,
    rabiolaPin: RabiolaSnagPin | null,
    boxColliders?: BoxCollider[],
    cylinderColliders?: CylinderCollider[],
    colliderQuery?: ColliderQueryFn,
  ): void {
    const { sim, rig, kite, rabiola, line } = entry;
    const kp = sim.kite;
    const isReelingBroken = kp.mode !== 'flying' && line.sim.isRetracting;

    // 1. Update Bot Character pose (standing on street, park, OR walkable Favela laje)
    rig.group.position.set(sim.player.x, sim.player.y, sim.player.z);
    rig.group.rotation.y = sim.player.yaw;

    // Rotate spool wheel & scale wound line roll visibly as broken line reels onto the carretilha
    rig.carretilha.spoolGroup.rotation.x = line.sim.windingPhase;
    const woundFill = computeReelWoundFillRatio({
      connected: kp.mode === 'flying',
      lineLength: kp.lineLength,
      maxLineLength: sim.maxLineLength,
      isRetracting: isReelingBroken,
      retractProgress: line.sim.retractProgress,
      baseFillAtCut: entry.cutBaseFill,
    });
    rig.carretilha.setWoundFillRatio(woundFill);

    if (isReelingBroken) {
      // Hold carretilha steady in front of torso, tilt head slightly down toward line/spool,
      // and drive right hand around the spinning crank hole!
      rig.leftArm.rotation.set(-0.28, 0.24, 0, 'YXZ');
      rig.headGroup.rotation.x = -0.22;
      rig.group.updateMatrixWorld(true);

      rig.carretilha.crankHoleAnchor.getWorldPosition(_tmpV1);
      rig.group.worldToLocal(_tmpV1);
      const dx = _tmpV1.x - rig.rightArm.position.x;
      const dy = _tmpV1.y - rig.rightArm.position.y;
      const dz = _tmpV1.z - rig.rightArm.position.z;
      const horiz = Math.hypot(dx, -dz) || 0.01;
      const targetYaw = Math.atan2(-dx, -dz);
      const targetPitch = Math.atan2(dy, horiz) - 0.443;
      rig.rightArm.rotation.set(targetPitch, targetYaw, 0, 'YXZ');
    } else {
      const pullArmKick = kp.isPulling
        ? Math.sin(elapsedTime * 11) * 0.16 + 0.25
        : Math.sin(elapsedTime * 2.2) * 0.05;
      rig.rightArm.rotation.set(pullArmKick, 0, 0, 'YXZ');
      rig.leftArm.rotation.set(0, 0, 0, 'YXZ');
      rig.headGroup.rotation.x = kp.mode === 'flying' ? 0.36 : 0.05;
    }
    rig.group.updateMatrixWorld(true);

    rig.handLineWorld.copy(rig.handLineLocal).applyMatrix4(rig.rightArm.matrixWorld);
    rig.carretilha.spoolExitAnchor.getWorldPosition(rig.spoolWorld);
    rig.carretilha.cupLipAnchor.getWorldPosition(rig.cupLipWorld);
    const botGuides = [
      { x: rig.spoolWorld.x, y: rig.spoolWorld.y, z: rig.spoolWorld.z },
      { x: rig.cupLipWorld.x, y: rig.cupLipWorld.y, z: rig.cupLipWorld.z },
    ];
    entry.lineStartNode = botGuides.length;

    const showKite = kp.mode === 'flying';
    kite.group.visible = showKite;
    entry.cabrestoMesh.visible = showKite;
    rabiola?.setVisible(showKite);

    if (!showKite) {
      // Drop broken line onto ground and slowly wind it visibly onto the bot's carretilha
      line.update({
        reelExit: rig.handLineWorld,
        guidePoints: botGuides,
        kiteAttach: rig.handLineWorld,
        connectedToKite: false,
        lineLength: kp.lineLength,
        tension: 0,
        desbiqueActive: false,
        desbiqueSlack: 0,
        desbiquePulse: 0,
        isPulling: false,
        letOutSlack: 0,
        reelVelocity: 0,
        windX: kp.windX,
        windY: kp.windY,
        windZ: kp.windZ,
        kiteVx: 0,
        kiteVy: 0,
        kiteVz: 0,
        elapsedTime,
        dt,
        groundHeightFn: surfaceHeightAt,
        boxColliders,
        cylinderColliders,
        colliderQuery,
        slowRetract: true,
        retractSpeedMax: 3.4,
      });
      return;
    }

    // 2. Position bot kite
    kite.group.position.set(kp.x, kp.y, kp.z);
    kite.group.rotation.order = 'YXZ';
    kite.group.rotation.set(kp.pitch, kp.yaw, kp.roll, 'YXZ');
    kite.setWingFlex(kp.wingFlex);
    kite.group.updateMatrixWorld(true);

    // 3. Bot rabiola
    if (rabiola) {
      _tmpV1.copy(kite.anchors.tailAnchor).applyMatrix4(kite.group.matrixWorld);
      if (resetAll) {
        _tmpV2.set(kp.windX, -0.25, kp.windZ);
        rabiola.resetAt(_tmpV1, _tmpV2);
      } else {
        rabiola.update(
          _tmpV1,
          {
            windX: kp.windX,
            windY: kp.windY,
            windZ: kp.windZ,
            kiteVx: kp.vx,
            kiteVy: kp.vy,
            kiteVz: kp.vz,
            desbiquePulse: kp.desbiquePulse,
            isPulling: kp.isPulling || Boolean(rabiolaPin),
            desbiqueActive: kp.desbiqueActive,
          },
          elapsedTime,
          dt,
          surfaceHeightAt,
          rabiolaPin,
        );
      }
    }

    // 4. Bot cabresto & continuous line
    _tmpV1.copy(kite.anchors.bridleTop).applyMatrix4(kite.group.matrixWorld);
    _tmpV2.copy(kite.anchors.bridleBottom).applyMatrix4(kite.group.matrixWorld);
    computeLocalBridleKnot(
      kite.anchors.bridleTop,
      kite.anchors.bridleBottom,
      kite.scale,
      _tmpV3,
    ).applyMatrix4(kite.group.matrixWorld);

    entry.cabrestoPos[0] = _tmpV1.x;
    entry.cabrestoPos[1] = _tmpV1.y;
    entry.cabrestoPos[2] = _tmpV1.z;
    entry.cabrestoPos[3] = _tmpV3.x;
    entry.cabrestoPos[4] = _tmpV3.y;
    entry.cabrestoPos[5] = _tmpV3.z;
    entry.cabrestoPos[6] = _tmpV2.x;
    entry.cabrestoPos[7] = _tmpV2.y;
    entry.cabrestoPos[8] = _tmpV2.z;
    (entry.cabrestoGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    const exitOrigin = rig.handLineWorld ?? getPlayerReelExitPosition(sim.player);
    if (resetAll) {
      line.resetAt(exitOrigin, _tmpV3, botGuides);
    } else {
      line.update({
        reelExit: exitOrigin,
        guidePoints: botGuides,
        kiteAttach: _tmpV3,
        connectedToKite: true,
        lineLength: kp.lineLength,
        tension: kp.tension,
        desbiqueActive: kp.desbiqueActive,
        desbiqueSlack: kp.desbiqueSlack,
        desbiquePulse: kp.desbiquePulse,
        isPulling: kp.isPulling,
        letOutSlack: kp.letOutSlack,
        reelVelocity: kp.reelVelocity,
        windX: kp.windX,
        windY: kp.windY,
        windZ: kp.windZ,
        kiteVx: kp.vx,
        kiteVy: kp.vy,
        kiteVz: kp.vz,
        elapsedTime,
        dt,
        groundHeightFn: surfaceHeightAt,
        boxColliders,
        cylinderColliders,
        colliderQuery,
        cruzoPin,
      });
    }
  }

  public dispose(): void {
    for (const b of this.bots) {
      this.scene.remove(b.rig.group);
      b.rig.dispose();
      this.scene.remove(b.kite.group);
      b.kite.dispose();
      if (b.rabiola) {
        this.scene.remove(b.rabiola.group);
        b.rabiola.dispose();
      }
      this.scene.remove(b.line.lineMesh);
      b.line.dispose();
      this.scene.remove(b.cabrestoMesh);
      b.cabrestoGeo.dispose();
      b.cabrestoMat.dispose();
    }
    this.bots = [];

    for (let i = this.cutKites.length - 1; i >= 0; i--) {
      this.removeCutKiteVisual(i);
    }
  }
}

export { getPlayerHandPosition, KITE_CATALOG };

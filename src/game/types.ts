import type { KiteModelId } from './kiteCustomization';

export type GamePhase = 'title' | 'playing' | 'paused' | 'shop' | 'bike_shop' | 'inventory';

export interface BoxCollider {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
}

export interface CylinderCollider {
  id: string;
  x: number;
  z: number;
  radius: number;
  minY: number;
  maxY: number;
}

export type RoofStyle = 'laje' | 'colonial' | 'brasilit';

export interface HouseSpec {
  id: string;
  x: number;
  z: number;
  baseY: number;
  width: number;
  depth: number;
  height: number;
  rotationY: number;
  wallColor: string;
  trimColor: string;
  accentColor: string;
  roofStyle: RoofStyle;
  stories: 1 | 2 | 3;
  hasWaterTank: boolean;
  hasAwning?: boolean;
  isShop?: boolean;
  hasBalcony?: boolean;
  isBrickExposed?: boolean;
  isWalkableLaje?: boolean;
}

export interface TreeSpec {
  id: string;
  x: number;
  z: number;
  kind: 'mango' | 'palm' | 'ipe';
  scale: number;
  rotationY: number;
}

export interface PoleSpec {
  id: string;
  x: number;
  z: number;
  rotationY: number;
  hasTransformer?: boolean;
}

export interface PlayerState {
  x: number;
  y: number; // feet height
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;   // radians, 0 = looking -Z (North)
  pitch: number; // radians, clamped [-1.42, 1.42]
  isGrounded: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  walkDistance: number;
  isSprinting: boolean;
}

export interface HudSnapshot {
  zone: string;
  compassDeg: number;
  compassLabel: string;
  altitude: number;
  isGrounded: boolean;
  isSprinting: boolean;
  pointerLocked: boolean;
  kiteMode: 'flying' | 'stowed' | 'lost';
  lineLength: number;
  tensionPct: number;
  windSpeedKmh: number;
  kiteAltitude: number;
  canCollect: boolean;
  kiteHint: string | null;
  isPulling: boolean;
  isSpinning: boolean;
  desbiqueActive: boolean;
  bicoAngleDeg: number;
  lineSlackM: number;
  nearShopCounter: boolean;
  isZooming: boolean;
  rigPalmRollDeg: number;
  rigCupped: number;
  rigZoomDropY: number;
  rigReelBlend: number;
  equippedKiteName: string | null;
  equippedKiteModelId: KiteModelId | null;
  equippedHasRabiola: boolean;
  equippedRabiolaMeters: number;
  coins: number;
  cruzoActive: boolean;
  cruzoProgressPct: number;
  cruzoBotName: string | null;
  rabiolaSnagActive: boolean;
  rabiolaSnagMode: 'bot_flying' | 'cut_voada' | null;
  rabiolaSnagTargetName: string | null;
  rabiolaSnagProgressPct: number;
  rabiolaSnagRemainingSec: number;
  nearbyCutKiteName: string | null;
  nearbyGrabbableLineKiteName: string | null;
  isHoldingRecoveredLine: boolean;
  maxLineLength: number;
  botsFlyingCount: number;
  cutKitesCount: number;
  nearBikeShopCounter: boolean;
  ownedBikesCount: number;
  equippedBikeName: string | null;
  isRidingBike: boolean;
  bikeSpeedKmh: number;
  activeBairroHunters: number;
  activeFavelaHunters: number;
  botMaxLineMin: number;
  botMaxLineMax: number;
}

export interface GameSettings {
  sensitivity: number;
  muted: boolean;
  showHelp: boolean;
}

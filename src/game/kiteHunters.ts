import * as THREE from 'three';
import { buildCompositeBicycleMesh } from './bikeShopWorld';
import type { CutKiteEntityState } from './kiteCruzo';
import { createDelicateThreadMaterial } from './kiteLine';
import { resolvePlayerCollision } from './physics';
import type { BoxCollider, CylinderCollider } from './types';
import {
  climbingRoadCenterX,
  favelaRoadCenterX,
  surfaceHeightAt,
  type ColliderQueryFn,
} from './worldLayout';

export const HUNTER_MAX_PER_REGION = 10;

export type HunterRegion = 'bairro' | 'favela';
export type HunterTransport = 'foot' | 'bike';
export type HunterAiState = 'patrol' | 'chasing' | 'recovering';

export interface HunterWaypoint {
  x: number;
  z: number;
  next: number[];
}

export interface HunterBotSim {
  id: string;
  name: string;
  region: HunterRegion;
  slotIndex: number; // 0..9 within its region
  transport: HunterTransport;
  active: boolean;
  state: HunterAiState;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  steerAngle: number;
  animPhase: number;
  shirtHex: string;
  shortsHex: string;
  capHex: string;
  skinHex: string;
  bikeColor: string;
  bikeAccent: string;
  waypointIndex: number;
  prevWaypointIndex: number;
  targetCutId: string | null;
  recoveryTimer: number;
  recoveryDuration: number;
  recoveryKiteX: number;
  recoveryKiteY: number;
  recoveryKiteZ: number;
  stuckTimer: number;
  lastProgressX: number;
  lastProgressZ: number;
}

export interface HunterRegionWaveState {
  targetCount: number; // 1..10
  rerollTimer: number;
}

export interface HunterSimulationState {
  hunters: HunterBotSim[];
  bairro: HunterRegionWaveState;
  favela: HunterRegionWaveState;
}

export interface HunterCountsSnapshot {
  bairroTarget: number;
  bairroActive: number;
  favelaTarget: number;
  favelaActive: number;
}

export interface CutKiteHunterCandidate {
  cutId: string;
  x: number;
  y: number;
  z: number;
  hasLanded: boolean;
  trailingLineMeters: number;
  hooked: boolean;
  collected: boolean;
}

export function rollRandomHunterCount(rng: () => number = Math.random): number {
  const r = Math.max(0, Math.min(0.999999, rng()));
  return 1 + Math.floor(r * HUNTER_MAX_PER_REGION);
}

export function classifyMapRegion(z: number): HunterRegion {
  return z < -125 ? 'favela' : 'bairro';
}

// Clean road/plaza patrol graph for Bairro (covering streets, Campinho & parks)
export const BAIRRO_PATROL_WAYPOINTS: HunterWaypoint[] = [
  { x: -16.5, z: 10.0, next: [1, 4, 8] },   // 0: Campinho West intersection
  { x: 24.0, z: 10.0, next: [0, 2, 5] },    // 1: Rua da Laje / Principal
  { x: 72.0, z: 10.0, next: [1, 3, 6] },    // 2: Av Leste / Principal (past bike shop)
  { x: 120.0, z: 10.0, next: [2, 7, 11] },  // 3: Rua Por do Sol / Principal
  { x: -66.0, z: 10.0, next: [0, 9, 12] },  // 4: Rua Mangueiras / Principal
  { x: 24.0, z: 61.0, next: [1, 6, 13] },   // 5: Av Coqueiros Central-E
  { x: 72.0, z: 61.0, next: [2, 5, 7, 14] },// 6: Av Coqueiros / Leste
  { x: 120.0, z: 61.0, next: [3, 6, 15] },  // 7: Av Coqueiros Far East
  { x: -16.5, z: -35.0, next: [0, 9, 10] }, // 8: Campo Norte West
  { x: -66.0, z: -35.0, next: [4, 8] },     // 9: Mangueiras North
  { x: 24.0, z: -35.0, next: [1, 8, 11] },  // 10: Campo Norte / Laje
  { x: 72.0, z: -35.0, next: [2, 3, 10] },  // 11: Campo Norte East
  { x: -66.0, z: 61.0, next: [4, 13, 16] }, // 12: Coqueiros West
  { x: -16.5, z: 61.0, next: [0, 5, 12, 17] }, // 13: Coqueiros Campinho
  { x: 72.0, z: 107.5, next: [6, 15, 17] }, // 14: Rua das Pipas East
  { x: 120.0, z: 107.5, next: [7, 14] },    // 15: Rua das Pipas Far East
  { x: -66.0, z: 107.5, next: [12, 17] },   // 16: Rua das Pipas West
  { x: 24.0, z: 107.5, next: [5, 13, 14, 16] }, // 17: Rua das Pipas Center
];

// Clean uphill road & plaza patrol graph for Favela (follows climbing road + plaza + Av da Comunidade)
export function buildFavelaPatrolWaypoints(): HunterWaypoint[] {
  return [
    { x: climbingRoadCenterX(-135), z: -135, next: [1] },     // 0: Mid-lower Estrada da Subida
    { x: climbingRoadCenterX(-185), z: -185, next: [0, 2] },  // 1: Upper Estrada da Subida
    { x: -2.0, z: -229.0, next: [1, 3, 4] },                  // 2: Favela Entrance Plaza S
    { x: 8.5, z: -242.0, next: [2, 4] },                      // 3: Favela Plaza East
    { x: favelaRoadCenterX(-256), z: -256, next: [2, 3, 5] }, // 4: Favela Ave Start
    { x: favelaRoadCenterX(-282), z: -282, next: [4, 6] },    // 5: Favela Ave Curve 1
    { x: favelaRoadCenterX(-310), z: -310, next: [5, 7] },    // 6: Favela Ave Mid
    { x: favelaRoadCenterX(-338), z: -338, next: [6, 8] },    // 7: Favela Ave Upper Curve
    { x: favelaRoadCenterX(-366), z: -366, next: [7, 9] },    // 8: Favela Ave High
    { x: favelaRoadCenterX(-386), z: -386, next: [8] },       // 9: Favela Top Lookout
  ];
}

export const FAVELA_PATROL_WAYPOINTS: HunterWaypoint[] = buildFavelaPatrolWaypoints();

const HUNTER_PROFILES = [
  { name: 'Gabriel', shirt: '#EF4444', shorts: '#0F172A', cap: '#F8FAFC', skin: '#C68B59', bike: '#2563EB', accent: '#FACC15' },
  { name: 'Vitinho', shirt: '#3B82F6', shorts: '#1E293B', cap: '#FACC15', skin: '#8D5A3B', bike: '#DC2626', accent: '#FFFFFF' },
  { name: 'Wesley', shirt: '#10B981', shorts: '#111827', cap: '#1E293B', skin: '#B57B50', bike: '#16A34A', accent: '#38BDF8' },
  { name: 'Ruan', shirt: '#F59E0B', shorts: '#1E3A8A', cap: '#EF4444', skin: '#D49E76', bike: '#EAB308', accent: '#0F172A' },
  { name: 'Danilo', shirt: '#EC4899', shorts: '#0F172A', cap: '#38BDF8', skin: '#7C4B2F', bike: '#7C3AED', accent: '#FDE047' },
  { name: 'Breno', shirt: '#06B6D4', shorts: '#1E293B', cap: '#F8FAFC', skin: '#C99265', bike: '#EA580C', accent: '#FFFFFF' },
  { name: 'Caio', shirt: '#8B5CF6', shorts: '#0F172A', cap: '#22C55E', skin: '#9A6341', bike: '#0284C7', accent: '#FACC15' },
  { name: 'Thiaguinho', shirt: '#F97316', shorts: '#1E293B', cap: '#0F172A', skin: '#D8A27A', bike: '#16A34A', accent: '#FFFFFF' },
  { name: 'Yuri', shirt: '#EAB308', shorts: '#111827', cap: '#DC2626', skin: '#A66F47', bike: '#EF4444', accent: '#FDE047' },
  { name: 'Luan', shirt: '#14B8A6', shorts: '#0F172A', cap: '#FACC15', skin: '#865336', bike: '#2563EB', accent: '#F8FAFC' },
];

// Interleave foot and bike so even small random active counts (e.g. 2 or 3) include both runners & cyclists!
const SLOT_TRANSPORT_PATTERN: HunterTransport[] = [
  'foot',
  'bike',
  'foot',
  'bike',
  'foot',
  'foot',
  'bike',
  'foot',
  'bike',
  'foot',
];

function applyRegionTargetsToSlots(state: HunterSimulationState): void {
  let bairroActiveCount = 0;
  let favelaActiveCount = 0;

  for (const h of state.hunters) {
    const target = h.region === 'bairro' ? state.bairro.targetCount : state.favela.targetCount;
    const shouldBeActive = h.slotIndex < target;

    if (shouldBeActive) {
      if (!h.active) {
        h.active = true;
        h.state = 'patrol';
        h.targetCutId = null;
        h.speed = 0;
        const graph = h.region === 'bairro' ? BAIRRO_PATROL_WAYPOINTS : FAVELA_PATROL_WAYPOINTS;
        const wp = graph[h.waypointIndex % graph.length];
        h.x = wp.x;
        h.z = wp.z;
        h.y = surfaceHeightAt(h.x, h.z);
        h.lastProgressX = h.x;
        h.lastProgressZ = h.z;
      }
    } else if (h.active) {
      // Never cut off a hunter mid-recovery; deactivate once back in patrol
      if (h.state === 'patrol') {
        h.active = false;
        h.speed = 0;
        h.targetCutId = null;
      }
    }

    if (h.active) {
      if (h.region === 'bairro') bairroActiveCount++;
      else favelaActiveCount++;
    }
  }

  // Enforce strict upper ceiling <= 10 per region even if a non-slot-indexed chase is finishing
  if (bairroActiveCount > HUNTER_MAX_PER_REGION || favelaActiveCount > HUNTER_MAX_PER_REGION) {
    let bExcess = Math.max(0, bairroActiveCount - HUNTER_MAX_PER_REGION);
    let fExcess = Math.max(0, favelaActiveCount - HUNTER_MAX_PER_REGION);
    for (let i = state.hunters.length - 1; i >= 0; i--) {
      const h = state.hunters[i];
      if (!h.active) continue;
      if (h.region === 'bairro' && bExcess > 0) {
        h.active = false;
        h.state = 'patrol';
        h.targetCutId = null;
        bExcess--;
      } else if (h.region === 'favela' && fExcess > 0) {
        h.active = false;
        h.state = 'patrol';
        h.targetCutId = null;
        fExcess--;
      }
    }
  }
}

export function createInitialHunterSimulationState(
  rng: () => number = Math.random,
): HunterSimulationState {
  const bairroTarget = rollRandomHunterCount(rng);
  const favelaTarget = rollRandomHunterCount(rng);
  const hunters: HunterBotSim[] = [];

  for (const region of ['bairro', 'favela'] as const) {
    const graph = region === 'bairro' ? BAIRRO_PATROL_WAYPOINTS : FAVELA_PATROL_WAYPOINTS;
    for (let slot = 0; slot < HUNTER_MAX_PER_REGION; slot++) {
      const profile = HUNTER_PROFILES[(slot + (region === 'favela' ? 3 : 0)) % HUNTER_PROFILES.length];
      const transport = SLOT_TRANSPORT_PATTERN[slot];
      const wpIdx = (slot * 2 + (region === 'favela' ? 1 : 0)) % graph.length;
      const wp = graph[wpIdx];
      const nextIdx = wp.next[0] ?? ((wpIdx + 1) % graph.length);
      const nextWp = graph[nextIdx];
      const yaw = Math.atan2(-(nextWp.x - wp.x), -(nextWp.z - wp.z));

      hunters.push({
        id: `hunter-${region}-${slot}`,
        name: `${profile.name} (${transport === 'bike' ? 'Bike' : 'A pé'})`,
        region,
        slotIndex: slot,
        transport,
        active: false,
        state: 'patrol',
        x: wp.x,
        y: surfaceHeightAt(wp.x, wp.z),
        z: wp.z,
        yaw,
        speed: 0,
        steerAngle: 0,
        animPhase: slot * 1.15,
        shirtHex: profile.shirt,
        shortsHex: profile.shorts,
        capHex: profile.cap,
        skinHex: profile.skin,
        bikeColor: profile.bike,
        bikeAccent: profile.accent,
        waypointIndex: nextIdx,
        prevWaypointIndex: wpIdx,
        targetCutId: null,
        recoveryTimer: 0,
        recoveryDuration: 2.6,
        recoveryKiteX: wp.x,
        recoveryKiteY: 0,
        recoveryKiteZ: wp.z,
        stuckTimer: 0,
        lastProgressX: wp.x,
        lastProgressZ: wp.z,
      });
    }
  }

  const state: HunterSimulationState = {
    hunters,
    bairro: { targetCount: bairroTarget, rerollTimer: 22 + rng() * 14 },
    favela: { targetCount: favelaTarget, rerollTimer: 20 + rng() * 16 },
  };
  applyRegionTargetsToSlots(state);
  return state;
}

export function getHunterCountsSnapshot(state: HunterSimulationState): HunterCountsSnapshot {
  let bairroActive = 0;
  let favelaActive = 0;
  for (const h of state.hunters) {
    if (!h.active) continue;
    if (h.region === 'bairro') bairroActive++;
    else favelaActive++;
  }
  return {
    bairroTarget: state.bairro.targetCount,
    bairroActive,
    favelaTarget: state.favela.targetCount,
    favelaActive,
  };
}

function wrapRad(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function stepHunterSimulation(
  state: HunterSimulationState,
  cutKites: readonly CutKiteHunterCandidate[],
  rawDt: number,
  opts: {
    boxColliders?: BoxCollider[];
    cylinderColliders?: CylinderCollider[];
    colliderQuery?: ColliderQueryFn;
    groundHeightFn?: (x: number, z: number, hintY?: number) => number;
    onCutKiteCollected?: (cutId: string, hunter: HunterBotSim) => void;
    rng?: () => number;
  } = {},
): string[] {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  if (dt <= 0) return [];
  const rng = opts.rng ?? Math.random;
  const groundFn = opts.groundHeightFn ?? surfaceHeightAt;
  const collectedIds: string[] = [];

  // Periodic independent random target population rerolls [1..10] for Bairro and Favela
  state.bairro.rerollTimer -= dt;
  if (state.bairro.rerollTimer <= 0) {
    state.bairro.targetCount = rollRandomHunterCount(rng);
    state.bairro.rerollTimer = 22 + rng() * 16;
  }
  state.favela.rerollTimer -= dt;
  if (state.favela.rerollTimer <= 0) {
    state.favela.targetCount = rollRandomHunterCount(rng);
    state.favela.rerollTimer = 22 + rng() * 16;
  }
  applyRegionTargetsToSlots(state);

  // Track which cutIds are already claimed by a hunter so two hunters don't fight the exact same spot awkwardly
  // (up to 2 hunters can race for one cut kite, or 1 claims once recovering)
  const claimedInRecovery = new Set<string>();
  const chasingCounts = new Map<string, number>();
  for (const h of state.hunters) {
    if (!h.active || !h.targetCutId) continue;
    if (h.state === 'recovering') claimedInRecovery.add(h.targetCutId);
    else if (h.state === 'chasing') {
      chasingCounts.set(h.targetCutId, (chasingCounts.get(h.targetCutId) ?? 0) + 1);
    }
  }

  for (const h of state.hunters) {
    if (!h.active) continue;

    // 1. RECOVERING: stop, look at cut kite, naturally reel in trailing line over 2.2..3.6s before collecting
    if (h.state === 'recovering') {
      h.speed = Math.max(0, h.speed - 14 * dt);
      h.steerAngle *= Math.exp(-8 * dt);
      const cut = h.targetCutId
        ? cutKites.find((c) => c.cutId === h.targetCutId && !c.collected && !c.hooked)
        : undefined;
      if (!cut) {
        h.state = 'patrol';
        h.targetCutId = null;
        h.recoveryTimer = 0;
        continue;
      }

      h.recoveryKiteX = cut.x;
      h.recoveryKiteY = cut.y;
      h.recoveryKiteZ = cut.z;
      const dx = cut.x - h.x;
      const dz = cut.z - h.z;
      const targetYaw = Math.atan2(-dx, -dz);
      h.yaw = wrapRad(h.yaw + wrapRad(targetYaw - h.yaw) * (1 - Math.exp(-7 * dt)));
      h.animPhase += dt * 7.5;
      h.recoveryTimer += dt;

      if (h.recoveryTimer >= h.recoveryDuration) {
        collectedIds.push(cut.cutId);
        opts.onCutKiteCollected?.(cut.cutId, h);
        h.state = 'patrol';
        h.targetCutId = null;
        h.recoveryTimer = 0;
      }
      continue;
    }

    // 2. LOOK FOR REACHABLE LOW / LANDED CUT KITE IN SAME REGION
    let activeTarget: CutKiteHunterCandidate | undefined;
    if (h.targetCutId) {
      activeTarget = cutKites.find(
        (c) =>
          c.cutId === h.targetCutId &&
          !c.collected &&
          !c.hooked &&
          !claimedInRecovery.has(c.cutId),
      );
      if (!activeTarget) {
        h.targetCutId = null;
        h.state = 'patrol';
      }
    }

    if (!activeTarget) {
      let bestScore = Infinity;
      let bestCut: CutKiteHunterCandidate | null = null;
      const maxDetectDist = h.transport === 'bike' ? 115 : 85;
      for (const c of cutKites) {
        if (c.collected || c.hooked || claimedInRecovery.has(c.cutId)) continue;
        if (classifyMapRegion(c.z) !== h.region) continue;
        if ((chasingCounts.get(c.cutId) ?? 0) >= 2) continue;

        const cGround = groundFn(c.x, c.z, c.y);
        const heightAboveGround = c.y - cGround;
        if (!c.hasLanded && heightAboveGround > 5.8) continue;

        const dist = Math.hypot(c.x - h.x, c.z - h.z);
        if (dist <= maxDetectDist && dist < bestScore) {
          bestScore = dist;
          bestCut = c;
        }
      }
      if (bestCut) {
        h.targetCutId = bestCut.cutId;
        h.state = 'chasing';
        activeTarget = bestCut;
        chasingCounts.set(bestCut.cutId, (chasingCounts.get(bestCut.cutId) ?? 0) + 1);
      } else {
        h.state = 'patrol';
      }
    }

    // 3. DETERMINE STEERING DESTINATION (Chasing cut kite OR Patrol waypoint)
    const graph = h.region === 'bairro' ? BAIRRO_PATROL_WAYPOINTS : FAVELA_PATROL_WAYPOINTS;
    let destX = graph[h.waypointIndex % graph.length].x;
    let destZ = graph[h.waypointIndex % graph.length].z;

    if (h.state === 'chasing' && activeTarget) {
      destX = activeTarget.x;
      destZ = activeTarget.z;
      const distToCut = Math.hypot(destX - h.x, destZ - h.z);
      const cutGround = groundFn(activeTarget.x, activeTarget.z, activeTarget.y);
      const reachableVert = activeTarget.hasLanded || activeTarget.y - cutGround <= 4.4;
      const triggerRange = h.transport === 'bike' ? 2.5 : 2.1;

      if (distToCut <= triggerRange && reachableVert) {
        h.state = 'recovering';
        h.recoveryTimer = 0;
        const extraFromLine = Math.min(1.4, activeTarget.trailingLineMeters * 0.032);
        h.recoveryDuration = 2.2 + extraFromLine;
        h.recoveryKiteX = activeTarget.x;
        h.recoveryKiteY = activeTarget.y;
        h.recoveryKiteZ = activeTarget.z;
        claimedInRecovery.add(activeTarget.cutId);
        continue;
      }
    } else {
      const distWp = Math.hypot(destX - h.x, destZ - h.z);
      if (distWp < 2.2) {
        const currentWp = graph[h.waypointIndex % graph.length];
        const choices = currentWp.next.filter((n) => n !== h.prevWaypointIndex);
        const pool = choices.length > 0 ? choices : currentWp.next;
        const chosen = pool[Math.floor(rng() * pool.length)] ?? ((h.waypointIndex + 1) % graph.length);
        h.prevWaypointIndex = h.waypointIndex;
        h.waypointIndex = chosen;
        destX = graph[h.waypointIndex].x;
        destZ = graph[h.waypointIndex].z;
      }
    }

    // 4. STEER, ACCELERATE & MOVE WITH COLLISION RESOLUTION
    const toTargetYaw = Math.atan2(-(destX - h.x), -(destZ - h.z));
    const yawDiff = wrapRad(toTargetYaw - h.yaw);
    const maxTurnRate = h.transport === 'bike' ? 2.75 : 5.4;
    const yawStep = Math.sign(yawDiff) * Math.min(Math.abs(yawDiff), maxTurnRate * dt);
    h.yaw = wrapRad(h.yaw + yawStep);

    const targetSteer = Math.max(-0.42, Math.min(0.42, yawDiff * 0.55));
    h.steerAngle += (targetSteer - h.steerAngle) * (1 - Math.exp(-10 * dt));

    const maxSpeed =
      h.transport === 'bike'
        ? h.state === 'chasing'
          ? 7.8
          : 5.8
        : h.state === 'chasing'
        ? 4.7
        : 2.75;
    const accel = h.transport === 'bike' ? 5.2 : 8.5;
    // Slow down on sharp turns (prevents wide sideways arcing) and when braking into a cut kite
    const distDest = Math.hypot(destX - h.x, destZ - h.z);
    const turnSlowdown =
      h.transport === 'bike' && Math.abs(yawDiff) > 0.7
        ? Math.max(0.32, 1 - (Math.abs(yawDiff) - 0.7) * 0.45)
        : 1.0;
    const baseDesired =
      h.state === 'chasing' && distDest < 5.0
        ? Math.max(1.8, maxSpeed * (distDest / 5.0))
        : maxSpeed;
    const desiredSpeed = baseDesired * turnSlowdown;
    h.speed += Math.sign(desiredSpeed - h.speed) * Math.min(Math.abs(desiredSpeed - h.speed), accel * dt);

    const moveX = -Math.sin(h.yaw) * h.speed * dt;
    const moveZ = -Math.cos(h.yaw) * h.speed * dt;
    let nextX = h.x + moveX;
    let nextZ = h.z + moveZ;

    if (opts.colliderQuery || opts.boxColliders || opts.cylinderColliders) {
      let boxes = opts.boxColliders ?? [];
      let cyls = opts.cylinderColliders ?? [];
      if (opts.colliderQuery) {
        const local = opts.colliderQuery(nextX - 2.0, nextX + 2.0, nextZ - 2.0, nextZ + 2.0);
        boxes = local.boxes;
        cyls = local.cylinders;
      }
      const res = resolvePlayerCollision(
        nextX,
        h.y,
        nextZ,
        h.transport === 'bike' ? 0.45 : 0.35,
        1.65,
        boxes,
        cyls,
      );
      nextX = res.x;
      nextZ = res.z;
    }

    h.x = nextX;
    h.z = nextZ;
    h.y = groundFn(h.x, h.z, h.y);
    h.animPhase += dt * (h.transport === 'bike' ? 1.8 + h.speed * 1.15 : 2.2 + h.speed * 1.9);

    // Anti-stuck safeguard: if blocked while chasing or patrolling, nudge toward nearest waypoint
    const movedSinceCheck = Math.hypot(h.x - h.lastProgressX, h.z - h.lastProgressZ);
    if (movedSinceCheck > 0.6) {
      h.lastProgressX = h.x;
      h.lastProgressZ = h.z;
      h.stuckTimer = 0;
    } else {
      h.stuckTimer += dt;
      if (h.stuckTimer > 2.8) {
        h.stuckTimer = 0;
        h.yaw = wrapRad(h.yaw + (rng() > 0.5 ? 1.2 : -1.2));
        if (h.state === 'patrol') {
          h.waypointIndex = (h.waypointIndex + 1) % graph.length;
        }
      }
    }
  }

  return collectedIds;
}

interface HunterVisualSlot {
  sim: HunterBotSim;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  bikeVisual?: {
    group: THREE.Group;
    frontWheel: THREE.Group;
    rearWheel: THREE.Group;
    forkGroup: THREE.Group;
    crankGroup: THREE.Group;
  };
  reelLineGeo: THREE.BufferGeometry;
  reelLinePos: Float32Array;
  reelLineMesh: THREE.Line;
}

export class KiteHunterWorldManager {
  private readonly scene: THREE.Scene;
  private readonly simState: HunterSimulationState;
  private readonly visuals: HunterVisualSlot[] = [];
  private readonly reelLineMat: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene, castShadows: boolean) {
    this.scene = scene;
    this.simState = createInitialHunterSimulationState();

    // Shared geometries across all 20 hunter slots for lightweight WebGL
    const torsoGeo = new THREE.BoxGeometry(0.46, 0.56, 0.25);
    const headGeo = new THREE.SphereGeometry(0.16, 10, 10);
    const capGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.08, 10);
    const visorGeo = new THREE.BoxGeometry(0.24, 0.028, 0.15);
    const armGeo = new THREE.BoxGeometry(0.13, 0.44, 0.13);
    const legGeo = new THREE.BoxGeometry(0.16, 0.46, 0.16);
    const reelLineMat = createDelicateThreadMaterial({
      color: 0xf1f5fa,
      opacity: 1.0,
      nearAlpha: 0.44,
      farAlpha: 0.15,
      attenRate: 0.03,
    });
    this.reelLineMat = reelLineMat;

    for (const sim of this.simState.hunters) {
      const root = new THREE.Group();
      root.visible = sim.active;

      const shirtMat = new THREE.MeshStandardMaterial({ color: sim.shirtHex, roughness: 0.78 });
      const shortsMat = new THREE.MeshStandardMaterial({ color: sim.shortsHex, roughness: 0.85 });
      const skinMat = new THREE.MeshStandardMaterial({ color: sim.skinHex, roughness: 0.7 });
      const capMat = new THREE.MeshStandardMaterial({ color: sim.capHex, roughness: 0.7 });

      const bodyGroup = new THREE.Group();

      const torso = new THREE.Mesh(torsoGeo, shirtMat);
      torso.position.y = sim.transport === 'bike' ? 1.15 : 1.02;
      torso.castShadow = castShadows;
      bodyGroup.add(torso);

      const headGroup = new THREE.Group();
      headGroup.position.set(0, sim.transport === 'bike' ? 1.54 : 1.44, sim.transport === 'bike' ? -0.05 : 0);
      const head = new THREE.Mesh(headGeo, skinMat);
      headGroup.add(head);
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.y = 0.12;
      headGroup.add(cap);
      const visor = new THREE.Mesh(visorGeo, capMat);
      visor.position.set(0, 0.095, -0.17);
      visor.rotation.x = 0.08;
      headGroup.add(visor);
      bodyGroup.add(headGroup);

      const armShoulderY = sim.transport === 'bike' ? 1.34 : 1.22;
      const leftArm = new THREE.Group();
      leftArm.position.set(-0.30, armShoulderY, 0);
      const lArmMesh = new THREE.Mesh(armGeo, skinMat);
      lArmMesh.position.y = -0.18;
      leftArm.add(lArmMesh);
      bodyGroup.add(leftArm);

      const rightArm = new THREE.Group();
      rightArm.position.set(0.30, armShoulderY, 0);
      const rArmMesh = new THREE.Mesh(armGeo, skinMat);
      rArmMesh.position.y = -0.18;
      rightArm.add(rArmMesh);
      bodyGroup.add(rightArm);

      const hipY = sim.transport === 'bike' ? 0.86 : 0.72;
      const leftLeg = new THREE.Group();
      leftLeg.position.set(-0.12, hipY, 0);
      const lLegMesh = new THREE.Mesh(legGeo, shortsMat);
      lLegMesh.position.y = -0.22;
      leftLeg.add(lLegMesh);
      bodyGroup.add(leftLeg);

      const rightLeg = new THREE.Group();
      rightLeg.position.set(0.12, hipY, 0);
      const rLegMesh = new THREE.Mesh(legGeo, shortsMat);
      rLegMesh.position.y = -0.22;
      rightLeg.add(rLegMesh);
      bodyGroup.add(rightLeg);

      let bikeVisual: HunterVisualSlot['bikeVisual'];
      if (sim.transport === 'bike') {
        bikeVisual = buildCompositeBicycleMesh(sim.bikeColor, sim.bikeAccent, true);
        root.add(bikeVisual.group);
        // Rider seated over saddle (+0.20) leaning forward (-X rotation tilts +Y toward -Z)
        bodyGroup.position.set(0, 0.10, 0.20);
        torso.rotation.x = -0.26;
      }

      root.add(bodyGroup);

      // Reeling line indicator shown ONLY while recovering a cut kite naturally
      const reelLinePos = new Float32Array(6);
      const reelLineGeo = new THREE.BufferGeometry();
      reelLineGeo.setAttribute('position', new THREE.BufferAttribute(reelLinePos, 3));
      const reelLineMesh = new THREE.Line(reelLineGeo, reelLineMat);
      reelLineMesh.frustumCulled = false;
      reelLineMesh.visible = false;

      this.scene.add(root);
      this.scene.add(reelLineMesh);

      this.visuals.push({
        sim,
        root,
        bodyGroup,
        headGroup,
        leftArm,
        rightArm,
        leftLeg,
        rightLeg,
        bikeVisual,
        reelLineGeo,
        reelLinePos,
        reelLineMesh,
      });
    }
  }

  public update(
    cutKiteStates: readonly CutKiteEntityState[],
    dt: number,
    opts: {
      boxColliders?: BoxCollider[];
      cylinderColliders?: CylinderCollider[];
      colliderQuery?: ColliderQueryFn;
      onCutKiteCollected?: (cutId: string, hunter: HunterBotSim) => void;
    },
  ): string[] {
    const candidates: CutKiteHunterCandidate[] = cutKiteStates.map((c) => ({
      cutId: c.cutId,
      x: c.x,
      y: c.y,
      z: c.z,
      hasLanded: c.hasLanded,
      trailingLineMeters: c.trailingLineMeters ?? 4,
      hooked: Boolean(c.hookedToPlayer || c.hookedToBotId),
      collected: c.collected,
    }));

    const collected = stepHunterSimulation(this.simState, candidates, dt, {
      boxColliders: opts.boxColliders,
      cylinderColliders: opts.cylinderColliders,
      colliderQuery: opts.colliderQuery,
      groundHeightFn: surfaceHeightAt,
      onCutKiteCollected: opts.onCutKiteCollected,
    });

    for (const v of this.visuals) {
      const s = v.sim;
      v.root.visible = s.active;
      if (!s.active) {
        v.reelLineMesh.visible = false;
        continue;
      }

      v.root.position.set(s.x, s.y, s.z);
      v.root.rotation.y = s.yaw;

      if (s.state === 'recovering') {
        // Natural alternating hand-over-hand pulling/reeling motion reaching FORWARD (-Z)
        const pullWave = Math.sin(s.animPhase * 1.4);
        v.leftArm.rotation.x = 1.05 + pullWave * 0.42;
        v.rightArm.rotation.x = 1.05 - pullWave * 0.42;
        v.leftLeg.rotation.x = 0.08;
        v.rightLeg.rotation.x = -0.08;
        v.headGroup.rotation.x = -0.15;

        // Shrink trailing line visually from cut kite into hunter's hands over recoveryDuration
        const t = Math.min(1, s.recoveryTimer / Math.max(0.2, s.recoveryDuration));
        const handX = s.x - Math.sin(s.yaw) * 0.35;
        const handY = s.y + 1.15;
        const handZ = s.z - Math.cos(s.yaw) * 0.35;
        const tipX = s.recoveryKiteX + (handX - s.recoveryKiteX) * t;
        const tipY = s.recoveryKiteY + (handY - s.recoveryKiteY) * t;
        const tipZ = s.recoveryKiteZ + (handZ - s.recoveryKiteZ) * t;

        v.reelLinePos[0] = handX;
        v.reelLinePos[1] = handY;
        v.reelLinePos[2] = handZ;
        v.reelLinePos[3] = tipX;
        v.reelLinePos[4] = tipY;
        v.reelLinePos[5] = tipZ;
        (v.reelLineGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        v.reelLineMesh.visible = true;
      } else if (v.bikeVisual) {
        v.reelLineMesh.visible = false;
        // Positive X rotation swings downward (-Y) arms/legs FORWARD (-Z) onto handlebars & crankset
        v.leftArm.rotation.x = 1.02;
        v.rightArm.rotation.x = 1.02;
        v.leftArm.rotation.z = 0.06;
        v.rightArm.rotation.z = -0.06;
        v.leftLeg.rotation.x = Math.sin(s.animPhase) * 0.48 + 0.35;
        v.rightLeg.rotation.x = Math.sin(s.animPhase + Math.PI) * 0.48 + 0.35;
        v.headGroup.rotation.x = -0.05;

        const wheelRot = s.animPhase * 1.15;
        v.bikeVisual.frontWheel.rotation.x = -wheelRot;
        v.bikeVisual.rearWheel.rotation.x = -wheelRot;
        v.bikeVisual.forkGroup.rotation.y = s.steerAngle;
        v.bikeVisual.crankGroup.rotation.x = -s.animPhase;
      } else {
        v.reelLineMesh.visible = false;
        const stride = Math.sin(s.animPhase) * (s.state === 'chasing' ? 0.72 : 0.45);
        v.leftLeg.rotation.x = stride;
        v.rightLeg.rotation.x = -stride;
        v.leftArm.rotation.x = -stride * 0.85;
        v.rightArm.rotation.x = stride * 0.85;
        v.headGroup.rotation.x = 0.05;
      }
    }

    return collected;
  }

  public getCountsSnapshot(): HunterCountsSnapshot {
    return getHunterCountsSnapshot(this.simState);
  }

  public dispose(): void {
    for (const v of this.visuals) {
      this.scene.remove(v.root);
      this.scene.remove(v.reelLineMesh);
      v.reelLineGeo.dispose();
    }
    this.reelLineMat.dispose();
    this.visuals.length = 0;
  }
}

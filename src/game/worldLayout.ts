import type {
  BoxCollider,
  CylinderCollider,
  HouseSpec,
  PoleSpec,
  RoofStyle,
  TreeSpec,
} from './types';
import {
  FAVELA_SHOP_BOUNDS,
  getShopColliders,
  isInsideBairroShop,
  isInsideFavelaShop,
  isInsideKiteShop,
  KITE_SHOP_BOUNDS,
} from './kiteShopWorld';
import {
  BIKE_SHOP_BOUNDS,
  getBikeShopColliders,
  isInsideBikeShop,
} from './bikeShopWorld';

export const WORLD_BOUNDS = {
  minX: -165,
  maxX: 165,
  minZ: -412,
  maxZ: 175,
};

export const SPAWN_POINT = {
  x: 2.0,
  z: 20.5,
  yaw: 0.08, // Facing NNW toward Campinho, Bairro streets, distant valley & hillside Favela
  pitch: -0.02,
};

export interface RoadRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface SlopedStairSpec {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  startY: number; // at maxZ
  endY: number;   // at minZ
}

export interface WalkableLajeDeck {
  houseId: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floorY: number;
  // Exterior staircase leading from street/alley up onto the roof
  stairMinX: number;
  stairMaxX: number;
  stairMinZ: number;
  stairMaxZ: number;
  stairStartY: number; // ground height at stair outer end
  stairDir: 'z_neg_up' | 'z_pos_up' | 'x_neg_up' | 'x_pos_up';
}

export interface ColliderSpatialGrid {
  cellSize: number;
  boxes: BoxCollider[];
  cylinders: CylinderCollider[];
  boxCells: Map<number, number[]>;
  cylCells: Map<number, number[]>;
}

export type ColliderQueryFn = (
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
) => { boxes: BoxCollider[]; cylinders: CylinderCollider[] };

const GRID_OFFSET = 512;
const GRID_STRIDE = 1024;

function gridKey(cx: number, cz: number): number {
  return (cx + GRID_OFFSET) * GRID_STRIDE + (cz + GRID_OFFSET);
}

export function buildColliderSpatialGrid(
  boxes: BoxCollider[],
  cylinders: CylinderCollider[],
  cellSize = 12,
): ColliderSpatialGrid {
  const boxCells = new Map<number, number[]>();
  const cylCells = new Map<number, number[]>();

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const cx0 = Math.floor(b.minX / cellSize);
    const cx1 = Math.floor(b.maxX / cellSize);
    const cz0 = Math.floor(b.minZ / cellSize);
    const cz1 = Math.floor(b.maxZ / cellSize);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const key = gridKey(cx, cz);
        let list = boxCells.get(key);
        if (!list) {
          list = [];
          boxCells.set(key, list);
        }
        list.push(i);
      }
    }
  }

  for (let i = 0; i < cylinders.length; i++) {
    const c = cylinders[i];
    const cx0 = Math.floor((c.x - c.radius) / cellSize);
    const cx1 = Math.floor((c.x + c.radius) / cellSize);
    const cz0 = Math.floor((c.z - c.radius) / cellSize);
    const cz1 = Math.floor((c.z + c.radius) / cellSize);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const key = gridKey(cx, cz);
        let list = cylCells.get(key);
        if (!list) {
          list = [];
          cylCells.set(key, list);
        }
        list.push(i);
      }
    }
  }

  return { cellSize, boxes, cylinders, boxCells, cylCells };
}

export function createColliderQuery(grid: ColliderSpatialGrid): ColliderQueryFn {
  const seenBox = new Uint32Array(grid.boxes.length);
  const seenCyl = new Uint32Array(grid.cylinders.length);
  let stamp = 1;

  return (minX: number, maxX: number, minZ: number, maxZ: number) => {
    stamp += 1;
    if (stamp >= 0xffffff00) {
      seenBox.fill(0);
      seenCyl.fill(0);
      stamp = 1;
    }

    const outBoxes: BoxCollider[] = [];
    const outCyls: CylinderCollider[] = [];
    const cs = grid.cellSize;
    const cx0 = Math.floor(minX / cs);
    const cx1 = Math.floor(maxX / cs);
    const cz0 = Math.floor(minZ / cs);
    const cz1 = Math.floor(maxZ / cs);

    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const key = gridKey(cx, cz);
        const bList = grid.boxCells.get(key);
        if (bList) {
          for (let k = 0; k < bList.length; k++) {
            const idx = bList[k];
            if (seenBox[idx] !== stamp) {
              seenBox[idx] = stamp;
              outBoxes.push(grid.boxes[idx]);
            }
          }
        }
        const cList = grid.cylCells.get(key);
        if (cList) {
          for (let k = 0; k < cList.length; k++) {
            const idx = cList[k];
            if (seenCyl[idx] !== stamp) {
              seenCyl[idx] = stamp;
              outCyls.push(grid.cylinders[idx]);
            }
          }
        }
      }
    }

    return { boxes: outBoxes, cylinders: outCyls };
  };
}

// === EXPANDED BAIRRO FLAT ROAD GRID ===
// N-S streets run continuously z in [-38.5, 156.5]
export const BAIRRO_NS_STREETS: RoadRect[] = [
  { minX: -116.5, maxX: -109.5, minZ: -38.5, maxZ: 156.5 }, // Rua do Mirante Oeste
  { minX: -69.5, maxX: -62.5, minZ: -38.5, maxZ: 156.5 },   // Rua das Mangueiras
  { minX: -20.5, maxX: -12.5, minZ: -38.5, maxZ: 156.5 },   // Rua do Campinho (preserved)
  { minX: 20.5, maxX: 27.5, minZ: -38.5, maxZ: 156.5 },     // Rua da Laje (preserved)
  { minX: 68.5, maxX: 75.5, minZ: -38.5, maxZ: 156.5 },     // Avenida Leste
  { minX: 116.5, maxX: 123.5, minZ: -38.5, maxZ: 156.5 },   // Rua do Pôr do Sol
];

// E-W avenues run continuously x in [-156, 156]
export const BAIRRO_EW_STREETS: RoadRect[] = [
  { minX: -156, maxX: 156, minZ: -38.5, maxZ: -31.5 }, // Rua do Campo Norte
  { minX: -156, maxX: 156, minZ: 5.5, maxZ: 14.5 },    // Rua Principal (preserved)
  { minX: -156, maxX: 156, minZ: 56.5, maxZ: 65.5 },   // Avenida dos Coqueiros
  { minX: -156, maxX: 156, minZ: 103.5, maxZ: 111.5 }, // Rua das Pipas
  { minX: -156, maxX: 156, minZ: 148.5, maxZ: 156.5 }, // Rua do Horizonte Sul
];

export const ROADS: RoadRect[] = [...BAIRRO_EW_STREETS, ...BAIRRO_NS_STREETS];

function buildBairroSidewalks(): RoadRect[] {
  const sw: RoadRect[] = [];
  const swWidth = 2.3;

  // Along E-W streets (broken cleanly at every N-S street)
  const sortedNS = [...BAIRRO_NS_STREETS].sort((a, b) => a.minX - b.minX);
  for (const ew of BAIRRO_EW_STREETS) {
    let cursor = ew.minX;
    for (const ns of sortedNS) {
      if (ns.minX > cursor + 0.5) {
        sw.push({ minX: cursor, maxX: ns.minX, minZ: ew.minZ - swWidth, maxZ: ew.minZ });
        sw.push({ minX: cursor, maxX: ns.minX, minZ: ew.maxZ, maxZ: ew.maxZ + swWidth });
      }
      cursor = Math.max(cursor, ns.maxX);
    }
    if (ew.maxX > cursor + 0.5) {
      sw.push({ minX: cursor, maxX: ew.maxX, minZ: ew.minZ - swWidth, maxZ: ew.minZ });
      sw.push({ minX: cursor, maxX: ew.maxX, minZ: ew.maxZ, maxZ: ew.maxZ + swWidth });
    }
  }

  // Along N-S streets (broken cleanly at every E-W street + sidewalks)
  const sortedEW = [...BAIRRO_EW_STREETS].sort((a, b) => a.minZ - b.minZ);
  for (const ns of BAIRRO_NS_STREETS) {
    let cursor = ns.minZ;
    for (const ew of sortedEW) {
      const clearMinZ = ew.minZ - swWidth;
      const clearMaxZ = ew.maxZ + swWidth;
      if (clearMinZ > cursor + 0.5) {
        sw.push({ minX: ns.minX - swWidth, maxX: ns.minX, minZ: cursor, maxZ: clearMinZ });
        sw.push({ minX: ns.maxX, maxX: ns.maxX + swWidth, minZ: cursor, maxZ: clearMinZ });
      }
      cursor = Math.max(cursor, clearMaxZ);
    }
    if (ns.maxZ > cursor + 0.5) {
      sw.push({ minX: ns.minX - swWidth, maxX: ns.minX, minZ: cursor, maxZ: ns.maxZ });
      sw.push({ minX: ns.maxX, maxX: ns.maxX + swWidth, minZ: cursor, maxZ: ns.maxZ });
    }
  }

  return sw;
}

export const SIDEWALKS: RoadRect[] = buildBairroSidewalks();

export const CAMPINHO_BOUNDS: RoadRect = {
  minX: -9.5,
  maxX: 17.5,
  minZ: -19.5,
  maxZ: -1.5,
};

export const OPEN_KITE_AREA: RoadRect = {
  minX: -9.5,
  maxX: 17.5,
  minZ: 18.0,
  maxZ: 44.0,
};

export const PARK_FIELDS: Array<RoadRect & { name: string; surface: 'grass' | 'dirt' | 'plaza' }> = [
  { name: 'Parque Oeste', minX: -106.5, maxX: -72.5, minZ: -28.0, maxZ: 1.5, surface: 'grass' },
  { name: 'Parque Leste', minX: 78.5, maxX: 113.5, minZ: -28.0, maxZ: 1.5, surface: 'grass' },
  { name: 'Praça dos Coqueiros', minX: -59.5, maxX: -24.5, minZ: 69.0, maxZ: 99.5, surface: 'grass' },
  { name: 'Campo do Sol', minX: 30.5, maxX: 65.5, minZ: 69.0, maxZ: 99.5, surface: 'dirt' },
  { name: 'Lote da Ventania', minX: -9.5, maxX: 17.5, minZ: 114.5, maxZ: 145.0, surface: 'grass' },
];

export const FAVELA_PLAZA_BOUNDS: RoadRect = {
  minX: -14.2,
  maxX: 15.0,
  minZ: -258.5,
  maxZ: -225.0,
};

// Direct valley stairway path from Bairro North border up toward Favela approach
export const MORRO_STAIR_BOUNDS: RoadRect = {
  minX: -2.4,
  maxX: 2.4,
  minZ: -225.0,
  maxZ: -44.0,
};

export const FAVELA_STAIRS: SlopedStairSpec[] = [];

export const DRIVEWAYS: RoadRect[] = [];

// Walkable concrete rooftops in Favela + exterior stairs
export const WALKABLE_LAJES: WalkableLajeDeck[] = [];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Center X of the inclined climbing road connecting Bairro (-16.5, z=-38.5)
 * across the open valley to the Favela Entrance Plaza (2.0, z=-225).
 */
export function climbingRoadCenterX(z: number): number {
  if (z >= -38.5) return -16.5;
  if (z <= -225) return -8.5;
  const t = (-38.5 - z) / 186.5;
  const base = -16.5 + 8.0 * smoothstep(0, 1, t);
  const westArc = Math.sin(t * Math.PI) * 26.0;
  return base - westArc;
}

/**
 * Center X of the main serpentine uphill street inside the Favela (z in [-396, -225]).
 */
export function favelaRoadCenterX(z: number): number {
  if (z >= -225) return 2.0;
  const t = Math.max(0, Math.min(1, (-225 - z) / 170));
  return 2.0 + Math.sin(t * Math.PI * 2.35) * 32.0 - t * 6.0;
}

/**
 * Base hillside elevation (without flat road cross-section cuts or pad leveling).
 */
function rawHillsideHeight(x: number, z: number): number {
  let h = 0;

  // 1. Open Valley & Climbing Corridor (z in [-46, -225]): rises gently 0m -> 26.0m
  if (z < -46 && z >= -225) {
    const tClimb = smoothstep(-46, -225, z);
    const valleyRoll =
      Math.sin(x * 0.042) * 2.2 +
      Math.cos(x * 0.08 + z * 0.03) * 1.1;
    // Fade undulations to 0 near the Bairro edge and near the Favela Plaza
    const rollFade = Math.sin(tClimb * Math.PI);
    h = tClimb * 26.0 + valleyRoll * rollFade * 1.4;
  } else if (z < -225 && z >= -408) {
    // 2. Elevated Hillside Favela (z in [-225, -408]): rises 26.0m -> 74.0m
    const tFav = smoothstep(-225, -408, z);
    const terraceWave =
      Math.sin(x * 0.045 + 0.4) * 1.6 +
      Math.cos(x * 0.09 - z * 0.025) * 0.85;
    h = 26.0 + tFav * 48.0 + terraceWave * smoothstep(0, 0.3, tFav);
  } else if (z < -408) {
    // 3. Towering Rocky Granite Mountain ("Pedra Grande") behind Favela (z < -408)
    const tMtn = smoothstep(-408, -535, z);
    const ridgePeak =
      98.0 * Math.pow(tMtn, 0.86) +
      Math.sin(x * 0.032) * 14.0 * tMtn +
      Math.cos(x * 0.075 + z * 0.04) * 7.5 * tMtn +
      Math.abs(Math.sin(x * 0.14 - z * 0.08)) * 5.0 * tMtn;
    // Main central peak boost
    const centerFocus = Math.exp(-(x * x) / (170 * 170));
    h = 74.0 + ridgePeak + centerFocus * 18.0 * tMtn;
  }

  // Flanking outer mountains framing the Favela & far Bairro horizon
  if (z < -215 && Math.abs(x) > 125) {
    const flankT = smoothstep(125, 250, Math.abs(x));
    const northFactor = smoothstep(-215, -340, z);
    h += flankT * (22 + northFactor * 44 + Math.sin(z * 0.05) * 3.5);
  }

  // Far outer rolling hills well outside the expanded Bairro
  if (x < -160) {
    h += smoothstep(-160, -290, x) * (24 + Math.sin(z * 0.04) * 2.2);
  }
  if (x > 160) {
    h += smoothstep(160, 290, x) * (24 + Math.cos(z * 0.04) * 2.2);
  }
  if (z > 168) {
    h += smoothstep(168, 290, z) * (18 + Math.sin(x * 0.045) * 1.8);
  }

  return h;
}

/**
 * Continuous terrain height used both for ground mesh vertices and player/bot grounding.
 * Smoothly levels the climbing road, Favela entrance plaza + shop pad, and Favela street.
 */
export function terrainHeightAt(x: number, z: number): number {
  let h = rawHillsideHeight(x, z);

  // Level climbing road & valley central stairway corridor so ascent is smooth with zero lateral tilt
  if (z < -44 && z > -227) {
    const roadX = climbingRoadCenterX(z);
    const dRoad = Math.abs(x - roadX);
    if (dRoad < 9.5) {
      const roadBlend = 1 - smoothstep(4.2, 9.5, dRoad);
      const tClimb = smoothstep(-46, -225, z);
      const roadY = tClimb * 26.0;
      h = h + (roadY - h) * roadBlend;
    }

    const dStair = Math.abs(x);
    if (dStair < 6.5) {
      const stairBlend = 1 - smoothstep(2.6, 6.5, dStair);
      const tClimb = smoothstep(-46, -225, z);
      const stairY = tClimb * 26.0;
      h = h + (stairY - h) * stairBlend;
    }
  }

  // Level Favela Entrance Plaza + Favela Shop Pad at exact y = 26.0m
  if (z <= -218 && z >= -268 && x >= -34 && x <= 26) {
    const dxPad = x < -25 ? -25 - x : x > 16 ? x - 16 : 0;
    const dzPad = z < -259 ? -259 - z : z > -225 ? z + 225 : 0;
    const edgeDist = Math.hypot(dxPad, dzPad);
    if (edgeDist < 8.5) {
      const padBlend = 1 - smoothstep(0, 8.5, edgeDist);
      h = h + (26.0 - h) * padBlend;
    }
  }

  // Level main serpentine Favela street horizontally across its width while preserving hillside slope
  if (z < -255 && z > -404) {
    const fRoadX = favelaRoadCenterX(z);
    const dFavRoad = Math.abs(x - fRoadX);
    if (dFavRoad < 8.5) {
      const roadBlend = 1 - smoothstep(3.8, 8.5, dFavRoad);
      const tFav = smoothstep(-225, -408, z);
      const roadY = 26.0 + tFav * 48.0;
      h = h + (roadY - h) * roadBlend;
    }
  }

  return h;
}

/**
 * Exact walkable surface height including sidewalks (0.14m), shops, climbing/Favela stairs,
 * and walkable Favela laje rooftops + their exterior staircases.
 */
export function surfaceHeightAt(x: number, z: number): number {
  let h = terrainHeightAt(x, z);

  // Check walkable Favela laje rooftops & their exterior access stairs
  for (let i = 0; i < WALKABLE_LAJES.length; i++) {
    const deck = WALKABLE_LAJES[i];
    if (x >= deck.minX && x <= deck.maxX && z >= deck.minZ && z <= deck.maxZ) {
      return deck.floorY;
    }
    if (
      x >= deck.stairMinX &&
      x <= deck.stairMaxX &&
      z >= deck.stairMinZ &&
      z <= deck.stairMaxZ
    ) {
      let t = 0;
      if (deck.stairDir === 'z_neg_up') {
        t = (deck.stairMaxZ - z) / Math.max(0.2, deck.stairMaxZ - (deck.stairMinZ + 0.55));
      } else if (deck.stairDir === 'z_pos_up') {
        t = (z - deck.stairMinZ) / Math.max(0.2, (deck.stairMaxZ - 0.55) - deck.stairMinZ);
      } else if (deck.stairDir === 'x_neg_up') {
        t = (deck.stairMaxX - x) / Math.max(0.2, deck.stairMaxX - (deck.stairMinX + 0.55));
      } else {
        t = (x - deck.stairMinX) / Math.max(0.2, (deck.stairMaxX - 0.55) - deck.stairMinX);
      }
      t = Math.max(0, Math.min(1, t));
      return deck.stairStartY + (deck.floorY - deck.stairStartY) * t;
    }
  }

  // Favela steep concrete stairs (escadarias)
  for (let i = 0; i < FAVELA_STAIRS.length; i++) {
    const st = FAVELA_STAIRS[i];
    if (x >= st.minX && x <= st.maxX && z >= st.minZ && z <= st.maxZ) {
      const t = Math.max(0, Math.min(1, (st.maxZ - z) / Math.max(0.5, st.maxZ - st.minZ)));
      return st.startY + (st.endY - st.startY) * t + 0.14;
    }
  }

  // Flat Bairro roads
  for (let i = 0; i < ROADS.length; i++) {
    const r = ROADS[i];
    if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) {
      return Math.max(0, h);
    }
  }

  // Bairro raised sidewalks (0.14m above road)
  for (let i = 0; i < SIDEWALKS.length; i++) {
    const s = SIDEWALKS[i];
    if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) {
      return Math.max(0.14, h + 0.14);
    }
  }

  // Valley central stairway shortcut
  if (
    x >= MORRO_STAIR_BOUNDS.minX &&
    x <= MORRO_STAIR_BOUNDS.maxX &&
    z >= MORRO_STAIR_BOUNDS.minZ &&
    z <= MORRO_STAIR_BOUNDS.maxZ
  ) {
    const tClimb = smoothstep(-46, -225, z);
    return tClimb * 26.0 + 0.16;
  }

  // Bairro Shop interior floor + threshold ramp
  if (isInsideBairroShop(x, z)) {
    return KITE_SHOP_BOUNDS.floorY;
  }
  if (
    x >= KITE_SHOP_BOUNDS.maxX &&
    x <= KITE_SHOP_BOUNDS.maxX + 1.6 &&
    z >= KITE_SHOP_BOUNDS.doorMinZ - 0.2 &&
    z <= KITE_SHOP_BOUNDS.doorMaxZ + 0.2
  ) {
    return 0.15;
  }

  // Favela Shop interior floor + threshold ramp
  if (isInsideFavelaShop(x, z)) {
    return FAVELA_SHOP_BOUNDS.floorY;
  }
  if (
    x >= FAVELA_SHOP_BOUNDS.maxX &&
    x <= FAVELA_SHOP_BOUNDS.maxX + 1.6 &&
    z >= FAVELA_SHOP_BOUNDS.doorMinZ - 0.2 &&
    z <= FAVELA_SHOP_BOUNDS.doorMaxZ + 0.2
  ) {
    return FAVELA_SHOP_BOUNDS.baseY + 0.12;
  }

  // Bairro Bike Shop interior floor + front sidewalk ramp
  if (isInsideBikeShop(x, z)) {
    return BIKE_SHOP_BOUNDS.floorY;
  }
  if (
    x >= BIKE_SHOP_BOUNDS.doorMinX - 0.3 &&
    x <= BIKE_SHOP_BOUNDS.doorMaxX + 0.3 &&
    z >= BIKE_SHOP_BOUNDS.minZ - 1.2 &&
    z <= BIKE_SHOP_BOUNDS.minZ + 0.2
  ) {
    return 0.15;
  }

  // Praça / Lajão do Vento front concrete rim
  if (x >= -9.5 && x <= 17.5 && z >= 17.2 && z <= 18.2) {
    return 0.14;
  }

  return h;
}

export function getZoneName(x: number, z: number, y?: number): string {
  if (isInsideBikeShop(x, z, y)) {
    return 'Bicicletaria do Bairro';
  }
  if (isInsideBairroShop(x, z, y)) {
    return 'Loja de Pipas do Seu Zé';
  }
  if (isInsideFavelaShop(x, z, y)) {
    return 'Loja Pipas da Laje';
  }
  if (isInsideKiteShop(x, z, y)) {
    return 'Loja de Pipas';
  }

  for (let i = 0; i < WALKABLE_LAJES.length; i++) {
    const d = WALKABLE_LAJES[i];
    if (x >= d.minX && x <= d.maxX && z >= d.minZ && z <= d.maxZ) {
      if (y === undefined || y >= d.floorY - 0.5) {
        return 'Laje da Favela';
      }
    }
  }

  if (z < -404) {
    return 'Paredão da Pedra Grande';
  }
  if (z <= -225) {
    if (
      x >= FAVELA_PLAZA_BOUNDS.minX &&
      x <= FAVELA_PLAZA_BOUNDS.maxX &&
      z >= FAVELA_PLAZA_BOUNDS.minZ &&
      z <= FAVELA_PLAZA_BOUNDS.maxZ
    ) {
      return 'Largo da Favela';
    }
    if (Math.abs(x - favelaRoadCenterX(z)) <= 5.5) {
      return 'Avenida da Comunidade';
    }
    for (const st of FAVELA_STAIRS) {
      if (x >= st.minX - 1 && x <= st.maxX + 1 && z >= st.minZ && z <= st.maxZ) {
        return 'Escadaria da Favela';
      }
    }
    return z < -340 ? 'Alto do Morro · Favela' : 'Morro da Favela';
  }

  if (z < -44) {
    if (Math.abs(x - climbingRoadCenterX(z)) <= 6.2) {
      return 'Estrada da Subida';
    }
    if (Math.abs(x) <= 3.5) {
      return 'Escadaria do Vale';
    }
    return 'Vale Verde · Subida do Morro';
  }

  if (
    x >= CAMPINHO_BOUNDS.minX &&
    x <= CAMPINHO_BOUNDS.maxX &&
    z >= CAMPINHO_BOUNDS.minZ &&
    z <= CAMPINHO_BOUNDS.maxZ
  ) {
    return 'Campinho de Terra';
  }
  if (
    x >= OPEN_KITE_AREA.minX &&
    x <= OPEN_KITE_AREA.maxX &&
    z >= OPEN_KITE_AREA.minZ &&
    z <= OPEN_KITE_AREA.maxZ
  ) {
    return 'Área Aberta · Lajão do Vento';
  }
  for (const p of PARK_FIELDS) {
    if (x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ) {
      return p.name;
    }
  }
  if (z >= 5.0 && z <= 17.2) {
    return 'Rua Principal';
  }
  if (z >= 56.0 && z <= 66.5) {
    return 'Avenida dos Coqueiros';
  }
  if (z >= 103.0 && z <= 112.5) {
    return 'Rua das Pipas';
  }
  if (x >= -23 && x <= -10) {
    return 'Rua do Campinho';
  }
  if (x >= 18 && x <= 30) {
    return 'Rua da Laje';
  }
  return 'Bairro Vila do Vento';
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const BAIRRO_WALL_PALETTE = [
  '#f2ece1', // Branco creme
  '#eadfce', // Bege claro
  '#edd6b4', // Areia / ocre suave
  '#e7b97c', // Amarelo casa brasileira
  '#df977a', // Salmão suave
  '#bfd5e2', // Azul claro residencial
  '#c7decb', // Verde claro
  '#d8cab8', // Cinza quente
];

const FAVELA_WALL_PALETTE = [
  '#b95c48', // Tijolo baiano
  '#e9b44c', // Amarelo ocre
  '#4f9fd8', // Azul céu
  '#e37b63', // Coral / salmão
  '#63b58c', // Verde menta
  '#f0ece1', // Branco cal
  '#d9823b', // Laranja terracota
  '#8c96a6', // Cimento cru / reboco
  '#7b8cc4', // Azul lavanda
];

const TRIM_PALETTE = ['#f7f4ec', '#e4dfd3', '#d6cab8', '#cbd5e1'];
const ACCENT_PALETTE = ['#1f4e79', '#8f3026', '#2b6b4c', '#b45309', '#334155'];

function overlapsRect(
  x: number,
  z: number,
  halfW: number,
  halfD: number,
  rects: RoadRect[],
  pad = 1.8,
): boolean {
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (
      x + halfW + pad > r.minX &&
      x - halfW - pad < r.maxX &&
      z + halfD + pad > r.minZ &&
      z - halfD - pad < r.maxZ
    ) {
      return true;
    }
  }
  return false;
}

export function buildNeighborhoodData(): {
  houses: HouseSpec[];
  trees: TreeSpec[];
  poles: PoleSpec[];
  wireLinks: Array<[string, string]>;
  boxColliders: BoxCollider[];
  cylinderColliders: CylinderCollider[];
} {
  // Reset mutable world feature arrays on each call
  FAVELA_STAIRS.length = 0;
  DRIVEWAYS.length = 0;
  WALKABLE_LAJES.length = 0;

  const rand = seededRandom(202611);
  const houses: HouseSpec[] = [
    // === PRESERVED CORE BAIRRO LANDMARKS ===
    {
      id: 'house-w1',
      x: -29.5,
      z: -3.5,
      baseY: 0,
      width: 9.0,
      depth: 8.5,
      height: 4.0,
      rotationY: Math.PI / 2,
      wallColor: '#e9b44c',
      trimColor: '#f7f4ec',
      accentColor: '#1f4e79',
      roofStyle: 'laje',
      stories: 2,
      hasWaterTank: true,
      hasBalcony: true,
    },
    {
      id: 'house-w2',
      x: -29.5,
      z: -15.5,
      baseY: 0,
      width: 8.5,
      depth: 9.0,
      height: 3.5,
      rotationY: Math.PI / 2,
      wallColor: '#e37b63',
      trimColor: '#f7f4ec',
      accentColor: '#8f3026',
      roofStyle: 'colonial',
      stories: 1,
      hasWaterTank: true,
    },
    {
      id: 'house-w3-shop',
      x: -29.0,
      z: 22.5,
      baseY: 0,
      width: 9.5,
      depth: 9.0,
      height: 4.2,
      rotationY: Math.PI / 2,
      wallColor: '#4f9fd8',
      trimColor: '#f7f4ec',
      accentColor: '#e9b44c',
      roofStyle: 'laje',
      stories: 2,
      hasWaterTank: true,
      hasAwning: true,
      isShop: true,
    },
    {
      id: 'house-w4',
      x: -29.5,
      z: 35.0,
      baseY: 0,
      width: 8.5,
      depth: 8.0,
      height: 3.4,
      rotationY: Math.PI / 2,
      wallColor: '#f0ece1',
      trimColor: '#d6cab8',
      accentColor: '#2b6b4c',
      roofStyle: 'colonial',
      stories: 1,
      hasWaterTank: false,
    },
    {
      id: 'house-w5',
      x: -29.0,
      z: 46.5,
      baseY: 0,
      width: 9.0,
      depth: 8.5,
      height: 3.6,
      rotationY: Math.PI / 2,
      wallColor: '#eadfce',
      trimColor: '#f7f4ec',
      accentColor: '#8f3026',
      roofStyle: 'colonial',
      stories: 1,
      hasWaterTank: true,
    },
    {
      id: 'house-e1',
      x: 36.5,
      z: -4.0,
      baseY: 0,
      width: 9.5,
      depth: 9.0,
      height: 3.8,
      rotationY: -Math.PI / 2,
      wallColor: '#f0ece1',
      trimColor: '#d6cab8',
      accentColor: '#1f4e79',
      roofStyle: 'colonial',
      stories: 2,
      hasWaterTank: true,
      hasBalcony: true,
    },
    {
      id: 'house-e2',
      x: 36.5,
      z: -16.0,
      baseY: 0,
      width: 8.8,
      depth: 8.5,
      height: 3.5,
      rotationY: -Math.PI / 2,
      wallColor: '#d9823b',
      trimColor: '#f7f4ec',
      accentColor: '#8f3026',
      roofStyle: 'colonial',
      stories: 1,
      hasWaterTank: true,
    },
    {
      id: 'house-e3',
      x: 36.0,
      z: 22.5,
      baseY: 0,
      width: 9.0,
      depth: 8.5,
      height: 3.7,
      rotationY: -Math.PI / 2,
      wallColor: '#e9b44c',
      trimColor: '#f7f4ec',
      accentColor: '#b45309',
      roofStyle: 'colonial',
      stories: 1,
      hasWaterTank: true,
      hasAwning: true,
    },
    {
      id: 'house-e4',
      x: 36.5,
      z: 34.5,
      baseY: 0,
      width: 9.0,
      depth: 9.0,
      height: 4.1,
      rotationY: -Math.PI / 2,
      wallColor: '#bfd5e2',
      trimColor: '#f7f4ec',
      accentColor: '#1f4e79',
      roofStyle: 'colonial',
      stories: 2,
      hasWaterTank: true,
      hasBalcony: true,
    },
    {
      id: 'house-e5',
      x: 36.5,
      z: 46.5,
      baseY: 0,
      width: 8.5,
      depth: 8.5,
      height: 3.4,
      rotationY: -Math.PI / 2,
      wallColor: '#edd6b4',
      trimColor: '#f7f4ec',
      accentColor: '#8f3026',
      roofStyle: 'colonial',
      stories: 1,
      hasWaterTank: false,
    },
    {
      id: 'house-s1',
      x: -4.0,
      z: 49.5,
      baseY: 0,
      width: 9.2,
      depth: 8.0,
      height: 3.6,
      rotationY: 0,
      wallColor: '#f2ece1',
      trimColor: '#d6cab8',
      accentColor: '#1f4e79',
      roofStyle: 'colonial',
      stories: 2,
      hasWaterTank: true,
    },
    {
      id: 'house-s2',
      x: 9.5,
      z: 49.5,
      baseY: 0,
      width: 9.0,
      depth: 8.0,
      height: 3.5,
      rotationY: 0,
      wallColor: '#e7b97c',
      trimColor: '#f7f4ec',
      accentColor: '#8f3026',
      roofStyle: 'colonial',
      stories: 1,
      hasWaterTank: true,
    },
    {
      id: 'house-far-w1',
      x: -44.0,
      z: -3.5,
      baseY: 0,
      width: 8.5,
      depth: 8.0,
      height: 3.6,
      rotationY: 0,
      wallColor: '#f0ece1',
      trimColor: '#d6cab8',
      accentColor: '#8f3026',
      roofStyle: 'colonial',
      stories: 2,
      hasWaterTank: true,
    },
    {
      id: 'house-far-e1',
      x: 49.0,
      z: -3.5,
      baseY: 0,
      width: 9.0,
      depth: 8.5,
      height: 3.8,
      rotationY: 0,
      wallColor: '#e37b63',
      trimColor: '#f7f4ec',
      accentColor: '#1f4e79',
      roofStyle: 'colonial',
      stories: 1,
      hasWaterTank: true,
    },
  ];

  // Add front driveways for core street houses
  DRIVEWAYS.push(
    { minX: -25.2, maxX: -20.5, minZ: -5.5, maxZ: -1.5 },
    { minX: -25.2, maxX: -20.5, minZ: -17.5, maxZ: -13.5 },
    { minX: -25.2, maxX: -20.5, minZ: 33.0, maxZ: 37.0 },
    { minX: 27.5, maxX: 32.0, minZ: -6.0, maxZ: -2.0 },
    { minX: 27.5, maxX: 32.0, minZ: 20.5, maxZ: 24.5 },
    { minX: 27.5, maxX: 32.0, minZ: 32.5, maxZ: 36.5 },
  );

  // === PROCEDURAL EXPANDED BAIRRO BLOCKS (PREDOMINANTLY RED CLAY TILE ROOFS) ===
  const forbiddenBairroAreas: RoadRect[] = [
    ...ROADS,
    ...SIDEWALKS,
    CAMPINHO_BOUNDS,
    OPEN_KITE_AREA,
    ...PARK_FIELDS,
    { minX: -48, maxX: -22, minZ: 15, maxZ: 55 }, // West central existing strip
    { minX: 26, maxX: 46, minZ: -25, maxZ: 55 },  // East central existing strip
    { minX: 43.5, maxX: 63.0, minZ: 14.8, maxZ: 30.0 }, // Bairro Bike Shop ("Bicicletaria")
    { minX: -12, maxX: 19, minZ: 45, maxZ: 56 },  // South existing strip
    { minX: -52, maxX: 58, minZ: -26, maxZ: 4 },  // Inner block around Campinho
  ];

  // Street frontage bands across the expanded Bairro
  const streetXRows = [
    { x: -132, rotY: Math.PI / 2, driveDir: 1 },
    { x: -101, rotY: -Math.PI / 2, driveDir: -1 },
    { x: -78, rotY: Math.PI / 2, driveDir: 1 },
    { x: -54, rotY: -Math.PI / 2, driveDir: -1 },
    { x: -29.5, rotY: Math.PI / 2, driveDir: 1 },
    { x: 36.5, rotY: -Math.PI / 2, driveDir: -1 },
    { x: 60.5, rotY: Math.PI / 2, driveDir: 1 },
    { x: 84, rotY: -Math.PI / 2, driveDir: -1 },
    { x: 108, rotY: Math.PI / 2, driveDir: 1 },
    { x: 132, rotY: -Math.PI / 2, driveDir: -1 },
  ];
  const zBands = [-22, -7, 25, 42, 74, 92, 120, 136];

  let bIdx = 0;
  for (const row of streetXRows) {
    for (const bz of zBands) {
      const hx = row.x + (rand() - 0.5) * 1.4;
      const hz = bz + (rand() - 0.5) * 2.2;
      const w = 8.4 + rand() * 3.0;
      const d = 7.8 + rand() * 2.6;
      if (overlapsRect(hx, hz, d / 2, w / 2, forbiddenBairroAreas, 2.2)) {
        continue;
      }
      // Avoid overlapping already placed houses
      let tooClose = false;
      for (let i = 0; i < houses.length; i++) {
        if (Math.hypot(houses[i].x - hx, houses[i].z - hz) < 11.2) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const stories: 1 | 2 = rand() > 0.66 ? 2 : 1;
      const roofRoll = rand();
      // 85% red clay tile colonial roofs matching Bairro reference!
      const roofStyle: RoofStyle = roofRoll < 0.85 ? 'colonial' : 'laje';
      const wallColor = BAIRRO_WALL_PALETTE[Math.floor(rand() * BAIRRO_WALL_PALETTE.length)];
      const trimColor = TRIM_PALETTE[Math.floor(rand() * TRIM_PALETTE.length)];
      const accentColor = ACCENT_PALETTE[Math.floor(rand() * ACCENT_PALETTE.length)];

      houses.push({
        id: `bairro-h-${bIdx++}`,
        x: hx,
        z: hz,
        baseY: 0,
        width: w,
        depth: d,
        height: 3.3 + rand() * 0.65,
        rotationY: row.rotY,
        wallColor,
        trimColor,
        accentColor,
        roofStyle,
        stories,
        hasWaterTank: rand() > 0.45,
        hasBalcony: stories === 2 && rand() > 0.45,
        hasAwning: rand() > 0.84,
      });

      // Add concrete garage driveway apron leading toward the facing street
      if (row.driveDir > 0) {
        DRIVEWAYS.push({
          minX: hx + d * 0.42,
          maxX: hx + d * 0.42 + 4.4,
          minZ: hz - 1.9,
          maxZ: hz + 1.9,
        });
      } else {
        DRIVEWAYS.push({
          minX: hx - d * 0.42 - 4.4,
          maxX: hx - d * 0.42,
          minZ: hz - 1.9,
          maxZ: hz + 1.9,
        });
      }
    }
  }

  // Additional interior block houses along E-W avenues (Avenida dos Coqueiros, Pipas, Horizonte Sul)
  const ewHouseStrips = [
    { z: -46.5, rotY: 0 },
    { z: 74.0, rotY: Math.PI },
    { z: 94.5, rotY: 0 },
    { z: 120.5, rotY: Math.PI },
    { z: 140.0, rotY: 0 },
  ];
  const ewXSlots = [-142, -92, -46, -4, 9, 44, 96, 142];
  for (const strip of ewHouseStrips) {
    for (const bx of ewXSlots) {
      const hx = bx + (rand() - 0.5) * 2.0;
      const hz = strip.z + (rand() - 0.5) * 1.2;
      const w = 8.6 + rand() * 2.6;
      const d = 7.8 + rand() * 2.2;
      if (overlapsRect(hx, hz, w / 2, d / 2, forbiddenBairroAreas, 2.2)) {
        continue;
      }
      let tooClose = false;
      for (let i = 0; i < houses.length; i++) {
        if (Math.hypot(houses[i].x - hx, houses[i].z - hz) < 11.2) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const stories: 1 | 2 = rand() > 0.7 ? 2 : 1;
      houses.push({
        id: `bairro-ew-${bIdx++}`,
        x: hx,
        z: hz,
        baseY: 0,
        width: w,
        depth: d,
        height: 3.35 + rand() * 0.55,
        rotationY: strip.rotY,
        wallColor: BAIRRO_WALL_PALETTE[Math.floor(rand() * BAIRRO_WALL_PALETTE.length)],
        trimColor: TRIM_PALETTE[Math.floor(rand() * TRIM_PALETTE.length)],
        accentColor: ACCENT_PALETTE[Math.floor(rand() * ACCENT_PALETTE.length)],
        roofStyle: rand() < 0.86 ? 'colonial' : 'laje',
        stories,
        hasWaterTank: rand() > 0.5,
        hasBalcony: stories === 2 && rand() > 0.5,
      });
    }
  }

  // === FAVELA ESCADARIAS (CONCRETE STAIRWAYS CUTTING UP THE HILLSIDE) ===
  const rawFavelaStairs = [
    { id: 'fav-stair-w', x: -34, minZ: -378, maxZ: -252 },
    { id: 'fav-stair-c', x: -8, minZ: -386, maxZ: -260 },
    { id: 'fav-stair-e', x: 30, minZ: -372, maxZ: -248 },
    { id: 'fav-stair-ee', x: 64, minZ: -358, maxZ: -255 },
  ];
  for (const rs of rawFavelaStairs) {
    FAVELA_STAIRS.push({
      id: rs.id,
      minX: rs.x - 1.5,
      maxX: rs.x + 1.5,
      minZ: rs.minZ,
      maxZ: rs.maxZ,
      startY: terrainHeightAt(rs.x, rs.maxZ),
      endY: terrainHeightAt(rs.x, rs.minZ),
    });
  }

  // === DISTANT ELEVATED HILLSIDE FAVELA HOUSES + WALKABLE LAJES ===
  // Curated walkable laje anchors (in clearings & overlooks with exterior concrete stairs!)
  const walkableLajeTargets = [
    { x: -11.0, z: -268.0, w: 9.0, d: 8.0, stories: 2 as const, stairDir: 'z_pos_up' as const },
    { x: 14.5, z: -275.0, w: 8.6, d: 7.8, stories: 2 as const, stairDir: 'z_pos_up' as const },
    { x: -24.5, z: -292.0, w: 9.2, d: 8.2, stories: 2 as const, stairDir: 'x_pos_up' as const },
    { x: 18.0, z: -306.0, w: 8.8, d: 8.0, stories: 2 as const, stairDir: 'z_pos_up' as const },
    { x: -4.0, z: -322.0, w: 9.4, d: 8.4, stories: 2 as const, stairDir: 'z_pos_up' as const },
    { x: 38.0, z: -294.0, w: 8.6, d: 7.8, stories: 2 as const, stairDir: 'z_pos_up' as const },
    { x: -46.0, z: -318.0, w: 8.8, d: 8.0, stories: 2 as const, stairDir: 'z_pos_up' as const },
    { x: -16.0, z: -350.0, w: 9.0, d: 8.2, stories: 2 as const, stairDir: 'z_pos_up' as const },
    { x: 22.0, z: -358.0, w: 9.2, d: 8.2, stories: 2 as const, stairDir: 'z_pos_up' as const },
    { x: 2.0, z: -378.0, w: 9.6, d: 8.4, stories: 2 as const, stairDir: 'z_pos_up' as const },
  ];

  walkableLajeTargets.forEach((wl, idx) => {
    const storyH = 3.2;
    const baseY = terrainHeightAt(wl.x, wl.z) - 0.55;
    const roofSlabTop = baseY + storyH * wl.stories + 0.42;

    houses.push({
      id: `favela-laje-${idx}`,
      x: wl.x,
      z: wl.z,
      baseY,
      width: wl.w,
      depth: wl.d,
      height: storyH,
      rotationY: 0,
      wallColor: idx % 2 === 0 ? '#b95c48' : FAVELA_WALL_PALETTE[(idx + 1) % FAVELA_WALL_PALETTE.length],
      trimColor: '#e4dfd3',
      accentColor: ACCENT_PALETTE[idx % ACCENT_PALETTE.length],
      roofStyle: 'laje',
      stories: wl.stories,
      hasWaterTank: false, // Keep rooftop spacious for player & bots
      isBrickExposed: idx % 2 === 0,
      isWalkableLaje: true,
    });

    const halfX = wl.w / 2;
    const halfZ = wl.d / 2;
    if (wl.stairDir === 'z_pos_up') {
      const stairMinZ = wl.z + halfZ;
      const stairMaxZ = wl.z + halfZ + 7.4;
      WALKABLE_LAJES.push({
        houseId: `favela-laje-${idx}`,
        minX: wl.x - halfX - 0.15,
        maxX: wl.x + halfX + 0.15,
        minZ: wl.z - halfZ - 0.15,
        maxZ: wl.z + halfZ + 0.15,
        floorY: roofSlabTop,
        stairMinX: wl.x - 1.15,
        stairMaxX: wl.x + 1.15,
        stairMinZ,
        stairMaxZ,
        stairStartY: terrainHeightAt(wl.x, stairMaxZ),
        stairDir: 'z_neg_up',
      });
    } else {
      const stairMinX = wl.x + halfX;
      const stairMaxX = wl.x + halfX + 7.4;
      WALKABLE_LAJES.push({
        houseId: `favela-laje-${idx}`,
        minX: wl.x - halfX - 0.15,
        maxX: wl.x + halfX + 0.15,
        minZ: wl.z - halfZ - 0.15,
        maxZ: wl.z + halfZ + 0.15,
        floorY: roofSlabTop,
        stairMinX,
        stairMaxX,
        stairMinZ: wl.z - 1.15,
        stairMaxZ: wl.z + 1.15,
        stairStartY: terrainHeightAt(stairMaxX, wl.z),
        stairDir: 'x_neg_up',
      });
    }
  });

  // Dense multi-tier Favela hillside houses across z in [-398, -234], x in [-112, 112]
  const favelaRowZs = [
    -236, -248, -260, -272, -284, -296, -308, -320, -332, -344, -356, -368, -380, -392,
  ];
  let favIdx = 0;

  for (const fz of favelaRowZs) {
    const tWidth = smoothstep(-230, -385, fz);
    const maxSpanX = 76 + tWidth * 30;
    for (let fx = -maxSpanX; fx <= maxSpanX; fx += 9.5) {
      const hx = fx + (rand() - 0.5) * 2.1;
      const hz = fz + (rand() - 0.5) * 1.9;

      // Clear Favela main serpentine road corridor
      if (Math.abs(hx - favelaRoadCenterX(hz)) < 7.6) continue;

      // Clear Favela Shop footprint & Favela Entrance Plaza
      if (
        hx > FAVELA_SHOP_BOUNDS.minX - 5.2 &&
        hx < FAVELA_SHOP_BOUNDS.maxX + 5.2 &&
        hz > FAVELA_SHOP_BOUNDS.minZ - 5.2 &&
        hz < FAVELA_SHOP_BOUNDS.maxZ + 5.2
      ) {
        continue;
      }
      if (
        hx > FAVELA_PLAZA_BOUNDS.minX - 3.5 &&
        hx < FAVELA_PLAZA_BOUNDS.maxX + 3.5 &&
        hz > FAVELA_PLAZA_BOUNDS.minZ - 3.5 &&
        hz < FAVELA_PLAZA_BOUNDS.maxZ + 3.5
      ) {
        continue;
      }

      // Clear Escadaria stairways & viela corridors
      let hitsStairOrViela = false;
      for (const st of FAVELA_STAIRS) {
        if (hx > st.minX - 4.2 && hx < st.maxX + 4.2 && hz > st.minZ - 3.0 && hz < st.maxZ + 3.0) {
          hitsStairOrViela = true;
          break;
        }
      }
      if (hitsStairOrViela) continue;
      // Leave horizontal vielas (alleys) every ~38m in Z so cross-hill navigation is open
      if (Math.abs((hz + 286) % 38) < 2.2) continue;

      // Clear walkable lajes & their exterior staircases
      let hitsLaje = false;
      for (const wl of WALKABLE_LAJES) {
        if (
          (hx > wl.minX - 4.5 && hx < wl.maxX + 4.5 && hz > wl.minZ - 4.5 && hz < wl.maxZ + 4.5) ||
          (hx > wl.stairMinX - 3.6 &&
            hx < wl.stairMaxX + 3.6 &&
            hz > wl.stairMinZ - 3.6 &&
            hz < wl.stairMaxZ + 3.6)
        ) {
          hitsLaje = true;
          break;
        }
      }
      if (hitsLaje) continue;

      // Keep 20% sparse openings so Favela feels organic with backyards & alleys
      if (rand() < 0.16) continue;

      const baseY = terrainHeightAt(hx, hz) - 0.7;
      const w = 5.6 + rand() * 2.5;
      const d = 5.2 + rand() * 2.3;
      const storyRoll = rand();
      const stories: 1 | 2 | 3 = storyRoll > 0.78 ? 3 : storyRoll > 0.34 ? 2 : 1;
      const isBrick = rand() > 0.45; // Heavy exposed brick look matching Favela reference
      const wallColor = isBrick
        ? '#b55f48'
        : FAVELA_WALL_PALETTE[Math.floor(rand() * FAVELA_WALL_PALETTE.length)];
      const trimColor = TRIM_PALETTE[Math.floor(rand() * TRIM_PALETTE.length)];
      const accentColor = ACCENT_PALETTE[Math.floor(rand() * ACCENT_PALETTE.length)];
      const roofRoll = rand();
      const roofStyle: RoofStyle =
        roofRoll > 0.45 ? 'laje' : roofRoll > 0.16 ? 'brasilit' : 'colonial';

      houses.push({
        id: `favela-h-${favIdx++}`,
        x: hx,
        z: hz,
        baseY,
        width: w,
        depth: d,
        height: 2.9 + rand() * 0.5,
        rotationY: (rand() - 0.5) * 0.22,
        wallColor,
        trimColor,
        accentColor,
        roofStyle,
        stories,
        hasWaterTank: roofStyle === 'laje' || rand() > 0.45,
        hasBalcony: stories >= 2 && rand() > 0.55,
        isBrickExposed: isBrick,
      });
    }
  }

  // === UTILITY POLES & DENSE POWER WIRES (BAIRRO + CLIMB + FAVELA) ===
  const poles: PoleSpec[] = [
    // Core Rua Principal poles (preserved IDs & layout)
    { id: 'p-n1', x: -34, z: 3.8, rotationY: 0 },
    { id: 'p-n2', x: -11.4, z: 3.8, rotationY: 0, hasTransformer: true },
    { id: 'p-n3', x: 8.0, z: 3.8, rotationY: 0 },
    { id: 'p-n4', x: 28.5, z: 3.8, rotationY: 0 },
    { id: 'p-n5', x: 48.0, z: 3.8, rotationY: 0 },
    { id: 'p-s1', x: -21.8, z: 16.0, rotationY: Math.PI },
    { id: 'p-s2', x: -2.0, z: 16.0, rotationY: Math.PI },
    { id: 'p-s3', x: 19.2, z: 16.0, rotationY: Math.PI, hasTransformer: true },
    { id: 'p-s4', x: 39.0, z: 16.0, rotationY: Math.PI },
    { id: 'p-w1', x: -21.8, z: -12.0, rotationY: Math.PI / 2 },
    { id: 'p-w2', x: -21.8, z: -26.0, rotationY: Math.PI / 2 },
    { id: 'p-w3', x: -21.8, z: 36.0, rotationY: Math.PI / 2 },
    { id: 'p-e1', x: 28.5, z: 26.0, rotationY: -Math.PI / 2 },
    { id: 'p-e2', x: 28.5, z: -14.0, rotationY: -Math.PI / 2 },
  ];

  const wireLinks: Array<[string, string]> = [
    ['p-n1', 'p-n2'],
    ['p-n2', 'p-n3'],
    ['p-n3', 'p-n4'],
    ['p-n4', 'p-n5'],
    ['p-s1', 'p-s2'],
    ['p-s2', 'p-s3'],
    ['p-s3', 'p-s4'],
    ['p-w2', 'p-w1'],
    ['p-w1', 'p-n2'],
    ['p-s1', 'p-w3'],
    ['p-n4', 'p-e1'],
    ['p-e2', 'p-n4'],
    ['p-n2', 'p-s1'],
  ];

  // Outer Bairro pole network along main avenues (split around core Rua Principal poles)
  const bairroPoleLines = [
    { z: 3.8, xs: [-140, -104, -72, -52], prefix: 'bp-rpw', linkEndTo: 'p-n1' },
    { z: 3.8, xs: [82, 114, 144], prefix: 'bp-rpe', linkStartFrom: 'p-n5' },
    { z: 55.2, xs: [-136, -98, -60, -21.8, 18.8, 56, 94, 134], prefix: 'bp-aq' },
    { z: 102.2, xs: [-132, -94, -56, -21.8, 18.8, 58, 98, 136], prefix: 'bp-pp' },
    { z: -39.5, xs: [-130, -90, -52, -21.8, 18.8, 56, 96, 132], prefix: 'bp-cn' },
  ];
  for (const line of bairroPoleLines) {
    let prevId: string | null = 'linkStartFrom' in line && line.linkStartFrom ? line.linkStartFrom : null;
    line.xs.forEach((px, i) => {
      const id = `${line.prefix}-${i}`;
      poles.push({
        id,
        x: px,
        z: line.z,
        rotationY: 0,
        hasTransformer: i % 4 === 2,
      });
      if (prevId) wireLinks.push([prevId, id]);
      prevId = id;
    });
    if ('linkEndTo' in line && line.linkEndTo && prevId) {
      wireLinks.push([prevId, line.linkEndTo]);
    }
  }

  // Climbing Road poles leading from Bairro up to Favela
  let prevClimbId = 'p-w2';
  for (let z = -54; z >= -220; z -= 26) {
    const id = `cp-${Math.abs(z)}`;
    const px = climbingRoadCenterX(z) - 5.2;
    poles.push({ id, x: px, z, rotationY: Math.PI / 2, hasTransformer: z === -132 });
    wireLinks.push([prevClimbId, id]);
    prevClimbId = id;
  }

  // Favela main street & dense overhead crisscrossing wires
  let prevFavId = prevClimbId;
  for (let z = -234; z >= -394; z -= 20) {
    const idL = `fp-l-${Math.abs(z)}`;
    const idR = `fp-r-${Math.abs(z)}`;
    const cx = favelaRoadCenterX(z);
    poles.push({ id: idL, x: cx - 5.2, z, rotationY: Math.PI / 2, hasTransformer: z === -274 });
    poles.push({ id: idR, x: cx + 5.2, z, rotationY: -Math.PI / 2, hasTransformer: z === -354 });
    wireLinks.push([prevFavId, idL]);
    wireLinks.push([idL, idR]);
    prevFavId = idL;
  }

  // Additional side Favela poles for authentic overhead wire mesh
  const favSidePoles = [
    { id: 'fps-1', x: -38, z: -268 },
    { id: 'fps-2', x: -42, z: -308 },
    { id: 'fps-3', x: -46, z: -348 },
    { id: 'fps-4', x: 38, z: -266 },
    { id: 'fps-5', x: 44, z: -306 },
    { id: 'fps-6', x: 40, z: -348 },
  ];
  favSidePoles.forEach((p) => poles.push({ ...p, rotationY: 0 }));
  wireLinks.push(
    ['fps-1', 'fp-l-274'],
    ['fps-1', 'fps-2'],
    ['fps-2', 'fp-l-314'],
    ['fps-2', 'fps-3'],
    ['fps-3', 'fp-l-354'],
    ['fps-4', 'fp-r-274'],
    ['fps-4', 'fps-5'],
    ['fps-5', 'fp-r-314'],
    ['fps-5', 'fps-6'],
    ['fps-6', 'fp-r-354'],
  );

  // === TREES (BAIRRO PARKS, SIDEWALKS, VALLEY & MOUNTAIN LOWER SLOPES) ===
  const trees: TreeSpec[] = [
    // Open kite area & Campinho edges (preserved)
    { id: 't-1', x: -8.5, z: 29.0, kind: 'mango', scale: 1.05, rotationY: 0.4 },
    { id: 't-2', x: -8.5, z: 42.0, kind: 'palm', scale: 1.15, rotationY: 1.1 },
    { id: 't-3', x: 16.5, z: 26.5, kind: 'palm', scale: 1.05, rotationY: 2.3 },
    { id: 't-4', x: 16.0, z: 42.5, kind: 'ipe', scale: 1.0, rotationY: 0.8 },
    { id: 't-5', x: -10.8, z: -21.0, kind: 'mango', scale: 1.1, rotationY: 1.7 },
    { id: 't-6', x: 18.8, z: -21.0, kind: 'palm', scale: 1.2, rotationY: 0.5 },
    { id: 't-7', x: 18.8, z: 1.2, kind: 'ipe', scale: 0.95, rotationY: 2.8 },
    { id: 't-8', x: -24.5, z: 1.5, kind: 'palm', scale: 1.0, rotationY: 1.2 },
    { id: 't-9', x: -37.0, z: 18.5, kind: 'mango', scale: 1.15, rotationY: 2.0 },
    { id: 't-10', x: 43.0, z: 19.0, kind: 'mango', scale: 1.1, rotationY: 0.9 },
    { id: 't-11', x: 43.5, z: 2.0, kind: 'palm', scale: 1.15, rotationY: 1.9 },
    { id: 't-12', x: -36.5, z: -22.0, kind: 'ipe', scale: 1.05, rotationY: 0.3 },
    { id: 't-13', x: 43.0, z: -22.5, kind: 'mango', scale: 1.0, rotationY: 2.5 },
    { id: 't-14', x: -15.0, z: 51.0, kind: 'palm', scale: 1.25, rotationY: 1.4 },
    { id: 't-15', x: 24.5, z: 50.0, kind: 'mango', scale: 1.05, rotationY: 0.6 },
  ];

  // Expand Bairro park & sidewalk trees
  const extraTreePoints: Array<{ x: number; z: number; kind: TreeSpec['kind']; scale: number }> = [
    // Parque Oeste
    { x: -102, z: -24, kind: 'mango', scale: 1.2 },
    { x: -77, z: -24, kind: 'ipe', scale: 1.1 },
    { x: -102, z: -3, kind: 'palm', scale: 1.25 },
    { x: -77, z: -3, kind: 'mango', scale: 1.1 },
    // Parque Leste
    { x: 83, z: -24, kind: 'palm', scale: 1.2 },
    { x: 109, z: -24, kind: 'mango', scale: 1.15 },
    { x: 83, z: -3, kind: 'ipe', scale: 1.05 },
    { x: 109, z: -3, kind: 'palm', scale: 1.15 },
    // Praça dos Coqueiros
    { x: -55, z: 72, kind: 'palm', scale: 1.25 },
    { x: -30, z: 72, kind: 'palm', scale: 1.15 },
    { x: -55, z: 95, kind: 'palm', scale: 1.2 },
    { x: -30, z: 95, kind: 'ipe', scale: 1.05 },
    // Campo do Sol
    { x: 33, z: 72, kind: 'mango', scale: 1.15 },
    { x: 62, z: 72, kind: 'palm', scale: 1.2 },
    { x: 62, z: 96, kind: 'mango', scale: 1.1 },
    // Lote da Ventania
    { x: -7, z: 118, kind: 'ipe', scale: 1.05 },
    { x: 15, z: 141, kind: 'palm', scale: 1.2 },
    { x: -7, z: 141, kind: 'mango', scale: 1.1 },
  ];

  // Valley & Favela green fringe + lush lower mountain slopes
  for (let i = 0; i < 64; i++) {
    const kindRoll = rand();
    const kind: TreeSpec['kind'] = kindRoll < 0.55 ? 'mango' : kindRoll < 0.8 ? 'palm' : 'ipe';
    let tx: number;
    let tz: number;
    if (i < 38) {
      // Open green valley between Bairro & Favela (keep road & central stairway clear)
      tx = (rand() - 0.5) * 260;
      tz = -56 - rand() * 162;
      if (Math.abs(tx - climbingRoadCenterX(tz)) < 11) continue;
      if (Math.abs(tx) < 8) continue;
    } else {
      // Lush green flanks & lower foothills of the mountain behind/beside Favela
      const side = i % 2 === 0 ? -1 : 1;
      tx = side * (88 + rand() * 90);
      tz = -235 - rand() * 175;
    }
    extraTreePoints.push({ x: tx, z: tz, kind, scale: 0.95 + rand() * 0.45 });
  }

  extraTreePoints.forEach((pt, idx) => {
    trees.push({
      id: `t-exp-${idx}`,
      x: pt.x,
      z: pt.z,
      kind: pt.kind,
      scale: pt.scale,
      rotationY: rand() * Math.PI * 2,
    });
  });

  // === BUILD COLLIDERS ===
  const boxColliders: BoxCollider[] = [];
  const cylinderColliders: CylinderCollider[] = [];

  for (const h of houses) {
    if (h.id === 'house-w3-shop') {
      continue; // Replaced by walkable Bairro shop colliders
    }
    const isRotated90 = Math.abs(Math.sin(h.rotationY)) > 0.7;
    const halfX = (isRotated90 ? h.depth : h.width) / 2;
    const halfZ = (isRotated90 ? h.width : h.depth) / 2;

    if (h.isWalkableLaje) {
      const deck = WALKABLE_LAJES.find((d) => d.houseId === h.id);
      const bodyTopY = deck ? deck.floorY : h.baseY + h.height * h.stories + 0.42;
      // Solid house volume stopping strictly at rooftop floorY so standing on top works cleanly!
      boxColliders.push({
        id: `col-${h.id}`,
        minX: h.x - halfX,
        maxX: h.x + halfX,
        minZ: h.z - halfZ,
        maxZ: h.z + halfZ,
        minY: h.baseY,
        maxY: bodyTopY,
      });
      // Thin parapet guard rails around rooftop edges (leaving stair entry open)
      const pTop = bodyTopY + 0.62;
      const openFrontZ = deck ? deck.stairDir === 'z_neg_up' : true;
      boxColliders.push(
        {
          id: `col-${h.id}-pN`,
          minX: h.x - halfX,
          maxX: h.x + halfX,
          minZ: h.z - halfZ,
          maxZ: h.z - halfZ + 0.22,
          minY: bodyTopY,
          maxY: pTop,
        },
        {
          id: `col-${h.id}-pW`,
          minX: h.x - halfX,
          maxX: h.x - halfX + 0.22,
          minZ: h.z - halfZ,
          maxZ: h.z + halfZ,
          minY: bodyTopY,
          maxY: pTop,
        },
      );
      if (openFrontZ) {
        boxColliders.push({
          id: `col-${h.id}-pE`,
          minX: h.x + halfX - 0.22,
          maxX: h.x + halfX,
          minZ: h.z - halfZ,
          maxZ: h.z + halfZ,
          minY: bodyTopY,
          maxY: pTop,
        });
      } else {
        boxColliders.push({
          id: `col-${h.id}-pS`,
          minX: h.x - halfX,
          maxX: h.x + halfX,
          minZ: h.z + halfZ - 0.22,
          maxZ: h.z + halfZ,
          minY: bodyTopY,
          maxY: pTop,
        });
      }
      continue;
    }

    const totalH = h.height * h.stories + 1.2;
    boxColliders.push({
      id: `col-${h.id}`,
      minX: h.x - halfX,
      maxX: h.x + halfX,
      minZ: h.z - halfZ,
      maxZ: h.z + halfZ,
      minY: h.baseY,
      maxY: h.baseY + totalH,
    });
  }

  // Bairro & Favela kite shops + Bairro Bike Shop
  boxColliders.push(...getShopColliders(), ...getBikeShopColliders());

  // Goalpost colliders on Campinho
  const goalPostPositions = [
    { id: 'gp-l1', x: -9.0, z: -13.1 },
    { id: 'gp-l2', x: -9.0, z: -7.9 },
    { id: 'gp-r1', x: 17.0, z: -13.1 },
    { id: 'gp-r2', x: 17.0, z: -7.9 },
  ];
  for (const gp of goalPostPositions) {
    cylinderColliders.push({
      id: gp.id,
      x: gp.x,
      z: gp.z,
      radius: 0.16,
      minY: 0,
      maxY: 2.4,
    });
  }

  // Wooden benches
  boxColliders.push(
    {
      id: 'bench-campinho',
      minX: 1.5,
      maxX: 6.5,
      minZ: -0.6,
      maxZ: 0.4,
      minY: 0,
      maxY: 0.9,
    },
    {
      id: 'bench-kite-1',
      minX: -6.5,
      maxX: -2.5,
      minZ: 21.5,
      maxZ: 22.5,
      minY: 0,
      maxY: 0.9,
    },
    {
      id: 'bench-kite-2',
      minX: 10.5,
      maxX: 14.5,
      minZ: 21.5,
      maxZ: 22.5,
      minY: 0,
      maxY: 0.9,
    },
  );

  // Utility poles
  for (const p of poles) {
    const py = surfaceHeightAt(p.x, p.z);
    cylinderColliders.push({
      id: `col-${p.id}`,
      x: p.x,
      z: p.z,
      radius: 0.24,
      minY: py,
      maxY: py + 9.0,
    });
  }

  // Tree trunks
  for (const t of trees) {
    const ty = surfaceHeightAt(t.x, t.z);
    cylinderColliders.push({
      id: `col-${t.id}`,
      x: t.x,
      z: t.z,
      radius: (t.kind === 'palm' ? 0.28 : 0.42) * t.scale,
      minY: ty,
      maxY: ty + 4.5 * t.scale,
    });
  }

  return {
    houses,
    trees,
    poles,
    wireLinks,
    boxColliders,
    cylinderColliders,
  };
}

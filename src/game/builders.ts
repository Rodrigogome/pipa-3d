import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';
import type { HouseSpec, PoleSpec, TreeSpec } from './types';
import { surfaceHeightAt } from './worldLayout';

export interface SharedBuilderResources {
  textures: ProceduralTextureSet;
  concreteMat: THREE.MeshStandardMaterial;
  darkSteelMat: THREE.MeshStandardMaterial;
  whiteSteelMat: THREE.MeshStandardMaterial;
  ceramicMat: THREE.MeshStandardMaterial;
  lampBulbMat: THREE.MeshStandardMaterial;
  waterTankBlueMat: THREE.MeshStandardMaterial;
  clayTileMat: THREE.MeshStandardMaterial;
  brasilitMat: THREE.MeshStandardMaterial;
  brickWallMat: THREE.MeshStandardMaterial;
  glassWindowMat: THREE.MeshStandardMaterial;
  woodBenchMat: THREE.MeshStandardMaterial;
  barkMat: THREE.MeshStandardMaterial;
  palmTrunkMat: THREE.MeshStandardMaterial;
  contactShadowGeo: THREE.PlaneGeometry;
  contactShadowMat: THREE.MeshBasicMaterial;
  wallMats: Map<string, THREE.MeshStandardMaterial>;
  accentMats: Map<string, THREE.MeshStandardMaterial>;
  unitBoxGeo: THREE.BoxGeometry;
  poleGeo: THREE.CylinderGeometry;
  tankBodyGeo: THREE.LatheGeometry;
  dispose: () => void;
}

export function createSharedResources(textures: ProceduralTextureSet): SharedBuilderResources {
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0xbcb5a8,
    roughness: 0.88,
    metalness: 0.04,
    bumpMap: textures.plasterBump,
    bumpScale: 0.036,
  });

  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x2c343d,
    roughness: 0.35,
    metalness: 0.78,
  });

  const whiteSteelMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.32,
    metalness: 0.65,
  });

  const ceramicMat = new THREE.MeshStandardMaterial({
    color: 0xe6dfd3,
    roughness: 0.22,
    metalness: 0.05,
  });

  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff6d8,
    emissive: 0xffd782,
    emissiveIntensity: 0.45,
    roughness: 0.2,
    metalness: 0.1,
  });

  const waterTankBlueMat = new THREE.MeshStandardMaterial({
    color: 0x1e6bb8,
    roughness: 0.32,
    metalness: 0.08,
  });

  const clayTileMat = new THREE.MeshStandardMaterial({
    color: 0xba5736,
    roughness: 0.72,
    metalness: 0.05,
    bumpMap: textures.corrugatedBump,
    bumpScale: 0.075,
  });

  const brasilitMat = new THREE.MeshStandardMaterial({
    color: 0x8f959a,
    roughness: 0.58,
    metalness: 0.20,
    bumpMap: textures.corrugatedBump,
    bumpScale: 0.09,
  });

  const brickWallMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.brickMap,
    roughness: 0.86,
    metalness: 0.02,
    bumpMap: textures.plasterBump,
    bumpScale: 0.045,
  });

  const glassWindowMat = new THREE.MeshStandardMaterial({
    color: 0x26445e,
    roughness: 0.08,
    metalness: 0.38,
    envMapIntensity: 1.35,
  });

  const woodBenchMat = new THREE.MeshStandardMaterial({
    color: 0x8b5a34,
    roughness: 0.82,
    metalness: 0.02,
  });

  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x5c432c,
    roughness: 0.92,
    metalness: 0.0,
  });

  const palmTrunkMat = new THREE.MeshStandardMaterial({
    color: 0x7c644c,
    roughness: 0.88,
    metalness: 0.0,
  });

  const contactShadowGeo = new THREE.PlaneGeometry(1, 1);
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });

  const wallMats = new Map<string, THREE.MeshStandardMaterial>();
  const accentMats = new Map<string, THREE.MeshStandardMaterial>();

  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  const poleGeo = new THREE.CylinderGeometry(0.11, 0.18, 8.6, 10);

  // Lathed Fortlev-style Caixa d'Água profile
  const tankPoints = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.56, 0.0),
    new THREE.Vector2(0.60, 0.25),
    new THREE.Vector2(0.58, 0.30),
    new THREE.Vector2(0.64, 0.72),
    new THREE.Vector2(0.68, 0.85),
    new THREE.Vector2(0.68, 0.92),
    new THREE.Vector2(0.52, 0.98),
    new THREE.Vector2(0.52, 1.06),
    new THREE.Vector2(0.0, 1.08),
  ];
  const tankBodyGeo = new THREE.LatheGeometry(tankPoints, 14);

  return {
    textures,
    concreteMat,
    darkSteelMat,
    whiteSteelMat,
    ceramicMat,
    lampBulbMat,
    waterTankBlueMat,
    clayTileMat,
    brasilitMat,
    brickWallMat,
    glassWindowMat,
    woodBenchMat,
    barkMat,
    palmTrunkMat,
    contactShadowGeo,
    contactShadowMat,
    wallMats,
    accentMats,
    unitBoxGeo,
    poleGeo,
    tankBodyGeo,
    dispose: () => {
      concreteMat.dispose();
      darkSteelMat.dispose();
      whiteSteelMat.dispose();
      ceramicMat.dispose();
      lampBulbMat.dispose();
      waterTankBlueMat.dispose();
      clayTileMat.dispose();
      brasilitMat.dispose();
      brickWallMat.dispose();
      glassWindowMat.dispose();
      woodBenchMat.dispose();
      barkMat.dispose();
      palmTrunkMat.dispose();
      contactShadowGeo.dispose();
      contactShadowMat.dispose();
      wallMats.forEach((m) => m.dispose());
      accentMats.forEach((m) => m.dispose());
      unitBoxGeo.dispose();
      poleGeo.dispose();
      tankBodyGeo.dispose();
    },
  };
}

function getWallMat(res: SharedBuilderResources, hex: string): THREE.MeshStandardMaterial {
  let mat = res.wallMats.get(hex);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      color: hex,
      roughness: 0.86,
      metalness: 0.03,
      bumpMap: res.textures.plasterBump,
      bumpScale: 0.025,
    });
    res.wallMats.set(hex, mat);
  }
  return mat;
}

function getAccentMat(res: SharedBuilderResources, hex: string): THREE.MeshStandardMaterial {
  let mat = res.accentMats.get(hex);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      color: hex,
      roughness: 0.45,
      metalness: 0.25,
    });
    res.accentMats.set(hex, mat);
  }
  return mat;
}

/**
 * Composite 7-12 part Brazilian House Group (plinth, main facade, trim/windows, metal gate,
 * pitched/laje roof, balcony, blue caixa d'água, optional shop sign & awning).
 */
export function buildBrazilianHouse(
  spec: HouseSpec,
  res: SharedBuilderResources,
  castShadows: boolean,
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(spec.x, spec.baseY, spec.z);
  group.rotation.y = spec.rotationY;

  const w = spec.width;
  const d = spec.depth;
  const storyH = spec.height;
  const totalH = storyH * spec.stories;

  const wallMat = spec.isBrickExposed ? res.brickWallMat : getWallMat(res, spec.wallColor);
  const trimMat = getWallMat(res, spec.trimColor);
  const accentMat = getAccentMat(res, spec.accentColor);

  // 1. Concrete Foundation Plinth (alicerce) — prevents floating on slopes
  const plinth = new THREE.Mesh(res.unitBoxGeo, res.concreteMat);
  plinth.scale.set(w + 0.24, 0.9, d + 0.24);
  plinth.position.y = 0.05; // extends down to -0.40 inside terrain
  plinth.receiveShadow = true;
  plinth.castShadow = castShadows;
  group.add(plinth);

  // 2. Primary Body Volume
  const body = new THREE.Mesh(res.unitBoxGeo, wallMat);
  body.scale.set(w, totalH, d);
  body.position.y = totalH / 2 + 0.2;
  body.castShadow = castShadows;
  body.receiveShadow = true;
  group.add(body);

  // 3. Corner Concrete Pillars & Laje Floor Band
  const band = new THREE.Mesh(res.unitBoxGeo, res.concreteMat);
  band.scale.set(w + 0.14, 0.22, d + 0.14);
  band.position.y = storyH + 0.2;
  band.castShadow = castShadows;
  group.add(band);

  // 4. Front Gate / Doorway (Portão de Ferro) on +Z front face
  const gateW = spec.isShop ? w * 0.45 : 1.75;
  const gateH = 2.25;
  const gateFrame = new THREE.Mesh(res.unitBoxGeo, trimMat);
  gateFrame.scale.set(gateW + 0.22, gateH + 0.14, 0.14);
  gateFrame.position.set(-w * 0.22, gateH / 2 + 0.2, d / 2 + 0.04);
  group.add(gateFrame);

  const gatePanel = new THREE.Mesh(res.unitBoxGeo, accentMat);
  gatePanel.scale.set(gateW, gateH, 0.10);
  gatePanel.position.set(-w * 0.22, gateH / 2 + 0.2, d / 2 + 0.09);
  group.add(gatePanel);

  // 5. Recessed Windows with Frames (ground + optional 2nd floor)
  for (let s = 0; s < spec.stories; s++) {
    const wy = s * storyH + storyH * 0.56 + 0.2;
    const winPositions = s === 0 ? [w * 0.24] : [-w * 0.25, w * 0.24];
    for (const wx of winPositions) {
      const frame = new THREE.Mesh(res.unitBoxGeo, trimMat);
      frame.scale.set(1.38, 1.08, 0.14);
      frame.position.set(wx, wy, d / 2 + 0.03);
      group.add(frame);

      const pane = new THREE.Mesh(res.unitBoxGeo, res.glassWindowMat);
      pane.scale.set(1.16, 0.86, 0.10);
      pane.position.set(wx, wy, d / 2 + 0.08);
      group.add(pane);
    }

    // Side windows for depth when viewed from street
    const sideWin = new THREE.Mesh(res.unitBoxGeo, res.glassWindowMat);
    sideWin.scale.set(0.12, 0.9, 1.2);
    sideWin.position.set(w / 2 + 0.03, wy, 0);
    group.add(sideWin);
  }

  // 6. Roof Structure (Laje / Colonial Pitched / Corrugated Brasilit)
  const roofY = totalH + 0.2;
  if (spec.roofStyle === 'laje') {
    const slab = new THREE.Mesh(res.unitBoxGeo, res.concreteMat);
    slab.scale.set(w + 0.36, 0.22, d + 0.36);
    slab.position.y = roofY + 0.11;
    slab.castShadow = castShadows;
    slab.receiveShadow = true;
    group.add(slab);

    // Low brick/concrete parapet walls around laje
    const parapetH = 0.55;
    const pFront = new THREE.Mesh(res.unitBoxGeo, wallMat);
    pFront.scale.set(w + 0.2, parapetH, 0.16);
    pFront.position.set(0, roofY + 0.22 + parapetH / 2, d / 2);
    group.add(pFront);

    const pBack = new THREE.Mesh(res.unitBoxGeo, wallMat);
    pBack.scale.set(w + 0.2, parapetH, 0.16);
    pBack.position.set(0, roofY + 0.22 + parapetH / 2, -d / 2);
    group.add(pBack);

    const pLeft = new THREE.Mesh(res.unitBoxGeo, wallMat);
    pLeft.scale.set(0.16, parapetH, d);
    pLeft.position.set(-w / 2, roofY + 0.22 + parapetH / 2, 0);
    group.add(pLeft);

    const pRight = new THREE.Mesh(res.unitBoxGeo, wallMat);
    pRight.scale.set(0.16, parapetH, d);
    pRight.position.set(w / 2, roofY + 0.22 + parapetH / 2, 0);
    group.add(pRight);
  } else if (spec.roofStyle === 'colonial') {
    // Two pitched clay-tile roof slopes + ridge beam
    const slopeAngle = 0.34;
    const slopeHalfD = (d / 2 + 0.55) / Math.cos(slopeAngle);
    const roofPeak = Math.tan(slopeAngle) * (d / 2 + 0.3);

    const frontSlope = new THREE.Mesh(res.unitBoxGeo, res.clayTileMat);
    frontSlope.scale.set(w + 0.7, 0.16, slopeHalfD);
    frontSlope.position.set(0, roofY + roofPeak * 0.5, (d / 4 + 0.15));
    frontSlope.rotation.x = slopeAngle;
    frontSlope.castShadow = castShadows;
    frontSlope.receiveShadow = true;
    group.add(frontSlope);

    const backSlope = new THREE.Mesh(res.unitBoxGeo, res.clayTileMat);
    backSlope.scale.set(w + 0.7, 0.16, slopeHalfD);
    backSlope.position.set(0, roofY + roofPeak * 0.5, -(d / 4 + 0.15));
    backSlope.rotation.x = -slopeAngle;
    backSlope.castShadow = castShadows;
    backSlope.receiveShadow = true;
    group.add(backSlope);

    const ridge = new THREE.Mesh(res.unitBoxGeo, res.concreteMat);
    ridge.scale.set(w + 0.74, 0.2, 0.26);
    ridge.position.set(0, roofY + roofPeak + 0.02, 0);
    group.add(ridge);
  } else {
    // Slanted single-pitch Brasilit roof
    const slab = new THREE.Mesh(res.unitBoxGeo, res.brasilitMat);
    slab.scale.set(w + 0.6, 0.1, d + 0.7);
    slab.position.set(0, roofY + 0.28, 0);
    slab.rotation.x = 0.14;
    slab.castShadow = castShadows;
    slab.receiveShadow = true;
    group.add(slab);
  }

  // 7. Optional Upper-Floor Balcony (sacada com grade metálica)
  if (spec.hasBalcony && spec.stories >= 2) {
    const balcFloor = new THREE.Mesh(res.unitBoxGeo, res.concreteMat);
    balcFloor.scale.set(w * 0.52, 0.16, 1.15);
    balcFloor.position.set(w * 0.18, storyH + 0.2, d / 2 + 0.55);
    balcFloor.castShadow = castShadows;
    group.add(balcFloor);

    const railTop = new THREE.Mesh(res.unitBoxGeo, res.darkSteelMat);
    railTop.scale.set(w * 0.52, 0.08, 0.08);
    railTop.position.set(w * 0.18, storyH + 1.1, d / 2 + 1.08);
    group.add(railTop);
  }

  // 8. Optional Shop Awning & Painted Sign (Mercearia & Pipas do Seu Zé)
  if (spec.hasAwning || spec.isShop) {
    const awning = new THREE.Mesh(res.unitBoxGeo, accentMat);
    awning.scale.set(w * 0.78, 0.1, 1.35);
    awning.position.set(0, 2.85, d / 2 + 0.62);
    awning.rotation.x = 0.24;
    awning.castShadow = castShadows;
    group.add(awning);
  }

  if (spec.isShop) {
    const signGeo = new THREE.PlaneGeometry(4.6, 1.4);
    const signMat = new THREE.MeshStandardMaterial({
      map: res.textures.shopSignMap,
      roughness: 0.45,
      metalness: 0.05,
    });
    const signMesh = new THREE.Mesh(signGeo, signMat);
    signMesh.position.set(0, storyH + 0.55, d / 2 + 0.12);
    group.add(signMesh);
  }

  // 9. Iconic Blue Water Tank (Caixa d'Água) on Roof
  if (spec.hasWaterTank) {
    const tankBaseY =
      spec.roofStyle === 'laje'
        ? roofY + 0.22
        : roofY + (spec.roofStyle === 'colonial' ? 0.65 : 0.32);

    const stand = new THREE.Mesh(res.unitBoxGeo, res.concreteMat);
    stand.scale.set(1.25, 0.55, 1.25);
    stand.position.set(-w * 0.22, tankBaseY + 0.27, -d * 0.18);
    group.add(stand);

    const tank = new THREE.Mesh(res.tankBodyGeo, res.waterTankBlueMat);
    tank.position.set(-w * 0.22, tankBaseY + 0.55, -d * 0.18);
    tank.castShadow = castShadows;
    group.add(tank);
  }

  return group;
}

interface InstanceTransformItem {
  matrix: THREE.Matrix4;
  colorHex?: string;
}

function createInstancedLayer(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  items: InstanceTransformItem[],
  castShadow: boolean,
  receiveShadow: boolean,
): THREE.InstancedMesh | null {
  if (items.length === 0) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  const tmpColor = new THREE.Color();
  for (let i = 0; i < items.length; i++) {
    mesh.setMatrixAt(i, items[i].matrix);
    if (items[i].colorHex) {
      tmpColor.set(items[i].colorHex!);
      mesh.setColorAt(i, tmpColor);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) {
    mesh.instanceColor.needsUpdate = true;
  }
  return mesh;
}

/**
 * Packs 200+ residential Bairro & Favela houses into ~9 batched InstancedMeshes
 * for high-framerate rendering across the giant world.
 */
export function buildInstancedNeighborhoodHouses(
  houses: HouseSpec[],
  res: SharedBuilderResources,
  castShadows: boolean,
): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();

  const plasterMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.03,
    bumpMap: res.textures.plasterBump,
    bumpScale: 0.025,
  });
  const accentInstMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.45,
    metalness: 0.25,
  });

  const concreteItems: InstanceTransformItem[] = [];
  const brickItems: InstanceTransformItem[] = [];
  const plasterItems: InstanceTransformItem[] = [];
  const accentItems: InstanceTransformItem[] = [];
  const clayRoofItems: InstanceTransformItem[] = [];
  const brasilitItems: InstanceTransformItem[] = [];
  const glassItems: InstanceTransformItem[] = [];
  const steelItems: InstanceTransformItem[] = [];
  const tankItems: InstanceTransformItem[] = [];

  const houseRoot = new THREE.Matrix4();
  const houseQuat = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const localPos = new THREE.Vector3();
  const localQuat = new THREE.Quaternion();
  const localEuler = new THREE.Euler();
  const localScale = new THREE.Vector3();
  const localMat = new THREE.Matrix4();

  const pushPart = (
    target: InstanceTransformItem[],
    px: number,
    py: number,
    pz: number,
    sx: number,
    sy: number,
    sz: number,
    rx = 0,
    ry = 0,
    rz = 0,
    colorHex?: string,
  ) => {
    localPos.set(px, py, pz);
    localEuler.set(rx, ry, rz);
    localQuat.setFromEuler(localEuler);
    localScale.set(sx, sy, sz);
    localMat.compose(localPos, localQuat, localScale);
    const worldMat = new THREE.Matrix4().multiplyMatrices(houseRoot, localMat);
    target.push({ matrix: worldMat, colorHex });
  };

  for (const spec of houses) {
    if (spec.isShop) continue;

    houseQuat.setFromAxisAngle(yAxis, spec.rotationY);
    houseRoot.compose(
      new THREE.Vector3(spec.x, spec.baseY, spec.z),
      houseQuat,
      new THREE.Vector3(1, 1, 1),
    );

    const w = spec.width;
    const d = spec.depth;
    const storyH = spec.height;
    const totalH = storyH * spec.stories;
    const wallTarget = spec.isBrickExposed ? brickItems : plasterItems;
    const wallColor = spec.isBrickExposed ? undefined : spec.wallColor;

    // 1. Concrete Foundation Plinth
    pushPart(concreteItems, 0, 0.05, 0, w + 0.24, 0.9, d + 0.24);

    // 2. Main Body Volume
    pushPart(wallTarget, 0, totalH / 2 + 0.2, 0, w, totalH, d, 0, 0, 0, wallColor);

    // 3. Floor Band(s)
    for (let s = 1; s < Math.max(2, spec.stories); s++) {
      pushPart(concreteItems, 0, storyH * s + 0.2, 0, w + 0.14, 0.22, d + 0.14);
    }

    // 4. Front Gate / Portão
    const gateW = 1.75;
    const gateH = 2.25;
    pushPart(plasterItems, -w * 0.22, gateH / 2 + 0.2, d / 2 + 0.04, gateW + 0.22, gateH + 0.14, 0.14, 0, 0, 0, spec.trimColor);
    pushPart(accentItems, -w * 0.22, gateH / 2 + 0.2, d / 2 + 0.09, gateW, gateH, 0.10, 0, 0, 0, spec.accentColor);

    // 5. Recessed Windows across stories
    for (let s = 0; s < spec.stories; s++) {
      const wy = s * storyH + storyH * 0.56 + 0.2;
      const winXs = s === 0 ? [w * 0.24] : [-w * 0.25, w * 0.24];
      for (const wx of winXs) {
        pushPart(plasterItems, wx, wy, d / 2 + 0.03, 1.38, 1.08, 0.14, 0, 0, 0, spec.trimColor);
        pushPart(glassItems, wx, wy, d / 2 + 0.08, 1.16, 0.86, 0.10);
      }
      pushPart(glassItems, w / 2 + 0.03, wy, 0, 0.12, 0.9, 1.2);
    }

    // 6. Roof Structure
    const roofY = totalH + 0.2;
    if (spec.roofStyle === 'laje') {
      pushPart(concreteItems, 0, roofY + 0.11, 0, w + 0.36, 0.22, d + 0.36);
      const pH = 0.55;
      const py = roofY + 0.22 + pH / 2;
      // If walkable laje, leave the stair approach edge open
      const skipFront = spec.isWalkableLaje && spec.id !== 'favela-laje-2';
      const skipRight = spec.isWalkableLaje && spec.id === 'favela-laje-2';
      if (!skipFront) {
        pushPart(wallTarget, 0, py, d / 2, w + 0.2, pH, 0.16, 0, 0, 0, wallColor);
      }
      pushPart(wallTarget, 0, py, -d / 2, w + 0.2, pH, 0.16, 0, 0, 0, wallColor);
      pushPart(wallTarget, -w / 2, py, 0, 0.16, pH, d, 0, 0, 0, wallColor);
      if (!skipRight) {
        pushPart(wallTarget, w / 2, py, 0, 0.16, pH, d, 0, 0, 0, wallColor);
      }
    } else if (spec.roofStyle === 'colonial') {
      const slopeAngle = 0.34;
      const slopeHalfD = (d / 2 + 0.55) / Math.cos(slopeAngle);
      const roofPeak = Math.tan(slopeAngle) * (d / 2 + 0.3);
      pushPart(clayRoofItems, 0, roofY + roofPeak * 0.5, d / 4 + 0.15, w + 0.7, 0.16, slopeHalfD, slopeAngle, 0, 0);
      pushPart(clayRoofItems, 0, roofY + roofPeak * 0.5, -(d / 4 + 0.15), w + 0.7, 0.16, slopeHalfD, -slopeAngle, 0, 0);
      pushPart(concreteItems, 0, roofY + roofPeak + 0.02, 0, w + 0.74, 0.2, 0.26);
    } else {
      pushPart(brasilitItems, 0, roofY + 0.28, 0, w + 0.6, 0.1, d + 0.7, 0.14, 0, 0);
    }

    // 7. Optional Balcony
    if (spec.hasBalcony && spec.stories >= 2) {
      pushPart(concreteItems, w * 0.18, storyH + 0.2, d / 2 + 0.55, w * 0.52, 0.16, 1.15);
      pushPart(steelItems, w * 0.18, storyH + 1.1, d / 2 + 1.08, w * 0.52, 0.08, 0.08);
    }

    // 8. Optional Awning
    if (spec.hasAwning) {
      pushPart(accentItems, 0, 2.85, d / 2 + 0.62, w * 0.78, 0.1, 1.35, 0.24, 0, 0, spec.accentColor);
    }

    // 9. Rooftop Caixa d'Água
    if (spec.hasWaterTank) {
      const tankBaseY =
        spec.roofStyle === 'laje'
          ? roofY + 0.22
          : roofY + (spec.roofStyle === 'colonial' ? 0.65 : 0.32);
      pushPart(concreteItems, -w * 0.22, tankBaseY + 0.27, -d * 0.18, 1.25, 0.55, 1.25);
      pushPart(tankItems, -w * 0.22, tankBaseY + 0.55, -d * 0.18, 1, 1, 1);
    }
  }

  const layers = [
    createInstancedLayer(res.unitBoxGeo, res.concreteMat, concreteItems, castShadows, true),
    createInstancedLayer(res.unitBoxGeo, res.brickWallMat, brickItems, castShadows, true),
    createInstancedLayer(res.unitBoxGeo, plasterMat, plasterItems, castShadows, true),
    createInstancedLayer(res.unitBoxGeo, accentInstMat, accentItems, castShadows, true),
    createInstancedLayer(res.unitBoxGeo, res.clayTileMat, clayRoofItems, castShadows, true),
    createInstancedLayer(res.unitBoxGeo, res.brasilitMat, brasilitItems, castShadows, true),
    createInstancedLayer(res.unitBoxGeo, res.glassWindowMat, glassItems, false, false),
    createInstancedLayer(res.unitBoxGeo, res.darkSteelMat, steelItems, false, false),
    createInstancedLayer(res.tankBodyGeo, res.waterTankBlueMat, tankItems, castShadows, true),
  ];

  layers.forEach((layer) => {
    if (layer) group.add(layer);
  });

  return {
    group,
    dispose: () => {
      plasterMat.dispose();
      accentInstMat.dispose();
      layers.forEach((l) => l?.dispose());
    },
  };
}

/**
 * Packs 60+ concrete utility poles across the expanded Bairro & Favela into 5 InstancedMeshes.
 */
export function buildInstancedUtilityPoles(
  poles: PoleSpec[],
  res: SharedBuilderResources,
  castShadows: boolean,
): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  const insGeo = new THREE.CylinderGeometry(0.06, 0.07, 0.18, 8);
  const drumGeo = new THREE.CylinderGeometry(0.34, 0.34, 1.05, 10);

  const poleItems: InstanceTransformItem[] = [];
  const steelItems: InstanceTransformItem[] = [];
  const insItems: InstanceTransformItem[] = [];
  const bulbItems: InstanceTransformItem[] = [];
  const drumItems: InstanceTransformItem[] = [];

  const rootMat = new THREE.Matrix4();
  const rootQuat = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const localPos = new THREE.Vector3();
  const localQuat = new THREE.Quaternion();
  const localEuler = new THREE.Euler();
  const localScale = new THREE.Vector3();
  const localMat = new THREE.Matrix4();

  const pushPart = (
    target: InstanceTransformItem[],
    px: number,
    py: number,
    pz: number,
    sx: number,
    sy: number,
    sz: number,
    rx = 0,
  ) => {
    localPos.set(px, py, pz);
    localEuler.set(rx, 0, 0);
    localQuat.setFromEuler(localEuler);
    localScale.set(sx, sy, sz);
    localMat.compose(localPos, localQuat, localScale);
    target.push({ matrix: new THREE.Matrix4().multiplyMatrices(rootMat, localMat) });
  };

  for (const spec of poles) {
    const baseY = surfaceHeightAt(spec.x, spec.z);
    rootQuat.setFromAxisAngle(yAxis, spec.rotationY);
    rootMat.compose(new THREE.Vector3(spec.x, baseY, spec.z), rootQuat, new THREE.Vector3(1, 1, 1));

    pushPart(poleItems, 0, 4.3, 0, 1, 1, 1);
    pushPart(steelItems, 0, 8.15, 0, 1.9, 0.12, 0.12);
    [-0.82, 0, 0.82].forEach((ix) => pushPart(insItems, ix, 8.29, 0, 1, 1, 1));
    pushPart(steelItems, 0, 6.75, 0.72, 0.08, 0.08, 1.45, -0.22);
    pushPart(steelItems, 0, 6.9, 1.38, 0.32, 0.1, 0.52);
    pushPart(bulbItems, 0, 6.84, 1.38, 0.24, 0.07, 0.36);
    if (spec.hasTransformer) {
      pushPart(drumItems, 0, 5.9, -0.45, 1, 1, 1);
    }
  }

  const layers = [
    createInstancedLayer(res.poleGeo, res.concreteMat, poleItems, castShadows, true),
    createInstancedLayer(res.unitBoxGeo, res.darkSteelMat, steelItems, false, false),
    createInstancedLayer(insGeo, res.ceramicMat, insItems, false, false),
    createInstancedLayer(res.unitBoxGeo, res.lampBulbMat, bulbItems, false, false),
    createInstancedLayer(drumGeo, res.darkSteelMat, drumItems, castShadows, true),
  ];

  layers.forEach((l) => {
    if (l) group.add(l);
  });

  return {
    group,
    dispose: () => {
      insGeo.dispose();
      drumGeo.dispose();
      layers.forEach((l) => l?.dispose());
    },
  };
}

/**
 * Composite 6-part Brazilian Concrete Utility Pole (pole, crossarm, 3 ceramic insulators,
 * curved streetlamp bracket + glowing bulb, optional transformer drum).
 */
export function buildUtilityPole(
  spec: PoleSpec,
  res: SharedBuilderResources,
  castShadows: boolean,
): THREE.Group {
  const group = new THREE.Group();
  const baseY = surfaceHeightAt(spec.x, spec.z);
  group.position.set(spec.x, baseY, spec.z);
  group.rotation.y = spec.rotationY;

  const shadow = new THREE.Mesh(res.contactShadowGeo, res.contactShadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(1.2, 1.2, 1);
  shadow.position.y = 0.02;
  group.add(shadow);

  const pole = new THREE.Mesh(res.poleGeo, res.concreteMat);
  pole.position.y = 4.3;
  pole.castShadow = castShadows;
  pole.receiveShadow = true;
  group.add(pole);

  const crossarm = new THREE.Mesh(res.unitBoxGeo, res.darkSteelMat);
  crossarm.scale.set(1.9, 0.12, 0.12);
  crossarm.position.set(0, 8.15, 0);
  group.add(crossarm);

  const insGeo = new THREE.CylinderGeometry(0.06, 0.07, 0.18, 8);
  [-0.82, 0, 0.82].forEach((ix) => {
    const ins = new THREE.Mesh(insGeo, res.ceramicMat);
    ins.position.set(ix, 8.29, 0);
    group.add(ins);
  });

  const arm = new THREE.Mesh(res.unitBoxGeo, res.darkSteelMat);
  arm.scale.set(0.08, 0.08, 1.45);
  arm.position.set(0, 6.75, 0.72);
  arm.rotation.x = -0.22;
  group.add(arm);

  const hood = new THREE.Mesh(res.unitBoxGeo, res.darkSteelMat);
  hood.scale.set(0.32, 0.1, 0.52);
  hood.position.set(0, 6.9, 1.38);
  group.add(hood);

  const bulb = new THREE.Mesh(res.unitBoxGeo, res.lampBulbMat);
  bulb.scale.set(0.24, 0.07, 0.36);
  bulb.position.set(0, 6.84, 1.38);
  group.add(bulb);

  if (spec.hasTransformer) {
    const drumGeo = new THREE.CylinderGeometry(0.34, 0.34, 1.05, 10);
    const drum = new THREE.Mesh(drumGeo, res.darkSteelMat);
    drum.position.set(0, 5.9, -0.45);
    drum.castShadow = castShadows;
    group.add(drum);
  }

  return group;
}

/**
 * Composite 6-8 part Brazilian Tree (Mango, Yellow Ipê, or Coconut Palm).
 * Returns animated palm crown reference if palm so foliage can sway gently in the breeze.
 */
export function buildTree(
  spec: TreeSpec,
  res: SharedBuilderResources,
  castShadows: boolean,
): { group: THREE.Group; swayTarget?: THREE.Object3D } {
  const group = new THREE.Group();
  const baseY = surfaceHeightAt(spec.x, spec.z);
  group.position.set(spec.x, baseY, spec.z);
  group.rotation.y = spec.rotationY;
  group.scale.setScalar(spec.scale);

  const shadow = new THREE.Mesh(res.contactShadowGeo, res.contactShadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(spec.kind === 'palm' ? 2.8 : 4.2, spec.kind === 'palm' ? 2.8 : 4.2, 1);
  shadow.position.y = 0.02;
  group.add(shadow);

  if (spec.kind === 'palm') {
    const segCount = 6;
    let curY = 0;
    let curZ = 0;
    const segH = 1.05;
    for (let i = 0; i < segCount; i++) {
      const rBot = 0.24 - i * 0.022;
      const rTop = 0.21 - i * 0.022;
      const segGeo = new THREE.CylinderGeometry(rTop, rBot, segH + 0.06, 8);
      const seg = new THREE.Mesh(segGeo, res.palmTrunkMat);
      const tilt = i * 0.045;
      seg.position.set(0, curY + segH / 2, curZ);
      seg.rotation.x = tilt;
      seg.castShadow = castShadows;
      group.add(seg);
      curY += segH * Math.cos(tilt);
      curZ += segH * Math.sin(tilt);
    }

    const crown = new THREE.Group();
    crown.position.set(0, curY, curZ);

    const frondMat = new THREE.MeshStandardMaterial({
      color: 0x3b843e,
      roughness: 0.72,
      metalness: 0.02,
    });
    const coconutMat = new THREE.MeshStandardMaterial({
      color: 0x5c3d22,
      roughness: 0.85,
      metalness: 0.0,
    });

    const cocoGeo = new THREE.SphereGeometry(0.16, 7, 6);
    for (let c = 0; c < 4; c++) {
      const a = (c / 4) * Math.PI * 2;
      const coco = new THREE.Mesh(cocoGeo, coconutMat);
      coco.position.set(Math.cos(a) * 0.22, -0.1, Math.sin(a) * 0.22);
      crown.add(coco);
    }

    const bladeGeo = new THREE.ConeGeometry(0.42, 2.35, 5);
    bladeGeo.scale(1, 1, 0.22);
    for (let f = 0; f < 8; f++) {
      const angle = (f / 8) * Math.PI * 2;
      const frondGroup = new THREE.Group();
      frondGroup.rotation.y = angle;

      const blade = new THREE.Mesh(bladeGeo, frondMat);
      blade.rotation.z = -Math.PI * 0.36;
      blade.position.set(1.05, 0.22, 0);
      blade.castShadow = castShadows;
      frondGroup.add(blade);
      crown.add(frondGroup);
    }

    group.add(crown);
    return { group, swayTarget: crown };
  }

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 2.5, 8), res.barkMat);
  trunk.position.y = 1.25;
  trunk.castShadow = castShadows;
  group.add(trunk);

  const branch1 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 1.5, 7), res.barkMat);
  branch1.position.set(0.45, 2.4, 0.15);
  branch1.rotation.z = -0.55;
  group.add(branch1);

  const branch2 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 1.4, 7), res.barkMat);
  branch2.position.set(-0.42, 2.35, -0.2);
  branch2.rotation.z = 0.52;
  group.add(branch2);

  const foliageColor = spec.kind === 'ipe' ? 0xeab308 : 0x3b7d3c;
  const foliageHi = spec.kind === 'ipe' ? 0xfacc15 : 0x4d9448;
  const canopyMat1 = new THREE.MeshStandardMaterial({
    color: foliageColor,
    roughness: 0.85,
    metalness: 0.0,
  });
  const canopyMat2 = new THREE.MeshStandardMaterial({
    color: foliageHi,
    roughness: 0.82,
    metalness: 0.0,
  });

  const canopySpecs = [
    { x: 0, y: 3.65, z: 0, r: 1.55, mat: canopyMat1 },
    { x: 1.0, y: 3.15, z: 0.45, r: 1.1, mat: canopyMat2 },
    { x: -0.95, y: 3.1, z: -0.35, r: 1.15, mat: canopyMat1 },
    { x: 0.25, y: 3.25, z: -0.95, r: 1.05, mat: canopyMat2 },
    { x: -0.3, y: 4.15, z: 0.35, r: 1.0, mat: canopyMat2 },
  ];
  for (const cs of canopySpecs) {
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(cs.r, 1), cs.mat);
    puff.position.set(cs.x, cs.y, cs.z);
    puff.scale.y = 0.78;
    puff.castShadow = castShadows;
    puff.receiveShadow = true;
    group.add(puff);
  }

  return { group };
}

/**
 * Multi-part Brazilian Campinho Soccer Goal (trave de futebol).
 */
export function buildSoccerGoal(
  res: SharedBuilderResources,
  castShadows: boolean,
): THREE.Group {
  const group = new THREE.Group();
  const width = 5.2;
  const height = 2.25;
  const depth = 1.45;
  const postGeo = new THREE.CylinderGeometry(0.065, 0.065, height, 8);
  const barGeo = new THREE.CylinderGeometry(0.065, 0.065, width, 8);
  const sideGeo = new THREE.CylinderGeometry(0.045, 0.045, depth, 6);

  const leftPost = new THREE.Mesh(postGeo, res.whiteSteelMat);
  leftPost.position.set(0, height / 2, -width / 2);
  leftPost.castShadow = castShadows;
  group.add(leftPost);

  const rightPost = new THREE.Mesh(postGeo, res.whiteSteelMat);
  rightPost.position.set(0, height / 2, width / 2);
  rightPost.castShadow = castShadows;
  group.add(rightPost);

  const crossbar = new THREE.Mesh(barGeo, res.whiteSteelMat);
  crossbar.rotation.x = Math.PI / 2;
  crossbar.position.set(0, height, 0);
  crossbar.castShadow = castShadows;
  group.add(crossbar);

  const backBar = new THREE.Mesh(barGeo, res.whiteSteelMat);
  backBar.rotation.x = Math.PI / 2;
  backBar.position.set(-depth, 0.06, 0);
  group.add(backBar);

  [-width / 2, width / 2].forEach((zPos) => {
    const bottomSide = new THREE.Mesh(sideGeo, res.whiteSteelMat);
    bottomSide.rotation.z = Math.PI / 2;
    bottomSide.position.set(-depth / 2, 0.06, zPos);
    group.add(bottomSide);

    const topSide = new THREE.Mesh(sideGeo, res.whiteSteelMat);
    topSide.rotation.z = Math.PI / 2;
    topSide.position.set(-depth / 2, height, zPos);
    group.add(topSide);

    const backPost = new THREE.Mesh(postGeo, res.whiteSteelMat);
    backPost.position.set(-depth, height / 2, zPos);
    group.add(backPost);
  });

  const netMat = new THREE.MeshBasicMaterial({
    color: 0xe2e8f0,
    wireframe: true,
    transparent: true,
    opacity: 0.4,
  });
  const backNet = new THREE.Mesh(new THREE.PlaneGeometry(width, height, 10, 5), netMat);
  backNet.rotation.y = Math.PI / 2;
  backNet.position.set(-depth, height / 2, 0);
  group.add(backNet);

  return group;
}

/**
 * Multi-part wooden plaza bench (banco de praça).
 */
export function buildBench(res: SharedBuilderResources, castShadows: boolean): THREE.Group {
  const group = new THREE.Group();
  const shadow = new THREE.Mesh(res.contactShadowGeo, res.contactShadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(4.2, 1.3, 1);
  shadow.position.y = 0.02;
  group.add(shadow);

  [-1.4, 1.4].forEach((lx) => {
    const leg = new THREE.Mesh(res.unitBoxGeo, res.concreteMat);
    leg.scale.set(0.18, 0.45, 0.65);
    leg.position.set(lx, 0.225, 0);
    leg.castShadow = castShadows;
    group.add(leg);
  });

  [-0.14, 0.14].forEach((sz) => {
    const plank = new THREE.Mesh(res.unitBoxGeo, res.woodBenchMat);
    plank.scale.set(3.5, 0.07, 0.24);
    plank.position.set(0, 0.47, sz);
    plank.castShadow = castShadows;
    group.add(plank);
  });

  const back = new THREE.Mesh(res.unitBoxGeo, res.woodBenchMat);
  back.scale.set(3.5, 0.28, 0.07);
  back.position.set(0, 0.78, -0.28);
  back.rotation.x = -0.15;
  group.add(back);

  return group;
}

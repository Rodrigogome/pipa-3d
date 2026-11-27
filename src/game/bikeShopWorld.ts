import * as THREE from 'three';
import type { BoxCollider, PlayerState } from './types';

export const BIKE_SHOP_BOUNDS = {
  minX: 46.0,
  maxX: 56.0,
  minZ: 17.0,
  maxZ: 26.5,
  floorY: 0.16,
  ceilingY: 4.1,
  doorMinX: 49.0,
  doorMaxX: 53.0,
} as const;

export const BIKE_SHOP_COUNTER = {
  x: 51.0,
  z: 24.1,
};

export function isInsideBikeShop(x: number, z: number, y?: number): boolean {
  if (y !== undefined && y > BIKE_SHOP_BOUNDS.ceilingY + 0.5) return false;
  return (
    x >= BIKE_SHOP_BOUNDS.minX + 0.25 &&
    x <= BIKE_SHOP_BOUNDS.maxX - 0.25 &&
    z >= BIKE_SHOP_BOUNDS.minZ + 0.1 &&
    z <= BIKE_SHOP_BOUNDS.maxZ - 0.25
  );
}

export function isNearBikeShopCounter(player: PlayerState): boolean {
  const cx = Math.max(48.6, Math.min(player.x, 53.4));
  const cz = Math.max(24.45, Math.min(player.z, 25.25));
  const dx = player.x - cx;
  const dz = player.z - cz;
  return dx * dx + dz * dz <= 3.8 * 3.8 && Math.abs(player.y - BIKE_SHOP_BOUNDS.floorY) < 2.4;
}

export function getBikeShopColliders(): BoxCollider[] {
  const b = BIKE_SHOP_BOUNDS;
  const t = 0.28;
  return [
    // Back wall (+Z)
    {
      id: 'bike-shop-back-wall',
      minX: b.minX,
      maxX: b.maxX,
      minY: 0,
      maxY: b.ceilingY,
      minZ: b.maxZ - t,
      maxZ: b.maxZ,
    },
    // West wall (-X)
    {
      id: 'bike-shop-west-wall',
      minX: b.minX,
      maxX: b.minX + t,
      minY: 0,
      maxY: b.ceilingY,
      minZ: b.minZ,
      maxZ: b.maxZ,
    },
    // East wall (+X)
    {
      id: 'bike-shop-east-wall',
      minX: b.maxX - t,
      maxX: b.maxX,
      minY: 0,
      maxY: b.ceilingY,
      minZ: b.minZ,
      maxZ: b.maxZ,
    },
    // Front wall left of doorway (-Z)
    {
      id: 'bike-shop-front-left',
      minX: b.minX,
      maxX: b.doorMinX,
      minY: 0,
      maxY: b.ceilingY,
      minZ: b.minZ,
      maxZ: b.minZ + t,
    },
    // Front wall right of doorway (-Z)
    {
      id: 'bike-shop-front-right',
      minX: b.doorMaxX,
      maxX: b.maxX,
      minY: 0,
      maxY: b.ceilingY,
      minZ: b.minZ,
      maxZ: b.minZ + t,
    },
    // Interior service counter
    {
      id: 'bike-shop-counter',
      minX: 48.6,
      maxX: 53.4,
      minY: b.floorY,
      maxY: b.floorY + 1.05,
      minZ: 24.45,
      maxZ: 25.25,
    },
    // West showroom bike stand (keeps space center clear)
    {
      id: 'bike-shop-west-stand',
      minX: 46.5,
      maxX: 48.1,
      minY: b.floorY,
      maxY: b.floorY + 1.3,
      minZ: 19.2,
      maxZ: 23.6,
    },
    // East showroom bike stand
    {
      id: 'bike-shop-east-stand',
      minX: 53.9,
      maxX: 55.5,
      minY: b.floorY,
      maxY: b.floorY + 1.3,
      minZ: 19.2,
      maxZ: 23.6,
    },
  ];
}

function createBikeShopSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);

  // Small wheel emblem left
  ctx.strokeStyle = '#FACC15';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(54, 64, 24, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(54, 40);
  ctx.lineTo(54, 88);
  ctx.moveTo(30, 64);
  ctx.lineTo(78, 64);
  ctx.stroke();

  ctx.fillStyle = '#FACC15';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BICICLETARIA', 284, 48);

  ctx.fillStyle = '#E2E8F0';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('VENDAS • PEÇAS • BIKES', 284, 90);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Shared low-poly multi-part 3D bicycle builder used in the Bike Shop showroom
 * and by bicycle kite-hunter bots.
 */
export function buildCompositeBicycleMesh(
  frameHex: string,
  accentHex: string,
  withPedals = true,
): {
  group: THREE.Group;
  frontWheel: THREE.Group;
  rearWheel: THREE.Group;
  forkGroup: THREE.Group;
  crankGroup: THREE.Group;
} {
  const group = new THREE.Group();

  const frameMat = new THREE.MeshStandardMaterial({ color: frameHex, roughness: 0.38, metalness: 0.35 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.45, metalness: 0.15 });
  const tireMat = new THREE.MeshStandardMaterial({ color: '#18181B', roughness: 0.88 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.3, metalness: 0.72 });
  const seatMat = new THREE.MeshStandardMaterial({ color: '#1F2937', roughness: 0.75 });

  const wheelGeo = new THREE.TorusGeometry(0.32, 0.042, 8, 18);
  const rimGeo = new THREE.TorusGeometry(0.28, 0.015, 6, 16);
  const spokeGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.56, 5);

  const makeWheel = () => {
    const w = new THREE.Group();
    const tire = new THREE.Mesh(wheelGeo, tireMat);
    tire.rotation.y = Math.PI / 2;
    w.add(tire);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.rotation.y = Math.PI / 2;
    w.add(rim);
    for (let i = 0; i < 3; i++) {
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      spoke.rotation.x = (i * Math.PI) / 3;
      w.add(spoke);
    }
    return w;
  };

  // Bike faces -Z (front wheel at z = -0.52, rear wheel at z = +0.52)
  const rearWheel = makeWheel();
  rearWheel.position.set(0, 0.36, 0.52);
  group.add(rearWheel);

  const forkGroup = new THREE.Group();
  forkGroup.position.set(0, 0.36, -0.52);
  const frontWheel = makeWheel();
  forkGroup.add(frontWheel);

  // Fork legs (top at crown tilts slightly toward +Z stem, bottom axle forward at -Z)
  const forkLegGeo = new THREE.CylinderGeometry(0.022, 0.018, 0.56, 6);
  for (const sx of [-0.06, 0.06]) {
    const leg = new THREE.Mesh(forkLegGeo, frameMat);
    leg.position.set(sx, 0.24, 0.04);
    leg.rotation.x = 0.22;
    forkGroup.add(leg);
  }
  // Stem + Handlebar
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.22, 6), rimMat);
  stem.position.set(0, 0.62, 0.08);
  forkGroup.add(stem);

  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.56, 6), rimMat);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, 0.72, 0.06);
  forkGroup.add(bar);

  for (const sx of [-0.24, 0.24]) {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.12, 7), seatMat);
    grip.rotation.z = Math.PI / 2;
    grip.position.set(sx, 0.72, 0.06);
    forkGroup.add(grip);
  }
  group.add(forkGroup);

  // Diamond tubular frame (bottom bracket z=+0.09 -> headTube z=-0.35 / saddle z=+0.21)
  const tubeGeo = (len: number) => new THREE.CylinderGeometry(0.024, 0.024, len, 7);

  const topTube = new THREE.Mesh(tubeGeo(0.56), frameMat);
  topTube.rotation.x = Math.PI / 2 + 0.06;
  topTube.position.set(0, 0.80, -0.05);
  group.add(topTube);

  const downTube = new THREE.Mesh(tubeGeo(0.64), frameMat);
  downTube.rotation.x = -0.80;
  downTube.position.set(0, 0.57, -0.14);
  group.add(downTube);

  const seatTube = new THREE.Mesh(tubeGeo(0.52), frameMat);
  seatTube.rotation.x = 0.22;
  seatTube.position.set(0, 0.61, 0.16);
  group.add(seatTube);

  const headTube = new THREE.Mesh(tubeGeo(0.24), accentMat);
  headTube.rotation.x = 0.24;
  headTube.position.set(0, 0.77, -0.35);
  group.add(headTube);

  // Rear stays
  for (const sx of [-0.05, 0.05]) {
    const stay = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.48, 6), frameMat);
    stay.rotation.x = Math.PI / 2 - 0.12;
    stay.position.set(sx, 0.37, 0.30);
    group.add(stay);

    const seatStay = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.52, 6), frameMat);
    seatStay.rotation.x = -0.78;
    seatStay.position.set(sx, 0.56, 0.36);
    group.add(seatStay);
  }

  // Saddle
  const seatPost = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.16, 6), rimMat);
  seatPost.position.set(0, 0.87, 0.21);
  group.add(seatPost);
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.24), seatMat);
  saddle.position.set(0, 0.95, 0.22);
  group.add(saddle);

  // Crankset
  const crankGroup = new THREE.Group();
  crankGroup.position.set(0, 0.34, 0.09);
  if (withPedals) {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.02, 10), rimMat);
    ring.rotation.z = Math.PI / 2;
    crankGroup.add(ring);
    const armGeo = new THREE.BoxGeometry(0.02, 0.15, 0.03);
    const lArm = new THREE.Mesh(armGeo, rimMat);
    lArm.position.set(-0.07, -0.07, 0);
    crankGroup.add(lArm);
    const rArm = new THREE.Mesh(armGeo, rimMat);
    rArm.position.set(0.07, 0.07, 0);
    crankGroup.add(rArm);
  }
  group.add(crankGroup);

  return { group, frontWheel, rearWheel, forkGroup, crankGroup };
}

export function buildBikeShopBuilding(castShadows: boolean): THREE.Group {
  const root = new THREE.Group();
  const b = BIKE_SHOP_BOUNDS;
  const cx = (b.minX + b.maxX) * 0.5;
  const cz = (b.minZ + b.maxZ) * 0.5;
  const width = b.maxX - b.minX;
  const depth = b.maxZ - b.minZ;
  const wallH = b.ceilingY;

  const wallMat = new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.85 });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#1E3A8A', roughness: 0.7 });
  const floorMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.85 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#0F172A', roughness: 0.78 });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#78350F', roughness: 0.75 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#93C5FD',
    roughness: 0.15,
    metalness: 0.1,
    transparent: true,
    opacity: 0.38,
  });

  // Concrete apron & interior floor
  const floor = new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, b.floorY, depth + 0.8), floorMat);
  floor.position.set(cx, b.floorY * 0.5, cz - 0.2);
  floor.receiveShadow = castShadows;
  root.add(floor);

  // Back wall
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(width, wallH, 0.28), wallMat);
  backWall.position.set(cx, wallH * 0.5, b.maxZ - 0.14);
  backWall.castShadow = castShadows;
  backWall.receiveShadow = castShadows;
  root.add(backWall);

  // West & East walls
  for (const wx of [b.minX + 0.14, b.maxX - 0.14]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.28, wallH, depth), wallMat);
    side.position.set(wx, wallH * 0.5, cz);
    side.castShadow = castShadows;
    side.receiveShadow = castShadows;
    root.add(side);
  }

  // Front facade left & right window bays + top transom
  const leftW = b.doorMinX - b.minX;
  const rightW = b.maxX - b.doorMaxX;
  const addFrontBay = (x0: number, w: number) => {
    const low = new THREE.Mesh(new THREE.BoxGeometry(w, 1.0, 0.28), trimMat);
    low.position.set(x0 + w * 0.5, 0.5, b.minZ + 0.14);
    low.castShadow = castShadows;
    root.add(low);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(w - 0.2, 2.0, 0.08), glassMat);
    glass.position.set(x0 + w * 0.5, 2.0, b.minZ + 0.14);
    root.add(glass);

    const top = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, 0.28), wallMat);
    top.position.set(x0 + w * 0.5, 3.55, b.minZ + 0.14);
    top.castShadow = castShadows;
    root.add(top);
  };
  addFrontBay(b.minX, leftW);
  addFrontBay(b.doorMaxX, rightW);

  const lintel = new THREE.Mesh(new THREE.BoxGeometry(b.doorMaxX - b.doorMinX, 1.0, 0.28), trimMat);
  lintel.position.set((b.doorMinX + b.doorMaxX) * 0.5, wallH - 0.5, b.minZ + 0.14);
  root.add(lintel);

  // Roof slab + fascia trim
  const roof = new THREE.Mesh(new THREE.BoxGeometry(width + 0.5, 0.35, depth + 0.7), roofMat);
  roof.position.set(cx, wallH + 0.17, cz - 0.1);
  roof.castShadow = castShadows;
  root.add(roof);

  // Awning over front (-Z) sidewalk
  const awning = new THREE.Mesh(new THREE.BoxGeometry(width + 0.2, 0.12, 1.45), trimMat);
  awning.position.set(cx, 3.05, b.minZ - 0.65);
  awning.rotation.x = 0.16;
  awning.castShadow = castShadows;
  root.add(awning);

  // Storefront Signboard facing -Z (towards street)
  const signTex = createBikeShopSignTexture();
  const signMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(5.8, 1.25),
    new THREE.MeshBasicMaterial({ map: signTex }),
  );
  signMesh.rotation.y = Math.PI;
  signMesh.position.set(cx, 3.9, b.minZ - 0.16);
  root.add(signMesh);

  // Interior service counter
  const counter = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.02, 0.82), woodMat);
  counter.position.set(cx, b.floorY + 0.51, 24.85);
  counter.castShadow = castShadows;
  counter.receiveShadow = castShadows;
  root.add(counter);

  // Register on counter
  const register = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.32, 0.34),
    new THREE.MeshStandardMaterial({ color: '#0F172A', roughness: 0.4 }),
  );
  register.position.set(cx + 1.1, b.floorY + 1.18, 24.82);
  root.add(register);

  // Mechanic NPC ("Seu Beto") behind counter facing -Z
  const npc = new THREE.Group();
  npc.position.set(cx, b.floorY, 25.6);
  const pants = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.86, 0.26),
    new THREE.MeshStandardMaterial({ color: '#1E3A8A', roughness: 0.85 }),
  );
  pants.position.y = 0.43;
  npc.add(pants);
  const shirt = new THREE.Mesh(
    new THREE.BoxGeometry(0.50, 0.62, 0.30),
    new THREE.MeshStandardMaterial({ color: '#FACC15', roughness: 0.72 }),
  );
  shirt.position.y = 1.16;
  npc.add(shirt);
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 10, 10),
    new THREE.MeshStandardMaterial({ color: '#C68B59', roughness: 0.65 }),
  );
  head.position.y = 1.62;
  npc.add(head);
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.17, 0.08, 10),
    new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.65 }),
  );
  cap.position.y = 1.74;
  npc.add(cap);
  root.add(npc);

  // Exposed display bikes on left & right stands
  const showroomBikes: Array<{ x: number; z: number; rotY: number; color: string; accent: string }> = [
    { x: 47.3, z: 20.3, rotY: 0.42, color: '#2563EB', accent: '#FACC15' },
    { x: 47.3, z: 22.3, rotY: 0.42, color: '#DC2626', accent: '#F8FAFC' },
    { x: 54.7, z: 20.3, rotY: -0.42, color: '#16A34A', accent: '#38BDF8' },
    { x: 54.7, z: 22.3, rotY: -0.42, color: '#EAB308', accent: '#0F172A' },
  ];
  for (const sb of showroomBikes) {
    const stand = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.14, 1.35),
      new THREE.MeshStandardMaterial({ color: '#1E293B', roughness: 0.7 }),
    );
    stand.position.set(sb.x, b.floorY + 0.07, sb.z);
    root.add(stand);

    const bike = buildCompositeBicycleMesh(sb.color, sb.accent, true);
    bike.group.position.set(sb.x, b.floorY + 0.14, sb.z);
    bike.group.rotation.y = sb.rotY;
    root.add(bike.group);
  }

  // Spare wheels & tires racked along back wall
  const tireWallMat = new THREE.MeshStandardMaterial({ color: '#18181B', roughness: 0.88 });
  const rimWallMat = new THREE.MeshStandardMaterial({ color: '#94A3B8', roughness: 0.3, metalness: 0.6 });
  for (let i = 0; i < 4; i++) {
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.30, 0.04, 7, 14), tireWallMat);
    tire.position.set(47.4 + i * 0.9, b.floorY + 2.35, b.maxZ - 0.34);
    root.add(tire);
    if (i % 2 === 0) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.016, 6, 12), rimWallMat);
      rim.position.copy(tire.position);
      root.add(rim);
    }
  }

  // Interior ceiling lights (emissive strips for fast software WebGL + optional PointLight)
  const stripMat = new THREE.MeshBasicMaterial({ color: '#FEF9C3' });
  for (const lz of [19.8, 23.2]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.06, 0.25), stripMat);
    strip.position.set(cx, wallH - 0.08, lz);
    root.add(strip);
  }
  if (castShadows) {
    const interiorLight = new THREE.PointLight('#FFF7ED', 1.4, 12, 1.5);
    interiorLight.position.set(cx, wallH - 0.6, 21.8);
    root.add(interiorLight);
  }

  return root;
}

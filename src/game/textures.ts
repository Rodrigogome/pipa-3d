import * as THREE from 'three';

export interface ProceduralTextureSet {
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  sidewalkMap: THREE.CanvasTexture;
  dirtPitchMap: THREE.CanvasTexture;
  grassHillMap: THREE.CanvasTexture;
  terrainDetailMap: THREE.CanvasTexture;
  terrainBumpMap: THREE.CanvasTexture;
  brickMap: THREE.CanvasTexture;
  plasterBump: THREE.CanvasTexture;
  corrugatedBump: THREE.CanvasTexture;
  shopSignMap: THREE.CanvasTexture;
  favelaShopSignMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function configureTexture(
  tex: THREE.CanvasTexture,
  maxAnisotropy: number,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. Asphalt Albedo + Bump (crisp sunlit micro-aggregate)
  const [aspC, aspCtx] = makeCanvas(256, 256);
  aspCtx.fillStyle = '#383d46';
  aspCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 34 + Math.floor(Math.random() * 44);
    aspCtx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    aspCtx.fillRect(x, y, i % 4 === 0 ? 1 : 2, i % 4 === 0 ? 1 : 2);
  }
  const asphaltMap = configureTexture(new THREE.CanvasTexture(aspC), maxAnisotropy, true, 16, 4);

  const [aspBC, aspBCtx] = makeCanvas(256, 256);
  aspBCtx.fillStyle = '#808080';
  aspBCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4800; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const g = Math.floor(82 + Math.random() * 102);
    aspBCtx.fillStyle = `rgb(${g},${g},${g})`;
    aspBCtx.fillRect(x, y, 2, 2);
  }
  const asphaltBump = configureTexture(new THREE.CanvasTexture(aspBC), maxAnisotropy, false, 16, 4);

  // 2. Brazilian Sidewalk Concrete Slabs
  const [swC, swCtx] = makeCanvas(256, 256);
  swCtx.fillStyle = '#c4beb2';
  swCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2800; i++) {
    const v = 160 + Math.floor(Math.random() * 44);
    swCtx.fillStyle = `rgb(${v},${v - 4},${v - 11})`;
    swCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  swCtx.strokeStyle = 'rgba(64, 59, 52, 0.52)';
  swCtx.lineWidth = 3;
  for (let p = 0; p <= 256; p += 64) {
    swCtx.beginPath();
    swCtx.moveTo(p, 0);
    swCtx.lineTo(p, 256);
    swCtx.stroke();
    swCtx.beginPath();
    swCtx.moveTo(0, p);
    swCtx.lineTo(256, p);
    swCtx.stroke();
  }
  const sidewalkMap = configureTexture(new THREE.CanvasTexture(swC), maxAnisotropy, true, 20, 2);

  // 3. Campinho de Terra (Reddish compacted clay + chalk soccer field markings)
  const [dpC, dpCtx] = makeCanvas(512, 512);
  dpCtx.fillStyle = '#9e5435';
  dpCtx.fillRect(0, 0, 512, 512);
  // Subtle dry patches and grass flecks at edges
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 135 + Math.floor(Math.random() * 45);
    const g = 70 + Math.floor(Math.random() * 26);
    const b = 42 + Math.floor(Math.random() * 20);
    dpCtx.fillStyle = `rgba(${r},${g},${b},0.45)`;
    dpCtx.fillRect(x, y, 3, 3);
  }
  // Worn lighter center circle
  const grad = dpCtx.createRadialGradient(256, 256, 20, 256, 256, 210);
  grad.addColorStop(0, 'rgba(182, 112, 74, 0.35)');
  grad.addColorStop(1, 'rgba(130, 65, 38, 0)');
  dpCtx.fillStyle = grad;
  dpCtx.fillRect(0, 0, 512, 512);

  // Chalk lines
  dpCtx.strokeStyle = 'rgba(245, 242, 232, 0.85)';
  dpCtx.lineWidth = 6;
  dpCtx.strokeRect(18, 22, 476, 468);
  dpCtx.beginPath();
  dpCtx.moveTo(256, 22);
  dpCtx.lineTo(256, 490);
  dpCtx.stroke();
  dpCtx.beginPath();
  dpCtx.arc(256, 256, 66, 0, Math.PI * 2);
  dpCtx.stroke();
  // Penalty boxes
  dpCtx.strokeRect(18, 136, 76, 240);
  dpCtx.strokeRect(418, 136, 76, 240);
  const dirtPitchMap = configureTexture(new THREE.CanvasTexture(dpC), maxAnisotropy, true, 1, 1);
  dirtPitchMap.wrapS = THREE.ClampToEdgeWrapping;
  dirtPitchMap.wrapT = THREE.ClampToEdgeWrapping;

  // 4. Tropical Grass / Hillside Terrain
  const [grC, grCtx] = makeCanvas(256, 256);
  grCtx.fillStyle = '#5e7e42';
  grCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4800; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const pick = Math.random();
    if (pick > 0.7) grCtx.fillStyle = 'rgba(118, 146, 72, 0.5)';
    else if (pick > 0.25) grCtx.fillStyle = 'rgba(78, 108, 52, 0.55)';
    else grCtx.fillStyle = 'rgba(132, 104, 68, 0.4)';
    grCtx.fillRect(x, y, 3, 3);
  }
  const grassHillMap = configureTexture(new THREE.CanvasTexture(grC), maxAnisotropy, true, 24, 24);

  // 4b. Neutral Multi-Biome Terrain Detail + Organic Rock/Soil Relief Bump (works cleanly with vertexColors)
  const [tdC, tdCtx] = makeCanvas(256, 256);
  tdCtx.fillStyle = '#e4e4e4';
  tdCtx.fillRect(0, 0, 256, 256);
  // Subtle organic patches so mountains and hillsides don't look flat or plastic
  for (let i = 0; i < 180; i++) {
    const px = Math.random() * 256;
    const py = Math.random() * 256;
    const rad = 8 + Math.random() * 24;
    const g = 186 + Math.floor(Math.random() * 58);
    tdCtx.fillStyle = `rgba(${g},${g},${g},0.22)`;
    tdCtx.beginPath();
    tdCtx.arc(px, py, rad, 0, Math.PI * 2);
    tdCtx.fill();
  }
  for (let i = 0; i < 7200; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 175 + Math.floor(Math.random() * 78);
    tdCtx.fillStyle = `rgb(${v},${v},${v})`;
    tdCtx.fillRect(x, y, i % 3 === 0 ? 2 : 3, 2);
  }
  const terrainDetailMap = configureTexture(new THREE.CanvasTexture(tdC), maxAnisotropy, true, 64, 64);

  const [tbC, tbCtx] = makeCanvas(256, 256);
  tbCtx.fillStyle = '#808080';
  tbCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 240; i++) {
    const px = Math.random() * 256;
    const py = Math.random() * 256;
    const rad = 6 + Math.random() * 22;
    const g = 75 + Math.floor(Math.random() * 115);
    tbCtx.fillStyle = `rgba(${g},${g},${g},0.28)`;
    tbCtx.beginPath();
    tbCtx.arc(px, py, rad, 0, Math.PI * 2);
    tbCtx.fill();
  }
  for (let i = 0; i < 6000; i++) {
    const g = 65 + Math.floor(Math.random() * 135);
    tbCtx.fillStyle = `rgb(${g},${g},${g})`;
    tbCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const terrainBumpMap = configureTexture(new THREE.CanvasTexture(tbC), maxAnisotropy, false, 64, 64);

  // 5. Tijolo Baiano (Exposed Brick Wall Texture)
  const [brC, brCtx] = makeCanvas(256, 256);
  brCtx.fillStyle = '#978d80'; // Mortar
  brCtx.fillRect(0, 0, 256, 256);
  const rows = 8;
  const cols = 4;
  const bh = 256 / rows;
  const bw = 256 / cols;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (bw / 2);
    for (let c = -1; c <= cols; c++) {
      const tone = Math.floor(Math.random() * 30);
      brCtx.fillStyle = `rgb(${164 + tone}, ${78 + Math.floor(tone * 0.5)}, ${54 + Math.floor(tone * 0.3)})`;
      brCtx.fillRect(c * bw + offset + 3, r * bh + 3, bw - 6, bh - 6);
    }
  }
  const brickMap = configureTexture(new THREE.CanvasTexture(brC), maxAnisotropy, true, 2, 2);

  // 6. Plaster Stucco Bump Map
  const [plC, plCtx] = makeCanvas(128, 128);
  plCtx.fillStyle = '#808080';
  plCtx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1800; i++) {
    const g = 100 + Math.floor(Math.random() * 56);
    plCtx.fillStyle = `rgb(${g},${g},${g})`;
    plCtx.fillRect(Math.random() * 128, Math.random() * 128, 3, 3);
  }
  const plasterBump = configureTexture(new THREE.CanvasTexture(plC), maxAnisotropy, false, 3, 2);

  // 7. Corrugated Brasilit Roof Bump Map
  const [crC, crCtx] = makeCanvas(128, 128);
  for (let x = 0; x < 128; x++) {
    const wave = Math.floor(128 + Math.sin((x / 128) * Math.PI * 16) * 110);
    crCtx.fillStyle = `rgb(${wave},${wave},${wave})`;
    crCtx.fillRect(x, 0, 1, 128);
  }
  const corrugatedBump = configureTexture(new THREE.CanvasTexture(crC), maxAnisotropy, false, 4, 1);

  // 8. Mercearia & Pipas do Seu Zé Painted Sign
  const [sgC, sgCtx] = makeCanvas(512, 160);
  sgCtx.fillStyle = '#f5c542';
  sgCtx.fillRect(0, 0, 512, 160);
  sgCtx.strokeStyle = '#1b4965';
  sgCtx.lineWidth = 10;
  sgCtx.strokeRect(8, 8, 496, 144);
  // Decorative kite diamond icon on left
  sgCtx.fillStyle = '#d6453a';
  sgCtx.beginPath();
  sgCtx.moveTo(58, 28);
  sgCtx.lineTo(88, 68);
  sgCtx.lineTo(58, 128);
  sgCtx.lineTo(28, 68);
  sgCtx.closePath();
  sgCtx.fill();
  sgCtx.fillStyle = '#16324f';
  sgCtx.font = 'bold 34px sans-serif';
  sgCtx.fillText('MERCEARIA & PIPAS', 112, 66);
  sgCtx.fillStyle = '#b93829';
  sgCtx.font = 'bold 38px sans-serif';
  sgCtx.fillText('DO SEU ZÉ', 175, 114);
  const shopSignMap = configureTexture(new THREE.CanvasTexture(sgC), maxAnisotropy, true, 1, 1);
  shopSignMap.wrapS = THREE.ClampToEdgeWrapping;
  shopSignMap.wrapT = THREE.ClampToEdgeWrapping;

  // 8b. Pipas da Laje · Favela Painted Sign
  const [fsgC, fsgCtx] = makeCanvas(512, 160);
  fsgCtx.fillStyle = '#1e293b';
  fsgCtx.fillRect(0, 0, 512, 160);
  fsgCtx.strokeStyle = '#f97316';
  fsgCtx.lineWidth = 10;
  fsgCtx.strokeRect(8, 8, 496, 144);
  // Decorative Raia icon on left
  fsgCtx.fillStyle = '#22c55e';
  fsgCtx.beginPath();
  fsgCtx.moveTo(58, 26);
  fsgCtx.lineTo(94, 72);
  fsgCtx.lineTo(58, 130);
  fsgCtx.lineTo(22, 72);
  fsgCtx.closePath();
  fsgCtx.fill();
  fsgCtx.fillStyle = '#facc15';
  fsgCtx.font = 'bold 34px sans-serif';
  fsgCtx.fillText('PIPAS DA LAJE', 118, 68);
  fsgCtx.fillStyle = '#f8fafc';
  fsgCtx.font = 'bold 30px sans-serif';
  fsgCtx.fillText('MORRO DO PAREDÃO', 118, 114);
  const favelaShopSignMap = configureTexture(new THREE.CanvasTexture(fsgC), maxAnisotropy, true, 1, 1);
  favelaShopSignMap.wrapS = THREE.ClampToEdgeWrapping;
  favelaShopSignMap.wrapT = THREE.ClampToEdgeWrapping;

  // 9. Soft Contact Shadow Radial Disc
  const [csC, csCtx] = makeCanvas(128, 128);
  const csGrad = csCtx.createRadialGradient(64, 64, 6, 64, 64, 60);
  csGrad.addColorStop(0, 'rgba(12, 16, 22, 0.55)');
  csGrad.addColorStop(0.55, 'rgba(12, 16, 22, 0.25)');
  csGrad.addColorStop(1, 'rgba(12, 16, 22, 0)');
  csCtx.fillStyle = csGrad;
  csCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(csC);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;
  contactShadowMap.needsUpdate = true;

  return {
    asphaltMap,
    asphaltBump,
    sidewalkMap,
    dirtPitchMap,
    grassHillMap,
    terrainDetailMap,
    terrainBumpMap,
    brickMap,
    plasterBump,
    corrugatedBump,
    shopSignMap,
    favelaShopSignMap,
    contactShadowMap,
    dispose: () => {
      asphaltMap.dispose();
      asphaltBump.dispose();
      sidewalkMap.dispose();
      dirtPitchMap.dispose();
      grassHillMap.dispose();
      terrainDetailMap.dispose();
      terrainBumpMap.dispose();
      brickMap.dispose();
      plasterBump.dispose();
      corrugatedBump.dispose();
      shopSignMap.dispose();
      favelaShopSignMap.dispose();
      contactShadowMap.dispose();
    },
  };
}

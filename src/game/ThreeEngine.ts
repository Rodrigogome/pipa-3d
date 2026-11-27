import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ProceduralAudio, type SurfaceType } from './audio';
import {
  buildBench,
  buildInstancedNeighborhoodHouses,
  buildInstancedUtilityPoles,
  buildSoccerGoal,
  buildTree,
  createSharedResources,
} from './builders';
import {
  buildBrazilianKite,
  type BrazilianKiteInstance,
} from './kiteModel';
import {
  cloneCustomization,
  createDefaultCustomization,
  type KiteCustomizationConfig,
  type KiteModelId,
} from './kiteCustomization';
import { getBikeSpec, type BikeId } from './bikeCatalog';
import {
  createInitialBikeRideState,
  stepFirstPersonBike,
  type BikeRideState,
} from './bikePhysics';
import {
  buildBikeShopBuilding,
  isNearBikeShopCounter,
} from './bikeShopWorld';
import {
  addCapturedKiteToInventory,
  addRabiolaMeter,
  buyBikeFromShop,
  buyKiteFromShop,
  cloneInventoryState,
  detachLostKiteFromInventory,
  equipBike,
  equipGearItem,
  equipKite,
  getBaseRabiolaMeters,
  getEffectiveRabiolaMeters,
  getEquippedBikeSpec,
  getEquippedKite,
  kiteHasRabiola,
  loadSavedInventory,
  saveInventoryToStorage,
  unequipKite,
  updateOwnedKiteCustomization,
  type AddRabiolaResult,
  type BuyBikeResult,
  type BuyKiteResult,
  type InventoryState,
} from './kiteInventory';
import { computeReelWoundFillRatio } from './botCarretilha';
import { KiteBotWorldManager } from './kiteBots';
import {
  computeCutLineSegments,
  measurePolylineSliceLengths,
  type CutKiteEntityState,
} from './kiteCruzo';
import { KiteHunterWorldManager } from './kiteHunters';
import {
  buildFavelaKiteShopBuilding,
  buildKiteShopBuilding,
  isNearShopCounter,
} from './kiteShopWorld';
import {
  canCollectKite,
  collectKite,
  createInitialKiteState,
  getPlayerHandPosition,
  KITE_PHYSICS_CONSTANTS,
  launchKite,
  loseKite,
  stepKitePhysics,
  type KitePhysicsState,
} from './kitePhysics';
import {
  checkKitePowerWireContact,
  computeLocalBridleKnot,
  createDelicateThreadMaterial,
  getPlayerReelExitPosition,
  KitePhysicalLine,
  type LineCruzoPin,
  type PowerWireSpan,
  type ReelAnchorInfo,
} from './kiteLine';
import {
  FirstPersonRig,
} from './firstPersonRig';
import { KiteRabiola } from './kiteRabiola';
import {
  applyLookDelta,
  createInitialPlayerState,
  getCompassInfo,
  PLAYER_EYE_HEIGHT,
  stepPlayer,
} from './physics';
import { createSunnyBlueSkyDome, SUN_SKY_CONSTANTS } from './skyAndEnvironment';
import { createProceduralTextures } from './textures';
import type {
  GamePhase,
  GameSettings,
  HudSnapshot,
  PlayerState,
} from './types';
import {
  buildColliderSpatialGrid,
  buildNeighborhoodData,
  CAMPINHO_BOUNDS,
  climbingRoadCenterX,
  type ColliderQueryFn,
  createColliderQuery,
  DRIVEWAYS,
  FAVELA_PLAZA_BOUNDS,
  FAVELA_STAIRS,
  favelaRoadCenterX,
  getZoneName,
  MORRO_STAIR_BOUNDS,
  OPEN_KITE_AREA,
  PARK_FIELDS,
  ROADS,
  SIDEWALKS,
  surfaceHeightAt,
  terrainHeightAt,
  WALKABLE_LAJES,
  WORLD_BOUNDS,
} from './worldLayout';

// Scratch objects pre-allocated outside the render loop (zero GC in tick)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _vecD = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export interface ThreeEngineCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onPauseRequested: () => void;
  onToggleMute: () => void;
  onOpenShop: () => void;
  onOpenBikeShop: () => void;
  onOpenInventory: () => void;
  onInventoryChanged?: (inv: InventoryState) => void;
}

export class ThreeEngine {
  private container: HTMLElement;
  private callbacks: ThreeEngineCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private audio: ProceduralAudio;

  private phase: GamePhase = 'title';
  private settings: GameSettings = { sensitivity: 1.0, muted: false, showHelp: false };
  private player: PlayerState;
  private bikeRideState: BikeRideState = createInitialBikeRideState();
  private worldData = buildNeighborhoodData();
  private colliderGrid = buildColliderSpatialGrid(
    this.worldData.boxColliders,
    this.worldData.cylinderColliders,
    12,
  );
  private colliderQuery: ColliderQueryFn = createColliderQuery(this.colliderGrid);
  private maxAnisotropy = 4;
  private castShadows = false;
  private inventoryState: InventoryState = loadSavedInventory();
  private kiteCustomization: KiteCustomizationConfig = createDefaultCustomization();

  private palmCrowns: Array<{ obj: THREE.Object3D; phaseOffset: number }> = [];
  private vendorHeadRefs: THREE.Object3D[] = [];
  private dustPoints: THREE.Points | null = null;
  private dustPositions: Float32Array | null = null;
  private kite: BrazilianKiteInstance | null = null;
  private kitePhysics: KitePhysicsState;
  private rabiola: KiteRabiola | null = null;
  private physicalLine: KitePhysicalLine | null = null;
  private firstPersonRig: FirstPersonRig | null = null;
  private botManager: KiteBotWorldManager | null = null;
  private hunterManager: KiteHunterWorldManager | null = null;
  private activePlayerCruzoPin: LineCruzoPin | null = null;
  private activeCruzoBotName: string | null = null;
  private activeCruzoProgressPct = 0;
  private activeRabiolaSnagMode: 'bot_flying' | 'cut_voada' | null = null;
  private activeRabiolaSnagTargetName: string | null = null;
  private activeRabiolaSnagProgressPct = 0;
  private activeRabiolaSnagRemainingSec = 0;
  private powerWireSpans: PowerWireSpan[] = [];
  private customReelExitOverride: { x: number; y: number; z: number } | null = null;
  private cabrestoGeo: THREE.BufferGeometry | null = null;
  private cabrestoPositions: Float32Array | null = null;
  private cabrestoMesh: THREE.Line | null = null;
  private playerLostKiteSpawnedToWorld = false;
  private playerCutBaseFill = 0.45;
  private caughtWorldKite: {
    cutId: string;
    modelId: KiteModelId;
    kiteName: string;
    customization: KiteCustomizationConfig;
    rabiolaMeters: number;
    maxLineLength: number;
    fromPlayer: boolean;
  } | null = null;

  // Input state (separate held vs edge-triggered)
  private heldKeys = new Set<string>();
  private jumpQueued = false;
  private pointerLocked = false;
  private skipNextLockedMove = false;
  private isMiddleDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;

  // Kite desktop controls (LMB pressed = Puxão, LMB released = Desbique, RMB click = Girar/Parar, Q = Zoom, Wheel = line)
  private lmbDown = false;
  private rmbDown = false;
  private spinToggled = false;
  private zoomToggled = false;
  private reelInAccum = 0;
  private reelInHoldTimer = 0;
  private letOutAccum = 0;
  private kiteHintText: string | null = null;
  private kiteHintTimer = 0;

  // Mobile / virtual touch input
  private touchMoveX = 0; // -1..1
  private touchMoveY = 0; // -1..1 (positive = forward)
  private touchJumpQueued = false;
  private touchJumpHeld = false;
  private touchPullHeld = false;

  // Loop & timing
  private frameId = 0;
  private disposed = false;
  private lastTickMs = 0;
  private tourTime = 0;
  private hudTimer = 0;
  private lastHudKey = '';
  private skyDomeMat: THREE.ShaderMaterial | null = null;
  private skyDomeDispose: (() => void) | null = null;
  private disposeSceneAssets: (() => void) | null = null;
  private resizeObserver: ResizeObserver | null = null;

  constructor(container: HTMLElement, callbacks: ThreeEngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();
    this.audio = new ProceduralAudio();
    this.player = createInitialPlayerState();
    if (typeof window !== 'undefined') {
      const atParam = new URLSearchParams(window.location.search).get('at');
      if (atParam === 'shopdoor') {
        this.player.x = -22.2;
        this.player.z = 22.5;
        this.player.yaw = Math.PI / 2;
        this.player.y = 0.14;
      } else if (atParam === 'favela') {
        this.player.x = 2.0;
        this.player.z = -236.0;
        this.player.yaw = 0;
        this.player.y = surfaceHeightAt(2.0, -236.0);
      } else if (atParam === 'favelashop') {
        this.player.x = -12.5;
        this.player.z = -251.0;
        this.player.yaw = Math.PI / 2;
        this.player.y = surfaceHeightAt(-12.5, -251.0);
      } else if (atParam === 'laje') {
        this.player.x = -11.0;
        this.player.z = -268.0;
        this.player.yaw = 0;
        this.player.y = surfaceHeightAt(-11.0, -268.0);
      } else if (atParam === 'bikeshop') {
        this.player.x = 51.0;
        this.player.z = 15.6;
        this.player.yaw = Math.PI;
        this.player.y = surfaceHeightAt(51.0, 15.6);
      }
    }
    this.kitePhysics = createInitialKiteState(this.player);
    // Start stowed unless an equipped kite is present (player spawns on map without flying)
    if (!getEquippedKite(this.inventoryState)) {
      this.kitePhysics.mode = 'stowed';
    }

    // 1. Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'game-canvas');
    container.appendChild(this.renderer.domElement);

    // 2. Scene & Camera (vivid sunny blue sky + matching horizon fog so 1000m lines & distant Favela stay crisp)
    this.scene = new THREE.Scene();
    const horizonColor = SUN_SKY_CONSTANTS.horizonHex;
    this.scene.background = new THREE.Color(horizonColor);
    this.scene.fog = new THREE.FogExp2(horizonColor, SUN_SKY_CONSTANTS.fogDensity);

    this.camera = new THREE.PerspectiveCamera(72, width / height, 0.1, 2200);
    this.camera.rotation.order = 'YXZ';

    // 3. Studio PBR Environment Map (RoomEnvironment)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    pmrem.dispose();

    // 4. Sky & Lighting Rig
    this.setupSkyAndLights();

    // 5. Build Brazilian Neighborhood Scene
    this.buildWorldGeometry();

    // 6. Pre-warm shaders on real GPUs
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 7. Listeners
    this.bindEvents();

    // 8. Immediate initial frame + start loop
    this.lastTickMs = performance.now();
    this.syncCameraForPhase();
    this.renderer.render(this.scene, this.camera);
    this.scheduleNextTick();
  }

  private setupSkyAndLights(): void {
    // Sunny vivid blue sky dome with sparse wispy clouds (matches reference ceu azul)
    const sunVec = new THREE.Vector3();
    const phi = THREE.MathUtils.degToRad(90 - 44); // 44 deg crisp sunny afternoon elevation
    const theta = THREE.MathUtils.degToRad(138);   // Warm sunlit angle across Bairro & Favela
    sunVec.setFromSphericalCoords(1, phi, theta);

    const skyDome = createSunnyBlueSkyDome(sunVec);
    this.scene.add(skyDome.mesh);
    this.skyDomeMat = skyDome.material;
    this.skyDomeDispose = skyDome.dispose;

    // Warm Crisp Sun Key Light
    const sunLight = new THREE.DirectionalLight(0xfff5e4, 2.35);
    sunLight.position.copy(sunVec).multiplyScalar(145);
    sunLight.castShadow = !this.isSoftwareGl;
    sunLight.shadow.mapSize.width = this.isSoftwareGl ? 1024 : 2048;
    sunLight.shadow.mapSize.height = this.isSoftwareGl ? 1024 : 2048;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 330;
    const d = 85;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.018;
    sunLight.shadow.radius = 2.6;
    this.scene.add(sunLight);

    // Subtle opposite sky-fill rim light so shadowed building & kite faces retain crisp volume
    const skyFillLight = new THREE.DirectionalLight(0xa3ceff, 0.34);
    skyFillLight.position.set(-sunVec.x * 80, 55, -sunVec.z * 80);
    this.scene.add(skyFillLight);

    // Rich Sky Blue / Earth Bounce Hemisphere Fill
    const hemi = new THREE.HemisphereLight(0x74b9ff, 0x7c6248, 0.88);
    this.scene.add(hemi);
  }

  private buildWorldGeometry(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.maxAnisotropy = maxAniso;
    const textures = createProceduralTextures(maxAniso);
    const res = createSharedResources(textures);
    const castShadows = !this.isSoftwareGl;
    this.castShadows = castShadows;
    const disposables: Array<{ dispose: () => void }> = [];

    // 1. Giant Continuous Terrain Mesh (1150m x 1150m centered at z = -175 so Bairro + Valley + Favela + Rocky Mountain are seamless)
    const terrainGeo = new THREE.PlaneGeometry(1150, 1150, 168, 168);
    terrainGeo.rotateX(-Math.PI / 2);
    terrainGeo.translate(0, 0, -175);
    const posAttr = terrainGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      posAttr.setY(i, terrainHeightAt(x, z));
    }
    terrainGeo.computeVertexNormals();

    // Biome vertex coloring: Bairro grass -> Valley scrub -> Favela red-earth hillside -> Granite rocky Pedra Grande mountain
    const normAttr = terrainGeo.attributes.normal;
    const colorArr = new Float32Array(posAttr.count * 3);
    const cBairroA = new THREE.Color('#669e4b');
    const cBairroB = new THREE.Color('#75ae55');
    const cValley = new THREE.Color('#55923f');
    const cFavScrub = new THREE.Color('#638a43');
    const cFavEarth = new THREE.Color('#9c744f');
    const cRockLight = new THREE.Color('#958f87');
    const cRockDark = new THREE.Color('#575552');
    const cWork = new THREE.Color();

    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      const ny = normAttr.getY(i);
      const patch = 0.5 + 0.5 * Math.sin(x * 0.045 + z * 0.038);

      if (z < -404 || y > 76 || (z < -230 && ny < 0.72)) {
        // Organic non-banded granite cliff & weathered mountain rock variation
        const rockN1 = Math.sin(x * 0.041 + z * 0.037) * Math.cos(y * 0.083 - x * 0.021);
        const rockN2 = Math.sin(x * 0.11 - y * 0.13 + z * 0.09);
        const rockMix = THREE.MathUtils.clamp(0.5 + rockN1 * 0.34 + rockN2 * 0.18, 0, 1);
        cWork.copy(cRockDark).lerp(cRockLight, rockMix);
        // Subtle moss/lichen & warm mineral earth on flatter mountain ledges
        if (ny > 0.72) {
          const ledgeMask = THREE.MathUtils.clamp((ny - 0.72) * 3.2, 0, 1);
          cWork.lerp(z < -420 ? cFavScrub : cFavEarth, ledgeMask * 0.42);
        } else if (z > -412 && ny > 0.62) {
          cWork.lerp(cFavEarth, 0.25);
        }
      } else if (z < -225) {
        // Elevated Favela hillside: warm red-earth clearings blended with hillside brush
        const earthMix = Math.min(1, Math.max(0, 1 - ny * 0.75 + patch * 0.45));
        cWork.copy(cFavScrub).lerp(cFavEarth, earthMix * 0.68);
      } else if (z < -46) {
        // Open green valley separating Bairro & Favela
        cWork.copy(cValley).lerp(cBairroB, patch * 0.35);
      } else {
        // Bairro lawns & outskirts
        cWork.copy(cBairroA).lerp(cBairroB, patch);
      }
      colorArr[i * 3] = cWork.r;
      colorArr[i * 3 + 1] = cWork.g;
      colorArr[i * 3 + 2] = cWork.b;
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colorArr, 3));
    textures.terrainDetailMap.repeat.set(96, 96);
    textures.terrainBumpMap.repeat.set(96, 96);

    const terrainMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.terrainDetailMap,
      bumpMap: textures.terrainBumpMap,
      bumpScale: 0.14,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    this.scene.add(terrainMesh);
    disposables.push(terrainGeo, terrainMat);

    // 1b. Pedra Grande rocky granite ridges are sculpted directly in the high-resolution terrain mesh above

    // 2. Bairro Asphalt Roads & Centerline Dashes
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.asphaltMap,
      bumpMap: textures.asphaltBump,
      bumpScale: 0.04,
      roughness: 0.86,
      metalness: 0.04,
    });
    disposables.push(roadMat);

    const dashGeo = new THREE.PlaneGeometry(2.2, 0.22);
    dashGeo.rotateX(-Math.PI / 2);
    const dashMat = new THREE.MeshStandardMaterial({
      color: 0xf4c430,
      roughness: 0.7,
    });
    disposables.push(dashGeo, dashMat);

    const dashMatrices: THREE.Matrix4[] = [];
    for (const r of ROADS) {
      const w = r.maxX - r.minX;
      const d = r.maxZ - r.minZ;
      const roadGeo = new THREE.BoxGeometry(w, 0.06, d);
      const roadMesh = new THREE.Mesh(roadGeo, roadMat);
      roadMesh.position.set((r.minX + r.maxX) / 2, 0.01, (r.minZ + r.maxZ) / 2);
      roadMesh.receiveShadow = true;
      this.scene.add(roadMesh);
      disposables.push(roadGeo);

      if (w > d && (Math.abs((r.minZ + r.maxZ) / 2 - 10) < 2 || Math.abs((r.minZ + r.maxZ) / 2 + 34) < 2 || Math.abs((r.minZ + r.maxZ) / 2 - 59) < 2)) {
        const cz = (r.minZ + r.maxZ) / 2;
        for (let dx = r.minX + 4; dx <= r.maxX - 4; dx += 5.8) {
          dashMatrices.push(new THREE.Matrix4().makeTranslation(dx, 0.045, cz));
        }
      }
    }

    if (dashMatrices.length > 0) {
      const dashes = new THREE.InstancedMesh(dashGeo, dashMat, dashMatrices.length);
      for (let i = 0; i < dashMatrices.length; i++) {
        dashes.setMatrixAt(i, dashMatrices[i]);
      }
      dashes.computeBoundingSphere();
      this.scene.add(dashes);
    }

    // Zebra Crosswalk on Rua Principal near Spawn
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.75 });
    const stripeGeo = new THREE.PlaneGeometry(0.65, 2.8);
    stripeGeo.rotateX(-Math.PI / 2);
    for (let s = 0; s < 5; s++) {
      const stripe = new THREE.Mesh(stripeGeo, stripeMat);
      stripe.position.set(-4.5 + s * 1.15, 0.046, 10.0);
      this.scene.add(stripe);
    }
    disposables.push(stripeGeo, stripeMat);

    // 2b. Sloped Climbing Road (Estrada da Subida) & Elevated Favela Serpentine Street + Entrance Plaza
    const buildSlopedRoadRibbon = (
      zStart: number,
      zEnd: number,
      segs: number,
      halfWidth: number,
      centerFn: (z: number) => number,
    ) => {
      const verts: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      const curbVerts: number[] = [];
      const curbIndices: number[] = [];

      let distAccum = 0;
      let prevCx = centerFn(zStart);
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const z = zStart + (zEnd - zStart) * t;
        const cx = centerFn(z);
        const y = terrainHeightAt(cx, z) + 0.055;
        if (i > 0) {
          distAccum += Math.hypot(cx - prevCx, (zEnd - zStart) / segs);
        }
        prevCx = cx;

        verts.push(cx - halfWidth, y, z, cx + halfWidth, y, z);
        uvs.push(0, distAccum * 0.14, 1, distAccum * 0.14);

        // Raised concrete edge curbs
        curbVerts.push(
          cx - halfWidth - 0.35, y + 0.09, z,
          cx - halfWidth, y + 0.09, z,
          cx + halfWidth, y + 0.09, z,
          cx + halfWidth + 0.35, y + 0.09, z,
        );

        if (i < segs) {
          const r0 = i * 2;
          const r1 = (i + 1) * 2;
          indices.push(r0, r0 + 1, r1, r0 + 1, r1 + 1, r1);

          const c0 = i * 4;
          const c1 = (i + 1) * 4;
          curbIndices.push(c0, c0 + 1, c1, c0 + 1, c1 + 1, c1);
          curbIndices.push(c0 + 2, c0 + 3, c1 + 2, c0 + 3, c1 + 3, c1 + 2);
        }
      }

      const rGeo = new THREE.BufferGeometry();
      rGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      rGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      rGeo.setIndex(indices);
      rGeo.computeVertexNormals();
      const rMesh = new THREE.Mesh(rGeo, roadMat);
      rMesh.receiveShadow = true;
      this.scene.add(rMesh);

      const cGeo = new THREE.BufferGeometry();
      cGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbVerts, 3));
      cGeo.setIndex(curbIndices);
      cGeo.computeVertexNormals();
      const cMesh = new THREE.Mesh(cGeo, res.concreteMat);
      cMesh.receiveShadow = true;
      this.scene.add(cMesh);
      disposables.push(rGeo, cGeo);
    };

    // Estrada da Subida connecting Bairro (-38.5) up to Favela Entrance Plaza (-225)
    buildSlopedRoadRibbon(-38.5, -225.0, 56, 4.3, climbingRoadCenterX);
    // Avenida da Comunidade winding steeply up through the Favela (-225 -> -396)
    buildSlopedRoadRibbon(-225.0, -396.0, 48, 4.0, favelaRoadCenterX);

    // Favela Entrance Plaza (Praça de Entrada at y = 26.02m)
    const favPlazaW = FAVELA_PLAZA_BOUNDS.maxX - FAVELA_PLAZA_BOUNDS.minX;
    const favPlazaD = FAVELA_PLAZA_BOUNDS.maxZ - FAVELA_PLAZA_BOUNDS.minZ;
    const favPlazaGeo = new THREE.BoxGeometry(favPlazaW, 0.24, favPlazaD);
    const favPlazaMesh = new THREE.Mesh(favPlazaGeo, res.concreteMat);
    favPlazaMesh.position.set(
      (FAVELA_PLAZA_BOUNDS.minX + FAVELA_PLAZA_BOUNDS.maxX) / 2,
      25.92,
      (FAVELA_PLAZA_BOUNDS.minZ + FAVELA_PLAZA_BOUNDS.maxZ) / 2,
    );
    favPlazaMesh.receiveShadow = true;
    this.scene.add(favPlazaMesh);
    disposables.push(favPlazaGeo);

    // 3. Raised Sidewalks (y = 0.14m) + Instanced Concrete Garage Driveways
    const sidewalkMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.sidewalkMap,
      roughness: 0.88,
      metalness: 0.02,
    });
    disposables.push(sidewalkMat);

    for (const sw of SIDEWALKS) {
      const w = sw.maxX - sw.minX;
      const d = sw.maxZ - sw.minZ;
      const swGeo = new THREE.BoxGeometry(w, 0.16, d);
      const swMesh = new THREE.Mesh(swGeo, sidewalkMat);
      swMesh.position.set((sw.minX + sw.maxX) / 2, 0.06, (sw.minZ + sw.maxZ) / 2);
      swMesh.receiveShadow = true;
      this.scene.add(swMesh);
      disposables.push(swGeo);
    }

    if (DRIVEWAYS.length > 0) {
      const drvMesh = new THREE.InstancedMesh(res.unitBoxGeo, res.concreteMat, DRIVEWAYS.length);
      const drvPos = new THREE.Vector3();
      const drvScale = new THREE.Vector3();
      const drvQuat = new THREE.Quaternion();
      for (let i = 0; i < DRIVEWAYS.length; i++) {
        const dw = DRIVEWAYS[i];
        drvPos.set((dw.minX + dw.maxX) / 2, 0.045, (dw.minZ + dw.maxZ) / 2);
        drvScale.set(dw.maxX - dw.minX, 0.07, dw.maxZ - dw.minZ);
        _mat4.compose(drvPos, drvQuat, drvScale);
        drvMesh.setMatrixAt(i, _mat4);
      }
      drvMesh.receiveShadow = true;
      drvMesh.computeBoundingSphere();
      this.scene.add(drvMesh);
    }

    // 4. Campinho de Futebol de Terra + Soccer Goals
    const campW = CAMPINHO_BOUNDS.maxX - CAMPINHO_BOUNDS.minX;
    const campD = CAMPINHO_BOUNDS.maxZ - CAMPINHO_BOUNDS.minZ;
    const campGeo = new THREE.PlaneGeometry(campW, campD);
    campGeo.rotateX(-Math.PI / 2);
    const campMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.dirtPitchMap,
      roughness: 0.96,
      metalness: 0.0,
    });
    const campMesh = new THREE.Mesh(campGeo, campMat);
    campMesh.position.set(
      (CAMPINHO_BOUNDS.minX + CAMPINHO_BOUNDS.maxX) / 2,
      0.03,
      (CAMPINHO_BOUNDS.minZ + CAMPINHO_BOUNDS.maxZ) / 2,
    );
    campMesh.receiveShadow = true;
    this.scene.add(campMesh);
    disposables.push(campGeo, campMat);

    const leftGoal = buildSoccerGoal(res, castShadows);
    leftGoal.position.set(-9.0, 0.03, -10.5);
    this.scene.add(leftGoal);

    const rightGoal = buildSoccerGoal(res, castShadows);
    rightGoal.position.set(17.0, 0.03, -10.5);
    rightGoal.rotation.y = Math.PI;
    this.scene.add(rightGoal);

    // 5. Lajão do Vento + Expanded Bairro Open Kite Parks & Fields
    const kiteW = OPEN_KITE_AREA.maxX - OPEN_KITE_AREA.minX;
    const kiteD = OPEN_KITE_AREA.maxZ - OPEN_KITE_AREA.minZ;
    const kitePadGeo = new THREE.PlaneGeometry(kiteW, kiteD);
    kitePadGeo.rotateX(-Math.PI / 2);
    const kitePadMat = new THREE.MeshStandardMaterial({
      color: 0xc2a878,
      roughness: 0.94,
      metalness: 0.0,
      bumpMap: textures.plasterBump,
      bumpScale: 0.03,
    });
    const kitePad = new THREE.Mesh(kitePadGeo, kitePadMat);
    kitePad.position.set(
      (OPEN_KITE_AREA.minX + OPEN_KITE_AREA.maxX) / 2,
      0.025,
      (OPEN_KITE_AREA.minZ + OPEN_KITE_AREA.maxZ) / 2,
    );
    kitePad.receiveShadow = true;
    this.scene.add(kitePad);
    disposables.push(kitePadGeo, kitePadMat);

    const parkGrassMat = new THREE.MeshStandardMaterial({
      color: 0x5d9d45,
      map: textures.grassHillMap,
      roughness: 0.94,
    });
    disposables.push(parkGrassMat);

    for (const pf of PARK_FIELDS) {
      const pw = pf.maxX - pf.minX;
      const pd = pf.maxZ - pf.minZ;
      const pGeo = new THREE.PlaneGeometry(pw, pd);
      pGeo.rotateX(-Math.PI / 2);
      const pMesh = new THREE.Mesh(pGeo, pf.surface === 'dirt' ? campMat : parkGrassMat);
      pMesh.position.set((pf.minX + pf.maxX) / 2, 0.03, (pf.minZ + pf.maxZ) / 2);
      pMesh.receiveShadow = true;
      this.scene.add(pMesh);
      disposables.push(pGeo);
    }

    // Praça Curb Apron near Spawn (z = 17.7)
    const apronGeo = new THREE.BoxGeometry(27.0, 0.16, 1.4);
    const apronMesh = new THREE.Mesh(apronGeo, sidewalkMat);
    apronMesh.position.set(4.0, 0.06, 17.7);
    apronMesh.receiveShadow = true;
    this.scene.add(apronMesh);
    disposables.push(apronGeo);

    // 6. All Concrete Stairways (Valley Escadaria + Favela Escadarias + Exterior Stairs up to Walkable Lajes) packed into 1 InstancedMesh
    const stepMatrices: THREE.Matrix4[] = [];
    const sPos = new THREE.Vector3();
    const sQuat = new THREE.Quaternion();
    const sScale = new THREE.Vector3();

    // Valley central stairway (z = -44 -> -225)
    const valleySteps = 148;
    for (let i = 0; i < valleySteps; i++) {
      const t = i / (valleySteps - 1);
      const sz = MORRO_STAIR_BOUNDS.maxZ + (MORRO_STAIR_BOUNDS.minZ - MORRO_STAIR_BOUNDS.maxZ) * t;
      const sy = terrainHeightAt(0, sz) + 0.08;
      sPos.set(0, sy, sz);
      sScale.set(4.6, 0.42, 1.35);
      stepMatrices.push(new THREE.Matrix4().compose(sPos, sQuat, sScale));
    }

    // Favela steep concrete escadarias
    for (const fs of FAVELA_STAIRS) {
      const fSteps = 78;
      const cx = (fs.minX + fs.maxX) / 2;
      const w = fs.maxX - fs.minX;
      for (let i = 0; i < fSteps; i++) {
        const t = i / (fSteps - 1);
        const sz = fs.maxZ + (fs.minZ - fs.maxZ) * t;
        const sy = terrainHeightAt(cx, sz) + 0.1;
        sPos.set(cx, sy, sz);
        sScale.set(w + 0.25, 0.48, 1.65);
        stepMatrices.push(new THREE.Matrix4().compose(sPos, sQuat, sScale));
      }
    }

    // Exterior concrete stairs leading onto every walkable Favela Laje (per-step grounded)
    for (const wl of WALKABLE_LAJES) {
      const lajeSteps = 16;
      for (let i = 0; i < lajeSteps; i++) {
        const t = (i + 0.5) / lajeSteps;
        const sy = wl.stairStartY + (wl.floorY - wl.stairStartY) * t;
        if (wl.stairDir === 'z_neg_up') {
          const sz = wl.stairMaxZ + (wl.stairMinZ - wl.stairMaxZ) * t;
          const cx = (wl.stairMinX + wl.stairMaxX) / 2;
          const groundBase = terrainHeightAt(cx, sz) - 0.65;
          const blockH = Math.max(0.65, sy - groundBase);
          sPos.set(cx, sy - blockH * 0.5, sz);
          sScale.set(wl.stairMaxX - wl.stairMinX, blockH, 0.62);
          stepMatrices.push(new THREE.Matrix4().compose(sPos, sQuat, sScale));
        } else {
          const sx = wl.stairMaxX + (wl.stairMinX - wl.stairMaxX) * t;
          const cz = (wl.stairMinZ + wl.stairMaxZ) / 2;
          const groundBase = terrainHeightAt(sx, cz) - 0.65;
          const blockH = Math.max(0.65, sy - groundBase);
          sPos.set(sx, sy - blockH * 0.5, cz);
          sScale.set(0.62, blockH, wl.stairMaxZ - wl.stairMinZ);
          stepMatrices.push(new THREE.Matrix4().compose(sPos, sQuat, sScale));
        }
      }
    }

    if (stepMatrices.length > 0) {
      const stepInst = new THREE.InstancedMesh(res.unitBoxGeo, res.concreteMat, stepMatrices.length);
      for (let i = 0; i < stepMatrices.length; i++) {
        stepInst.setMatrixAt(i, stepMatrices[i]);
      }
      stepInst.receiveShadow = true;
      stepInst.computeBoundingSphere();
      this.scene.add(stepInst);
    }

    // 7. Wooden Benches (Bairro + Favela Plaza)
    const benchPositions = [
      { x: 4.0, z: -0.1, rot: Math.PI },
      { x: -4.5, z: 22.0, rot: 0 },
      { x: 12.5, z: 22.0, rot: 0 },
      { x: -8.0, z: -242.0, rot: Math.PI / 2 },
      { x: 11.0, z: -240.0, rot: -Math.PI / 2 },
    ];
    for (const bp of benchPositions) {
      const bench = buildBench(res, castShadows);
      bench.position.set(bp.x, surfaceHeightAt(bp.x, bp.z), bp.z);
      bench.rotation.y = bp.rot;
      this.scene.add(bench);
    }

    // 8. Instanced Brazilian Houses (Bairro + Elevated Hillside Favela) + Two Walkable Kite Shops (Bairro & Favela)
    const instancedHouses = buildInstancedNeighborhoodHouses(
      this.worldData.houses,
      res,
      castShadows,
    );
    this.scene.add(instancedHouses.group);
    disposables.push(instancedHouses);

    const bairroShop = buildKiteShopBuilding(res, castShadows);
    this.scene.add(bairroShop.group);
    this.vendorHeadRefs.push(...bairroShop.vendorHeads);
    disposables.push(bairroShop);

    const favelaShop = buildFavelaKiteShopBuilding(res, castShadows);
    this.scene.add(favelaShop.group);
    this.vendorHeadRefs.push(...favelaShop.vendorHeads);
    disposables.push(favelaShop);

    const bikeShopGroup = buildBikeShopBuilding(castShadows);
    this.scene.add(bikeShopGroup);

    // 9. Instanced Utility Poles & Merged Sagging Overhead Power Lines
    const instancedPoles = buildInstancedUtilityPoles(
      this.worldData.poles,
      res,
      castShadows,
    );
    this.scene.add(instancedPoles.group);
    disposables.push(instancedPoles);

    const poleMap = new Map<string, THREE.Vector3>();
    for (const p of this.worldData.poles) {
      poleMap.set(p.id, new THREE.Vector3(p.x, surfaceHeightAt(p.x, p.z), p.z));
    }

    const wireMat = new THREE.LineBasicMaterial({ color: 0x262b33 });
    disposables.push(wireMat);
    this.powerWireSpans = [];
    const wireSegVerts: number[] = [];

    for (const [idA, idB] of this.worldData.wireLinks) {
      const posA = poleMap.get(idA);
      const posB = poleMap.get(idB);
      if (!posA || !posB) continue;
      if (posA.distanceTo(posB) > 46) continue;

      [-0.55, 0.55].forEach((offset) => {
        const start = new THREE.Vector3(posA.x + offset * 0.35, posA.y + 8.15, posA.z + offset * 0.35);
        const end = new THREE.Vector3(posB.x + offset * 0.35, posB.y + 8.15, posB.z + offset * 0.35);
        const mid = start.clone().lerp(end, 0.5);
        mid.y -= 0.56 + Math.abs(offset) * 0.12;
        this.powerWireSpans.push({
          ax: start.x,
          ay: start.y,
          az: start.z,
          mx: mid.x,
          my: mid.y,
          mz: mid.z,
          bx: end.x,
          by: end.y,
          bz: end.z,
        });
        const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
        const pts = curve.getPoints(10);
        for (let k = 0; k < pts.length - 1; k++) {
          wireSegVerts.push(pts[k].x, pts[k].y, pts[k].z, pts[k + 1].x, pts[k + 1].y, pts[k + 1].z);
        }
      });
    }

    if (wireSegVerts.length > 0) {
      const wireGeo = new THREE.BufferGeometry();
      wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wireSegVerts, 3));
      const wireLines = new THREE.LineSegments(wireGeo, wireMat);
      this.scene.add(wireLines);
      disposables.push(wireGeo);
    }

    // 10. Tropical Trees
    this.worldData.trees.forEach((t, idx) => {
      const { group, swayTarget } = buildTree(t, res, castShadows);
      this.scene.add(group);
      if (swayTarget) {
        this.palmCrowns.push({ obj: swayTarget, phaseOffset: idx * 1.1 });
      }
    });

    // 10b. Valley & Outer Hillside Instanced Foliage (creates lush green buffer between Bairro and Favela)
    const hillTreePoints: Array<{ x: number; z: number; scale: number; hue: number }> = [];
    for (let i = 0; i < 150; i++) {
      let hx: number;
      let hz: number;
      if (i < 75) {
        // Green valley slopes separating Bairro from Favela (stay clear of climbing road & central stairway)
        const side = i % 2 === 0 ? -1 : 1;
        hx = side * (16 + ((i * 23) % 145));
        hz = -58 - ((i * 19) % 158);
        if (Math.abs(hx - climbingRoadCenterX(hz)) < 14) continue;
        if (Math.abs(hx) < 8) continue;
      } else {
        // Outer flanks & ridges around Bairro and Favela
        const ang = ((i - 75) / 75) * Math.PI * 2;
        const rad = 182 + (i % 5) * 22;
        hx = Math.sin(ang) * rad;
        hz = Math.cos(ang) * rad * 0.9 - 95;
        if (hz < -405) continue;
      }
      hillTreePoints.push({
        x: hx,
        z: hz,
        scale: 1.05 + ((i * 37) % 10) * 0.08,
        hue: 0.29 + ((i % 7) - 3) * 0.012,
      });
    }

    if (hillTreePoints.length > 0) {
      const hillCanopyGeo = new THREE.DodecahedronGeometry(2.3, 1);
      const hillCanopyMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.25,
      });
      const hillTrees = new THREE.InstancedMesh(hillCanopyGeo, hillCanopyMat, hillTreePoints.length);
      const dummy = new THREE.Object3D();
      const treeColor = new THREE.Color();
      for (let i = 0; i < hillTreePoints.length; i++) {
        const pt = hillTreePoints[i];
        const hy = terrainHeightAt(pt.x, pt.z) + 1.0;
        dummy.position.set(pt.x, hy, pt.z);
        dummy.scale.set(pt.scale * 1.08, pt.scale * 0.82, pt.scale * 1.08);
        dummy.rotation.y = i * 0.9;
        dummy.updateMatrix();
        hillTrees.setMatrixAt(i, dummy.matrix);
        treeColor.setHSL(pt.hue, 0.56, 0.16 + (i % 4) * 0.025);
        hillTrees.setColorAt(i, treeColor);
      }
      hillTrees.computeBoundingSphere();
      this.scene.add(hillTrees);
      disposables.push(hillCanopyGeo, hillCanopyMat);
    }

    // 11. Subtle Floating Afternoon Dust / Breeze Particles
    const moteCount = 120;
    const positions = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 240;
      positions[i * 3 + 1] = 2.0 + Math.random() * 28;
      positions[i * 3 + 2] = -320 + Math.random() * 440;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const dustMat = new THREE.PointsMaterial({
      color: 0xfff5d6,
      size: 0.16,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.dustPositions = positions;
    this.dustPoints = new THREE.Points(dustGeo, dustMat);
    this.scene.add(this.dustPoints);
    disposables.push(dustGeo, dustMat);

    const equippedAtInit = getEquippedKite(this.inventoryState);
    this.kiteCustomization = equippedAtInit
      ? cloneCustomization(equippedAtInit.customization)
      : createDefaultCustomization();

    // 12. Brazilian 3D Pipa (scale 2.2) + Long Rabiola + 37-node Physical Line (supports 1000m) + Cabresto
    this.kite = buildBrazilianKite({
      scale: 2.2,
      maxAnisotropy: maxAniso,
      castShadow: castShadows,
      customization: this.kiteCustomization,
    });
    this.scene.add(this.kite.group);

    this.rabiola = new KiteRabiola(
      equippedAtInit && kiteHasRabiola(equippedAtInit.modelId)
        ? { totalLengthMeters: getEffectiveRabiolaMeters(equippedAtInit) }
        : undefined,
    );
    this.scene.add(this.rabiola.group);

    this.firstPersonRig = new FirstPersonRig(maxAniso);
    this.firstPersonRig.rootGroup.visible = this.phase === 'playing';
    this.scene.add(this.firstPersonRig.rootGroup);

    this.physicalLine = new KitePhysicalLine(37);
    this.scene.add(this.physicalLine.lineMesh);

    this.cabrestoPositions = new Float32Array(3 * 3);
    this.cabrestoGeo = new THREE.BufferGeometry();
    this.cabrestoGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.cabrestoPositions, 3),
    );
    const cabrestoMat = createDelicateThreadMaterial({
      color: 0xe8eff7,
      nearAlpha: 0.38,
      farAlpha: 0.12,
      attenRate: 0.034,
    });
    this.cabrestoMesh = new THREE.Line(this.cabrestoGeo, cabrestoMat);
    this.cabrestoMesh.frustumCulled = false;
    this.scene.add(this.cabrestoMesh);

    this.botManager = new KiteBotWorldManager(this.scene, maxAniso, castShadows);
    this.hunterManager = new KiteHunterWorldManager(this.scene, castShadows);

    this.syncKiteVisuals(0.016, true);

    this.disposeSceneAssets = () => {
      disposables.forEach((d) => d.dispose());
      this.skyDomeDispose?.();
      this.botManager?.dispose();
      this.hunterManager?.dispose();
      this.kite?.dispose();
      this.rabiola?.dispose();
      this.firstPersonRig?.dispose();
      this.physicalLine?.dispose();
      this.cabrestoGeo?.dispose();
      cabrestoMat.dispose();
      res.dispose();
      textures.dispose();
    };
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('contextmenu', this.onWindowContextMenu);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('mousedown', this.onMouseDown);
    canvas.addEventListener('contextmenu', this.onContextMenu);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    if (width <= 0 || height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private setKiteHint(msg: string, durationSec = 2.4): void {
    this.kiteHintText = msg;
    this.kiteHintTimer = durationSec;
  }

  private handleCollectKite(): void {
    if (this.kitePhysics.mode === 'stowed') {
      this.setKiteHint('Pipa já guardada · [E] Lançar', 2.0);
      this.pushHudSnapshot(true);
      return;
    }
    if (collectKite(this.kitePhysics, this.player)) {
      this.spinToggled = false;
      this.activePlayerCruzoPin = null;
      this.activeCruzoBotName = null;
      this.activeCruzoProgressPct = 0;
      this.activeRabiolaSnagMode = null;
      this.activeRabiolaSnagTargetName = null;
      this.activeRabiolaSnagProgressPct = 0;
      this.activeRabiolaSnagRemainingSec = 0;
      this.audio.playKiteCollect();

      if (this.caughtWorldKite) {
        const caught = this.caughtWorldKite;
        this.caughtWorldKite = null;
        const baseMeters = getBaseRabiolaMeters(caught.modelId);
        const extraMeters = Math.max(0, caught.rabiolaMeters - baseMeters);
        const res = addCapturedKiteToInventory(this.inventoryState, {
          cutId: caught.cutId,
          modelId: caught.modelId,
          name: caught.kiteName,
          extraRabiolaMeters: extraMeters,
          customization: caught.customization,
        });
        if (res.addedItem) {
          this.inventoryState = res.state;
          saveInventoryToStorage(this.inventoryState);
          this.callbacks.onInventoryChanged?.(cloneInventoryState(this.inventoryState));
          this.setKiteHint(`${res.addedItem.name} recolhida e guardada na aba Pipas [I]!`, 3.2);
        } else {
          this.setKiteHint(res.error ?? `${caught.kiteName} recolhida.`, 2.8);
        }
        const equipped = getEquippedKite(this.inventoryState);
        if (equipped) {
          this.rebuildKiteMeshFromConfig(equipped.customization);
          if (this.rabiola && kiteHasRabiola(equipped.modelId)) {
            this.rabiola.setTotalLengthMeters(getEffectiveRabiolaMeters(equipped));
          }
        }
      } else {
        this.setKiteHint('Pipa guardada · Pressione [E] para lançar', 2.8);
      }

      this.syncKiteVisuals(0.016, false);
      this.pushHudSnapshot(true);
    } else {
      this.setKiteHint('Recolha mais linha (Scroll ↓) ou aproxime-se para guardar [R]', 2.5);
      this.pushHudSnapshot(true);
    }
  }

  private handleGrabTrailingLine(): void {
    if (this.phase !== 'playing') return;
    if (this.kitePhysics.mode === 'flying') return;
    if (this.kitePhysics.mode === 'lost' && this.physicalLine?.sim.isRetracting) {
      this.setKiteHint('Aguarde recolher a linha atual...', 1.8);
      this.pushHudSnapshot(true);
      return;
    }

    const match = this.botManager?.findNearestGrabbableTrailingLine(this.player);
    if (!match) return;

    const extracted = this.botManager?.extractCutKiteForHandFlight(
      match.cutState.cutId,
      this.rabiola,
    );
    if (!extracted) return;
    if (this.bikeRideState.isRiding) {
      this.bikeRideState.isRiding = false;
      this.bikeRideState.speedMps = 0;
    }

    const { state, trailingPositions, trailingNodeCount, trailingLengthMeters } = extracted;
    const realMax = Math.max(0.8, trailingLengthMeters);
    const realMin = Math.max(0.75, Math.min(2.2, realMax * 0.45));

    this.caughtWorldKite = {
      cutId: state.cutId,
      modelId: state.modelId,
      kiteName: state.kiteName,
      customization: cloneCustomization(state.customization),
      rabiolaMeters: state.rabiolaMeters,
      maxLineLength: realMax,
      fromPlayer: Boolean(state.fromPlayer),
    };

    // Rebuild the visual kite using this exact world kite's model & silk customization
    this.rebuildKiteMeshFromConfig(state.customization);

    const kp = this.kitePhysics;
    const minHoverY = surfaceHeightAt(state.x, state.z) + 0.95;
    kp.mode = 'flying';
    kp.x = state.x;
    kp.y = state.hasLanded ? Math.max(state.y, minHoverY) : Math.max(state.y, minHoverY * 0.9);
    kp.z = state.z;
    kp.vx = state.vx;
    kp.vy = state.hasLanded ? Math.max(state.vy, 2.8) : Math.max(state.vy, 1.4);
    kp.vz = state.vz;
    kp.yaw = state.yaw;
    kp.pitch = Math.max(0.16, Math.min(0.42, state.pitch));
    kp.roll = state.roll;

    const hand = getPlayerHandPosition(this.player);
    const dist = Math.hypot(kp.x - hand.x, kp.y - hand.y, kp.z - hand.z);
    kp.maxLineLength = realMax;
    kp.minLineLength = realMin;
    kp.lineLength = Math.max(realMin, Math.min(realMax, dist));
    kp.targetLineLength = kp.lineLength;
    kp.letOutSlack = 0;
    kp.reelVelocity = 0;
    kp.tension = 0.28;
    kp.wingFlex = 0;
    kp.bicoAngle = Math.max(-Math.PI, Math.min(Math.PI, -kp.roll));
    kp.bicoAngVel = 0;
    kp.desbiqueActive = true;
    kp.isSpinning = false;
    kp.desbiqueSlack = Math.min(0.25, realMax * 0.12);
    kp.desbiquePulse = 0.6;
    kp.isPulling = false;
    kp.lockedBicoAngle = kp.bicoAngle;
    kp.diagonalTrimYaw = 0.12;
    kp.lockedTrimYaw = 0.12;
    kp.lostTimer = 0;

    this.playerLostKiteSpawnedToWorld = false;
    this.spinToggled = false;
    this.reelInHoldTimer = 0;
    this.activePlayerCruzoPin = null;
    this.activeCruzoBotName = null;
    this.activeCruzoProgressPct = 0;
    this.activeRabiolaSnagMode = null;
    this.activeRabiolaSnagTargetName = null;
    this.activeRabiolaSnagProgressPct = 0;
    this.activeRabiolaSnagRemainingSec = 0;

    // Position rig in bare-hand line mode so we have exact hand world positions for line init
    if (this.kite) {
      this.kite.group.position.set(kp.x, kp.y, kp.z);
      this.kite.group.rotation.order = 'YXZ';
      this.kite.group.rotation.set(kp.pitch, kp.yaw, kp.roll, 'YXZ');
      this.kite.group.updateMatrixWorld(true);
    }

    const rigSnap = this.firstPersonRig?.update(
      this.player,
      this.kitePhysics,
      null,
      this.zoomToggled,
      true,
      this.tourTime,
      0.016,
      true,
    );

    if (this.physicalLine && this.kite) {
      computeLocalBridleKnot(
        this.kite.anchors.bridleTop,
        this.kite.anchors.bridleBottom,
        this.kite.scale,
        _vecD,
      ).applyMatrix4(this.kite.group.matrixWorld);

      const reelExit =
        rigSnap && !this.customReelExitOverride
          ? rigSnap.rightHandLineWorld
          : getPlayerReelExitPosition(this.player, this.customReelExitOverride);
      const guidePoints =
        rigSnap && !this.customReelExitOverride ? [rigSnap.leftHandLineWorld] : [];

      this.physicalLine.resetFromTrailingLine(
        reelExit,
        _vecD,
        trailingPositions,
        trailingNodeCount,
        guidePoints,
      );
    }

    this.audio.playKiteLaunch();
    this.setKiteHint(
      `Pegou a linha de ${state.kiteName}! Linha restante: ${realMax.toFixed(1)}m`,
      3.6,
    );
    this.syncKiteVisuals(0.016, false);
    this.pushHudSnapshot(true);
  }

  private handleLaunchKite(): void {
    const equipped = getEquippedKite(this.inventoryState);
    if (!equipped) {
      this.setKiteHint('Nenhuma pipa equipada! Aperte [I] para equipar no inventário.', 3.2);
      this.pushHudSnapshot(true);
      return;
    }
    if (this.kitePhysics.mode === 'lost' && this.physicalLine?.sim.isRetracting) {
      this.setKiteHint('Aguarde recolher a linha restante...', 1.8);
      this.pushHudSnapshot(true);
      return;
    }
    if (this.bikeRideState.isRiding) {
      this.bikeRideState.isRiding = false;
      this.bikeRideState.speedMps = 0;
    }
    this.caughtWorldKite = null;
    // Sync 3D model and rabiola length to the equipped kite before launch
    this.rebuildKiteMeshFromConfig(equipped.customization);
    if (this.rabiola && kiteHasRabiola(equipped.modelId)) {
      this.rabiola.setTotalLengthMeters(getEffectiveRabiolaMeters(equipped));
    }
    if (launchKite(this.kitePhysics, this.player)) {
      this.playerLostKiteSpawnedToWorld = false;
      this.spinToggled = false;
      this.reelInHoldTimer = 0;
      this.activePlayerCruzoPin = null;
      this.activeCruzoBotName = null;
      this.activeCruzoProgressPct = 0;
      this.activeRabiolaSnagMode = null;
      this.activeRabiolaSnagTargetName = null;
      this.activeRabiolaSnagProgressPct = 0;
      this.activeRabiolaSnagRemainingSec = 0;
      this.audio.playKiteLaunch();
      this.syncKiteVisuals(0.016, true);
      this.setKiteHint(`${equipped.name} no alto!`, 1.8);
      this.pushHudSnapshot(true);
    }
  }

  private handleLoseKite(
    reason: 'wire' | 'manual' | 'cruzo',
    cutParamPlayer = 0.5,
  ): void {
    if (this.kitePhysics.mode !== 'flying') return;

    if (reason === 'cruzo' && this.botManager) {
      const caught = this.caughtWorldKite;
      const equipped = caught ? null : getEquippedKite(this.inventoryState);
      const modelId: KiteModelId = caught?.modelId ?? equipped?.modelId ?? 'peixinho';
      const kiteName = caught?.kiteName ?? equipped?.name ?? 'Sua Pipa';
      const rabiolaMeters = caught
        ? kiteHasRabiola(caught.modelId)
          ? caught.rabiolaMeters
          : 0
        : equipped && kiteHasRabiola(equipped.modelId)
          ? getEffectiveRabiolaMeters(equipped)
          : 0;
      const customization = cloneCustomization(
        caught?.customization ?? equipped?.customization ?? this.kiteCustomization,
      );
      this.playerCutBaseFill = computeReelWoundFillRatio({
        connected: true,
        lineLength: this.kitePhysics.lineLength,
        maxLineLength: this.kitePhysics.maxLineLength ?? 1000,
        isRetracting: false,
        retractProgress: 0,
      });
      const pStart = this.physicalLine
        ? Math.min(caught ? 1 : 2, this.physicalLine.sim.nodeCount - 4)
        : 0;
      const { normalizedCutParam, reelStubMeters } =
        this.physicalLine && this.physicalLine.sim.initialized
          ? measurePolylineSliceLengths(
              this.physicalLine.sim.positions,
              pStart,
              this.physicalLine.sim.nodeCount,
              cutParamPlayer,
            )
          : computeCutLineSegments(this.kitePhysics.lineLength, cutParamPlayer);

      // Spawn the persistent world voada kite carrying the exact severed piece of player's line BEFORE resetting/retracting
      this.botManager.spawnCutKiteFromPlayer({
        playerKite: this.kitePhysics,
        playerLine: this.physicalLine,
        playerRabiola: this.rabiola,
        modelId,
        kiteName,
        customization,
        rabiolaMeters,
        cutParamPlayer: normalizedCutParam,
      });

      loseKite(this.kitePhysics);
      this.playerLostKiteSpawnedToWorld = true;
      this.lmbDown = false;
      this.spinToggled = false;
      this.reelInHoldTimer = 0;
      this.touchPullHeld = false;
      this.activePlayerCruzoPin = null;
      this.activeCruzoBotName = null;
      this.activeCruzoProgressPct = 0;
      this.activeRabiolaSnagMode = null;
      this.activeRabiolaSnagTargetName = null;
      this.activeRabiolaSnagProgressPct = 0;
      this.activeRabiolaSnagRemainingSec = 0;

      this.physicalLine?.beginRetract(reelStubMeters, normalizedCutParam, pStart);

      if (equipped && !caught) {
        this.inventoryState = detachLostKiteFromInventory(
          this.inventoryState,
          equipped.instanceId,
        );
        saveInventoryToStorage(this.inventoryState);
        this.callbacks.onInventoryChanged?.(cloneInventoryState(this.inventoryState));
      }

      this.setKiteHint(
        'Linha cortada no cruzo! Sua pipa voou com o pedaço da linha — recolha e tente recuperá-la [E].',
        4.2,
      );
      this.pushHudSnapshot(true);
      return;
    }

    if (loseKite(this.kitePhysics)) {
      this.playerLostKiteSpawnedToWorld = false;
      this.lmbDown = false;
      this.spinToggled = false;
      this.reelInHoldTimer = 0;
      this.touchPullHeld = false;
      this.activePlayerCruzoPin = null;
      this.activeCruzoBotName = null;
      this.activeCruzoProgressPct = 0;
      this.activeRabiolaSnagMode = null;
      this.activeRabiolaSnagTargetName = null;
      this.activeRabiolaSnagProgressPct = 0;
      this.activeRabiolaSnagRemainingSec = 0;
      this.physicalLine?.beginRetract(this.kitePhysics.lineLength);
      this.setKiteHint(
        reason === 'wire'
          ? 'Linha cortada na fiação! Recolhendo linha...'
          : 'Pipa perdida! Recolhendo linha restante...',
        3.0,
      );
      this.pushHudSnapshot(true);
    }
  }

  private handleRecoverCutKite(
    cut: CutKiteEntityState,
    source: 'pickup' | 'aparo' = 'pickup',
  ): void {
    const baseMeters = getBaseRabiolaMeters(cut.modelId);
    const extraMeters = Math.max(0, cut.rabiolaMeters - baseMeters);
    const res = addCapturedKiteToInventory(this.inventoryState, {
      cutId: cut.cutId,
      modelId: cut.modelId,
      name: cut.kiteName,
      extraRabiolaMeters: extraMeters,
      customization: cut.customization,
    });

    if (res.addedItem || res.alreadyCollected) {
      this.botManager?.markCutKiteCollected(cut.cutId);
    }

    if (res.addedItem) {
      this.inventoryState = res.state;
      saveInventoryToStorage(this.inventoryState);
      this.callbacks.onInventoryChanged?.(cloneInventoryState(this.inventoryState));
      this.audio.playKiteCollect();
      this.setKiteHint(
        cut.fromPlayer
          ? source === 'aparo'
            ? `${res.addedItem.name} aparada de volta! Veja na aba Pipas [I].`
            : `Você recuperou sua ${res.addedItem.name}! Veja na aba Pipas [I].`
          : source === 'aparo'
          ? `${res.addedItem.name} aparada pela rabiola! Veja na aba Pipas [I].`
          : `${res.addedItem.name} recuperada! Veja na aba Pipas [I].`,
        3.6,
      );
      this.pushHudSnapshot(true);
    } else if (res.error) {
      this.setKiteHint(res.error, 2.5);
      this.pushHudSnapshot(true);
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'KeyM' && !e.repeat) {
      this.callbacks.onToggleMute();
      return;
    }

    if (this.phase === 'playing') {
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (!e.repeat) {
          this.exitPointerLock();
          this.callbacks.onPauseRequested();
        }
        return;
      }
      if (e.code === 'KeyI' && !e.repeat) {
        this.exitPointerLock();
        this.callbacks.onOpenInventory();
        return;
      }
      if (e.code === 'KeyG' && !e.repeat) {
        if (isNearBikeShopCounter(this.player)) {
          this.bikeRideState.isRiding = false;
          this.bikeRideState.speedMps = 0;
          this.exitPointerLock();
          this.callbacks.onOpenBikeShop();
        } else if (isNearShopCounter(this.player)) {
          this.bikeRideState.isRiding = false;
          this.bikeRideState.speedMps = 0;
          this.exitPointerLock();
          this.callbacks.onOpenShop();
        }
        return;
      }
      if (e.code === 'KeyB' && !e.repeat) {
        this.toggleBikeMount();
        return;
      }
      if (e.code === 'KeyR' && !e.repeat) {
        this.handleCollectKite();
        return;
      }
      if (e.code === 'KeyE' && !e.repeat) {
        const nearbyCut = this.botManager?.findNearestCollectibleCutKite(this.player);
        if (nearbyCut) {
          this.handleRecoverCutKite(nearbyCut);
          return;
        }
        this.handleLaunchKite();
        return;
      }
      if (e.code === 'KeyT' && !e.repeat) {
        this.handleGrabTrailingLine();
        return;
      }
      if (e.code === 'KeyK' && !e.repeat) {
        this.handleLoseKite('manual');
        return;
      }
      if (e.code === 'KeyQ' && !e.repeat) {
        this.zoomToggled = !this.zoomToggled;
        this.pushHudSnapshot(true);
        return;
      }
      if (e.code === 'Space' && !e.repeat) {
        this.jumpQueued = true;
      }
      this.heldKeys.add(e.code);
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private onWindowBlur = (): void => {
    this.clearInputs();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearInputs();
    }
  };

  private onPointerLockChange = (): void => {
    const locked = document.pointerLockElement === this.renderer.domElement;
    if (locked && !this.pointerLocked) {
      this.skipNextLockedMove = true;
    }
    this.pointerLocked = locked;
    this.pushHudSnapshot(true);
  };

  private onContextMenu = (e: MouseEvent): void => {
    if (this.phase === 'playing') {
      e.preventDefault();
    }
  };

  private onWindowContextMenu = (e: MouseEvent): void => {
    if (this.phase === 'playing') {
      e.preventDefault();
    }
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.phase !== 'playing') return;
    e.preventDefault();
    if (this.kitePhysics.mode !== 'flying') return;
    const steps = Math.max(0.5, Math.min(4.0, Math.abs(e.deltaY) / 100));
    if (e.deltaY > 0) {
      this.reelInAccum += steps;
      this.reelInHoldTimer = 0.28;
    } else if (e.deltaY < 0) {
      const cap = this.kitePhysics.maxLineLength;
      if (
        this.caughtWorldKite &&
        cap != null &&
        this.kitePhysics.targetLineLength >= cap - 0.05
      ) {
        this.setKiteHint(
          `Limite máximo da linha restante (${cap.toFixed(1)}m) atingido!`,
          1.8,
        );
      }
      this.letOutAccum += steps;
    }
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (this.phase !== 'playing') return;
    this.audio.unlock();

    if (e.button === 0) {
      // Left mouse button pressed -> Puxão immediately (locks bico & accelerates)
      this.lmbDown = true;

      // Request Pointer Lock on desktop clicks when not yet locked
      if (!this.pointerLocked && this.renderer.domElement.requestPointerLock) {
        try {
          const res = this.renderer.domElement.requestPointerLock() as unknown as Promise<void> | undefined;
          if (res && typeof res.catch === 'function') {
            res.catch(() => {
              // Ignore if blocked by iframe/browser policy
            });
          }
        } catch {
          // Ignore
        }
      }
    } else if (e.button === 1) {
      e.preventDefault();
      this.isMiddleDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    } else if (e.button === 2) {
      // Right mouse button (1 click): toggle kite spin ON / OFF (returns smoothly upright when stopped)
      e.preventDefault();
      this.rmbDown = true;
      if (this.kitePhysics.mode === 'flying') {
        this.spinToggled = !this.spinToggled;
        this.pushHudSnapshot(true);
      }
    }
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.phase !== 'playing') return;
    const zoomSens = this.zoomToggled ? 0.52 : 1.0;

    if (this.pointerLocked) {
      if (this.skipNextLockedMove) {
        this.skipNextLockedMove = false;
        return;
      }
      const mx = Math.max(-55, Math.min(55, e.movementX));
      const my = Math.max(-55, Math.min(55, e.movementY));
      applyLookDelta(this.player, mx, my, this.settings.sensitivity * zoomSens);
    } else if (this.isMiddleDragging) {
      const dx = Math.max(-55, Math.min(55, e.clientX - this.lastMouseX));
      const dy = Math.max(-55, Math.min(55, e.clientY - this.lastMouseY));
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      applyLookDelta(this.player, dx * 1.4, dy * 1.4, this.settings.sensitivity * zoomSens);
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.lmbDown = false;
    } else if (e.button === 1) {
      this.isMiddleDragging = false;
    } else if (e.button === 2) {
      this.rmbDown = false;
    }
  };

  public clearInputs(): void {
    this.heldKeys.clear();
    this.jumpQueued = false;
    this.isMiddleDragging = false;
    this.lmbDown = false;
    this.rmbDown = false;
    this.zoomToggled = false;
    this.reelInAccum = 0;
    this.reelInHoldTimer = 0;
    this.letOutAccum = 0;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchJumpQueued = false;
    this.touchJumpHeld = false;
    this.touchPullHeld = false;
  }

  public exitPointerLock(): void {
    if (document.pointerLockElement) {
      try {
        document.exitPointerLock();
      } catch {
        // Ignore
      }
    }
    this.pointerLocked = false;
  }

  public setPhase(nextPhase: GamePhase): void {
    const prevPhase = this.phase;
    this.phase = nextPhase;
    if (nextPhase === 'playing') {
      this.clearInputs();
      this.audio.unlock();
      // Entering play from title must not auto-fly a kite when none is equipped
      if (prevPhase === 'title' && !getEquippedKite(this.inventoryState)) {
        this.kitePhysics.mode = 'stowed';
      }
      this.syncCameraForPhase();
      this.syncKiteVisuals(0.016, false);
      this.renderer.render(this.scene, this.camera);
      this.pushHudSnapshot(true);
    } else {
      if (nextPhase === 'title' && !getEquippedKite(this.inventoryState)) {
        // Show decorative demo kite in sky during Title Tour
        this.spinToggled = false;
        this.kitePhysics = createInitialKiteState(this.player);
        this.rebuildKiteMeshFromConfig(createDefaultCustomization());
        this.rabiola?.setTotalLengthMeters(10);
      }
      this.exitPointerLock();
      this.clearInputs();
      this.audio.pauseAmbience();
      this.syncCameraForPhase();
      this.renderer.render(this.scene, this.camera);
    }
  }

  private syncCameraForPhase(): void {
    if (this.phase === 'title') {
      const t = this.tourTime * 0.14;
      const camX = Math.sin(t) * 34 + 2;
      const camZ = 42 + Math.cos(t * 0.8) * 18;
      const camY = 19.5 + Math.sin(t * 1.3) * 3.0;
      _vecA.set(camX, camY, camZ);
      _vecB.set(0, 14.0, -160);
      this.camera.position.copy(_vecA);
      this.camera.lookAt(_vecB);
    } else {
      this.camera.position.set(
        this.player.x,
        this.player.y + PLAYER_EYE_HEIGHT,
        this.player.z,
      );
      this.camera.rotation.set(this.player.pitch, this.player.yaw, 0, 'YXZ');
    }
  }

  public resetPlayerPosition(): void {
    this.player = createInitialPlayerState();
    this.kitePhysics = createInitialKiteState(this.player);
    // Player spawns on map with kite stowed (never flying automatically)
    this.kitePhysics.mode = 'stowed';
    this.caughtWorldKite = null;
    this.playerLostKiteSpawnedToWorld = false;
    this.spinToggled = false;
    this.activePlayerCruzoPin = null;
    this.activeCruzoBotName = null;
    this.activeCruzoProgressPct = 0;
    this.activeRabiolaSnagMode = null;
    this.activeRabiolaSnagTargetName = null;
    this.activeRabiolaSnagProgressPct = 0;
    this.activeRabiolaSnagRemainingSec = 0;
    this.kiteHintText = null;
    this.kiteHintTimer = 0;
    this.clearInputs();
    this.syncKiteVisuals(0.016, true);
    this.pushHudSnapshot(true);
  }

  public updateSettings(next: GameSettings): void {
    this.settings = next;
    this.audio.setMuted(next.muted);
  }

  // Mobile touch control hooks
  public setTouchMove(x: number, y: number): void {
    this.touchMoveX = x;
    this.touchMoveY = y;
  }

  public triggerTouchJump(held: boolean): void {
    if (held && !this.touchJumpHeld) {
      this.touchJumpQueued = true;
      this.audio.unlock();
    }
    this.touchJumpHeld = held;
  }

  public applyTouchLook(dx: number, dy: number): void {
    if (this.phase !== 'playing') return;
    applyLookDelta(this.player, dx * 1.5, dy * 1.5, this.settings.sensitivity);
  }

  public setTouchPull(held: boolean): void {
    if (held) this.audio.unlock();
    this.touchPullHeld = held;
  }

  public triggerTouchSpinToggle(): void {
    if (this.phase !== 'playing' || this.kitePhysics.mode !== 'flying') return;
    this.audio.unlock();
    this.spinToggled = !this.spinToggled;
    this.pushHudSnapshot(true);
  }

  public triggerTouchReelIn(): void {
    if (this.phase !== 'playing' || this.kitePhysics.mode !== 'flying') return;
    this.audio.unlock();
    this.reelInAccum += 1.0;
    this.reelInHoldTimer = 0.28;
  }

  public triggerTouchCollectOrLaunch(): void {
    if (this.phase !== 'playing') return;
    this.audio.unlock();
    const nearbyCut = this.botManager?.findNearestCollectibleCutKite(this.player);
    if (nearbyCut) {
      this.handleRecoverCutKite(nearbyCut);
      return;
    }
    if (this.kitePhysics.mode === 'flying') {
      this.handleCollectKite();
    } else {
      this.handleLaunchKite();
    }
  }

  public triggerTouchGrabLine(): void {
    if (this.phase !== 'playing') return;
    this.audio.unlock();
    this.handleGrabTrailingLine();
  }

  private getSurfaceAtPlayer(): SurfaceType {
    const { x, y, z } = this.player;
    for (const wl of WALKABLE_LAJES) {
      if (
        y >= wl.floorY - 0.6 &&
        x >= wl.minX &&
        x <= wl.maxX &&
        z >= wl.minZ &&
        z <= wl.maxZ
      ) {
        return 'concrete';
      }
    }
    if (
      (x >= CAMPINHO_BOUNDS.minX &&
        x <= CAMPINHO_BOUNDS.maxX &&
        z >= CAMPINHO_BOUNDS.minZ &&
        z <= CAMPINHO_BOUNDS.maxZ) ||
      PARK_FIELDS.some(
        (p) => p.surface === 'dirt' && x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ,
      )
    ) {
      return 'dirt';
    }
    if (
      (z <= -38.5 && z >= -225 && Math.abs(x - climbingRoadCenterX(z)) <= 4.4) ||
      (z < -225 && z >= -396 && Math.abs(x - favelaRoadCenterX(z)) <= 4.1)
    ) {
      return 'asphalt';
    }
    if (
      x >= FAVELA_PLAZA_BOUNDS.minX &&
      x <= FAVELA_PLAZA_BOUNDS.maxX &&
      z >= FAVELA_PLAZA_BOUNDS.minZ &&
      z <= FAVELA_PLAZA_BOUNDS.maxZ
    ) {
      return 'concrete';
    }
    for (const r of ROADS) {
      if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) {
        return 'asphalt';
      }
    }
    for (const s of SIDEWALKS) {
      if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) {
        return 'concrete';
      }
    }
    return 'grass';
  }

  private rebuildKiteMeshFromConfig(nextConfig: KiteCustomizationConfig): void {
    this.kiteCustomization = cloneCustomization(nextConfig);
    if (this.kite) {
      this.scene.remove(this.kite.group);
      this.kite.dispose();
    }
    this.kite = buildBrazilianKite({
      scale: 2.2,
      maxAnisotropy: this.maxAnisotropy,
      castShadow: this.castShadows,
      customization: this.kiteCustomization,
    });
    this.scene.add(this.kite.group);
  }

  public getKiteCustomization(): KiteCustomizationConfig {
    const equipped = getEquippedKite(this.inventoryState);
    if (equipped) return cloneCustomization(equipped.customization);
    return cloneCustomization(this.kiteCustomization);
  }

  public getInventoryState(): InventoryState {
    return cloneInventoryState(this.inventoryState);
  }

  public buyKite(modelId: KiteModelId): BuyKiteResult {
    const res = buyKiteFromShop(this.inventoryState, modelId);
    if (!res.error && res.boughtItem) {
      this.inventoryState = res.state;
      saveInventoryToStorage(this.inventoryState);
      this.callbacks.onInventoryChanged?.(cloneInventoryState(this.inventoryState));
      this.pushHudSnapshot(true);
    }
    return res;
  }

  public equipKiteById(instanceId: string): void {
    this.inventoryState = equipKite(this.inventoryState, instanceId);
    saveInventoryToStorage(this.inventoryState);
    const equipped = getEquippedKite(this.inventoryState);
    if (equipped) {
      this.rebuildKiteMeshFromConfig(equipped.customization);
      if (this.rabiola && kiteHasRabiola(equipped.modelId)) {
        this.rabiola.setTotalLengthMeters(getEffectiveRabiolaMeters(equipped));
      }
      // Keep stowed until player presses [E] to launch
      this.caughtWorldKite = null;
      this.kitePhysics.mode = 'stowed';
      this.playerLostKiteSpawnedToWorld = false;
      this.spinToggled = false;
      this.activePlayerCruzoPin = null;
      this.activeCruzoBotName = null;
      this.activeCruzoProgressPct = 0;
      this.activeRabiolaSnagMode = null;
      this.activeRabiolaSnagTargetName = null;
      this.activeRabiolaSnagProgressPct = 0;
      this.activeRabiolaSnagRemainingSec = 0;
      this.setKiteHint(`${equipped.name} equipada! Pressione [E] para empinar.`, 3.0);
    }
    this.syncKiteVisuals(0.016, false);
    this.renderer.render(this.scene, this.camera);
    this.callbacks.onInventoryChanged?.(cloneInventoryState(this.inventoryState));
    this.pushHudSnapshot(true);
  }

  public unequipCurrentKite(): void {
    this.inventoryState = unequipKite(this.inventoryState);
    saveInventoryToStorage(this.inventoryState);
    this.caughtWorldKite = null;
    this.kitePhysics.mode = 'stowed';
    this.playerLostKiteSpawnedToWorld = false;
    this.spinToggled = false;
    this.activePlayerCruzoPin = null;
    this.activeCruzoBotName = null;
    this.activeCruzoProgressPct = 0;
    this.activeRabiolaSnagMode = null;
    this.activeRabiolaSnagTargetName = null;
    this.activeRabiolaSnagProgressPct = 0;
    this.activeRabiolaSnagRemainingSec = 0;
    this.setKiteHint('Pipa guardada no inventário.', 2.2);
    this.syncKiteVisuals(0.016, false);
    this.renderer.render(this.scene, this.camera);
    this.callbacks.onInventoryChanged?.(cloneInventoryState(this.inventoryState));
    this.pushHudSnapshot(true);
  }

  public equipGearById(gearId: string): void {
    this.inventoryState = equipGearItem(this.inventoryState, gearId);
    saveInventoryToStorage(this.inventoryState);
    this.callbacks.onInventoryChanged?.(cloneInventoryState(this.inventoryState));
    this.pushHudSnapshot(true);
  }

  public addRabiolaMeterToItem(instanceId: string): AddRabiolaResult {
    const res = addRabiolaMeter(this.inventoryState, instanceId);
    if (res.added) {
      this.inventoryState = res.state;
      saveInventoryToStorage(this.inventoryState);
      const equipped = getEquippedKite(this.inventoryState);
      if (equipped && equipped.instanceId === instanceId && this.rabiola && kiteHasRabiola(equipped.modelId)) {
        this.rabiola.setTotalLengthMeters(res.newTotalMeters);
        this.syncKiteVisuals(0.016, true);
        this.renderer.render(this.scene, this.camera);
      }
      this.callbacks.onInventoryChanged?.(cloneInventoryState(this.inventoryState));
      this.pushHudSnapshot(true);
    }
    return res;
  }

  public applyKiteCustomization(
    nextConfig: KiteCustomizationConfig,
    targetInstanceId?: string | null,
  ): void {
    const equipped = getEquippedKite(this.inventoryState);
    const idToUpdate = targetInstanceId ?? equipped?.instanceId ?? this.inventoryState.kites[0]?.instanceId;
    if (idToUpdate) {
      this.inventoryState = updateOwnedKiteCustomization(
        this.inventoryState,
        idToUpdate,
        nextConfig,
      );
      saveInventoryToStorage(this.inventoryState);
      this.callbacks.onInventoryChanged?.(cloneInventoryState(this.inventoryState));
    }

    const updatedEquipped = getEquippedKite(this.inventoryState);
    if (!idToUpdate || (updatedEquipped && updatedEquipped.instanceId === idToUpdate)) {
      this.rebuildKiteMeshFromConfig(updatedEquipped ? updatedEquipped.customization : nextConfig);
      this.syncKiteVisuals(0.016, false);
      this.renderer.render(this.scene, this.camera);
    }
    this.pushHudSnapshot(true);
  }

  public setReelExitOverride(pos: { x: number; y: number; z: number } | null): void {
    this.customReelExitOverride = pos ? { ...pos } : null;
  }

  public getReelAnchorInfo(): ReelAnchorInfo | null {
    return this.physicalLine?.getReelAnchorInfo() ?? null;
  }

  public buyBike(bikeId: BikeId): BuyBikeResult {
    const res = buyBikeFromShop(this.inventoryState, bikeId);
    if (!res.error && res.boughtBikeId) {
      this.inventoryState = res.state;
      saveInventoryToStorage(this.inventoryState);
      this.callbacks.onInventoryChanged?.(cloneInventoryState(this.inventoryState));
      this.setKiteHint(
        `${getBikeSpec(res.boughtBikeId).name} comprada! Aperte [B] para pedalar.`,
        3.4,
      );
      this.pushHudSnapshot(true);
    }
    return res;
  }

  public equipBikeById(bikeId: BikeId): void {
    this.inventoryState = equipBike(this.inventoryState, bikeId);
    saveInventoryToStorage(this.inventoryState);
    this.callbacks.onInventoryChanged?.(cloneInventoryState(this.inventoryState));
    this.pushHudSnapshot(true);
  }

  public toggleBikeMount(): void {
    if (this.phase !== 'playing') return;
    if (this.bikeRideState.isRiding) {
      this.bikeRideState.isRiding = false;
      this.bikeRideState.speedMps = 0;
      this.bikeRideState.steerAngle = 0;
      this.bikeRideState.leanRoll = 0;
      this.setKiteHint('Desceu da bicicleta.', 1.8);
      this.syncKiteVisuals(0.016, false);
      this.renderer.render(this.scene, this.camera);
      this.pushHudSnapshot(true);
      return;
    }

    const bikeSpec = getEquippedBikeSpec(this.inventoryState);
    if (!bikeSpec) {
      this.setKiteHint('Compre uma bicicleta na Bicicletaria do Bairro primeiro ([G])!', 3.0);
      this.pushHudSnapshot(true);
      return;
    }
    if (this.kitePhysics.mode === 'flying') {
      this.setKiteHint('Recolha sua pipa [R] antes de subir na bicicleta.', 2.6);
      this.pushHudSnapshot(true);
      return;
    }
    this.bikeRideState.isRiding = true;
    this.bikeRideState.speedMps = 0;
    this.bikeRideState.steerAngle = 0;
    this.bikeRideState.leanRoll = 0;
    this.setKiteHint(
      `${bikeSpec.name}: [W] acelerar · [S] frear · [A/D] virar · [B] descer`,
      3.5,
    );
    this.syncKiteVisuals(0.016, false);
    this.renderer.render(this.scene, this.camera);
    this.pushHudSnapshot(true);
  }

  public triggerTouchShopInteract(): void {
    if (this.phase !== 'playing') return;
    if (isNearBikeShopCounter(this.player)) {
      this.bikeRideState.isRiding = false;
      this.bikeRideState.speedMps = 0;
      this.exitPointerLock();
      this.callbacks.onOpenBikeShop();
      return;
    }
    if (isNearShopCounter(this.player)) {
      this.bikeRideState.isRiding = false;
      this.bikeRideState.speedMps = 0;
      this.exitPointerLock();
      this.callbacks.onOpenShop();
    }
  }

  public triggerTouchInventory(): void {
    if (this.phase === 'playing') {
      this.exitPointerLock();
      this.callbacks.onOpenInventory();
    }
  }

  private pushHudSnapshot(force = false): void {
    const zone = getZoneName(this.player.x, this.player.z, this.player.y);
    const compass = getCompassInfo(this.player.yaw);
    const alt = Math.round(this.player.y);
    const rawLineLen =
      this.kitePhysics.mode === 'lost' && this.physicalLine?.sim.isRetracting
        ? this.physicalLine.sim.retractRemainingLength
        : this.kitePhysics.lineLength;
    const lineLen = Math.round(rawLineLen * 10) / 10;
    const tensionPct = Math.round(this.kitePhysics.tension * 100);
    const kiteAlt = Math.max(0, Math.round(this.kitePhysics.y));
    const canCollect = canCollectKite(this.kitePhysics, this.player);
    const hint = this.kiteHintText ?? '';
    const bicoAngleDeg = Math.round((this.kitePhysics.bicoAngle * 180) / Math.PI);
    const lineSlackM = Math.round(this.kitePhysics.desbiqueSlack * 100) / 100;
    const nearShopCounter = isNearShopCounter(this.player);
    const isZooming = this.zoomToggled;
    const rigSnap = this.firstPersonRig?.getSnapshot();
    const rigPalmRollDeg = rigSnap?.rightPalmRollDeg ?? -6;
    const rigCupped = rigSnap?.cuppedAmount ?? 0;
    const rigZoomDropY = rigSnap?.zoomDropY ?? 0;
    const rigReelBlend = rigSnap?.reelInBlend ?? 0;

    const equipped = getEquippedKite(this.inventoryState);
    const activeCaught = this.caughtWorldKite && this.kitePhysics.mode === 'flying'
      ? this.caughtWorldKite
      : null;
    const equippedKiteName = activeCaught ? activeCaught.kiteName : (equipped?.name ?? null);
    const equippedKiteModelId = activeCaught ? activeCaught.modelId : (equipped?.modelId ?? null);
    const equippedHasRabiola = activeCaught
      ? kiteHasRabiola(activeCaught.modelId)
      : equipped
        ? kiteHasRabiola(equipped.modelId)
        : false;
    const equippedRabiolaMeters = activeCaught
      ? activeCaught.rabiolaMeters
      : equipped
        ? getEffectiveRabiolaMeters(equipped)
        : 0;
    const isHoldingRecoveredLine = Boolean(activeCaught);
    const maxLineLength =
      Math.round(
        (this.kitePhysics.maxLineLength ?? KITE_PHYSICS_CONSTANTS.maxLineLength) * 10,
      ) / 10;

    const coins = this.inventoryState.coins;
    const cruzoActive = Boolean(this.activeCruzoBotName && this.kitePhysics.mode === 'flying');
    const cruzoProgressPct = cruzoActive ? this.activeCruzoProgressPct : 0;
    const cruzoBotName = cruzoActive ? this.activeCruzoBotName : null;
    const rabiolaSnagActive = Boolean(
      this.activeRabiolaSnagMode && this.kitePhysics.mode === 'flying',
    );
    const rabiolaSnagMode = rabiolaSnagActive ? this.activeRabiolaSnagMode : null;
    const rabiolaSnagTargetName = rabiolaSnagActive
      ? this.activeRabiolaSnagTargetName
      : null;
    const rabiolaSnagProgressPct = rabiolaSnagActive
      ? this.activeRabiolaSnagProgressPct
      : 0;
    const rabiolaSnagRemainingSec = rabiolaSnagActive
      ? this.activeRabiolaSnagRemainingSec
      : 0;
    const nearbyCut = this.botManager?.findNearestCollectibleCutKite(this.player) ?? null;
    const nearbyCutKiteName = nearbyCut?.kiteName ?? null;
    const canOfferLineGrab =
      this.kitePhysics.mode !== 'flying' &&
      !(this.kitePhysics.mode === 'lost' && this.physicalLine?.sim.isRetracting);
    const nearbyGrabbableLineMatch = canOfferLineGrab
      ? (this.botManager?.findNearestGrabbableTrailingLine(this.player) ?? null)
      : null;
    const nearbyGrabbableLineKiteName = nearbyGrabbableLineMatch?.cutState.kiteName ?? null;
    const botsFlyingCount = this.botManager?.getFlyingBotsCount() ?? 0;
    const cutKitesCount = this.botManager?.cutKites.length ?? 0;
    const nearBikeShopCounter = isNearBikeShopCounter(this.player);
    const ownedBikesCount = this.inventoryState.ownedBikes.length;
    const equippedBike = getEquippedBikeSpec(this.inventoryState);
    const equippedBikeName = equippedBike?.name ?? null;
    const isRidingBike = this.bikeRideState.isRiding;
    const bikeSpeedKmh = isRidingBike
      ? Math.round(Math.abs(this.bikeRideState.speedMps) * 3.6 * 10) / 10
      : 0;
    const hunterCounts = this.hunterManager?.getCountsSnapshot() ?? {
      bairroActive: 0,
      favelaActive: 0,
    };
    const activeBairroHunters = hunterCounts.bairroActive;
    const activeFavelaHunters = hunterCounts.favelaActive;
    const botRange = this.botManager?.getBotMaxLineRange() ?? { min: 300, max: 500 };

    const key = `${zone}|${compass.deg}|${alt}|${this.player.isGrounded}|${this.player.isSprinting}|${this.pointerLocked}|${this.kitePhysics.mode}|${lineLen}|${maxLineLength}|${isHoldingRecoveredLine}|${tensionPct}|${this.kitePhysics.windSpeedKmh}|${kiteAlt}|${canCollect}|${hint}|${this.kitePhysics.isPulling}|${this.spinToggled}|${this.kitePhysics.desbiqueActive}|${bicoAngleDeg}|${lineSlackM}|${nearShopCounter}|${nearBikeShopCounter}|${isZooming}|${rigPalmRollDeg}|${rigCupped}|${rigZoomDropY}|${rigReelBlend}|${equippedKiteName}|${equippedKiteModelId}|${equippedHasRabiola}|${equippedRabiolaMeters}|${coins}|${cruzoActive}|${cruzoProgressPct}|${cruzoBotName}|${rabiolaSnagActive}|${rabiolaSnagMode}|${rabiolaSnagTargetName}|${rabiolaSnagProgressPct}|${rabiolaSnagRemainingSec}|${nearbyCutKiteName}|${nearbyGrabbableLineKiteName}|${botsFlyingCount}|${cutKitesCount}|${ownedBikesCount}|${equippedBikeName}|${isRidingBike}|${bikeSpeedKmh}|${activeBairroHunters}|${activeFavelaHunters}|${botRange.min}-${botRange.max}`;
    if (!force && key === this.lastHudKey) return;
    this.lastHudKey = key;

    this.callbacks.onHudUpdate({
      zone,
      compassDeg: compass.deg,
      compassLabel: compass.label,
      altitude: alt,
      isGrounded: this.player.isGrounded,
      isSprinting: this.player.isSprinting,
      pointerLocked: this.pointerLocked,
      kiteMode: this.kitePhysics.mode,
      lineLength: lineLen,
      tensionPct,
      windSpeedKmh: this.kitePhysics.windSpeedKmh,
      kiteAltitude: kiteAlt,
      canCollect,
      kiteHint: this.kiteHintText,
      isPulling: this.kitePhysics.isPulling,
      isSpinning: this.spinToggled,
      desbiqueActive: this.kitePhysics.desbiqueActive,
      bicoAngleDeg,
      lineSlackM,
      nearShopCounter,
      isZooming,
      rigPalmRollDeg,
      rigCupped,
      rigZoomDropY,
      rigReelBlend,
      equippedKiteName,
      equippedKiteModelId,
      equippedHasRabiola,
      equippedRabiolaMeters,
      coins,
      cruzoActive,
      cruzoProgressPct,
      cruzoBotName,
      rabiolaSnagActive,
      rabiolaSnagMode,
      rabiolaSnagTargetName,
      rabiolaSnagProgressPct,
      rabiolaSnagRemainingSec,
      nearbyCutKiteName,
      nearbyGrabbableLineKiteName,
      isHoldingRecoveredLine,
      maxLineLength,
      botsFlyingCount,
      cutKitesCount,
      nearBikeShopCounter,
      ownedBikesCount,
      equippedBikeName,
      isRidingBike,
      bikeSpeedKmh,
      activeBairroHunters,
      activeFavelaHunters,
      botMaxLineMin: botRange.min,
      botMaxLineMax: botRange.max,
    });
  }

  private scheduleNextTick(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => {
        if (!this.disposed) this.tick();
      });
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private syncKiteVisuals(dt: number, resetRabiola = false): void {
    if (!this.kite || !this.rabiola) return;
    const kp = this.kitePhysics;
    const equipped = getEquippedKite(this.inventoryState);
    const activeWorldKite = this.caughtWorldKite;
    const inTitle = this.phase === 'title';
    const hasEquippedOrTitle = inTitle || Boolean(activeWorldKite) || Boolean(equipped);
    const showRetractingCutLineOnly =
      !inTitle && kp.mode === 'lost' && this.playerLostKiteSpawnedToWorld;
    const showKite =
      hasEquippedOrTitle &&
      (kp.mode === 'flying' ||
        (kp.mode === 'lost' && !this.playerLostKiteSpawnedToWorld));
    const activeModelId = activeWorldKite?.modelId ?? equipped?.modelId ?? null;
    const showRabiola =
      showKite && (inTitle || (activeModelId !== null && kiteHasRabiola(activeModelId)));

    this.kite.group.visible = showKite;
    this.rabiola.setVisible(showRabiola);
    if (this.cabrestoMesh) this.cabrestoMesh.visible = showKite;

    // Update first-person hands/arms/carretilha rig whenever playing (even if kite is stowed)
    const isPlaying = this.phase === 'playing';
    const isZooming = isPlaying && this.zoomToggled;
    const prevAnchor = this.physicalLine?.getReelAnchorInfo() ?? null;
    const bareHandMode = Boolean(
      activeWorldKite && (kp.mode === 'flying' || kp.mode === 'lost'),
    );
    const activeBikeSpec = this.bikeRideState.isRiding
      ? getEquippedBikeSpec(this.inventoryState)
      : null;
    const playerWoundFill = computeReelWoundFillRatio({
      connected: kp.mode === 'flying',
      lineLength: kp.lineLength,
      maxLineLength: kp.maxLineLength ?? 1000,
      isRetracting: Boolean(prevAnchor?.isRetracting),
      retractProgress: this.physicalLine?.sim.retractProgress ?? 0,
      baseFillAtCut: this.playerCutBaseFill,
    });
    const rigSnap = this.firstPersonRig?.update(
      this.player,
      this.kitePhysics,
      prevAnchor,
      isZooming,
      isPlaying,
      this.tourTime,
      dt,
      bareHandMode,
      activeBikeSpec ? { ride: this.bikeRideState, spec: activeBikeSpec } : null,
      playerWoundFill,
    );

    if (!showKite && !showRetractingCutLineOnly) {
      this.physicalLine?.setVisible(false);
      return;
    }

    if (showKite) {
      this.kite.group.position.set(kp.x, kp.y, kp.z);
      this.kite.group.rotation.order = 'YXZ';
      this.kite.group.rotation.set(kp.pitch, kp.yaw, kp.roll, 'YXZ');
      this.kite.setWingFlex(kp.wingFlex);
      this.kite.group.updateMatrixWorld(true);

      // Tail anchor -> Rabiola simulation (completely skipped when model has no rabiola, e.g. Raia)
      if (showRabiola) {
        _vecC.copy(this.kite.anchors.tailAnchor).applyMatrix4(this.kite.group.matrixWorld);
        if (resetRabiola) {
          _vecD.set(kp.windX, -0.25, kp.windZ);
          this.rabiola.resetAt(_vecC, _vecD);
        } else {
          this.rabiola.update(
            _vecC,
            {
              windX: kp.windX,
              windY: kp.windY,
              windZ: kp.windZ,
              kiteVx: kp.vx,
              kiteVy: kp.vy,
              kiteVz: kp.vz,
              desbiquePulse: kp.desbiquePulse,
              isPulling: kp.isPulling,
              desbiqueActive: kp.desbiqueActive,
            },
            this.tourTime,
            dt,
            terrainHeightAt,
          );
        }
      }

      // Cabresto (2-leg bridle) + single continuous Physical Line from reel exit to bridle knot
      _vecA.copy(this.kite.anchors.bridleTop).applyMatrix4(this.kite.group.matrixWorld);
      _vecB.copy(this.kite.anchors.bridleBottom).applyMatrix4(this.kite.group.matrixWorld);
      computeLocalBridleKnot(
        this.kite.anchors.bridleTop,
        this.kite.anchors.bridleBottom,
        this.kite.scale,
        _vecD,
      ).applyMatrix4(this.kite.group.matrixWorld);

      if (this.cabrestoPositions && this.cabrestoGeo) {
        this.cabrestoPositions[0] = _vecA.x;
        this.cabrestoPositions[1] = _vecA.y;
        this.cabrestoPositions[2] = _vecA.z;
        this.cabrestoPositions[3] = _vecD.x;
        this.cabrestoPositions[4] = _vecD.y;
        this.cabrestoPositions[5] = _vecD.z;
        this.cabrestoPositions[6] = _vecB.x;
        this.cabrestoPositions[7] = _vecB.y;
        this.cabrestoPositions[8] = _vecB.z;
        (this.cabrestoGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      }
    }

    if (this.physicalLine) {
      const usingRigAnchors = Boolean(rigSnap && isPlaying && !this.customReelExitOverride);
      const releasedBlend = bareHandMode ? 0 : (rigSnap?.lineReleasedToSpool ?? 0);
      const reelExit = usingRigAnchors
        ? bareHandMode
          ? rigSnap!.rightHandLineWorld
          : {
              x:
                rigSnap!.rightHandLineWorld.x +
                (rigSnap!.cupLipWorld.x - rigSnap!.rightHandLineWorld.x) * releasedBlend,
              y:
                rigSnap!.rightHandLineWorld.y +
                (rigSnap!.cupLipWorld.y - rigSnap!.rightHandLineWorld.y) * releasedBlend,
              z:
                rigSnap!.rightHandLineWorld.z +
                (rigSnap!.cupLipWorld.z - rigSnap!.rightHandLineWorld.z) * releasedBlend,
            }
        : getPlayerReelExitPosition(this.player, this.customReelExitOverride);
      const guidePoints = usingRigAnchors
        ? bareHandMode
          ? [rigSnap!.leftHandLineWorld]
          : releasedBlend > 0.75
            ? [rigSnap!.spoolWorld]
            : [rigSnap!.spoolWorld, rigSnap!.cupLipWorld]
        : [];
      const lineAttachTarget = showKite ? _vecD : reelExit;

      if (resetRabiola && showKite) {
        this.physicalLine.resetAt(reelExit, lineAttachTarget, guidePoints);
      } else {
        this.physicalLine.update({
          reelExit,
          guidePoints,
          kiteAttach: lineAttachTarget,
          connectedToKite: kp.mode === 'flying',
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
          elapsedTime: this.tourTime,
          dt,
          groundHeightFn: surfaceHeightAt,
          boxColliders: this.worldData.boxColliders,
          cylinderColliders: this.worldData.cylinderColliders,
          cruzoPin: this.activePlayerCruzoPin,
          colliderQuery: this.colliderQuery,
          slowRetract: showRetractingCutLineOnly,
          retractSpeedMax: showRetractingCutLineOnly
            ? Math.max(4.0, Math.min(28.0, this.physicalLine.sim.retractInitialLength / 12.0))
            : undefined,
        });

        // Once progressive retraction completes on a lost kite, ready next kite launch
        if (kp.mode === 'lost' && !this.physicalLine.sim.isRetracting) {
          kp.mode = 'stowed';
          this.playerLostKiteSpawnedToWorld = false;
          if (this.caughtWorldKite) {
            this.caughtWorldKite = null;
            const eq = getEquippedKite(this.inventoryState);
            if (eq) {
              this.rebuildKiteMeshFromConfig(eq.customization);
              if (this.rabiola && kiteHasRabiola(eq.modelId)) {
                this.rabiola.setTotalLengthMeters(getEffectiveRabiolaMeters(eq));
              }
            }
          }
          kp.lineLength = 10.5;
          kp.targetLineLength = 10.5;
          this.setKiteHint(
            getEquippedKite(this.inventoryState)
              ? 'Linha recolhida · Pressione [E] para lançar nova pipa'
              : 'Linha recolhida · Recupere sua pipa [E] ou equipe outra [I]',
            3.0,
          );
          this.pushHudSnapshot(true);
        }
      }
    }
  }

  private tick(): void {
    if (this.disposed) return;
    const nowMs = performance.now();
    const rawDt = Math.max(0, (nowMs - this.lastTickMs) / 1000);
    this.lastTickMs = nowMs;
    const dt = Math.min(rawDt, 0.05);

    // Ambient world motion (runs gently in title & playing, pauses in paused/shops)
    if (this.phase !== 'paused' && this.phase !== 'shop' && this.phase !== 'bike_shop') {
      this.tourTime += dt;
      if (this.skyDomeMat) {
        this.skyDomeMat.uniforms.uTime.value = this.tourTime;
      }
      for (let i = 0; i < this.palmCrowns.length; i++) {
        const pc = this.palmCrowns[i];
        pc.obj.rotation.z = Math.sin(this.tourTime * 1.3 + pc.phaseOffset) * 0.045;
        pc.obj.rotation.x = Math.cos(this.tourTime * 1.0 + pc.phaseOffset) * 0.03;
      }
      for (let i = 0; i < this.vendorHeadRefs.length; i++) {
        const head = this.vendorHeadRefs[i];
        head.rotation.y = Math.sin(this.tourTime * 0.85 + i * 2.1) * 0.24;
        head.rotation.x = Math.sin(this.tourTime * 1.3 + i * 1.4) * 0.05;
      }
      if (this.dustPoints && this.dustPositions) {
        for (let i = 0; i < this.dustPositions.length; i += 3) {
          this.dustPositions[i] += dt * 0.65;
          this.dustPositions[i + 2] += dt * 3.8;
          if (this.dustPositions[i] > 120) this.dustPositions[i] = -120;
          if (this.dustPositions[i + 2] > 160) this.dustPositions[i + 2] = -340;
        }
        this.dustPoints.geometry.attributes.position.needsUpdate = true;
      }
    }

    if (this.phase === 'title') {
      // Gentle airborne kite simulation during Title Tour
      stepKitePhysics(
        this.kitePhysics,
        this.player,
        {
          isPulling: false,
          reelInSteps: 0,
          letOutSteps: 0,
          titleTour: true,
        },
        this.tourTime,
        dt,
        surfaceHeightAt,
      );
      this.botManager?.update(
        this.tourTime,
        dt,
        this.kitePhysics,
        null,
        this.inventoryState.equippedLinhaId,
        false,
        this.worldData.boxColliders,
        this.worldData.cylinderColliders,
        undefined,
        false,
        this.colliderQuery,
      );
      this.hunterManager?.update(this.botManager?.getCutKiteStates() ?? [], dt, {
        boxColliders: this.worldData.boxColliders,
        cylinderColliders: this.worldData.cylinderColliders,
        colliderQuery: this.colliderQuery,
        onCutKiteCollected: (cutId) => {
          this.botManager?.markCutKiteCollected(cutId);
        },
      });
      this.syncKiteVisuals(dt, false);

      if (this.firstPersonRig) {
        this.firstPersonRig.rootGroup.visible = false;
      }
      if (Math.abs(this.camera.fov - 72) > 0.05) {
        this.camera.fov = 72;
        this.camera.updateProjectionMatrix();
      }
      // Smooth Live World Camera Tour framing Bairro, green climbing valley, elevated Favela & Rocky Mountain
      this.syncCameraForPhase();
    } else if (this.phase === 'playing') {
      // Keyboard + touch movement input
      const kFwd =
        (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp') ? 1 : 0) -
        (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown') ? 1 : 0);
      const kStr =
        (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight') ? 1 : 0) -
        (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft') ? 1 : 0);

      const fwd = Math.max(-1, Math.min(1, kFwd + this.touchMoveY));
      const str = Math.max(-1, Math.min(1, kStr + this.touchMoveX));
      const sprint =
        this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight');
      const jumpPressed = this.jumpQueued || this.touchJumpQueued;
      const jumpHeld = this.heldKeys.has('Space') || this.touchJumpHeld;

      this.jumpQueued = false;
      this.touchJumpQueued = false;

      const equippedBikeSpec = this.bikeRideState.isRiding
        ? getEquippedBikeSpec(this.inventoryState)
        : null;

      if (this.bikeRideState.isRiding && equippedBikeSpec) {
        const bikeRes = stepFirstPersonBike(this.bikeRideState, {
          x: this.player.x,
          y: this.player.y,
          z: this.player.z,
          yaw: this.player.yaw,
          dt,
          input: {
            throttle: fwd,
            steerInput: -str,
            sprint,
          },
          spec: equippedBikeSpec,
          surfaceHeightAt,
          boxColliders: this.worldData.boxColliders,
          cylinderColliders: this.worldData.cylinderColliders,
          worldBounds: WORLD_BOUNDS,
        });
        this.player.x = bikeRes.x;
        this.player.y = bikeRes.y;
        this.player.z = bikeRes.z;
        this.player.yaw = bikeRes.yaw;
        this.player.vx = -Math.sin(bikeRes.yaw) * this.bikeRideState.speedMps;
        this.player.vz = -Math.cos(bikeRes.yaw) * this.bikeRideState.speedMps;
        this.player.vy = 0;
        this.player.isGrounded = true;
        this.player.isSprinting = sprint;

        this.camera.position.set(
          this.player.x,
          this.player.y + PLAYER_EYE_HEIGHT + this.bikeRideState.cameraBobY,
          this.player.z,
        );
        this.camera.rotation.set(
          this.player.pitch,
          this.player.yaw,
          this.bikeRideState.cameraTiltRoll,
          'YXZ',
        );
      } else {
        if (this.bikeRideState.isRiding) {
          this.bikeRideState.isRiding = false;
        }
        const stepRes = stepPlayer(
          this.player,
          {
            forward: fwd,
            strafe: str,
            sprint,
            jumpPressed,
            jumpHeld,
          },
          dt,
          this.worldData.boxColliders,
          this.worldData.cylinderColliders,
        );

        if (stepRes.justJumped) this.audio.playJump();
        if (stepRes.justLanded) this.audio.playLand();
        if (stepRes.stepTrigger) {
          this.audio.playFootstep(this.getSurfaceAtPlayer(), this.player.isSprinting);
        }

        // First-person camera with subtle distance-synced walk bob
        const speedMag = Math.hypot(this.player.vx, this.player.vz);
        const bobAmp = this.player.isGrounded ? Math.min(1, speedMag / 5) * 0.042 : 0;
        const bobY = Math.sin(this.player.walkDistance * 3.6) * bobAmp;
        const bobX = Math.cos(this.player.walkDistance * 1.8) * bobAmp * 0.45;

        this.camera.position.set(
          this.player.x + Math.cos(this.player.yaw) * bobX,
          this.player.y + PLAYER_EYE_HEIGHT + bobY,
          this.player.z - Math.sin(this.player.yaw) * bobX,
        );
        this.camera.rotation.set(this.player.pitch, this.player.yaw, 0, 'YXZ');
      }

      // Direct control: LMB/PUXAR pressed = Puxão, released = Desbique
      const isPulling = this.lmbDown || this.touchPullHeld;

      const wasPulling = this.kitePhysics.isPulling;
      const wasSpinning = this.kitePhysics.isSpinning;
      const wasDesbique = this.kitePhysics.desbiqueActive;

      this.reelInHoldTimer = Math.max(0, this.reelInHoldTimer - dt);
      const playerReelingIn =
        this.reelInAccum > 0 ||
        this.kitePhysics.reelVelocity > 0.08 ||
        this.reelInHoldTimer > 0;

      const kiteRes = stepKitePhysics(
        this.kitePhysics,
        this.player,
        {
          isPulling,
          isSpinning: this.spinToggled,
          reelInSteps: this.reelInAccum,
          letOutSteps: this.letOutAccum,
        },
        this.tourTime,
        dt,
        surfaceHeightAt,
      );

      this.reelInAccum = 0;
      this.letOutAccum = 0;

      if (kiteRes.enteredDesbique) {
        this.audio.playDesbique();
      }

      // Check overhead power-wire contact while flying fast or pulling
      if (this.kitePhysics.mode === 'flying') {
        const kSpeed = Math.hypot(
          this.kitePhysics.vx,
          this.kitePhysics.vy,
          this.kitePhysics.vz,
        );
        if (
          (kSpeed > 4.5 || this.kitePhysics.isPulling) &&
          checkKitePowerWireContact(
            this.kitePhysics.x,
            this.kitePhysics.y,
            this.kitePhysics.z,
            this.powerWireSpans,
            0.5,
          )
        ) {
          this.handleLoseKite('wire');
        }
      }

      if (this.botManager) {
        const wasCruzoActive = Boolean(this.activeCruzoBotName);
        const wasSnagActive = Boolean(this.activeRabiolaSnagMode);
        const botStep = this.botManager.update(
          this.tourTime,
          dt,
          this.kitePhysics,
          this.physicalLine,
          this.inventoryState.equippedLinhaId,
          true,
          this.worldData.boxColliders,
          this.worldData.cylinderColliders,
          this.player,
          playerReelingIn,
          this.colliderQuery,
        );
        this.activePlayerCruzoPin = botStep.playerPin;
        if (botStep.cruzoResult.active && botStep.cruzoResult.engagedBotId) {
          const engagedBot = this.botManager.bots.find(
            (b) => b.sim.id === botStep.cruzoResult.engagedBotId,
          );
          this.activeCruzoBotName = engagedBot?.sim.name ?? 'Pipeiro';
          this.activeCruzoProgressPct = Math.round(botStep.cruzoResult.botCutProgress * 100);
        } else {
          this.activeCruzoBotName = null;
          this.activeCruzoProgressPct = 0;
        }

        if (botStep.rabiolaSnagResult.active) {
          this.activeRabiolaSnagMode = botStep.rabiolaSnagResult.mode;
          this.activeRabiolaSnagTargetName = botStep.rabiolaSnagResult.targetName;
          this.activeRabiolaSnagProgressPct = Math.round(
            botStep.rabiolaSnagResult.aparoProgress * 100,
          );
          this.activeRabiolaSnagRemainingSec =
            Math.round(botStep.rabiolaSnagResult.remainingSec * 10) / 10;
        } else {
          this.activeRabiolaSnagMode = null;
          this.activeRabiolaSnagTargetName = null;
          this.activeRabiolaSnagProgressPct = 0;
          this.activeRabiolaSnagRemainingSec = 0;
        }

        if (botStep.aparoCapturedCut) {
          this.handleRecoverCutKite(botStep.aparoCapturedCut, 'aparo');
        } else if (botStep.justCutKiteName) {
          this.audio.playLineCut();
          if (
            botStep.rabiolaSnagResult.active &&
            botStep.rabiolaSnagResult.mode === 'cut_voada'
          ) {
            this.setKiteHint(
              `${botStep.justCutKiteName} cortada e presa na linha! Enrole na carretilha (Scroll ↓) para recolher.`,
              4.6,
            );
          } else {
            this.setKiteHint(
              `Você cortou ${botStep.justCutKiteName}! Apare pela rabiola ou pegue com [E].`,
              4.2,
            );
          }
          this.pushHudSnapshot(true);
        } else if (botStep.cruzoResult.playerCut) {
          this.audio.playLineCut();
          this.handleLoseKite(
            'cruzo',
            botStep.cruzoResult.cutParamPlayer ?? 0.5,
          );
        } else if (botStep.rabiolaSnagResult.justReleased) {
          this.setKiteHint('Rabiola escapou naturalmente da linha.', 1.8);
          this.pushHudSnapshot(true);
        } else if (
          wasCruzoActive !== Boolean(this.activeCruzoBotName) ||
          wasSnagActive !== Boolean(this.activeRabiolaSnagMode)
        ) {
          this.pushHudSnapshot(true);
        }

        // Step active Kite Hunter Bots (on foot & on bikes) in Bairro & Favela
        this.hunterManager?.update(this.botManager.getCutKiteStates(), dt, {
          boxColliders: this.worldData.boxColliders,
          cylinderColliders: this.worldData.cylinderColliders,
          colliderQuery: this.colliderQuery,
          onCutKiteCollected: (cutId) => {
            this.botManager?.markCutKiteCollected(cutId);
          },
        });
      }

      this.syncKiteVisuals(dt, false);

      // Smooth Zoom camera FOV transition synced with FirstPersonRig zoomFactor (72° -> 38°)
      const zoomBlend = this.firstPersonRig?.state.zoomFactor ?? 0;
      const targetFov = 72 - zoomBlend * 34;
      if (Math.abs(targetFov - this.camera.fov) > 0.02) {
        this.camera.fov = targetFov;
        this.camera.updateProjectionMatrix();
      }

      if (
        kiteRes.enteredDesbique ||
        kiteRes.enteredPuxao ||
        wasPulling !== this.kitePhysics.isPulling ||
        wasSpinning !== this.kitePhysics.isSpinning ||
        wasDesbique !== this.kitePhysics.desbiqueActive
      ) {
        this.pushHudSnapshot(true);
      }

      if (this.kiteHintTimer > 0) {
        this.kiteHintTimer -= dt;
        if (this.kiteHintTimer <= 0) {
          this.kiteHintText = null;
          this.kiteHintTimer = 0;
        }
      }

      // Throttle HUD updates to <= 8Hz and only on value changes
      this.hudTimer += dt;
      if (this.hudTimer >= 0.12) {
        this.hudTimer = 0;
        this.pushHudSnapshot();
      }
    }

    this.renderer.render(this.scene, this.camera);
    this.scheduleNextTick();
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('contextmenu', this.onWindowContextMenu);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);

    this.renderer.domElement.removeEventListener('mousedown', this.onMouseDown);
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenu);
    this.renderer.domElement.removeEventListener('wheel', this.onWheel);
    this.resizeObserver?.disconnect();

    this.exitPointerLock();
    this.audio.dispose();
    this.disposeSceneAssets?.();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

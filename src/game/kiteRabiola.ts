import * as THREE from 'three';
import { createDelicateThreadMaterial } from './kiteLine';

export interface RabiolaWindState {
  windX: number;
  windY: number;
  windZ: number;
  kiteVx: number;
  kiteVy: number;
  kiteVz: number;
  desbiquePulse: number;
  isPulling: boolean;
  desbiqueActive?: boolean;
}

export interface RabiolaConfig {
  spineNodeCount?: number;
  segmentLength?: number;
  ribbonCount?: number;
  totalLengthMeters?: number;
}

export interface RabiolaSnagPin {
  paramU: number; // 0..1 along spine (0 = tailAnchor, 1 = rabiola tip)
  contactPoint: { x: number; y: number; z: number };
  hookNormal: { x: number; y: number; z: number };
  lineTangent?: { x: number; y: number; z: number }; // player line tangent at contactPoint
  hookOffset: number; // meters of hook wrap where player line catches rabiola
  strength: number; // 0..1 coupling strength
  tangleTightness?: number; // 0..1 how tightly coiled/embolada around the line
}

interface RibbonState {
  anchorSpineIdx: number;
  length: number;
  width: number;
  phase: number;
  twistPhase: number;
  // 4 control points in world space (root + 3 flexible segments -> tip moves freest)
  px: Float32Array;
  py: Float32Array;
  pz: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  vz: Float32Array;
}

const RIBBON_SEGMENTS = 5; // 6 cross-sections per ribbon -> realistic folds & bends
const RIBBON_VERTS_PER = (RIBBON_SEGMENTS + 1) * 2;
const RIBBON_TRIS_PER = RIBBON_SEGMENTS * 2;

export class KiteRabiola {
  public readonly group = new THREE.Group();
  public spineCount = 28;
  public segLen = 0.38;
  public ribbonCount = 26;

  // White central line Verlet chain
  private spinePos!: Float32Array;
  private spinePrev!: Float32Array;
  private spineLineGeo: THREE.BufferGeometry | null = null;
  private spineLineMat: THREE.ShaderMaterial;
  private spineLine: THREE.Line | null = null;

  // Individual black plastic ribbons packed into one zero-GC BufferGeometry
  private ribbons: RibbonState[] = [];
  private ribbonGeo: THREE.BufferGeometry | null = null;
  private ribbonMat: THREE.MeshStandardMaterial;
  private ribbonMesh: THREE.Mesh | null = null;
  private ribbonPositions!: Float32Array;

  private initialized = false;
  private hasSmoothPin = false;
  private smoothContact = { x: 0, y: 0, z: 0 };
  private smoothTangent = { x: 0, y: 0.707, z: -0.707 };
  private smoothNormal = { x: 0, y: 1, z: 0 };
  private smoothParamU = 0.5;

  constructor(config: RabiolaConfig = {}) {
    this.group.name = 'kite_rabiola';
    // Ultra-fine cotton thread for the rabiola spine (finer than main flying line near & far)
    this.spineLineMat = createDelicateThreadMaterial({
      color: 0xeef3f9,
      opacity: 1.0,
      nearAlpha: 0.34,
      farAlpha: 0.10,
      attenRate: 0.036,
    });
    // Light, delicate glossy plastic sacolinha fitinha sheen
    this.ribbonMat = new THREE.MeshStandardMaterial({
      color: 0x11151b,
      roughness: 0.26,
      metalness: 0.14,
      side: THREE.DoubleSide,
    });

    if (typeof config.totalLengthMeters === 'number') {
      const specs = this.computeCountsForMeters(config.totalLengthMeters);
      this.rebuildMeshes(specs.spineCount, specs.segLen, specs.ribbonCount);
    } else {
      this.rebuildMeshes(
        config.spineNodeCount ?? 28,
        config.segmentLength ?? 0.38,
        config.ribbonCount ?? 26,
      );
    }
  }

  private computeCountsForMeters(meters: number): {
    spineCount: number;
    segLen: number;
    ribbonCount: number;
  } {
    const clamped = Math.max(1, Math.min(25, meters));
    const spineCount = Math.max(6, Math.round(clamped / 0.36) + 1);
    const segLen = clamped / (spineCount - 1);
    const ribbonCount = Math.max(6, Math.round(clamped * 2.5));
    return { spineCount, segLen, ribbonCount };
  }

  public getTotalLengthMeters(): number {
    return (this.spineCount - 1) * this.segLen;
  }

  public setTotalLengthMeters(meters: number): void {
    const clamped = Math.max(1, Math.min(25, meters));
    if (Math.abs(this.getTotalLengthMeters() - clamped) < 0.01) return;
    const specs = this.computeCountsForMeters(clamped);
    this.rebuildMeshes(specs.spineCount, specs.segLen, specs.ribbonCount);
  }

  public isInitialized(): boolean {
    return this.initialized;
  }

  public getSpineCount(): number {
    return this.spineCount;
  }

  public getSpinePositions(): Float32Array {
    return this.spinePos;
  }

  public copyStateFrom(source: KiteRabiola): void {
    if (!source.isInitialized()) return;
    if (source.spineCount === this.spineCount) {
      this.spinePos.set(source.spinePos);
      this.spinePrev.set(source.spinePrev);
      const count = Math.min(this.ribbons.length, source.ribbons.length);
      for (let r = 0; r < count; r++) {
        this.ribbons[r].px.set(source.ribbons[r].px);
        this.ribbons[r].py.set(source.ribbons[r].py);
        this.ribbons[r].pz.set(source.ribbons[r].pz);
        this.ribbons[r].vx.set(source.ribbons[r].vx);
        this.ribbons[r].vy.set(source.ribbons[r].vy);
        this.ribbons[r].vz.set(source.ribbons[r].vz);
      }
      this.initialized = true;
      if (this.spineLineGeo) {
        (this.spineLineGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      }
      this.syncRibbonMeshGeometry(0, 0.5);
    }
  }

  private rebuildMeshes(spineCount: number, segLen: number, ribbonCount: number): void {
    if (this.spineLine) {
      this.group.remove(this.spineLine);
      this.spineLine = null;
    }
    if (this.spineLineGeo) {
      this.spineLineGeo.dispose();
      this.spineLineGeo = null;
    }
    if (this.ribbonMesh) {
      this.group.remove(this.ribbonMesh);
      this.ribbonMesh = null;
    }
    if (this.ribbonGeo) {
      this.ribbonGeo.dispose();
      this.ribbonGeo = null;
    }

    this.spineCount = spineCount;
    this.segLen = segLen;
    this.ribbonCount = ribbonCount;
    this.ribbons = [];
    this.initialized = false;

    // 1. Central thin white line
    this.spinePos = new Float32Array(this.spineCount * 3);
    this.spinePrev = new Float32Array(this.spineCount * 3);
    this.spineLineGeo = new THREE.BufferGeometry();
    this.spineLineGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.spinePos, 3),
    );
    this.spineLine = new THREE.Line(this.spineLineGeo, this.spineLineMat);
    this.spineLine.frustumCulled = false;
    this.group.add(this.spineLine);

    // 2. Individual slender glossy black plastic ribbons (fitinhas pretas)
    for (let r = 0; r < this.ribbonCount; r++) {
      const frac = r / Math.max(1, this.ribbonCount - 1);
      const anchorSpineIdx = Math.min(
        this.spineCount - 1,
        Math.max(1, Math.round(1 + frac * (this.spineCount - 2))),
      );
      const length = 0.28 + ((r * 37) % 10) * 0.011;
      const width = 0.017 + ((r * 13) % 4) * 0.0020;
      this.ribbons.push({
        anchorSpineIdx,
        length,
        width,
        phase: r * 1.37,
        twistPhase: r * 2.13,
        px: new Float32Array(4),
        py: new Float32Array(4),
        pz: new Float32Array(4),
        vx: new Float32Array(4),
        vy: new Float32Array(4),
        vz: new Float32Array(4),
      });
    }

    const totalVerts = this.ribbonCount * RIBBON_VERTS_PER;
    this.ribbonPositions = new Float32Array(totalVerts * 3);
    const indices = new Uint16Array(this.ribbonCount * RIBBON_TRIS_PER * 3);
    let idxPtr = 0;
    for (let r = 0; r < this.ribbonCount; r++) {
      const baseV = r * RIBBON_VERTS_PER;
      for (let s = 0; s < RIBBON_SEGMENTS; s++) {
        const v0 = baseV + s * 2;
        const v1 = v0 + 1;
        const v2 = v0 + 2;
        const v3 = v0 + 3;
        indices[idxPtr++] = v0;
        indices[idxPtr++] = v1;
        indices[idxPtr++] = v2;
        indices[idxPtr++] = v1;
        indices[idxPtr++] = v3;
        indices[idxPtr++] = v2;
      }
    }

    this.ribbonGeo = new THREE.BufferGeometry();
    this.ribbonGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.ribbonPositions, 3),
    );
    this.ribbonGeo.setIndex(new THREE.BufferAttribute(indices, 1));

    this.ribbonMesh = new THREE.Mesh(this.ribbonGeo, this.ribbonMat);
    this.ribbonMesh.frustumCulled = false;
    this.group.add(this.ribbonMesh);
  }

  public resetAt(anchor: THREE.Vector3, windDir: THREE.Vector3): void {
    const dir = windDir.clone();
    if (dir.lengthSq() < 1e-4) dir.set(0, -0.3, -1);
    dir.normalize();

    for (let i = 0; i < this.spineCount; i++) {
      const x = anchor.x + dir.x * i * this.segLen;
      const y = anchor.y + dir.y * i * this.segLen - i * 0.04;
      const z = anchor.z + dir.z * i * this.segLen;
      this.spinePos[i * 3] = x;
      this.spinePos[i * 3 + 1] = y;
      this.spinePos[i * 3 + 2] = z;
      this.spinePrev[i * 3] = x;
      this.spinePrev[i * 3 + 1] = y;
      this.spinePrev[i * 3 + 2] = z;
    }

    for (let r = 0; r < this.ribbons.length; r++) {
      const rb = this.ribbons[r];
      const ax = this.spinePos[rb.anchorSpineIdx * 3];
      const ay = this.spinePos[rb.anchorSpineIdx * 3 + 1];
      const az = this.spinePos[rb.anchorSpineIdx * 3 + 2];
      const step = rb.length / 3;
      for (let k = 0; k < 4; k++) {
        rb.px[k] = ax + dir.x * step * k * 0.4;
        rb.py[k] = ay - step * k * 0.9;
        rb.pz[k] = az + dir.z * step * k * 0.4;
        rb.vx[k] = 0;
        rb.vy[k] = 0;
        rb.vz[k] = 0;
      }
    }

    this.initialized = true;
    this.hasSmoothPin = false;
    this.syncRibbonMeshGeometry(0, 0);
  }

  public update(
    anchorWorld: THREE.Vector3,
    wind: RabiolaWindState,
    elapsedTime: number,
    rawDt: number,
    groundHeightFn: (x: number, z: number) => number,
    snagPin?: RabiolaSnagPin | null,
  ): void {
    const dt = Math.min(rawDt, 0.05);
    if (dt <= 0) return;

    // Effective airflow relative to kite motion
    const flowX = wind.windX - wind.kiteVx * 0.35;
    const flowY = wind.windY - wind.kiteVy * 0.35;
    const flowZ = wind.windZ - wind.kiteVz * 0.35;
    const flowMag = Math.hypot(flowX, flowY, flowZ) || 0.001;

    if (!this.initialized) {
      this.resetAt(
        anchorWorld,
        new THREE.Vector3(flowX / flowMag, -0.25, flowZ / flowMag),
      );
      return;
    }

    // 1. Update central white line Verlet physics
    const rawPin = snagPin && snagPin.strength > 0.01 ? snagPin : null;
    if (!rawPin) {
      this.hasSmoothPin = false;
    } else if (!this.hasSmoothPin) {
      this.smoothContact = { ...rawPin.contactPoint };
      const rt = rawPin.lineTangent ?? { x: 0, y: 0.707, z: -0.707 };
      this.smoothTangent = { ...rt };
      this.smoothNormal = { ...rawPin.hookNormal };
      this.smoothParamU = rawPin.paramU;
      this.hasSmoothPin = true;
    } else {
      const pinBlend = 1 - Math.exp(-16 * dt);
      this.smoothContact.x += (rawPin.contactPoint.x - this.smoothContact.x) * pinBlend;
      this.smoothContact.y += (rawPin.contactPoint.y - this.smoothContact.y) * pinBlend;
      this.smoothContact.z += (rawPin.contactPoint.z - this.smoothContact.z) * pinBlend;
      const rt = rawPin.lineTangent ?? this.smoothTangent;
      this.smoothTangent.x += (rt.x - this.smoothTangent.x) * pinBlend;
      this.smoothTangent.y += (rt.y - this.smoothTangent.y) * pinBlend;
      this.smoothTangent.z += (rt.z - this.smoothTangent.z) * pinBlend;
      this.smoothNormal.x += (rawPin.hookNormal.x - this.smoothNormal.x) * pinBlend;
      this.smoothNormal.y += (rawPin.hookNormal.y - this.smoothNormal.y) * pinBlend;
      this.smoothNormal.z += (rawPin.hookNormal.z - this.smoothNormal.z) * pinBlend;
      this.smoothParamU += (rawPin.paramU - this.smoothParamU) * pinBlend;
    }

    const activePin = rawPin;
    const pinNodeF = activePin
      ? Math.max(1, Math.min(this.spineCount - 1, this.smoothParamU * (this.spineCount - 1)))
      : -1;
    const pinRadiusNodes = 2.8;

    // Build orthonormal basis (tx,ty,tz = player line tangent; ux,uy,uz; vx,vy,vz) for embolada coil
    let ltx = 0;
    let lty = 0.707;
    let ltz = -0.707;
    let lux = 0;
    let luy = 1;
    let luz = 0;
    let lvx = 1;
    let lvy = 0;
    let lvz = 0;
    const tightness = activePin ? Math.max(0, Math.min(1, activePin.tangleTightness ?? 0.5)) : 0;

    // Helix geometry chosen so chord distance between adjacent wrapped nodes matches segLen
    // (prevents stretch constraints and helical wrap from fighting each other and jittering!)
    const coilAngleStep = 1.15 + tightness * 0.35;
    const coilRadius = activePin ? 0.065 + Math.min(0.11, activePin.hookOffset * 0.42) : 0.08;
    const circChord = 2 * coilRadius * Math.sin(coilAngleStep * 0.5);
    const coilAxialStep = Math.sqrt(Math.max(0.02, this.segLen * this.segLen - circChord * circChord));

    if (activePin) {
      const tMag = Math.hypot(this.smoothTangent.x, this.smoothTangent.y, this.smoothTangent.z) || 1;
      ltx = this.smoothTangent.x / tMag;
      lty = this.smoothTangent.y / tMag;
      ltz = this.smoothTangent.z / tMag;

      const hn = this.smoothNormal;
      const dotHT = hn.x * ltx + hn.y * lty + hn.z * ltz;
      lux = hn.x - ltx * dotHT;
      luy = hn.y - lty * dotHT;
      luz = hn.z - ltz * dotHT;
      let uMag = Math.hypot(lux, luy, luz);
      if (uMag < 1e-4) {
        const ax = Math.abs(ltx) < 0.8 ? 1 : 0;
        const ay = Math.abs(ltx) < 0.8 ? 0 : 1;
        lux = -ltz * ay;
        luy = ltz * ax;
        luz = ltx * ay - lty * ax;
        uMag = Math.hypot(lux, luy, luz) || 1;
      }
      lux /= uMag;
      luy /= uMag;
      luz /= uMag;

      lvx = lty * luz - ltz * luy;
      lvy = ltz * lux - ltx * luz;
      lvz = ltx * luy - lty * lux;
    }

    const damping = activePin ? 0.78 : wind.desbiqueActive ? 0.905 : 0.93;
    const gravity = wind.desbiqueActive ? -4.4 : -3.8;
    const windStrengthNorm = Math.min(1.4, flowMag / 8.0);
    const desbiqueWave = wind.desbiqueActive ? 0.45 : 0;
    const pulseBoost = Math.max(
      0.7,
      1 + wind.desbiquePulse * 1.25 + desbiqueWave + (wind.isPulling ? 0.95 : 0),
    );

    // Pin node 0 to kite tailAnchor
    this.spinePos[0] = anchorWorld.x;
    this.spinePos[1] = anchorWorld.y;
    this.spinePos[2] = anchorWorld.z;
    this.spinePrev[0] = anchorWorld.x;
    this.spinePrev[1] = anchorWorld.y;
    this.spinePrev[2] = anchorWorld.z;

    const maxStepDisp = 0.45;
    for (let i = 1; i < this.spineCount; i++) {
      const idx = i * 3;
      const x = this.spinePos[idx];
      const y = this.spinePos[idx + 1];
      const z = this.spinePos[idx + 2];

      let vx = (x - this.spinePrev[idx]) * damping;
      let vy = (y - this.spinePrev[idx + 1]) * damping;
      let vz = (z - this.spinePrev[idx + 2]) * damping;
      const vMag = Math.hypot(vx, vy, vz);
      if (vMag > maxStepDisp) {
        const s = maxStepDisp / vMag;
        vx *= s;
        vy *= s;
        vz *= s;
      }

      this.spinePrev[idx] = x;
      this.spinePrev[idx + 1] = y;
      this.spinePrev[idx + 2] = z;

      const tailFrac = i / (this.spineCount - 1);
      const waveSpeed = wind.isPulling ? 7.5 : 4.5 + windStrengthNorm * 3.0;
      const wavePhase = elapsedTime * waveSpeed - i * 0.55;
      const nearPinDamp = activePin
        ? Math.max(0.25, Math.min(1, Math.abs(i - pinNodeF) / (pinRadiusNodes + 1.5)))
        : 1;
      const flutterAmp = (0.8 + tailFrac * 2.1) * pulseBoost * nearPinDamp;
      const waveX = Math.sin(wavePhase) * flutterAmp;
      const waveY = Math.cos(wavePhase * 0.8 + 0.7) * flutterAmp * 0.45;

      let ax = flowX * 1.35 * pulseBoost + waveX;
      let ay = gravity + flowY * 1.1 + waveY;
      let az = flowZ * 1.35 * pulseBoost;

      if (activePin) {
        const relNode = i - pinNodeF;
        const dNode = Math.abs(relNode);
        if (dNode <= pinRadiusNodes) {
          const w = Math.max(0, 1 - dNode / pinRadiusNodes);
          const spring = 22 * w * activePin.strength;
          const wrapAngle = relNode * coilAngleStep;
          const wrapR = coilRadius * (0.55 + 0.45 * w);
          const axial = relNode * coilAxialStep;
          const cosW = Math.cos(wrapAngle);
          const sinW = Math.sin(wrapAngle);
          const tx =
            this.smoothContact.x +
            ltx * axial +
            (lux * cosW + lvx * sinW) * wrapR;
          const ty =
            this.smoothContact.y +
            lty * axial +
            (luy * cosW + lvy * sinW) * wrapR;
          const tz =
            this.smoothContact.z +
            ltz * axial +
            (luz * cosW + lvz * sinW) * wrapR;
          ax += (tx - x) * spring;
          ay += (ty - y) * spring;
          az += (tz - z) * spring;
        }
      }

      let nx = x + vx + ax * dt * dt;
      let ny = y + vy + ay * dt * dt;
      let nz = z + vz + az * dt * dt;

      const minFloor = groundHeightFn(nx, nz) + 0.08;
      if (ny < minFloor) ny = minFloor;

      this.spinePos[idx] = nx;
      this.spinePos[idx + 1] = ny;
      this.spinePos[idx + 2] = nz;
    }

    // Distance constraints (6 solver passes for crisp non-stretchy white line)
    for (let iter = 0; iter < 6; iter++) {
      this.spinePos[0] = anchorWorld.x;
      this.spinePos[1] = anchorWorld.y;
      this.spinePos[2] = anchorWorld.z;

      if (activePin && iter < 3) {
        for (let i = 1; i < this.spineCount; i++) {
          const relNode = i - pinNodeF;
          const dNode = Math.abs(relNode);
          if (dNode <= pinRadiusNodes) {
            const w = Math.max(0, 1 - dNode / pinRadiusNodes);
            const pullWeight = Math.min(
              0.46,
              w * activePin.strength * (dNode < 1.0 ? 0.46 : 0.28),
            );
            const wrapAngle = relNode * coilAngleStep;
            const wrapR = coilRadius * (0.55 + 0.45 * w);
            const axial = relNode * coilAxialStep;
            const cosW = Math.cos(wrapAngle);
            const sinW = Math.sin(wrapAngle);
            const tx =
              this.smoothContact.x +
              ltx * axial +
              (lux * cosW + lvx * sinW) * wrapR;
            const ty =
              this.smoothContact.y +
              lty * axial +
              (luy * cosW + lvy * sinW) * wrapR;
            const tz =
              this.smoothContact.z +
              ltz * axial +
              (luz * cosW + lvz * sinW) * wrapR;
            const idx = i * 3;
            this.spinePos[idx] += (tx - this.spinePos[idx]) * pullWeight;
            this.spinePos[idx + 1] += (ty - this.spinePos[idx + 1]) * pullWeight;
            this.spinePos[idx + 2] += (tz - this.spinePos[idx + 2]) * pullWeight;
          }
        }
      }

      for (let i = 0; i < this.spineCount - 1; i++) {
        const i0 = i * 3;
        const i1 = (i + 1) * 3;
        const dx = this.spinePos[i1] - this.spinePos[i0];
        const dy = this.spinePos[i1 + 1] - this.spinePos[i0 + 1];
        const dz = this.spinePos[i1 + 2] - this.spinePos[i0 + 2];
        const dist = Math.hypot(dx, dy, dz) || 0.0001;
        const diff = (dist - this.segLen) / dist;

        if (i === 0) {
          this.spinePos[i1] -= dx * diff;
          this.spinePos[i1 + 1] -= dy * diff;
          this.spinePos[i1 + 2] -= dz * diff;
        } else {
          this.spinePos[i0] += dx * diff * 0.45;
          this.spinePos[i0 + 1] += dy * diff * 0.45;
          this.spinePos[i0 + 2] += dz * diff * 0.45;
          this.spinePos[i1] -= dx * diff * 0.55;
          this.spinePos[i1 + 1] -= dy * diff * 0.55;
          this.spinePos[i1 + 2] -= dz * diff * 0.55;
        }
      }
    }

    if (this.spineLineGeo) {
      (this.spineLineGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    // 2. Update each individual black plastic ribbon (fitinha)
    const airStrength = Math.min(1.5, flowMag / 6.5);
    const phaseLoosen = wind.desbiqueActive ? 0.28 : wind.isPulling ? -0.22 : 0;
    const looseFactor = Math.max(0.22, 1.15 - airStrength * 0.55 + phaseLoosen);
    const freq = 5.5 + airStrength * 6.0 + wind.desbiquePulse * 4.2 + (wind.isPulling ? 2.8 : 0);

    for (let r = 0; r < this.ribbons.length; r++) {
      const rb = this.ribbons[r];
      const sIdx = rb.anchorSpineIdx * 3;
      rb.px[0] = this.spinePos[sIdx];
      rb.py[0] = this.spinePos[sIdx + 1];
      rb.pz[0] = this.spinePos[sIdx + 2];

      const subLen = rb.length / 3;

      const nearTangleW = activePin
        ? Math.max(0, 1 - Math.abs(rb.anchorSpineIdx - pinNodeF) / pinRadiusNodes)
        : 0;

      for (let k = 1; k < 4; k++) {
        const tipWeight = k / 3;
        const prevX = rb.px[k - 1];
        const prevY = rb.py[k - 1];
        const prevZ = rb.pz[k - 1];

        const waveArg = elapsedTime * freq + rb.phase - k * 0.95;
        const flutterMag =
          (1.6 + tipWeight * 4.5) *
          looseFactor *
          (1 + wind.desbiquePulse * 1.4) *
          (1 - nearTangleW * 0.72);
        const sideOscX = Math.sin(waveArg) * flutterMag;
        const sideOscY = Math.cos(waveArg * 1.18 + 0.5) * flutterMag * 0.6;
        const sideOscZ = Math.sin(waveArg * 0.77 + 1.4) * flutterMag * 0.7;

        let gx = flowX * (0.95 + tipWeight * 0.45) * pulseBoost + sideOscX;
        let gy = -5.4 * looseFactor + flowY * 0.7 + sideOscY;
        let gz = flowZ * (0.95 + tipWeight * 0.45) * pulseBoost + sideOscZ;

        // Softly curl nearby ribbons around the coiled knot without pulling nodes into conflict with subLen
        if (activePin && nearTangleW > 0.05) {
          const curlAng = rb.phase + k * 0.95;
          const curlScale = 4.5 * nearTangleW * activePin.strength;
          gx += (lux * Math.cos(curlAng) + lvx * Math.sin(curlAng)) * curlScale;
          gy += (luy * Math.cos(curlAng) + lvy * Math.sin(curlAng)) * curlScale;
          gz += (luz * Math.cos(curlAng) + lvz * Math.sin(curlAng)) * curlScale;
        }

        const velBlend = 1 - Math.exp(-8.5 * dt);
        rb.vx[k] += (gx * 0.16 - rb.vx[k]) * velBlend;
        rb.vy[k] += (gy * 0.16 - rb.vy[k]) * velBlend;
        rb.vz[k] += (gz * 0.16 - rb.vz[k]) * velBlend;

        let nx = rb.px[k] + rb.vx[k] * dt * 5.5;
        let ny = rb.py[k] + rb.vy[k] * dt * 5.5;
        let nz = rb.pz[k] + rb.vz[k] * dt * 5.5;

        const dx = nx - prevX;
        const dy = ny - prevY;
        const dz = nz - prevZ;
        const d = Math.hypot(dx, dy, dz) || 0.0001;
        nx = prevX + (dx / d) * subLen;
        ny = prevY + (dy / d) * subLen;
        nz = prevZ + (dz / d) * subLen;

        rb.px[k] = nx;
        rb.py[k] = ny;
        rb.pz[k] = nz;
      }
    }

    this.syncRibbonMeshGeometry(elapsedTime, airStrength);
  }

  private syncRibbonMeshGeometry(elapsedTime: number, airStrength: number): void {
    let ptr = 0;

    for (let r = 0; r < this.ribbons.length; r++) {
      const rb = this.ribbons[r];
      const halfW = rb.width * 0.5;

      // Tangent direction along strip so width stays perpendicular to strip axis & readable
      const dirX = rb.px[3] - rb.px[0];
      const dirY = rb.py[3] - rb.py[0];
      const dirZ = rb.pz[3] - rb.pz[0];
      const dirLen = Math.hypot(dirX, dirY, dirZ) || 1;
      const ux = dirX / dirLen;
      const uy = dirY / dirLen;
      const uz = dirZ / dirLen;

      // Sideways basis mostly in X/Y (broadside to player view) with gentle depth crinkle
      let sx = 1 - Math.abs(ux) * 0.35;
      let sy = -ux * 0.35;
      let sz = -uz * 0.25;
      const sLen = Math.hypot(sx, sy, sz) || 1;
      sx /= sLen;
      sy /= sLen;
      sz /= sLen;

      for (let s = 0; s <= RIBBON_SEGMENTS; s++) {
        const u = s / RIBBON_SEGMENTS;
        // Interpolate smoothly along the 4 control nodes
        const f = u * 3;
        const idx0 = Math.min(2, Math.floor(f));
        const t = f - idx0;
        let cx = rb.px[idx0] + (rb.px[idx0 + 1] - rb.px[idx0]) * t;
        let cy = rb.py[idx0] + (rb.py[idx0 + 1] - rb.py[idx0]) * t;
        let cz = rb.pz[idx0] + (rb.pz[idx0 + 1] - rb.pz[idx0]) * t;

        // Subtle crinkled plastic fold along the slender strip
        const fold = Math.sin(u * Math.PI * 3.5 + rb.twistPhase + elapsedTime * (2.4 + airStrength)) * 0.016 * u;
        cx += sx * fold;
        cz += Math.cos(u * Math.PI * 3.0 + rb.phase) * 0.013 * u;

        // Gentle wind twist without collapsing edge-on
        const twist = Math.sin(rb.twistPhase + elapsedTime * (2.0 + airStrength * 1.35) + u * 2.2) * 0.42;
        const cosT = Math.cos(twist);
        const sinT = Math.sin(twist);
        const nx = (sx * cosT + uy * sinT * 0.35) * halfW;
        const ny = (sy * cosT) * halfW;
        const nz = (sz * cosT + sinT * 0.42) * halfW;

        // Taper smoothly at knot center and tip
        const taper = s === 0 ? 0.68 : 1.0 - u * 0.18;
        this.ribbonPositions[ptr++] = cx - nx * taper;
        this.ribbonPositions[ptr++] = cy - ny * taper;
        this.ribbonPositions[ptr++] = cz - nz * taper;

        this.ribbonPositions[ptr++] = cx + nx * taper;
        this.ribbonPositions[ptr++] = cy + ny * taper;
        this.ribbonPositions[ptr++] = cz + nz * taper;
      }
    }

    if (this.ribbonGeo) {
      (this.ribbonGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      this.ribbonGeo.computeVertexNormals();
    }
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public dispose(): void {
    this.spineLineGeo?.dispose();
    this.spineLineMat.dispose();
    this.ribbonGeo?.dispose();
    this.ribbonMat.dispose();
  }
}

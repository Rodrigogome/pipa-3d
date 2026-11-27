import * as THREE from 'three';

export const SUN_SKY_CONSTANTS = {
  horizonHex: 0xaad6fb,
  midHex: 0x4591eb,
  zenithHex: 0x1c5ed6,
  fogDensity: 0.00058,
};

/**
 * Procedural sunlit vivid blue sky dome with sparse, wispy white clouds (~12-16% coverage)
 * matching reference ceu_azul_e3dda006.webp, eliminating Sky.js whitewashed atmospheric glare.
 */
export function createSunnyBlueSkyDome(sunDirection: THREE.Vector3): {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  dispose: () => void;
} {
  const geo = new THREE.SphereGeometry(2050, 40, 28);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: sunDirection.clone().normalize() },
      uZenithColor: { value: new THREE.Color(SUN_SKY_CONSTANTS.zenithHex) },
      uMidColor: { value: new THREE.Color(SUN_SKY_CONSTANTS.midHex) },
      uHorizonColor: { value: new THREE.Color(SUN_SKY_CONSTANTS.horizonHex) },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2D(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm4(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          v += a * noise2D(p);
          p = rot * p * 2.04 + vec2(13.7, 9.2);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);

        // Rich vivid blue gradient: soft sunlit horizon -> bright azure mid -> deep cobalt zenith
        float midMix = smoothstep(0.0, 0.34, h);
        float zenMix = smoothstep(0.24, 0.86, h);
        vec3 skyCol = mix(uHorizonColor, uMidColor, midMix);
        skyCol = mix(skyCol, uZenithColor, zenMix);

        // Crisp subtle solar aureole without washing out the sky
        float sunCos = max(dot(dir, normalize(uSunDir)), 0.0);
        float halo = pow(sunCos, 16.0) * 0.22 + pow(sunCos, 180.0) * 0.55;
        float disc = smoothstep(0.99935, 0.99975, sunCos) * 1.4;
        skyCol += vec3(1.0, 0.97, 0.88) * halo + vec3(1.0, 0.99, 0.94) * disc;

        // Sparse wispy clouds only in upper hemisphere (~12-16% coverage)
        if (dir.y > 0.03) {
          vec2 uv = dir.xz / (dir.y + 0.16);
          vec2 drift = vec2(uTime * 0.0035, uTime * 0.0018);

          float warp = fbm4(uv * 0.62 + drift * 0.7);
          float raw = fbm4(uv * 1.12 + vec2(warp * 0.55, -warp * 0.42) + drift);
          float detail = fbm4(uv * 2.75 - drift * 1.1);
          float wispy = raw * 0.78 + detail * 0.22;

          // High threshold keeps >84% pure vivid blue sky with airy sparse plumes
          float cloudMask = smoothstep(0.64, 0.84, wispy) * smoothstep(0.03, 0.19, dir.y);
          float wispEdge = smoothstep(0.57, 0.72, wispy) * 0.22 * smoothstep(0.04, 0.16, dir.y);
          float totalCloud = clamp(cloudMask + wispEdge * (1.0 - cloudMask), 0.0, 0.92);

          // Self-shadowing light from sun angle inside sparse clouds
          float shade = clamp(0.76 + 0.24 * detail + sunCos * 0.10, 0.72, 1.0);
          vec3 cloudCol = mix(vec3(0.86, 0.93, 1.0), vec3(1.0, 1.0, 1.0), shade);
          skyCol = mix(skyCol, cloudCol, totalCloud);
        }

        gl_FragColor = vec4(skyCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: true,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;

  return {
    mesh,
    material: mat,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

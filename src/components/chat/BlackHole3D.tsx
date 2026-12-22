import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

export type BlackHolePhase = 'idle' | 'sucking' | 'spawning';

interface BlackHole3DProps {
  /** Fase animasi sinkron dengan teks template pertanyaan yang tersedot/keluar. */
  phase: BlackHolePhase;
  /** Kelas ukuran wadah kanvas (mis. "h-48 w-64 sm:h-56 sm:w-80"). */
  className?: string;
}

const isSoftwareGlProbe = (): boolean => {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
};

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const _pointerTarget = new THREE.Vector2(0, 0);

// ---------------------------------------------------------------------------
// GLSL: Cakram akresi ekuatorial + jalur plasma miring khas Gargantua
// ---------------------------------------------------------------------------
const DISK_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vLocalPos;
  void main() {
    vUv = uv;
    vLocalPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const DISK_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform float uInner;
  uniform float uOuter;
  varying vec3 vLocalPos;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.06 + vec2(13.1, 7.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float r = length(vLocalPos.xy);
    float t = clamp((r - uInner) / (uOuter - uInner), 0.0, 1.0);
    if (t <= 0.0 || t >= 1.0) discard;

    float angle = atan(vLocalPos.y, vLocalPos.x);

    // Putaran Keplerian: makin dekat ke inti makin cepat
    float spin = uTime * (1.25 + (1.0 - t) * 2.35);
    float spiral = angle + spin - log(r + 0.25) * 3.8;

    float streakA = fbm(vec2(r * 4.5, sin(spiral * 3.0) * 1.6 + cos(spiral * 2.0) * 1.2));
    float streakB = fbm(vec2(r * 9.0 - uTime * 0.45, sin(spiral * 5.0) * 1.4));
    float bands = 0.52 + 0.48 * sin(r * 34.0 - uTime * 2.2 + streakA * 4.0);
    float plasma = mix(streakA, streakB, 0.45) * 0.72 + bands * 0.28;

    // Masker tepi tajam di dekat horizon & memudar halus ke ujung jauh
    float innerEdge = smoothstep(0.0, 0.075, t);
    float outerFade = pow(1.0 - t, 1.65);

    // Efek Doppler: satu sisi sedikit lebih terang
    float doppler = 0.8 + 0.36 * cos(angle + 0.35);

    float coreBoost = exp(-t * 5.5) * 1.35;
    float intensity = (plasma * 0.95 + coreBoost) * innerEdge * outerFade * doppler;
    intensity *= 1.0 + uEnergy * 0.65;

    // Palet monokrom perak-putih tajam khas Gargantua dengan sedikit rona abu-starlight
    vec3 outerTint = vec3(0.46, 0.48, 0.56);
    vec3 midTint = vec3(0.84, 0.85, 0.90);
    vec3 hotTint = vec3(1.0, 1.0, 1.0);
    vec3 col = mix(hotTint, midTint, smoothstep(0.04, 0.42, t));
    col = mix(col, outerTint, smoothstep(0.42, 0.94, t) * 0.62);

    // Pijar putih-perak lembut saat menyedot karakter teks
    col = mix(col, vec3(0.95, 0.96, 1.0), uEnergy * 0.25 * (1.0 - exp(-t * 4.5)));

    float alpha = clamp(intensity * 1.18, 0.0, 1.0);
    gl_FragColor = vec4(col * intensity * 1.24, alpha);
  }
`;

// ---------------------------------------------------------------------------
// GLSL: Cincin lengkung gravitasi (lensing atas & bawah seperti Gargantua)
// ---------------------------------------------------------------------------
const LENS_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform float uInner;
  uniform float uOuter;
  varying vec3 vLocalPos;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    float r = length(vLocalPos.xy);
    float t = clamp((r - uInner) / (uOuter - uInner), 0.0, 1.0);
    if (t <= 0.0 || t >= 1.0) discard;

    float angle = atan(vLocalPos.y, vLocalPos.x);

    // Puncak cahaya di sisi atas dan bawah bola hitam (efek lensa gravitasi)
    float arcProfile = pow(abs(sin(angle)), 0.72);
    float flow = noise(vec2(angle * 3.0 + uTime * 0.55, r * 14.0));
    float flowFine = noise(vec2(angle * 7.0 - uTime * 0.85, r * 26.0));
    float ribbons = 0.58 + 0.42 * sin(t * 18.0 + flow * 4.2 - uTime * 1.1);

    float innerGlow = smoothstep(0.0, 0.14, t);
    float outerFade = pow(1.0 - t, 1.9);

    // Asimetri tipis atas-bawah supaya tampak seperti foto asli
    float topBoost = 0.82 + 0.34 * smoothstep(-0.3, 0.9, sin(angle));
    float intensity = (0.65 + 0.45 * mix(flow, flowFine, 0.5)) * ribbons * innerGlow * outerFade * (0.42 + 0.78 * arcProfile) * topBoost;
    intensity *= 1.0 + uEnergy * 0.7;

    vec3 col = mix(vec3(1.0, 1.0, 1.0), vec3(0.76, 0.78, 0.86), smoothstep(0.18, 0.85, t) * 0.5);
    float alpha = clamp(intensity * 1.32, 0.0, 1.0);
    gl_FragColor = vec4(col * intensity * 1.28, alpha);
  }
`;

// ---------------------------------------------------------------------------
// GLSL: Cincin foton tipis tepat di sekeliling horizon peristiwa
// ---------------------------------------------------------------------------
const PHOTON_RING_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  varying vec3 vLocalPos;
  void main() {
    float angle = atan(vLocalPos.y, vLocalPos.x);
    float shimmer = 0.84 + 0.16 * sin(angle * 6.0 - uTime * 1.8) + 0.08 * cos(angle * 11.0 + uTime * 2.4);
    float glow = shimmer * (1.0 + uEnergy * 0.65);
    vec3 col = mix(vec3(1.0, 1.0, 1.0), vec3(0.88, 0.9, 0.96), 0.18 + uEnergy * 0.22);
    gl_FragColor = vec4(col * glow, 0.96);
  }
`;

// ---------------------------------------------------------------------------
// GLSL: Halo atmosfer monokrom lembut di belakang lubang hitam
// ---------------------------------------------------------------------------
const CORONA_FRAGMENT = /* glsl */ `
  uniform float uEnergy;
  varying vec2 vUv;
  void main() {
    float d = length((vUv - 0.5) * 2.0);
    if (d >= 1.0) discard;
    float glow = pow(max(0.0, 1.0 - d), 3.4) * (0.24 + uEnergy * 0.26);
    vec3 col = mix(vec3(0.94, 0.95, 1.0), vec3(0.32, 0.34, 0.44), smoothstep(0.2, 0.85, d));
    gl_FragColor = vec4(col * glow, glow);
  }
`;

// ---------------------------------------------------------------------------
// GLSL: Partikel debu & cahaya bintang yang mengorbit lalu tersedot ke dalam
// ---------------------------------------------------------------------------
const PARTICLE_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  uniform float uPixelRatio;
  attribute float aPhase;
  attribute float aRadius;
  attribute float aSpeed;
  attribute float aHeight;
  attribute float aSize;
  varying float vAlpha;

  void main() {
    float pull = mod(uTime * (0.09 + uEnergy * 0.26) * aSpeed + aPhase, 1.0);
    float r = mix(aRadius, 0.88, pull * pull);
    float theta = aPhase * 6.2831853 + uTime * (0.5 + (1.4 / max(r, 0.8))) * aSpeed + pull * 2.8;

    vec3 pos = vec3(cos(theta) * r, aHeight * (1.0 - pull * 0.88), sin(theta) * r);
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float fadeIn = smoothstep(0.0, 0.14, pull);
    float fadeOut = 1.0 - smoothstep(0.76, 1.0, pull);
    vAlpha = fadeIn * fadeOut * (0.52 + uEnergy * 0.45);
    gl_PointSize = clamp(aSize * uPixelRatio * (1.0 + uEnergy * 0.45) * (5.8 / max(-mvPos.z, 1.0)), 1.0, 9.0);
  }
`;

const PARTICLE_FRAGMENT = /* glsl */ `
  uniform float uEnergy;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float soft = pow(max(0.0, 1.0 - d * 2.0), 2.1);
    vec3 col = mix(vec3(0.96, 0.97, 1.0), vec3(0.76, 0.78, 0.86), uEnergy * 0.35);
    gl_FragColor = vec4(col, soft * vAlpha);
  }
`;

/**
 * Aset 3D Black Hole bergaya Gargantua (miring diagonal dengan cakram akresi,
 * cincin lengkung gravitasi, cincin foton, dan partikel debu yang mengorbit).
 */
export const BlackHole3D: React.FC<BlackHole3DProps> = ({ phase, className = 'h-48 w-64 sm:h-56 sm:w-80' }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const phaseRef = useRef<BlackHolePhase>(phase);
  phaseRef.current = phase;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = isSoftwareGlProbe();
    const reduceMotion = prefersReducedMotion();

    let width = container.clientWidth || 320;
    let height = container.clientHeight || 224;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / Math.max(height, 1), 0.1, 40);
    camera.position.set(0, 0, 7.6);
    camera.lookAt(0, 0, 0);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute('aria-hidden', 'true');
    container.appendChild(renderer.domElement);

    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(res: T): T => {
      disposables.push(res);
      return res;
    };

    // Grup akar: miring diagonal seperti ikon referensi Gargantua
    const rootGroup = new THREE.Group();
    const baseTiltZ = Math.PI * 0.185; // ~33° miring ke kanan atas
    rootGroup.rotation.z = baseTiltZ;
    scene.add(rootGroup);

    // 1. Halo korona atmosfer lembut di belakang
    const coronaUniforms = { uEnergy: { value: 0 } };
    const coronaMat = track(
      new THREE.ShaderMaterial({
        uniforms: coronaUniforms,
        vertexShader: DISK_VERTEX,
        fragmentShader: CORONA_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const coronaGeo = track(new THREE.PlaneGeometry(4.4, 4.4));
    const coronaMesh = new THREE.Mesh(coronaGeo, coronaMat);
    coronaMesh.position.z = -1.6;
    coronaMesh.renderOrder = 0;
    scene.add(coronaMesh);

    // 2. Cincin lengkung gravitasi (lensing atas & bawah di belakang/sekeliling bola)
    const lensUniforms = {
      uTime: { value: 0 },
      uEnergy: { value: 0 },
      uInner: { value: 0.94 },
      uOuter: { value: 1.72 },
    };
    const lensMat = track(
      new THREE.ShaderMaterial({
        uniforms: lensUniforms,
        vertexShader: DISK_VERTEX,
        fragmentShader: LENS_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      })
    );
    const lensGeo = track(new THREE.RingGeometry(0.94, 1.72, 96, 8));
    const lensMesh = new THREE.Mesh(lensGeo, lensMat);
    lensMesh.position.z = -0.04;
    lensMesh.renderOrder = 1;
    rootGroup.add(lensMesh);

    // 3. Inti horizon peristiwa (bola hitam pekat)
    const horizonGeo = track(new THREE.SphereGeometry(0.92, 48, 48));
    const horizonMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        depthWrite: true,
      })
    );
    const horizonMesh = new THREE.Mesh(horizonGeo, horizonMat);
    horizonMesh.renderOrder = 2;
    rootGroup.add(horizonMesh);

    // 4. Cincin foton bagian dalam (garis putih tipis mengelilingi bayangan)
    const photonUniforms = {
      uTime: { value: 0 },
      uEnergy: { value: 0 },
    };
    const photonMat = track(
      new THREE.ShaderMaterial({
        uniforms: photonUniforms,
        vertexShader: DISK_VERTEX,
        fragmentShader: PHOTON_RING_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      })
    );
    const photonGeo = track(new THREE.RingGeometry(0.935, 0.985, 96, 1));
    const photonMesh = new THREE.Mesh(photonGeo, photonMat);
    photonMesh.position.z = 0.02;
    photonMesh.renderOrder = 3;
    rootGroup.add(photonMesh);

    // 5. Cakram akresi ekuatorial utama (memotong diagonal melintasi inti)
    const diskUniforms = {
      uTime: { value: 0 },
      uEnergy: { value: 0 },
      uInner: { value: 0.95 },
      uOuter: { value: 3.65 },
    };
    const diskMat = track(
      new THREE.ShaderMaterial({
        uniforms: diskUniforms,
        vertexShader: DISK_VERTEX,
        fragmentShader: DISK_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      })
    );
    const diskGeo = track(new THREE.RingGeometry(0.95, 3.65, 112, 10));
    const diskMesh = new THREE.Mesh(diskGeo, diskMat);
    diskMesh.rotation.x = Math.PI * 0.455; // hampir edge-on, sedikit miring agar terlihat 3D
    diskMesh.renderOrder = 4;
    rootGroup.add(diskMesh);

    // 6. Pita plasma depan tipis untuk ketajaman bilah diagonal khas referensi
    const bladeUniforms = {
      uTime: { value: 12.0 },
      uEnergy: { value: 0 },
      uInner: { value: 0.92 },
      uOuter: { value: 3.1 },
    };
    const bladeMat = track(
      new THREE.ShaderMaterial({
        uniforms: bladeUniforms,
        vertexShader: DISK_VERTEX,
        fragmentShader: DISK_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      })
    );
    const bladeGeo = track(new THREE.RingGeometry(0.92, 3.1, 96, 6));
    const bladeMesh = new THREE.Mesh(bladeGeo, bladeMat);
    bladeMesh.rotation.x = Math.PI * 0.478;
    bladeMesh.position.z = 0.03;
    bladeMesh.renderOrder = 5;
    rootGroup.add(bladeMesh);

    // 7. Cincin tipis sekunder bagian dalam untuk kedalaman berlapis
    const innerRingGeo = track(new THREE.TorusGeometry(0.76, 0.014, 12, 72));
    const innerRingMat = track(
      new THREE.MeshBasicMaterial({
        color: 0xeef0f6,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
    innerRing.position.z = 0.25;
    innerRing.renderOrder = 3;
    rootGroup.add(innerRing);

    // 8. Partikel debu bintang yang mengorbit dan tersedot ke dalam
    const PARTICLE_COUNT = 120;
    const pPositions = new Float32Array(PARTICLE_COUNT * 3);
    const pPhase = new Float32Array(PARTICLE_COUNT);
    const pRadius = new Float32Array(PARTICLE_COUNT);
    const pSpeed = new Float32Array(PARTICLE_COUNT);
    const pHeight = new Float32Array(PARTICLE_COUNT);
    const pSize = new Float32Array(PARTICLE_COUNT);

    let seed = 4219;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      pPositions[i * 3] = 0;
      pPositions[i * 3 + 1] = 0;
      pPositions[i * 3 + 2] = 0;
      pPhase[i] = rand();
      pRadius[i] = 1.65 + rand() * 2.1;
      pSpeed[i] = 0.65 + rand() * 1.15;
      pHeight[i] = (rand() - 0.5) * 0.42;
      pSize[i] = 1.6 + rand() * 2.6;
    }

    const particleGeo = track(new THREE.BufferGeometry());
    particleGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    particleGeo.setAttribute('aPhase', new THREE.BufferAttribute(pPhase, 1));
    particleGeo.setAttribute('aRadius', new THREE.BufferAttribute(pRadius, 1));
    particleGeo.setAttribute('aSpeed', new THREE.BufferAttribute(pSpeed, 1));
    particleGeo.setAttribute('aHeight', new THREE.BufferAttribute(pHeight, 1));
    particleGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));

    const particleUniforms = {
      uTime: { value: 0 },
      uEnergy: { value: 0 },
      uPixelRatio: { value: dpr },
    };
    const particleMat = track(
      new THREE.ShaderMaterial({
        uniforms: particleUniforms,
        vertexShader: PARTICLE_VERTEX,
        fragmentShader: PARTICLE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const particles = new THREE.Points(particleGeo, particleMat);
    particles.frustumCulled = false;
    particles.renderOrder = 6;
    rootGroup.add(particles);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Parallax sentuh / kursor halus (hanya di desktop)
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      _pointerTarget.x = ((e.clientX / Math.max(window.innerWidth, 1)) * 2 - 1) * 0.14;
      _pointerTarget.y = -((e.clientY / Math.max(window.innerHeight, 1)) * 2 - 1) * 0.09;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const resize = () => {
      const nextW = container.clientWidth;
      const nextH = container.clientHeight;
      if (nextW < 4 || nextH < 4) return;
      if (nextW === width && nextH === height) return;
      width = nextW;
      height = nextH;
      camera.aspect = width / Math.max(height, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      renderer.render(scene, camera);
    };
    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    resizeObserver?.observe(container);

    // Loop animasi: mulus di GPU, hemat CPU via afterDraw di software WebGL
    let frameId = 0;
    let disposed = false;
    let energy = 0;
    let simTime = 0;
    let scaleVal = 1;
    let lastTs = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const renderFrame = (dt: number) => {
      const currentPhase = phaseRef.current;
      const targetEnergy = currentPhase === 'sucking' ? 1.0 : currentPhase === 'spawning' ? 0.55 : 0.0;
      const targetScale = currentPhase === 'sucking' ? 0.98 : currentPhase === 'spawning' ? 1.07 : 1.0;

      energy = THREE.MathUtils.damp(energy, targetEnergy, currentPhase === 'sucking' ? 6.5 : 3.2, dt);
      scaleVal = THREE.MathUtils.damp(scaleVal, targetScale, 5.2, dt);

      const speedMult = reduceMotion ? 0.15 : 1.0 + energy * 1.6;
      simTime += dt * speedMult;

      diskUniforms.uTime.value = simTime;
      diskUniforms.uEnergy.value = energy;
      bladeUniforms.uTime.value = simTime * 1.18 + 12.0;
      bladeUniforms.uEnergy.value = energy;
      lensUniforms.uTime.value = simTime;
      lensUniforms.uEnergy.value = energy;
      photonUniforms.uTime.value = simTime;
      photonUniforms.uEnergy.value = energy;
      coronaUniforms.uEnergy.value = energy;
      particleUniforms.uTime.value = simTime;
      particleUniforms.uEnergy.value = energy;

      // Gerakan melayang & miring halus
      const breathe = reduceMotion ? 0 : Math.sin(simTime * 0.72) * 0.025;
      rootGroup.position.y = breathe;
      rootGroup.scale.setScalar(scaleVal);
      rootGroup.rotation.z = THREE.MathUtils.damp(rootGroup.rotation.z, baseTiltZ + _pointerTarget.x * 0.38, 3.5, dt);
      rootGroup.rotation.x = THREE.MathUtils.damp(rootGroup.rotation.x, _pointerTarget.y * 0.65, 3.5, dt);
      rootGroup.rotation.y = THREE.MathUtils.damp(rootGroup.rotation.y, _pointerTarget.x * 0.72, 3.5, dt);

      // Kemiringan cakram sedikit bernapas agar tampak hidup
      diskMesh.rotation.x = Math.PI * 0.452 + (reduceMotion ? 0 : Math.sin(simTime * 0.42) * 0.015);
      bladeMesh.rotation.x = Math.PI * 0.476 - (reduceMotion ? 0 : Math.cos(simTime * 0.5) * 0.012);

      renderer.render(scene, camera);
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      renderFrame(dt);
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    // Frame pertama langsung dirender
    renderFrame(0.016);
    if (isSoftwareGl) afterDraw(tick);
    else frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('pointermove', onPointerMove);
      resizeObserver?.disconnect();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className={`pointer-events-none select-none overflow-visible ${className}`}
      aria-hidden="true"
    />
  );
};

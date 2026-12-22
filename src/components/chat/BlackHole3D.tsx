import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  CORONA_FRAGMENT,
  DISK_FRAGMENT,
  DISK_VERTEX,
  isSoftwareGlProbe,
  LENS_FRAGMENT,
  PARTICLE_FRAGMENT,
  PARTICLE_VERTEX,
  PHOTON_RING_FRAGMENT,
  prefersReducedMotion,
} from './blackHoleShaders';

export type BlackHolePhase = 'idle' | 'sucking' | 'spawning';

interface BlackHole3DProps {
  /** Fase animasi sinkron dengan teks template pertanyaan yang tersedot/keluar. */
  phase: BlackHolePhase;
  /** Kelas ukuran wadah kanvas (mis. "h-48 w-64 sm:h-56 sm:w-80"). */
  className?: string;
  /** Hentikan sementara render loop ketika mode eksplorasi fullscreen aktif. */
  paused?: boolean;
}

const _pointerTarget = new THREE.Vector2(0, 0);

/**
 * Aset 3D Black Hole bergaya Gargantua (miring diagonal dengan cakram akresi,
 * cincin lengkung gravitasi, cincin foton, dan partikel debu yang mengorbit).
 */
export const BlackHole3D: React.FC<BlackHole3DProps> = ({
  phase,
  className = 'h-48 w-64 sm:h-56 sm:w-80',
  paused = false,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const phaseRef = useRef<BlackHolePhase>(phase);
  const pausedRef = useRef<boolean>(paused);
  phaseRef.current = phase;
  pausedRef.current = paused;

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
      uInner: { value: 0.925 },
      uOuter: { value: 1.045 },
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
    const photonGeo = track(new THREE.RingGeometry(0.925, 1.045, 96, 4));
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
      uOpacity: { value: 1.0 },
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
    diskMesh.rotation.x = Math.PI * 0.455;
    diskMesh.renderOrder = 4;
    rootGroup.add(diskMesh);

    // 6. Pita plasma depan tipis untuk ketajaman bilah diagonal khas referensi
    const bladeUniforms = {
      uTime: { value: 12.0 },
      uEnergy: { value: 0 },
      uInner: { value: 0.92 },
      uOuter: { value: 3.1 },
      uOpacity: { value: 0.72 },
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
      if (e.pointerType !== 'mouse' || pausedRef.current) return;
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

      if (pausedRef.current) {
        // Hemat CPU/GPU saat mode eksplorasi fullscreen aktif
        frameId = window.setTimeout(tick, 180);
        return;
      }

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

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ArrowLeft, Move3d } from 'lucide-react';
import {
  CORONA_FRAGMENT,
  DISK_FRAGMENT,
  DISK_VERTEX,
  HORIZON_RIM_FRAGMENT,
  HORIZON_RIM_VERTEX,
  isSoftwareGlProbe,
  LENS_FRAGMENT,
  PARTICLE_FRAGMENT,
  PARTICLE_VERTEX,
  PHOTON_RING_FRAGMENT,
  prefersReducedMotion,
  STARFIELD_FRAGMENT,
  STARFIELD_VERTEX,
} from './blackHoleShaders';

interface BlackHoleExplorerProps {
  isOpen: boolean;
  onClose: () => void;
}

// Pre-allocated math helpers (zero GC inside animation loop)
const _camQuat = new THREE.Quaternion();
const _targetPos = new THREE.Vector3();
const _heroDir = new THREE.Vector3(0.16, 0.22, 0.96).normalize();
const _heroPos = new THREE.Vector3();
const _entryPos = new THREE.Vector3();
const _exitTargetPos = new THREE.Vector3(0, 0.2, 1.05);
const _localTiltZ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI * 0.14);

type ExplorerMode = 'entering' | 'explore' | 'exiting';

/** Hitung jarak ideal kamera agar seluruh cakram akresi utuh di landscape & portrait mobile. */
function computeHeroDistance(width: number, height: number): number {
  const aspect = width / Math.max(height, 1);
  if (aspect < 1) {
    // Portrait mobile: mundurkan kamera proporsional supaya cakram kiri-kanan tidak terpotong
    return Math.min(14.2, Math.max(9.8, 5.4 / aspect));
  }
  return Math.max(7.2, Math.min(8.6, 8.2 / Math.min(aspect, 1.6) * 1.12));
}

/**
 * Tampilan 3D Black Hole interaktif fullscreen:
 * - Saat dibuka, kamera otomatis meluncur masuk menembus garis bintang (warp dive-in)
 *   menuju Gargantua 3D yang bisa diputar 360° dan di-zoom bebas dengan sentuh/mouse.
 * - Cincin lengkung gravitasi & cincin foton lembut selalu mengikuti sudut pandang kamera
 *   sehingga efek lensa gravitasi tetap terasa nyata dari segala arah.
 * - Tanpa backdrop-blur di atas WebGL agar tetap mulus di semua perangkat.
 */
export const BlackHoleExplorer: React.FC<BlackHoleExplorerProps> = ({ isOpen, onClose }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const modeRef = useRef<ExplorerMode>('entering');
  const onCloseRef = useRef(onClose);
  const exitFallbackRef = useRef<number | null>(null);
  const interactedRef = useRef(false);
  onCloseRef.current = onClose;

  const [uiVisible, setUiVisible] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [interacted, setInteracted] = useState(false);

  const handleBack = useCallback(() => {
    if (modeRef.current === 'exiting') return;
    modeRef.current = 'exiting';
    setExiting(true);
    setUiVisible(false);
    // Jaminan keluar cepat meski frame rate software WebGL sangat lambat
    if (exitFallbackRef.current) window.clearTimeout(exitFallbackRef.current);
    exitFallbackRef.current = window.setTimeout(() => {
      onCloseRef.current();
    }, 460);
  }, []);

  useEffect(() => {
    return () => {
      if (exitFallbackRef.current) {
        window.clearTimeout(exitFallbackRef.current);
        exitFallbackRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, handleBack]);

  useEffect(() => {
    if (!isOpen) return;
    const container = mountRef.current;
    if (!container) return;

    modeRef.current = 'entering';
    interactedRef.current = false;
    setExiting(false);
    setInteracted(false);
    setUiVisible(false);

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const isSoftwareGl = isSoftwareGlProbe();
    const reduceMotion = prefersReducedMotion();

    let width = container.clientWidth || window.innerWidth || 1280;
    let height = container.clientHeight || window.innerHeight || 720;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x020204);
    scene.fog = new THREE.FogExp2(0x020204, 0.018);

    const heroDist = computeHeroDistance(width, height);
    _heroPos.copy(_heroDir).multiplyScalar(heroDist);
    _entryPos.copy(_heroDir).multiplyScalar(heroDist + 7.2);

    const baseFov = width < 640 ? 46 : 38;
    const camera = new THREE.PerspectiveCamera(
      baseFov + (reduceMotion ? 0 : 16),
      width / Math.max(height, 1),
      0.1,
      140
    );
    if (reduceMotion) {
      camera.position.copy(_heroPos);
      modeRef.current = 'explore';
      setUiVisible(true);
    } else {
      camera.position.copy(_entryPos);
    }
    camera.lookAt(0, 0, 0);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      document.body.style.overflow = prevOverflow;
      onCloseRef.current();
      return;
    }

    const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.setAttribute('aria-label', 'Model 3D Black Hole interaktif, geser untuk memutar');
    container.appendChild(renderer.domElement);

    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(res: T): T => {
      disposables.push(res);
      return res;
    };

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0, 0);
    controls.enablePan = false;
    controls.enableZoom = true;
    controls.enableRotate = true;
    controls.minDistance = 2.8;
    controls.maxDistance = 18.0;
    controls.rotateSpeed = 0.72;
    controls.zoomSpeed = 0.85;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;

    const onControlStart = () => {
      renderer.domElement.style.cursor = 'grabbing';
      interactedRef.current = true;
      setInteracted(true);
      if (modeRef.current === 'entering') {
        modeRef.current = 'explore';
        setUiVisible(true);
      }
    };
    const onControlEnd = () => {
      renderer.domElement.style.cursor = 'grab';
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('end', onControlEnd);

    // -----------------------------------------------------------------------
    // 1. Gugusan bintang 3D dalam bola kosmos (terlihat berputar saat drag 360°)
    // -----------------------------------------------------------------------
    let seed = 9187;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const STAR_COUNT = 560;
    const sPos = new Float32Array(STAR_COUNT * 3);
    const sSize = new Float32Array(STAR_COUNT);
    const sPhase = new Float32Array(STAR_COUNT);
    for (let i = 0; i < STAR_COUNT; i++) {
      const u = rand();
      const v = rand();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      const r = 20 + rand() * 42;
      sPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      sPos[i * 3 + 1] = r * Math.cos(phi);
      sPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      sSize[i] = 0.9 + Math.pow(rand(), 2.2) * 3.0;
      sPhase[i] = rand();
    }
    const starGeo = track(new THREE.BufferGeometry());
    starGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    starGeo.setAttribute('aSize', new THREE.BufferAttribute(sSize, 1));
    starGeo.setAttribute('aPhase', new THREE.BufferAttribute(sPhase, 1));
    const starUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: dpr },
    };
    const starMat = track(
      new THREE.ShaderMaterial({
        uniforms: starUniforms,
        vertexShader: STARFIELD_VERTEX,
        fragmentShader: STARFIELD_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const starField = new THREE.Points(starGeo, starMat);
    starField.renderOrder = -2;
    scene.add(starField);

    // -----------------------------------------------------------------------
    // 2. Garis kecepatan cahaya (warp streaks) saat kamera meluncur masuk
    // -----------------------------------------------------------------------
    const STREAK_COUNT = 72;
    const streakPositions = new Float32Array(STREAK_COUNT * 6);
    for (let i = 0; i < STREAK_COUNT; i++) {
      const angle = rand() * Math.PI * 2;
      const dist = 1.6 + rand() * 7.2;
      const zStart = 2.0 + rand() * 14.0;
      const len = 1.2 + rand() * 2.8;
      const x = Math.cos(angle) * dist;
      const y = Math.sin(angle) * dist;
      streakPositions[i * 6] = x;
      streakPositions[i * 6 + 1] = y;
      streakPositions[i * 6 + 2] = zStart;
      streakPositions[i * 6 + 3] = x * 0.985;
      streakPositions[i * 6 + 4] = y * 0.985;
      streakPositions[i * 6 + 5] = zStart + len;
    }
    const streakGeo = track(new THREE.BufferGeometry());
    streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPositions, 3));
    const streakMat = track(
      new THREE.LineBasicMaterial({
        color: 0xe6e8f2,
        transparent: true,
        opacity: reduceMotion ? 0 : 0.4,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const warpStreaks = new THREE.LineSegments(streakGeo, streakMat);
    warpStreaks.renderOrder = 8;
    scene.add(warpStreaks);

    // -----------------------------------------------------------------------
    // 3. Grup utama Black Hole (miring diagonal seperti ikon Gargantua)
    // -----------------------------------------------------------------------
    const rootGroup = new THREE.Group();
    rootGroup.rotation.z = Math.PI * 0.14;
    scene.add(rootGroup);

    // 3a. Bola inti horizon peristiwa (hitam pekat) + rim Fresnel lembut
    const horizonGeo = track(new THREE.SphereGeometry(0.92, 64, 64));
    const horizonMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        depthWrite: true,
      })
    );
    const horizonMesh = new THREE.Mesh(horizonGeo, horizonMat);
    horizonMesh.renderOrder = 2;
    rootGroup.add(horizonMesh);

    const rimUniforms = { uEnergy: { value: 0.15 } };
    const rimMat = track(
      new THREE.ShaderMaterial({
        uniforms: rimUniforms,
        vertexShader: HORIZON_RIM_VERTEX,
        fragmentShader: HORIZON_RIM_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const rimGeo = track(new THREE.SphereGeometry(0.935, 48, 48));
    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.renderOrder = 3;
    rootGroup.add(rimMesh);

    // 3b. Cakram akresi ekuatorial 3D utama (silky filaments tanpa over-blow)
    const diskUniforms = {
      uTime: { value: 0 },
      uEnergy: { value: 0.18 },
      uInner: { value: 0.96 },
      uOuter: { value: 3.95 },
      uOpacity: { value: 0.92 },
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
    const diskGeo = track(new THREE.RingGeometry(0.96, 3.95, 128, 12));
    const diskMesh = new THREE.Mesh(diskGeo, diskMat);
    diskMesh.rotation.x = Math.PI * 0.5;
    diskMesh.renderOrder = 4;
    rootGroup.add(diskMesh);

    // 3c. Lapisan plasma atas & bawah tipis (transparan halus untuk volume 3D)
    const hazeDiskUniforms = {
      uTime: { value: 9.0 },
      uEnergy: { value: 0.1 },
      uInner: { value: 1.0 },
      uOuter: { value: 3.45 },
      uOpacity: { value: 0.24 },
    };
    const hazeDiskMat = track(
      new THREE.ShaderMaterial({
        uniforms: hazeDiskUniforms,
        vertexShader: DISK_VERTEX,
        fragmentShader: DISK_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      })
    );
    const hazeDiskGeo = track(new THREE.RingGeometry(1.0, 3.45, 112, 8));
    const upperDiskMesh = new THREE.Mesh(hazeDiskGeo, hazeDiskMat);
    upperDiskMesh.rotation.x = Math.PI * 0.5;
    upperDiskMesh.position.y = 0.055;
    upperDiskMesh.renderOrder = 4;
    rootGroup.add(upperDiskMesh);

    const lowerDiskMesh = new THREE.Mesh(hazeDiskGeo, hazeDiskMat);
    lowerDiskMesh.rotation.x = Math.PI * 0.5;
    lowerDiskMesh.position.y = -0.055;
    lowerDiskMesh.rotation.z = 2.1;
    lowerDiskMesh.renderOrder = 4;
    rootGroup.add(lowerDiskMesh);

    // 3d. Partikel debu & cahaya bintang yang berputar dan tersedot ke inti
    const PARTICLE_COUNT = 260;
    const pPositions = new Float32Array(PARTICLE_COUNT * 3);
    const pPhase = new Float32Array(PARTICLE_COUNT);
    const pRadius = new Float32Array(PARTICLE_COUNT);
    const pSpeed = new Float32Array(PARTICLE_COUNT);
    const pHeight = new Float32Array(PARTICLE_COUNT);
    const pSize = new Float32Array(PARTICLE_COUNT);

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      pPositions[i * 3] = 0;
      pPositions[i * 3 + 1] = 0;
      pPositions[i * 3 + 2] = 0;
      pPhase[i] = rand();
      pRadius[i] = 1.45 + rand() * 3.15;
      pSpeed[i] = 0.55 + rand() * 1.25;
      pHeight[i] = (rand() - 0.5) * 0.56;
      pSize[i] = 1.4 + rand() * 2.8;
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
      uEnergy: { value: 0.2 },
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

    // -----------------------------------------------------------------------
    // 4. Grup Lensing & Foton lembut (selalu menghadap kamera saat diputar 360°)
    // -----------------------------------------------------------------------
    const billboardGroup = new THREE.Group();
    scene.add(billboardGroup);

    const coronaUniforms = { uEnergy: { value: 0.22 } };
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
    const coronaGeo = track(new THREE.PlaneGeometry(5.6, 5.6));
    const coronaMesh = new THREE.Mesh(coronaGeo, coronaMat);
    coronaMesh.position.z = -1.25;
    coronaMesh.renderOrder = 0;
    billboardGroup.add(coronaMesh);

    const lensUniforms = {
      uTime: { value: 0 },
      uEnergy: { value: 0.16 },
      uInner: { value: 0.94 },
      uOuter: { value: 1.92 },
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
    const lensGeo = track(new THREE.RingGeometry(0.94, 1.92, 112, 10));
    const lensMesh = new THREE.Mesh(lensGeo, lensMat);
    lensMesh.position.z = -0.04;
    lensMesh.renderOrder = 1;
    billboardGroup.add(lensMesh);

    const photonUniforms = {
      uTime: { value: 0 },
      uEnergy: { value: 0.18 },
      uInner: { value: 0.915 },
      uOuter: { value: 1.07 },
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
    const photonGeo = track(new THREE.RingGeometry(0.915, 1.07, 112, 6));
    const photonMesh = new THREE.Mesh(photonGeo, photonMat);
    photonMesh.position.z = 0.03;
    photonMesh.renderOrder = 3;
    billboardGroup.add(photonMesh);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const resize = () => {
      const nextW = container.clientWidth;
      const nextH = container.clientHeight;
      if (nextW < 4 || nextH < 4) return;
      width = nextW;
      height = nextH;
      const nextBaseFov = width < 640 ? 46 : 38;
      camera.aspect = width / Math.max(height, 1);
      camera.fov = nextBaseFov;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      // Sesuaikan jarak bila belum digeser manual oleh user (mis. saat rotasi layar portrait/landscape)
      if (!interactedRef.current) {
        const nextHeroDist = computeHeroDistance(width, height);
        _heroPos.copy(_heroDir).multiplyScalar(nextHeroDist);
        camera.position.copy(_heroPos);
        controls.update();
      }
    };
    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    resizeObserver?.observe(container);

    let frameId = 0;
    let disposed = false;
    let simTime = 0;
    let entryElapsed = 0;
    let exitElapsed = 0;
    let energy = reduceMotion ? 0.14 : 0.72;
    let lastTs = performance.now();
    let uiShown = reduceMotion;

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

    const renderFrame = (dt: number, realDt: number) => {
      const mode = modeRef.current;
      simTime += dt * (reduceMotion ? 0.2 : 1.0 + energy * 0.75);

      if (mode === 'entering') {
        entryElapsed += realDt;
        const speed = 3.2;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _heroPos.x, speed, realDt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _heroPos.y, speed, realDt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _heroPos.z, speed, realDt);
        camera.fov = THREE.MathUtils.damp(camera.fov, width < 640 ? 46 : 38, 3.6, realDt);
        camera.updateProjectionMatrix();
        energy = THREE.MathUtils.damp(energy, 0.14, 2.8, realDt);

        warpStreaks.position.z = (entryElapsed * 12) % 10;
        streakMat.opacity = Math.max(0, 0.45 * (1 - entryElapsed / 0.95));

        if (!uiShown && entryElapsed > 0.28) {
          uiShown = true;
          setUiVisible(true);
        }

        const distLeft = camera.position.distanceTo(_heroPos);
        if (distLeft < 0.08 || entryElapsed > 1.65) {
          modeRef.current = 'explore';
          streakMat.opacity = 0;
          if (!uiShown) {
            uiShown = true;
            setUiVisible(true);
          }
        }
      } else if (mode === 'exiting') {
        exitElapsed += realDt;
        const target = reduceMotion ? _heroPos : _exitTargetPos;
        _targetPos.copy(target);
        camera.position.lerp(_targetPos, 1 - Math.exp(-6.5 * realDt));
        camera.fov = THREE.MathUtils.damp(camera.fov, (width < 640 ? 46 : 38) + 14, 5.5, realDt);
        camera.updateProjectionMatrix();
        energy = THREE.MathUtils.damp(energy, 0.85, 5.5, realDt);
        streakMat.opacity = reduceMotion ? 0 : Math.min(0.45, exitElapsed * 1.4);
        warpStreaks.position.z -= realDt * 16;

        if (exitElapsed >= (reduceMotion ? 0.14 : 0.34)) {
          disposed = true;
          document.body.style.overflow = prevOverflow;
          if (exitFallbackRef.current) {
            window.clearTimeout(exitFallbackRef.current);
            exitFallbackRef.current = null;
          }
          onCloseRef.current();
          return;
        }
      } else {
        // Mode eksplorasi bebas: OrbitControls aktif 360°
        energy = THREE.MathUtils.damp(energy, 0.12, 2.2, dt);
        camera.fov = THREE.MathUtils.damp(camera.fov, width < 640 ? 46 : 38, 4.0, dt);
        camera.updateProjectionMatrix();
        streakMat.opacity = THREE.MathUtils.damp(streakMat.opacity, 0, 5.5, dt);
      }

      controls.update();

      // Update uniforms
      diskUniforms.uTime.value = simTime;
      diskUniforms.uEnergy.value = energy;
      hazeDiskUniforms.uTime.value = simTime * 1.15 + 9.0;
      hazeDiskUniforms.uEnergy.value = energy;
      lensUniforms.uTime.value = simTime;
      lensUniforms.uEnergy.value = energy;
      photonUniforms.uTime.value = simTime;
      photonUniforms.uEnergy.value = energy;
      coronaUniforms.uEnergy.value = energy;
      rimUniforms.uEnergy.value = energy;
      particleUniforms.uTime.value = simTime;
      particleUniforms.uEnergy.value = energy;
      starUniforms.uTime.value = simTime;

      // Sinkronkan arah cincin lensa gravitasi ke kamera (tetap miring tipis elegan)
      _camQuat.copy(camera.quaternion);
      billboardGroup.quaternion.copy(_camQuat).multiply(_localTiltZ);

      // Putar gugusan bintang sangat perlahan agar kosmos terasa hidup
      if (!reduceMotion) {
        starField.rotation.y += dt * 0.008;
      }

      renderer.render(scene, camera);
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const realDt = Math.min((now - lastTs) / 1000, 0.25);
      const dt = Math.min(realDt, 0.05);
      lastTs = now;
      renderFrame(dt, realDt);
      if (disposed) return;
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    // Frame pertama langsung dirender
    renderFrame(0.016, 0.016);
    if (!disposed) {
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      document.body.style.overflow = prevOverflow;
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('end', onControlEnd);
      controls.dispose();
      resizeObserver?.disconnect();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Eksplorasi 3D Black Hole"
      className={`fixed inset-0 z-[80] bg-[#020204] transition-opacity duration-300 ease-out ${
        exiting ? 'opacity-0' : 'opacity-100'
      }`}
    >
      {/* Kanvas WebGL penuh tanpa overlay penutup di tengah */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {/* Petunjuk singkat di atas (tenang, tanpa kartu samping atau titik berkedip) */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 flex flex-col items-center px-4 pt-[max(1.25rem,env(safe-area-inset-top))] text-center transition-all duration-500 ${
          uiVisible && !interacted ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-0'
        }`}
      >
        <p className="inline-flex items-center gap-1.5 text-[11.5px] font-medium tracking-[0.04em] text-neutral-300/80 sm:text-xs">
          <Move3d className="h-3.5 w-3.5 shrink-0 text-neutral-200/85" aria-hidden="true" />
          <span>Geser untuk memutar 3D · Gulir / cubit untuk zoom</span>
        </p>
      </div>

      {/* Tombol Kembali tepat di bawah (solid rgba tanpa backdrop-blur) */}
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center justify-center px-4 pb-[max(1.75rem,env(safe-area-inset-bottom))] transition-all duration-500 ${
          uiVisible ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0'
        }`}
      >
        <button
          type="button"
          onClick={handleBack}
          className="pointer-events-auto group inline-flex h-11 items-center gap-2 rounded-full border border-white/25 bg-[#0a0b10]/90 px-6 text-sm font-semibold tracking-[0.01em] text-white shadow-[0_12px_36px_rgba(0,0,0,0.75)] transition-all duration-200 hover:border-white/55 hover:bg-white hover:text-[#05060a] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4 transition-transform duration-200 group-hover:-translate-x-0.5" aria-hidden="true" />
          <span>Kembali</span>
        </button>
      </div>
    </div>,
    document.body
  );
};

import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ArrowDown } from 'lucide-react';
import './EagleSkyIntro.css';

interface EagleSkyIntroProps {
  onStartReveal: () => void;
  onReverseReveal?: () => void;
  onCompleteReveal: () => void;
  isExiting: boolean;
}

/**
 * Generates a billowy volumetric cloud smoke sprite texture in pure white & warm silver mist
 * so swirling sky smoke stands out clearly against the overcast backdrop.
 */
function createWhiteSmokeTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const base = ctx.createRadialGradient(
      size * 0.5,
      size * 0.48,
      size * 0.04,
      size * 0.5,
      size * 0.5,
      size * 0.5
    );
    base.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
    base.addColorStop(0.32, 'rgba(255, 255, 255, 0.72)');
    base.addColorStop(0.65, 'rgba(242, 242, 236, 0.28)');
    base.addColorStop(1, 'rgba(242, 242, 236, 0)');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);

    // Overlapping cumulus lobes for authentic smoke cloud silhouette
    const lobes = [
      [0.36, 0.42, 0.25],
      [0.64, 0.44, 0.24],
      [0.5, 0.34, 0.26],
      [0.42, 0.58, 0.22],
      [0.6, 0.56, 0.21],
    ];
    for (const [lx, ly, lr] of lobes) {
      const cx = size * (lx ?? 0.5);
      const cy = size * (ly ?? 0.5);
      const rad = size * (lr ?? 0.24);
      const puff = ctx.createRadialGradient(cx, cy, rad * 0.08, cx, cy, rad);
      puff.addColorStop(0, 'rgba(255, 255, 255, 0.54)');
      puff.addColorStop(0.6, 'rgba(255, 255, 255, 0.16)');
      puff.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = puff;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface WingRig {
  root: THREE.Group;
  outer: THREE.Group;
}

interface EagleRig {
  group: THREE.Group;
  head: THREE.Group;
  tail: THREE.Group;
  leftWing: WingRig;
  rightWing: WingRig;
}

/**
 * Builds a graceful, organic 3D Yellowish-Golden Athena Eagle:
 * smooth-sculpted aerodynamic torso, feathered crest crown, hooked obsidian-gold beak,
 * fanned tail, and sweeping multi-feather articulated wings.
 */
function buildGoldenEagle(): EagleRig {
  const group = new THREE.Group();

  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xf2b705,
    emissive: 0x422a03,
    emissiveIntensity: 0.38,
    metalness: 0.52,
    roughness: 0.28,
  });

  const brightYellowMat = new THREE.MeshStandardMaterial({
    color: 0xffe047,
    emissive: 0x573b04,
    emissiveIntensity: 0.42,
    metalness: 0.38,
    roughness: 0.28,
  });

  const deepBronzeMat = new THREE.MeshStandardMaterial({
    color: 0x7c4807,
    emissive: 0x241301,
    emissiveIntensity: 0.24,
    metalness: 0.62,
    roughness: 0.34,
  });

  const obsidianBeakMat = new THREE.MeshStandardMaterial({
    color: 0x17130d,
    metalness: 0.35,
    roughness: 0.3,
  });

  const eyeGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff8c8,
    emissive: 0xffdf4d,
    emissiveIntensity: 1.6,
    roughness: 0.1,
  });

  // Smooth aerodynamic eagle torso (tapered ellipsoid chest + lower tail taper)
  const torsoGeo = new THREE.SphereGeometry(0.42, 20, 14);
  torsoGeo.scale(1.95, 0.86, 0.92);
  const torso = new THREE.Mesh(torsoGeo, goldMat);
  group.add(torso);

  // Breast crest highlight
  const breastGeo = new THREE.SphereGeometry(0.32, 16, 12);
  breastGeo.scale(1.45, 0.72, 0.78);
  const breast = new THREE.Mesh(breastGeo, brightYellowMat);
  breast.position.set(0.24, -0.09, 0);
  group.add(breast);

  // Tapered neck bridging chest to head
  const neckGeo = new THREE.CylinderGeometry(0.18, 0.29, 0.52, 14);
  neckGeo.rotateZ(-Math.PI * 0.34);
  const neck = new THREE.Mesh(neckGeo, goldMat);
  neck.position.set(0.68, 0.16, 0);
  group.add(neck);

  // Proud Athena-Eagle Head, Swept Brow Crest & Hooked Beak
  const head = new THREE.Group();
  head.position.set(0.92, 0.3, 0);

  const skullGeo = new THREE.SphereGeometry(0.22, 16, 12);
  skullGeo.scale(1.28, 0.92, 0.86);
  const skull = new THREE.Mesh(skullGeo, brightYellowMat);
  head.add(skull);

  // Swept eagle crown feathers
  for (let i = 0; i < 4; i++) {
    const plumeGeo = new THREE.ConeGeometry(0.05, 0.42 - i * 0.05, 8);
    plumeGeo.rotateZ(Math.PI * 0.64);
    const plume = new THREE.Mesh(plumeGeo, i % 2 === 0 ? deepBronzeMat : goldMat);
    plume.position.set(-0.1 - i * 0.06, 0.19 - i * 0.025, 0);
    head.add(plume);
  }

  // Curved upper beak & sharp obsidian tip
  const upperBeakGeo = new THREE.ConeGeometry(0.088, 0.36, 10);
  upperBeakGeo.rotateZ(-Math.PI * 0.54);
  const upperBeak = new THREE.Mesh(upperBeakGeo, deepBronzeMat);
  upperBeak.position.set(0.32, -0.02, 0);
  head.add(upperBeak);

  const beakHookGeo = new THREE.ConeGeometry(0.042, 0.16, 8);
  beakHookGeo.rotateZ(-Math.PI * 0.8);
  const beakHook = new THREE.Mesh(beakHookGeo, obsidianBeakMat);
  beakHook.position.set(0.46, -0.1, 0);
  head.add(beakHook);

  const eyeGeo = new THREE.SphereGeometry(0.04, 10, 10);
  const eyeL = new THREE.Mesh(eyeGeo, eyeGlowMat);
  eyeL.position.set(0.11, 0.05, 0.16);
  const eyeR = new THREE.Mesh(eyeGeo, eyeGlowMat);
  eyeR.position.set(0.11, 0.05, -0.16);
  head.add(eyeL, eyeR);

  group.add(head);

  // Graceful Fanned 7-Blade Tail
  const tail = new THREE.Group();
  tail.position.set(-0.74, 0.03, 0);
  for (let i = -3; i <= 3; i++) {
    const bladeGeo = new THREE.ConeGeometry(0.13, 1.05 - Math.abs(i) * 0.1, 6);
    bladeGeo.scale(1, 1, 0.18);
    bladeGeo.rotateZ(Math.PI / 2);
    const blade = new THREE.Mesh(bladeGeo, i % 2 === 0 ? goldMat : deepBronzeMat);
    blade.rotation.y = i * 0.16;
    blade.position.set(-0.48, 0, i * 0.07);
    tail.add(blade);
  }
  group.add(tail);

  // Articulated Sculpted Wing Builder (tapered organic wing arm + curved feather blades)
  const buildWing = (side: 1 | -1): WingRig => {
    const root = new THREE.Group();
    root.position.set(0.16, 0.1, side * 0.24);

    // Tapered leading wing spar
    const armGeo = new THREE.CylinderGeometry(0.065, 0.125, 1.45, 10);
    armGeo.rotateX(side * Math.PI * 0.5);
    const arm = new THREE.Mesh(armGeo, deepBronzeMat);
    arm.position.set(0.06, 0, side * 0.72);
    arm.rotation.y = side * -0.2;
    root.add(arm);

    // Secondary sculpted feather blades along inner wing
    for (let i = 0; i < 6; i++) {
      const len = 0.85 + (i / 5) * 0.25;
      const bladeGeo = new THREE.ConeGeometry(0.16, len, 6);
      bladeGeo.scale(1, 1, 0.14);
      bladeGeo.rotateZ(Math.PI * 0.5);
      const blade = new THREE.Mesh(
        bladeGeo,
        i % 2 === 0 ? goldMat : brightYellowMat
      );
      blade.position.set(-0.28, -0.02, side * (0.26 + i * 0.21));
      blade.rotation.y = side * (-0.18 - i * 0.03);
      root.add(blade);
    }

    // Outer primary pinion group hinged at elbow
    const outer = new THREE.Group();
    outer.position.set(-0.08, 0.02, side * 1.38);

    const tipSparGeo = new THREE.CylinderGeometry(0.028, 0.064, 1.35, 10);
    tipSparGeo.rotateX(side * Math.PI * 0.5);
    const tipSpar = new THREE.Mesh(tipSparGeo, deepBronzeMat);
    tipSpar.position.set(-0.14, 0, side * 0.65);
    tipSpar.rotation.y = side * -0.32;
    outer.add(tipSpar);

    // Swept radiating primary pinion feathers (graceful fingered eagle wingtips)
    for (let i = 0; i < 7; i++) {
      const featherLen = 1.05 + (i < 4 ? i * 0.12 : (6 - i) * 0.08);
      const pinionGeo = new THREE.ConeGeometry(0.11, featherLen, 6);
      pinionGeo.scale(1, 1, 0.12);
      pinionGeo.rotateZ(Math.PI * 0.5);
      const pinion = new THREE.Mesh(
        pinionGeo,
        i < 3 ? brightYellowMat : i % 2 === 0 ? goldMat : deepBronzeMat
      );
      const frac = i / 6;
      pinion.position.set(
        -0.36 - frac * 0.34,
        -0.01,
        side * (0.14 + frac * 1.24)
      );
      pinion.rotation.y = side * (-0.34 - frac * 0.38);
      outer.add(pinion);
    }

    root.add(outer);
    group.add(root);
    return { root, outer };
  };

  const leftWing = buildWing(1);
  const rightWing = buildWing(-1);

  return { group, head, tail, leftWing, rightWing };
}

function easeInOutCubic(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export const EagleSkyIntro: React.FC<EagleSkyIntroProps> = ({
  onStartReveal,
  onReverseReveal,
  onCompleteReveal,
  isExiting,
}) => {
  const scrollTrackRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [showLogo, setShowLogo] = useState(false);
  const [showScrollBtn, setShowScrollBtn] = useState(false);

  const audioTriggeredRef = useRef(false);
  const soundPlayedRef = useRef(false);
  const audioUnlockedRef = useRef(false);
  const exitingTriggeredRef = useRef(false);
  exitingTriggeredRef.current = isExiting;

  const playEagleCry = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || audioTriggeredRef.current) return;
    audioTriggeredRef.current = true;
    try {
      audio.currentTime = 0;
      audio.volume = 0.88;
      await audio.play();
      soundPlayedRef.current = true;
    } catch {
      // Autoplay blocked by browser policy; do not retry on every animation frame.
    }
  }, []);

  const triggerExploreTransition = useCallback(
    (scrollPastIntro = false) => {
      if (exitingTriggeredRef.current) return;
      exitingTriggeredRef.current = true;
      onStartReveal();
      if (scrollPastIntro && scrollTrackRef.current) {
        const track = scrollTrackRef.current;
        const targetY = track.getBoundingClientRect().top + window.scrollY + track.offsetHeight;
        window.scrollTo({ top: targetY, behavior: 'smooth' });
      }
      onCompleteReveal();
    },
    [onStartReveal, onCompleteReveal]
  );

  useEffect(() => {
    const unlockOnGesture = () => {
      if (audioUnlockedRef.current) return;
      audioUnlockedRef.current = true;
      const audio = audioRef.current;
      if (audio && !soundPlayedRef.current) {
        audio.muted = true;
        audio
          .play()
          .then(() => {
            audio.pause();
            audio.muted = false;
            audio.currentTime = 0;
          })
          .catch(() => {
            audio.muted = false;
          });
      }
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('keydown', unlockOnGesture);
    };

    window.addEventListener('pointerdown', unlockOnGesture, { passive: true });
    window.addEventListener('keydown', unlockOnGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('keydown', unlockOnGesture);
    };
  }, []);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return undefined;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'default',
        failIfMajorPerformanceCaveat: false,
      });
    } catch {
      renderer = null;
    }

    if (!renderer) {
      // 2D Canvas VFX fallback preserving exact smoke, Eagle flight, audio trigger & pop-up choreography
      const canvas2d = document.createElement('canvas');
      canvas2d.style.width = '100%';
      canvas2d.style.height = '100%';
      host.innerHTML = '';
      host.appendChild(canvas2d);

      const ctx = canvas2d.getContext('2d');
      const clouds2d = Array.from({ length: 42 }, (_, idx) => ({
        x: Math.random(),
        y: Math.random(),
        r: 120 + (idx % 6) * 44,
        vx: (Math.random() - 0.5) * 0.022,
        vy: (Math.random() - 0.5) * 0.01,
        alpha: idx > 30 ? 0.42 : 0.84,
      }));
      const sparks2d: Array<{ x: number; y: number; vx: number; vy: number; life: number }> = [];

      let rafFallback = 0;
      let t0: number | null = null;
      let prevT = 0;
      let fLogo = false;
      let fBtn = false;

      const draw2d = (now: number) => {
        rafFallback = window.requestAnimationFrame(draw2d);
        if (exitingTriggeredRef.current) return;
        if (t0 === null) {
          t0 = now;
          prevT = now;
        }
        const dt = Math.min(0.05, (now - prevT) / 1000);
        prevT = now;
        const elapsed = (now - t0) / 1000;

        const w = Math.max(host.clientWidth, 320);
        const h = Math.max(host.clientHeight, 480);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (canvas2d.width !== Math.round(w * dpr) || canvas2d.height !== Math.round(h * dpr)) {
          canvas2d.width = Math.round(w * dpr);
          canvas2d.height = Math.round(h * dpr);
        }
        if (!ctx) return;

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, w, h);

        const partCenter = Math.max(0, Math.min(1, (elapsed - 3.6) / 1.4));

        for (const c of clouds2d) {
          c.x = (c.x + c.vx * dt + 1) % 1;
          c.y = (c.y + c.vy * dt + 1) % 1;
          const px = c.x * w;
          const py = c.y * h;
          const distCenter = Math.hypot((px - w * 0.5) / (w * 0.34), (py - h * 0.45) / (h * 0.34));
          const fade = distCenter < 1 ? 1 - partCenter * 0.62 * (1 - distCenter) : 1;
          const g = ctx.createRadialGradient(px, py, c.r * 0.08, px, py, c.r);
          g.addColorStop(0, `rgba(255, 255, 255, ${(c.alpha * fade).toFixed(2)})`);
          g.addColorStop(0.55, `rgba(244, 243, 236, ${(c.alpha * 0.48 * fade).toFixed(2)})`);
          g.addColorStop(1, 'rgba(244, 243, 236, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(px, py, c.r, 0, Math.PI * 2);
          ctx.fill();
        }

        let ex = -200;
        let ey = h * 0.46;
        let escale = Math.min(1.15, Math.max(0.6, w / 960));
        let erot = 0;
        let beat = Math.sin(elapsed * 7.2);
        let visible = true;

        if (elapsed < 2.1) {
          const u = easeInOutCubic(elapsed / 2.1);
          ex = -w * 0.16 + w * 0.66 * u;
          ey = h * 0.56 - h * 0.14 * u + Math.sin(elapsed * 3.8) * 20;
          escale *= 0.8 + 0.25 * u;
          erot = -0.14 * (1 - u);
        } else if (elapsed < 3.25) {
          const u = (elapsed - 2.1) / 1.15;
          ex = w * 0.5 + w * 0.03 * easeInOutCubic(u);
          ey = h * 0.42 - Math.sin(u * Math.PI) * 20;
          escale *= 1.08;
          erot = -0.05;
          beat = Math.sin(elapsed * 3.2) * 0.32;
          if (!soundPlayedRef.current) {
            void playEagleCry();
          }
        } else if (elapsed < 4.95) {
          const u = easeInOutCubic((elapsed - 3.25) / 1.7);
          ex = w * 0.53 + w * 0.68 * u;
          ey = h * 0.42 - h * 0.28 * u;
          escale *= 1.08 - 0.3 * u;
          erot = -0.24 * u;
        } else {
          visible = false;
        }

        if (!fLogo && elapsed >= 4.45) {
          fLogo = true;
          setShowLogo(true);
        }
        if (!fBtn && elapsed >= 5.05) {
          fBtn = true;
          setShowScrollBtn(true);
        }

        if (visible) {
          sparks2d.push({
            x: ex - 20 * escale,
            y: ey + (Math.random() - 0.5) * 30,
            vx: -74 - Math.random() * 50,
            vy: (Math.random() - 0.4) * 32,
            life: 1,
          });
          ctx.save();
          ctx.translate(ex, ey);
          ctx.scale(escale, escale);
          ctx.rotate(erot);

          const flap = beat * 38;
          const eagleGrad = ctx.createLinearGradient(-100, -85, 100, 65);
          eagleGrad.addColorStop(0, '#FFE47A');
          eagleGrad.addColorStop(0.5, '#F2C94C');
          eagleGrad.addColorStop(1, '#7C4807');

          ctx.fillStyle = eagleGrad;
          ctx.strokeStyle = '#6B4205';
          ctx.lineWidth = 2;

          ctx.beginPath();
          ctx.moveTo(18, -10);
          ctx.quadraticCurveTo(-40, -106 + flap, -135, -70 + flap * 1.15);
          ctx.lineTo(-102, -34 + flap * 0.7);
          ctx.lineTo(-118, -14 + flap * 0.55);
          ctx.lineTo(-60, 8);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(12, 10);
          ctx.quadraticCurveTo(-28, 68 - flap * 0.72, -105, 56 - flap * 0.85);
          ctx.lineTo(-75, 22 - flap * 0.45);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(-72, 4);
          ctx.quadraticCurveTo(14, -26, 70, -16);
          ctx.quadraticCurveTo(96, -12, 104, 2);
          ctx.quadraticCurveTo(92, 4, 82, 12);
          ctx.quadraticCurveTo(32, 30, -60, 14);
          ctx.lineTo(-90, 22);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        for (let i = sparks2d.length - 1; i >= 0; i--) {
          const s = sparks2d[i];
          if (!s) continue;
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.life -= dt * 1.25;
          if (s.life <= 0) {
            sparks2d.splice(i, 1);
            continue;
          }
          ctx.fillStyle = `rgba(214, 155, 38, ${Math.min(1, s.life).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(s.x, s.y, 2.5 * s.life, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
      };

      rafFallback = window.requestAnimationFrame(draw2d);
      return () => window.cancelAnimationFrame(rafFallback);
    }

    // Three.js Volumetric White Clouds Sky + Sculpted 3D Golden Eagle
    const width = Math.max(host.clientWidth, 320);
    const height = Math.max(host.clientHeight, 480);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 0.25, 10.6);

    const hemiLight = new THREE.HemisphereLight(0xfff6dc, 0xd8a848, 1.25);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffe699, 1.9);
    keyLight.position.set(3.5, 6.4, 5.4);
    scene.add(keyLight);

    const underFillLight = new THREE.DirectionalLight(0xf5c451, 1.35);
    underFillLight.position.set(0.5, -4.5, 4.2);
    scene.add(underFillLight);

    const rimLight = new THREE.DirectionalLight(0xf2c94c, 1.6);
    rimLight.position.set(-5.0, 1.5, -3.5);
    scene.add(rimLight);

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      setShowLogo(true);
      setShowScrollBtn(true);
    }

    const eagleContainer = new THREE.Group();
    void buildGoldenEagle;
    scene.add(eagleContainer);

    let mixer: THREE.AnimationMixer | null = null;
    let loadedModel: THREE.Object3D | null = null;
    let isDisposed = false;

    const gltfLoader = new GLTFLoader();
    gltfLoader.load(
      '/model/eagle_-_stylized_3d_model.glb',
      (gltf) => {
        if (isDisposed) return;
        const model = gltf.scene;
        loadedModel = model;

        // Normalize model size so its largest dimension is ~4.2 scene units
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        const maxDim = Math.max(size.x, size.y, size.z) || 1;
        const normScale = 4.2 / maxDim;
        model.scale.setScalar(normScale);
        model.position.set(-center.x * normScale, -center.y * normScale, -center.z * normScale);

        // Orient model forward (+Z -> +X) for left-to-right flight
        model.rotation.y = Math.PI / 2;

        // Enhance material for rich golden-yellow feathers and warm response without blown-out highlights
        model.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            mesh.castShadow = false;
            mesh.receiveShadow = false;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const mat of mats) {
              if (mat && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                const std = mat as THREE.MeshStandardMaterial;
                std.color.lerp(new THREE.Color(0xf4be37), 0.55);
                std.emissive = new THREE.Color(0x523405);
                std.emissiveIntensity = 0.24;
                std.roughness = Math.min(0.65, Math.max(0.32, std.roughness));
                std.metalness = Math.min(0.25, std.metalness);
                std.needsUpdate = true;
              }
            }
          }
        });

        eagleContainer.add(model);

        if (gltf.animations && gltf.animations.length > 0 && !prefersReducedMotion) {
          mixer = new THREE.AnimationMixer(model);
          const flyClip =
            gltf.animations.find((clip) => clip.name === 'EagleALL_FlyLoop') ||
            gltf.animations.find((clip) => /fly/i.test(clip.name)) ||
            gltf.animations[0];
          if (flyClip) {
            const action = mixer.clipAction(flyClip);
            action.play();
          }
        }
      },
      undefined,
      () => {
        // Graceful fallback: reveal logo and CTA even if model fails to load
        if (!isDisposed) {
          setShowLogo(true);
          setShowScrollBtn(true);
        }
      }
    );

    const smokeTex = createWhiteSmokeTexture();
    const smokeSprites: Array<{
      sprite: THREE.Sprite;
      baseX: number;
      baseY: number;
      baseZ: number;
      driftX: number;
      driftY: number;
      baseOpacity: number;
      rotSpeed: number;
    }> = [];

    for (let i = 0; i < 42; i++) {
      const isForegroundWisp = i >= 36;
      const mat = new THREE.SpriteMaterial({
        map: smokeTex,
        color: isForegroundWisp ? 0xffffff : i % 4 === 0 ? 0xfcf8ea : 0xffffff,
        transparent: true,
        depthWrite: false,
        opacity: isForegroundWisp ? 0.14 : 0.82,
      });
      const sprite = new THREE.Sprite(mat);
      const spreadX = isForegroundWisp
        ? (i % 2 === 0 ? -4.8 : 4.8) + (Math.random() - 0.5) * 2.5
        : (Math.random() - 0.5) * 19;
      const spreadY = (Math.random() - 0.5) * 8.4;
      const z = isForegroundWisp ? 4.2 + Math.random() * 0.8 : -4.8 + Math.random() * 4.4;
      const scale = isForegroundWisp ? 2.4 + Math.random() * 1.2 : 5.2 + Math.random() * 4.4;
      sprite.position.set(spreadX, spreadY, z);
      sprite.scale.set(scale * 1.48, scale, 1);
      scene.add(sprite);

      smokeSprites.push({
        sprite,
        baseX: spreadX,
        baseY: spreadY,
        baseZ: z,
        driftX: (Math.random() - 0.5) * 0.36,
        driftY: (Math.random() - 0.5) * 0.16,
        baseOpacity: mat.opacity,
        rotSpeed: (Math.random() - 0.5) * 0.16,
      });
    }

    const particleCount = 90;
    const pPositions = new Float32Array(particleCount * 3);
    const pAges = new Float32Array(particleCount);
    const pVels = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      pAges[i] = 1;
      pPositions[i * 3] = -999;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    const pMat = new THREE.PointsMaterial({
      color: 0xd99b0a,
      size: 0.16,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    scene.add(new THREE.Points(pGeo, pMat));

    let spawnCursor = 0;
    let rafId = 0;
    let startTime: number | null = null;
    let lastTime = 0;
    let logoRevealed = prefersReducedMotion;
    let btnRevealed = prefersReducedMotion;
    let targetProgress = prefersReducedMotion ? 1 : 0;
    let smoothedProgress = prefersReducedMotion ? 1 : 0;

    const updateScrollProgress = () => {
      if (prefersReducedMotion) return;
      const track = scrollTrackRef.current;
      if (!track) return;
      const trackTop = track.getBoundingClientRect().top + window.scrollY;
      const scrollableDistance = track.offsetHeight - window.innerHeight;
      if (scrollableDistance <= 0) {
        targetProgress = 1;
        return;
      }
      const raw = Math.max(0, Math.min(1, (window.scrollY - trackTop) / scrollableDistance));
      targetProgress = raw;
      if (raw >= 0.97 && !exitingTriggeredRef.current) {
        triggerExploreTransition(false);
      } else if (raw < 0.94 && exitingTriggeredRef.current) {
        exitingTriggeredRef.current = false;
        onReverseReveal?.();
      }
    };

    updateScrollProgress();
    window.addEventListener('scroll', updateScrollProgress, { passive: true });

    const handleResize = () => {
      if (!host || !renderer) return;
      const w = Math.max(host.clientWidth, 320);
      const h = Math.max(host.clientHeight, 480);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h);
    };

    const resizeObs = new ResizeObserver(handleResize);
    resizeObs.observe(host);

    const eagleBox = new THREE.Box3();
    const cornerVec = new THREE.Vector3();

    const isEagleFullyExitedRight = (): boolean => {
      if (!loadedModel) return true;
      eagleContainer.updateMatrixWorld(true);
      eagleBox.setFromObject(eagleContainer);
      if (eagleBox.isEmpty()) return true;
      const min = eagleBox.min;
      const max = eagleBox.max;
      let minNdcX = Infinity;
      for (let ix = 0; ix < 2; ix++) {
        for (let iy = 0; iy < 2; iy++) {
          for (let iz = 0; iz < 2; iz++) {
            cornerVec.set(
              ix === 0 ? min.x : max.x,
              iy === 0 ? min.y : max.y,
              iz === 0 ? min.z : max.z
            );
            cornerVec.project(camera);
            if (cornerVec.x < minNdcX) {
              minNdcX = cornerVec.x;
            }
          }
        }
      }
      return minNdcX > 1.04;
    };

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (exitingTriggeredRef.current) return;

      if (startTime === null) {
        startTime = now;
        lastTime = now;
      }
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const elapsed = (now - startTime) / 1000;

      const aspect = camera.aspect || 1.6;
      const horizontalSpan = Math.max(2.6, aspect * 3.8);
      const responsiveScale = Math.min(0.95, Math.max(0.58, host.clientWidth / 1280));

      let eagleX = 0;
      let eagleY = 0.25;
      let eagleZ = 2.0;
      let roll = 0;
      let pitch = 0;
      let yaw = -0.35;

      smoothedProgress += (targetProgress - smoothedProgress) * Math.min(1, dt * 16);
      const p = smoothedProgress;

      if (prefersReducedMotion) {
        eagleContainer.visible = false;
      } else if (p < 0.40) {
        const u = easeInOutCubic(p / 0.40);
        eagleContainer.visible = true;
        eagleX = THREE.MathUtils.lerp(-horizontalSpan * 1.25, 0, u);
        eagleY = THREE.MathUtils.lerp(-0.25, 0.25, u) + Math.sin(elapsed * 3.4) * 0.1;
        eagleZ = THREE.MathUtils.lerp(1.0, 2.35, u);
        roll = THREE.MathUtils.lerp(-0.15, 0.22, u);
        pitch = THREE.MathUtils.lerp(0.06, 0.1, u);
        yaw = THREE.MathUtils.lerp(-0.22, -0.38, u);
      } else if (p < 0.58) {
        const u = (p - 0.40) / 0.18;
        eagleContainer.visible = true;
        eagleX = THREE.MathUtils.lerp(0, 0.25, easeInOutCubic(u));
        eagleY = 0.25 + Math.sin(u * Math.PI) * 0.14;
        eagleZ = 2.35 + Math.sin(u * Math.PI) * 0.35;
        roll = 0.24;
        pitch = 0.12;
        yaw = -0.42;

        if (p >= 0.42 && !audioTriggeredRef.current) {
          void playEagleCry();
        }
      } else if (p < 0.92) {
        const u = easeInOutCubic(Math.min(1, (p - 0.58) / 0.27));
        eagleContainer.visible = true;
        eagleX = THREE.MathUtils.lerp(0.25, horizontalSpan * 1.45, u);
        eagleY = THREE.MathUtils.lerp(0.25, 1.15, u) + Math.sin(elapsed * 4) * 0.1;
        eagleZ = THREE.MathUtils.lerp(2.35, 0.9, u);
        roll = THREE.MathUtils.lerp(0.2, -0.18, u);
        pitch = 0.08;
        yaw = THREE.MathUtils.lerp(-0.26, -0.08, u);
      } else {
        eagleContainer.visible = false;
      }

      if (eagleContainer.visible && p >= 0.85) {
        eagleContainer.position.set(eagleX, eagleY, eagleZ);
        eagleContainer.scale.setScalar(responsiveScale);
        eagleContainer.rotation.set(roll, yaw, pitch);
        if (isEagleFullyExitedRight()) {
          eagleContainer.visible = false;
        }
      }

      const eagleHasExited = !eagleContainer.visible && p >= 0.85;

      if (!prefersReducedMotion) {
        if (!logoRevealed && eagleHasExited) {
          logoRevealed = true;
          setShowLogo(true);
        } else if (logoRevealed && p < 0.80) {
          logoRevealed = false;
          setShowLogo(false);
        }

        if (!btnRevealed && eagleHasExited && p >= 0.88) {
          btnRevealed = true;
          setShowScrollBtn(true);
        } else if (btnRevealed && p < 0.80) {
          btnRevealed = false;
          setShowScrollBtn(false);
        }
      }

      if (eagleContainer.visible) {
        eagleContainer.position.set(eagleX, eagleY, eagleZ);
        eagleContainer.scale.setScalar(responsiveScale);
        eagleContainer.rotation.set(roll, yaw, pitch);

        if (mixer) {
          mixer.update(dt);
        }

        for (let e = 0; e < 2; e++) {
          const idx = spawnCursor % particleCount;
          spawnCursor++;
          const wingZ = e === 0 ? 1.55 * responsiveScale : -1.55 * responsiveScale;
          pPositions[idx * 3] = eagleX - 0.2 + (Math.random() - 0.5) * 0.25;
          pPositions[idx * 3 + 1] = eagleY + (Math.random() - 0.5) * 0.2;
          pPositions[idx * 3 + 2] = eagleZ + wingZ;
          pVels[idx * 3] = -0.85 - Math.random() * 0.85;
          pVels[idx * 3 + 1] = (Math.random() - 0.4) * 0.4;
          pVels[idx * 3 + 2] = (Math.random() - 0.5) * 0.3;
          pAges[idx] = 0;
        }
      }

      for (let i = 0; i < particleCount; i++) {
        const nextAge = (pAges[i] ?? 1) + dt * 1.15;
        pAges[i] = nextAge;
        const pIdx = i * 3;
        if (nextAge < 1) {
          pPositions[pIdx] = (pPositions[pIdx] ?? 0) + (pVels[pIdx] ?? 0) * dt;
          pPositions[pIdx + 1] = (pPositions[pIdx + 1] ?? 0) + (pVels[pIdx + 1] ?? 0) * dt;
          pPositions[pIdx + 2] = (pPositions[pIdx + 2] ?? 0) + (pVels[pIdx + 2] ?? 0) * dt;
        } else {
          pPositions[pIdx] = -999;
        }
      }
      const posAttr = pGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (posAttr) posAttr.needsUpdate = true;
      pMat.opacity = elapsed < 5.0 ? 0.85 : Math.max(0.2, 0.85 - (elapsed - 5.0) * 0.2);

      const centerPartFactor = Math.max(0, Math.min(1, (elapsed - 3.6) / 1.4));
      for (const c of smokeSprites) {
        c.sprite.position.x = c.baseX + Math.sin(elapsed * 0.25 + c.baseY) * 0.45 + c.driftX * elapsed;
        c.sprite.position.y = c.baseY + Math.cos(elapsed * 0.22 + c.baseX) * 0.22 + c.driftY * elapsed;

        if (c.sprite.position.x > 10) c.baseX -= 20;
        if (c.sprite.position.x < -10) c.baseX += 20;

        const distFromCenter = Math.hypot(c.sprite.position.x, c.sprite.position.y);
        const partFade =
          c.baseZ > 0 && distFromCenter < 3.6
            ? 1 - centerPartFactor * (0.62 * (1 - distFromCenter / 3.6))
            : 1;
        const mat = c.sprite.material as THREE.SpriteMaterial;
        mat.opacity = Math.max(0.14, c.baseOpacity * partFade);
        mat.rotation += c.rotSpeed * dt;
      }

      renderer?.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      isDisposed = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', updateScrollProgress);
      resizeObs.disconnect();
      if (mixer) {
        mixer.stopAllAction();
      }
      if (loadedModel) {
        loadedModel.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            mesh.geometry?.dispose();
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
              m?.dispose();
            }
          }
        });
      }
      for (const s of smokeSprites) {
        (s.sprite.material as THREE.SpriteMaterial).dispose();
      }
      smokeTex.dispose();
      pGeo.dispose();
      pMat.dispose();
      renderer?.dispose();
    };
  }, [playEagleCry, triggerExploreTransition]);

  return (
    <div ref={scrollTrackRef} className="eagle-sky-scroll-track">
      <section
        ref={containerRef}
        id="hero"
        className={`eagle-sky-section eagle-animated ${isExiting ? 'is-exiting' : ''}`}
        aria-label="ATHENA.IDE Sky Introduction"
      >
      <audio ref={audioRef} src="/sound/eagle.mp3" preload="auto" />

      <div className="eagle-sky-backdrop eagle-animated" aria-hidden="true" />
      <div ref={canvasHostRef} className="eagle-webgl-host" aria-hidden="true" />

      <div className="container eagle-stage-overlay">
        <div className={`eagle-reveal-core eagle-animated ${showLogo ? 'is-visible' : ''}`}>
          <div className="eagle-logo-halo eagle-animated" aria-hidden="true" />
          <div className="eagle-logo-frame">
            <img
              src="/favicon.png"
              alt="ATHENA.IDE Official Crest"
              width={1753}
              height={1880}
              loading="eager"
              decoding="sync"
              className="eagle-popup-favicon"
            />
          </div>

          <span className="eagle-sky-eyebrow">
            ATHENA.IDE · OFFLINE-FIRST AI DEVELOPMENT ENVIRONMENT
          </span>

          <h1 className="eagle-sky-title">
            ATHENA<span className="eagle-sky-title-gold">.IDE</span>
          </h1>

          <p className="eagle-sky-subtitle">
            “Your Ideas. Your Intelligence. Your Code.” — Built with local Ollama inference,
            sandboxed workspaces &amp; classical architectural clarity.
          </p>

          <div className={`eagle-scroll-dock eagle-animated ${showScrollBtn ? 'is-visible' : ''}`}>
            <button
              type="button"
              className="eagle-scroll-cta"
              onClick={() => triggerExploreTransition(true)}
            >
              <span>Explore Full Website</span>
              <span className="eagle-scroll-arrow-circle eagle-animated" aria-hidden="true">
                <ArrowDown size={16} />
              </span>
            </button>
          </div>
        </div>
      </div>
      </section>
    </div>
  );
};

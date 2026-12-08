import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Renders the 3D stylized eagle model from a front-facing flying angle
 * as the subtle, atmospheric hero section background.
 */
export const EagleHeroBackdrop: React.FC = () => {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const width = host.clientWidth || window.innerWidth;
    const height = host.clientHeight || 560;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 0.35, 6.2);
    camera.lookAt(0, 0.1, 0);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch {
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    host.appendChild(renderer.domElement);

    const ambient = new THREE.AmbientLight(0xfff4d2, 1.35);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xf2c94c, 2.2);
    keyLight.position.set(2.5, 4, 5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x22c55e, 1.1);
    rimLight.position.set(-3, 2, -3);
    scene.add(rimLight);

    let mixer: THREE.AnimationMixer | null = null;
    let rafId = 0;
    let disposed = false;

    const loader = new GLTFLoader();
    loader.load(
      '/model/eagle_-_stylized_3d_model.glb',
      (gltf) => {
        if (disposed) return;
        const model = gltf.scene;

        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z) || 1;
        const scale = 3.8 / maxDim;
        model.scale.setScalar(scale);

        const center = box.getCenter(new THREE.Vector3());
        model.position.set(-center.x * scale, -center.y * scale + 0.15, -center.z * scale);

        // Front-facing flying angle
        model.rotation.set(0.18, 0, 0);
        scene.add(model);

        const clip = gltf.animations?.[0];
        if (clip) {
          mixer = new THREE.AnimationMixer(model);
          const action = mixer.clipAction(clip);
          action.play();
          // Advance slightly so wings are in a dramatic mid-flight spread
          mixer.update(0.35);
        }

        const clock = new THREE.Clock();
        const animate = () => {
          if (disposed) return;
          rafId = requestAnimationFrame(animate);
          const dt = clock.getDelta();
          if (mixer) mixer.update(dt * 0.45);
          renderer.render(scene, camera);
        };
        animate();
      },
      undefined,
      () => {
        // Fallback silently if model fails to load
      }
    );

    const handleResize = () => {
      if (!host) return;
      const w = host.clientWidth || window.innerWidth;
      const h = host.clientHeight || 560;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={hostRef}
      className="hero-eagle-backdrop"
      aria-hidden="true"
      style={{ opacity: 0.42 }}
    />
  );
};

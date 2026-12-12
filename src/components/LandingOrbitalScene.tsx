import { useEffect, useRef, useState } from 'react';
import {
  ACESFilmicToneMapping,
  AmbientLight,
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Scene,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  WebGLRenderer,
  type BufferGeometry as BufferGeometryType,
  type Material,
  type Object3D,
} from 'three';
import { LandingSceneSurface, type LandingSceneState } from './LandingSceneSurface';

type LandingSceneProps = { id?: string; className?: string };

export function LandingOrbitalScene({ id, className = '' }: LandingSceneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [sceneState, setSceneState] = useState<LandingSceneState>('loading');

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return undefined;

    let cancelled = false;
    let renderer: WebGLRenderer | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let intersectionObserver: IntersectionObserver | null = null;
    let motionObserver: MutationObserver | null = null;
    let frameId = 0;
    let inViewport = true;
    let pageVisible = document.visibilityState !== 'hidden';
    let reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      || document.documentElement.dataset.motion === 'reduced';
    let pointerX = 0;
    let pointerY = 0;
    let interactionPulse = 0;
    let lastFrameAt = 0;
    let elapsed = 0;
    let targetFrameInterval = 1 / 45;
    let maxPixelRatio = 1.25;
    let currentPixelRatio = 0;
    let qualitySamples = 0;
    let qualityInterval = 0;
    let scene: Scene | null = null;
    let camera: PerspectiveCamera | null = null;
    let rig: Group | null = null;
    let core: Group | null = null;
    let orbitOne: Group | null = null;
    let orbitTwo: Group | null = null;
    let orbitThree: Group | null = null;
    let starfield: Points | null = null;
    let starMaterial: PointsMaterial | null = null;
    const floatingSpheres: Array<{ mesh: Mesh; baseX: number; baseY: number; amplitude: number; phase: number; rate: number }> = [];
    const geometries: BufferGeometryType[] = [];
    const materials: Material[] = [];

    const disposeScene = () => {
      materials.forEach((material) => material.dispose());
      geometries.forEach((geometry) => geometry.dispose());
      materials.length = 0;
      geometries.length = 0;
    };

    const stopAnimation = () => {
      if (frameId) window.cancelAnimationFrame(frameId);
      frameId = 0;
    };

    const configureRendererSize = (width: number, height: number) => {
      if (!renderer) return;
      const isSmallScreen = window.matchMedia('(max-width: 700px)').matches;
      targetFrameInterval = 1 / (isSmallScreen ? 30 : 45);
      maxPixelRatio = Math.min(window.devicePixelRatio || 1, isSmallScreen ? 1.1 : 1.25);
      currentPixelRatio = currentPixelRatio > 0 ? Math.min(currentPixelRatio, maxPixelRatio) : maxPixelRatio;
      renderer.setPixelRatio(currentPixelRatio);
      renderer.setSize(width, height, false);
      qualitySamples = 0;
      qualityInterval = 0;
    };

    const draw = (delta: number, frameInterval = delta) => {
      if (!renderer || !scene || !camera || !rig || !core || !orbitOne || !orbitTwo || !orbitThree || !starfield) return;
      elapsed += delta;
      const ease = Math.min(1, delta * 3.1);
      rig.rotation.x += ((-pointerY * .105) - rig.rotation.x) * ease;
      rig.rotation.y += ((pointerX * .16 + Math.sin(elapsed * .19) * .035) - rig.rotation.y) * ease;
      rig.rotation.z = Math.sin(elapsed * .13) * .018;
      core.rotation.y = Math.sin(elapsed * .31) * .11;
      core.rotation.x = Math.cos(elapsed * .23) * .025;
      interactionPulse = Math.max(0, interactionPulse - delta * 1.55);
      core.scale.setScalar(1 + interactionPulse * .045);
      floatingSpheres.forEach(({ mesh, baseX, baseY, amplitude, phase, rate }, index) => {
        mesh.position.x = baseX + Math.sin(elapsed * rate + phase) * amplitude * .45;
        mesh.position.y = baseY + Math.sin(elapsed * rate + phase) * amplitude;
        mesh.rotation.x += delta * (.16 + index * .025);
        mesh.rotation.y += delta * (.2 + index * .03);
      });
      orbitOne.rotation.z += delta * .105;
      orbitTwo.rotation.z -= delta * .075;
      orbitThree.rotation.z += delta * .045;
      starfield.rotation.y += delta * .006;
      starfield.rotation.x = Math.sin(elapsed * .045) * .028;
      if (starMaterial) starMaterial.opacity = .47 + Math.sin(elapsed * 1.15) * .1;
      renderer.render(scene, camera);

      if (frameInterval > 0 && !reducedMotion) {
        qualitySamples += 1;
        qualityInterval += frameInterval;
        if (qualitySamples >= 12) {
          const averageInterval = qualityInterval / qualitySamples;
          const nextPixelRatio = averageInterval > .055 && currentPixelRatio > .78
            ? Math.max(.78, currentPixelRatio * .82)
            : averageInterval < .03 && currentPixelRatio < maxPixelRatio
              ? Math.min(maxPixelRatio, currentPixelRatio * 1.08)
              : currentPixelRatio;
          if (nextPixelRatio !== currentPixelRatio) {
            currentPixelRatio = nextPixelRatio;
            renderer.setPixelRatio(currentPixelRatio);
          }
          qualitySamples = 0;
          qualityInterval = 0;
        }
      }
    };

    const scheduleFrame = () => {
      if (cancelled || !renderer || !scene || !camera || !inViewport || !pageVisible || frameId) return;
      if (reducedMotion) {
        draw(0);
        return;
      }

      lastFrameAt = performance.now();
      const animate = (now: number) => {
        frameId = 0;
        if (cancelled || !renderer || !scene || !camera || !inViewport || !pageVisible) return;
        const frameInterval = Math.max(0, (now - lastFrameAt) / 1000);
        if (frameInterval < targetFrameInterval) {
          frameId = window.requestAnimationFrame(animate);
          return;
        }
        lastFrameAt = now;
        draw(Math.min(frameInterval, .05), frameInterval);
        frameId = window.requestAnimationFrame(animate);
      };
      frameId = window.requestAnimationFrame(animate);
    };

    const resize = () => {
      if (!renderer || !camera) return;
      const { width, height } = host.getBoundingClientRect();
      if (width < 1 || height < 1) return;
      const isSmallScreen = window.matchMedia('(max-width: 700px)').matches;
      if (rig) rig.position.y = isSmallScreen ? .48 : .02;
      if (core) core.position.y = isSmallScreen ? .36 : 0;
      configureRendererSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      if (reducedMotion) draw(0);
    };

    const setPointerPosition = (clientX: number, clientY: number) => {
      const bounds = host.getBoundingClientRect();
      if (clientX < bounds.left || clientX > bounds.right || clientY < bounds.top || clientY > bounds.bottom) {
        pointerX = 0;
        pointerY = 0;
        return;
      }
      pointerX = Math.max(-1, Math.min(1, ((clientX - bounds.left) / bounds.width) * 2 - 1));
      pointerY = Math.max(-1, Math.min(1, ((clientY - bounds.top) / bounds.height) * 2 - 1));
    };

    const onPointerMove = (event: PointerEvent) => {
      if (reducedMotion) return;
      setPointerPosition(event.clientX, event.clientY);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (reducedMotion || event.pointerType !== 'touch') return;
      setPointerPosition(event.clientX, event.clientY);
      interactionPulse = 1;
    };

    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') return;
      pointerX *= .35;
      pointerY *= .35;
    };

    const onVisibilityChange = () => {
      pageVisible = document.visibilityState !== 'hidden';
      if (pageVisible) scheduleFrame();
      else stopAnimation();
    };

    const onMotionPreferenceChange = () => {
      reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        || document.documentElement.dataset.motion === 'reduced';
      pointerX = 0;
      pointerY = 0;
      interactionPulse = 0;
      stopAnimation();
      scheduleFrame();
    };

    const onContextLost = (event: Event) => {
      event.preventDefault();
      stopAnimation();
      if (!cancelled) setSceneState('fallback');
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    canvas.addEventListener('webglcontextlost', onContextLost);
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    motionQuery.addEventListener('change', onMotionPreferenceChange);
    motionObserver = new MutationObserver(onMotionPreferenceChange);
    motionObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(host);
    } else {
      window.addEventListener('resize', resize, { passive: true });
    }
    if (typeof IntersectionObserver !== 'undefined') {
      intersectionObserver = new IntersectionObserver(([entry]) => {
        inViewport = entry.isIntersecting;
        if (inViewport) scheduleFrame();
        else stopAnimation();
      }, { threshold: 0.01 });
      intersectionObserver.observe(host);
    }

    try {
      renderer = new WebGLRenderer({
        canvas,
        alpha: true,
        antialias: window.matchMedia('(min-width: 701px)').matches,
        powerPreference: 'low-power',
      });
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = SRGBColorSpace;
      renderer.toneMapping = ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.16;

      scene = new Scene();
      camera = new PerspectiveCamera(35, 1, .1, 60);
      camera.position.set(0, 0, 8.9);
      camera.lookAt(0, 0, 0);

      const sceneRig = new Group();
      rig = sceneRig;
      sceneRig.position.y = window.matchMedia('(max-width: 700px)').matches ? .48 : .02;
      scene.add(sceneRig);

      const addMaterial = <T extends Material>(material: T) => {
        materials.push(material);
        return material;
      };
      const addGeometry = <T extends BufferGeometryType>(geometry: T) => {
        geometries.push(geometry);
        return geometry;
      };
      const addMesh = (geometry: BufferGeometryType, material: Material, parent: Object3D = sceneRig) => {
        const mesh = new Mesh(geometry, material);
        parent.add(mesh);
        return mesh;
      };

      scene.add(new AmbientLight(0x91c9ff, 1.05));
      const keyLight = new DirectionalLight(0x72deff, 2.2);
      keyLight.position.set(-3.8, 4.5, 6.5);
      scene.add(keyLight);

      const stars = new Float32Array(196 * 3);
      let seed = 73021;
      const random = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let index = 0; index < stars.length; index += 3) {
        stars[index] = (random() - .5) * 9.8;
        stars[index + 1] = (random() - .5) * 6.3;
        stars[index + 2] = (random() - .5) * 4.7 - 1.3;
      }
      const starGeometry = addGeometry(new BufferGeometry());
      starGeometry.setAttribute('position', new Float32BufferAttribute(stars, 3));
      starMaterial = addMaterial(new PointsMaterial({
        color: 0x9cecff,
        size: .026,
        transparent: true,
        opacity: .52,
        sizeAttenuation: true,
        depthWrite: false,
      }));
      starfield = new Points(starGeometry, starMaterial);
      scene.add(starfield);

      const glassSphereGeometry = addGeometry(new SphereGeometry(.2, 18, 14));
      const glassSphereMaterial = addMaterial(new MeshStandardMaterial({
        color: 0x74dcff,
        emissive: 0x0c426c,
        emissiveIntensity: .34,
        metalness: .12,
        roughness: .2,
        transparent: true,
        opacity: .32,
        depthWrite: false,
      }));
      [
        { x: -2.62, y: 1.24, z: .15, radius: 1.08, amplitude: .2, phase: .2, rate: .58 },
        { x: 2.58, y: -1.13, z: -.52, radius: .82, amplitude: .25, phase: 2.1, rate: .43 },
        { x: 2.92, y: .92, z: -.18, radius: .62, amplitude: .18, phase: 4.2, rate: .67 },
      ].forEach(({ x, y, z, radius, amplitude, phase, rate }) => {
        const sphere = addMesh(glassSphereGeometry, glassSphereMaterial, sceneRig);
        sphere.position.set(x, y, z);
        sphere.scale.setScalar(radius);
        floatingSpheres.push({ mesh: sphere, baseX: x, baseY: y, amplitude, phase, rate });
      });

      const coreAssembly = new Group();
      core = coreAssembly;
      coreAssembly.position.y = window.matchMedia('(max-width: 700px)').matches ? .36 : 0;
      sceneRig.add(coreAssembly);

      const outerCaseMaterial = addMaterial(new MeshStandardMaterial({
        color: 0x15357a,
        metalness: .78,
        roughness: .23,
        emissive: 0x0c2c73,
        emissiveIntensity: .34,
      }));
      const faceMaterial = addMaterial(new MeshStandardMaterial({
        color: 0x071a42,
        metalness: .42,
        roughness: .19,
        emissive: 0x0b3a92,
        emissiveIntensity: .68,
      }));
      const cyanRingMaterial = addMaterial(new MeshStandardMaterial({
        color: 0x73ebff,
        emissive: 0x23ccff,
        emissiveIntensity: 1.35,
        metalness: .35,
        roughness: .22,
      }));
      const blueRingMaterial = addMaterial(new MeshStandardMaterial({
        color: 0x479fff,
        emissive: 0x176cff,
        emissiveIntensity: 1.05,
        metalness: .62,
        roughness: .24,
      }));

      const housing = addMesh(addGeometry(new CylinderGeometry(1.12, 1.2, .21, 72, 1, false)), outerCaseMaterial, coreAssembly);
      housing.rotation.x = Math.PI / 2;
      const face = addMesh(addGeometry(new CircleGeometry(1.105, 72)), faceMaterial, coreAssembly);
      face.position.z = .115;
      const frontRim = addMesh(addGeometry(new TorusGeometry(1.095, .035, 12, 96)), cyanRingMaterial, coreAssembly);
      frontRim.position.z = .145;
      const rearRim = addMesh(addGeometry(new TorusGeometry(1.24, .015, 8, 128)), blueRingMaterial, coreAssembly);
      rearRim.position.z = -.14;

      const haloMaterial = addMaterial(new MeshBasicMaterial({ color: 0x2b9dff, transparent: true, opacity: .28, depthWrite: false }));
      const innerHalo = addMesh(addGeometry(new TorusGeometry(1.46, .009, 6, 128)), haloMaterial, coreAssembly);
      innerHalo.position.z = -.04;
      const playShape = new Shape();
      playShape.moveTo(-.34, -.51);
      playShape.lineTo(-.34, .51);
      playShape.lineTo(.57, 0);
      playShape.closePath();
      const playMaterial = addMaterial(new MeshStandardMaterial({
        color: 0xe7fbff,
        metalness: .28,
        roughness: .16,
        emissive: 0x58dfff,
        emissiveIntensity: .55,
      }));
      const play = addMesh(addGeometry(new ExtrudeGeometry(playShape, {
        depth: .11,
        bevelEnabled: true,
        bevelSegments: 3,
        bevelSize: .045,
        bevelThickness: .045,
        curveSegments: 8,
      })), playMaterial, coreAssembly);
      play.position.set(.05, 0, .18);
      play.rotation.y = -.08;

      const orbitOneGroup = new Group();
      orbitOne = orbitOneGroup;
      orbitOneGroup.rotation.set(1.11, .31, -.17);
      sceneRig.add(orbitOneGroup);
      addMesh(addGeometry(new TorusGeometry(2.23, .016, 8, 160)), addMaterial(new MeshStandardMaterial({
        color: 0x54cfff, emissive: 0x138fff, emissiveIntensity: 1.05, metalness: .48, roughness: .26,
      })), orbitOneGroup);
      const satelliteOrb = new Group();
      satelliteOrb.position.set(2.23, 0, 0);
      orbitOneGroup.add(satelliteOrb);
      addMesh(addGeometry(new SphereGeometry(.12, 20, 16)), addMaterial(new MeshStandardMaterial({
        color: 0x90efff,
        emissive: 0x21baff,
        emissiveIntensity: 1.25,
        metalness: .35,
        roughness: .18,
      })), satelliteOrb);
      const satelliteHalo = addMesh(addGeometry(new TorusGeometry(.18, .008, 6, 36)), cyanRingMaterial, satelliteOrb);
      satelliteHalo.rotation.x = .62;

      const orbitTwoGroup = new Group();
      orbitTwo = orbitTwoGroup;
      orbitTwoGroup.rotation.set(.51, -.86, .34);
      sceneRig.add(orbitTwoGroup);
      addMesh(addGeometry(new TorusGeometry(2.56, .009, 6, 160)), addMaterial(new MeshBasicMaterial({
        color: 0x5b91ff, transparent: true, opacity: .7, depthWrite: false,
      })), orbitTwoGroup);
      const crystal = addMesh(addGeometry(new OctahedronGeometry(.15, 0)), addMaterial(new MeshStandardMaterial({
        color: 0x69e6ff,
        emissive: 0x1a7fff,
        emissiveIntensity: 1.35,
        metalness: .62,
        roughness: .18,
      })), orbitTwoGroup);
      crystal.position.set(-2.56, .02, .02);
      crystal.rotation.set(.2, .3, .4);

      const orbitThreeGroup = new Group();
      orbitThree = orbitThreeGroup;
      orbitThreeGroup.rotation.set(.92, .48, .12);
      sceneRig.add(orbitThreeGroup);
      addMesh(addGeometry(new TorusGeometry(1.73, .007, 6, 128)), addMaterial(new MeshBasicMaterial({
        color: 0x46cfff, transparent: true, opacity: .48, depthWrite: false,
      })), orbitThreeGroup);
      const blueSatellite = addMesh(addGeometry(new BoxGeometry(.13, .13, .13)), addMaterial(new MeshStandardMaterial({
        color: 0x86caff,
        emissive: 0x226bff,
        emissiveIntensity: .95,
        metalness: .78,
        roughness: .2,
      })), orbitThreeGroup);
      blueSatellite.position.set(1.73, 0, .04);
      blueSatellite.rotation.set(.25, .4, .3);

      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      configureRendererSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      if (!cancelled) setSceneState('ready');
      scheduleFrame();
    } catch {
      if (cancelled) return;
      stopAnimation();
      disposeScene();
      renderer?.renderLists.dispose();
      renderer?.dispose();
      renderer = null;
      setSceneState('fallback');
    }

    return () => {
      cancelled = true;
      stopAnimation();
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      motionObserver?.disconnect();
      motionQuery.removeEventListener('change', onMotionPreferenceChange);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      disposeScene();
      renderer?.renderLists.dispose();
      renderer?.dispose();
    };
  }, []);

  return <LandingSceneSurface id={id} className={className} sceneState={sceneState} hostRef={hostRef} canvasRef={canvasRef} />;
}

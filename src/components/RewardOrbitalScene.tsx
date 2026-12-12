import { useEffect, useRef, useState } from 'react';
import {
  ACESFilmicToneMapping,
  AmbientLight,
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  CylinderGeometry,
  DirectionalLight,
  EquirectangularReflectionMapping,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Points,
  PointsMaterial,
  Scene,
  SRGBColorSpace,
  TorusGeometry,
  WebGLRenderer,
  type BufferGeometry as BufferGeometryType,
  type Material,
  type Texture,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { LandingSceneSurface, type LandingSceneState } from './LandingSceneSurface';

type RewardOrbitalSceneProps = { id?: string; className?: string };
type Floater = {
  object: Group;
  baseX: number;
  baseY: number;
  baseRotationX: number;
  amplitude: number;
  phase: number;
  rate: number;
  spin: number;
};

/** Procedural Three.js reward objects: real geometry, PBR materials, a studio environment and soft shadows. */
export function RewardOrbitalScene({ id, className = '' }: RewardOrbitalSceneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [sceneState, setSceneState] = useState<LandingSceneState>('loading');

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return undefined;

    let cancelled = false;
    let renderer: WebGLRenderer | null = null;
    let camera: PerspectiveCamera | null = null;
    let scene: Scene | null = null;
    let rig: Group | null = null;
    let starfield: Points | null = null;
    let starMaterial: PointsMaterial | null = null;
    let keyLight: DirectionalLight | null = null;
    let fillLight: PointLight | null = null;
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
    let elapsed = 0;
    let lastFrameAt = 0;
    let targetFrameInterval = 1 / 40;
    let maxPixelRatio = 1.3;
    let currentPixelRatio = 0;
    let qualityFrames = 0;
    let qualityTime = 0;
    const floaters: Floater[] = [];
    const orbitGroups: Group[] = [];
    const geometries: BufferGeometryType[] = [];
    const materials: Material[] = [];
    const textures: Texture[] = [];

    const addGeometry = <T extends BufferGeometryType>(geometry: T) => {
      geometries.push(geometry);
      return geometry;
    };
    const addMaterial = <T extends Material>(material: T) => {
      materials.push(material);
      return material;
    };
    const addMesh = (geometry: BufferGeometryType, material: Material, parent: Group | Scene = rig ?? scene!) => {
      const mesh = new Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const disposeScene = () => {
      materials.forEach((material) => material.dispose());
      geometries.forEach((geometry) => geometry.dispose());
      textures.forEach((texture) => texture.dispose());
      materials.length = 0;
      geometries.length = 0;
      textures.length = 0;
    };
    const stopAnimation = () => {
      if (frameId) window.cancelAnimationFrame(frameId);
      frameId = 0;
    };

    const draw = (delta: number, frameInterval = delta) => {
      if (!renderer || !scene || !camera || !rig || !starfield) return;
      elapsed += delta;
      const easing = Math.min(1, delta * 2.8);
      const pulse = interactionPulse;
      interactionPulse = Math.max(0, interactionPulse - delta * 1.35);
      rig.rotation.x += ((-pointerY * .045 + Math.sin(elapsed * .16) * .012) - rig.rotation.x) * easing;
      rig.rotation.y += ((pointerX * .075 + Math.sin(elapsed * .12) * .018) - rig.rotation.y) * easing;
      rig.rotation.z = Math.sin(elapsed * .09) * .008;

      for (const floater of floaters) {
        const wave = Math.sin(elapsed * floater.rate + floater.phase);
        floater.object.position.x = floater.baseX + Math.cos(elapsed * floater.rate * .72 + floater.phase) * floater.amplitude * .18;
        floater.object.position.y = floater.baseY + wave * floater.amplitude + (pulse * .025);
        floater.object.rotation.x = floater.baseRotationX + Math.sin(elapsed * .31 + floater.phase) * .028;
        floater.object.rotation.y += delta * floater.spin;
        floater.object.rotation.z = Math.sin(elapsed * .21 + floater.phase) * .016;
      }
      orbitGroups.forEach((orbit, index) => {
        orbit.rotation.z += delta * (index === 0 ? .026 : -.019);
        orbit.rotation.x = .82 + Math.sin(elapsed * .12 + index) * .025;
      });
      starfield.rotation.y += delta * .005;
      starfield.rotation.x = Math.sin(elapsed * .035) * .018;
      if (starMaterial) starMaterial.opacity = .34 + Math.sin(elapsed * .9) * .055;
      if (keyLight) keyLight.position.x = -3.5 + Math.sin(elapsed * .18) * .65;
      if (fillLight) fillLight.intensity = 12 + Math.sin(elapsed * .4) * 1.3;
      renderer.render(scene, camera);

      if (frameInterval > 0 && !reducedMotion) {
        qualityFrames += 1;
        qualityTime += frameInterval;
        if (qualityFrames >= 16) {
          const averageFrame = qualityTime / qualityFrames;
          const nextPixelRatio = averageFrame > .052 && currentPixelRatio > .78
            ? Math.max(.78, currentPixelRatio * .84)
            : averageFrame < .03 && currentPixelRatio < maxPixelRatio
              ? Math.min(maxPixelRatio, currentPixelRatio * 1.04)
              : currentPixelRatio;
          if (nextPixelRatio !== currentPixelRatio) {
            currentPixelRatio = nextPixelRatio;
            renderer.setPixelRatio(currentPixelRatio);
          }
          qualityFrames = 0;
          qualityTime = 0;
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
      const smallScreen = window.matchMedia('(max-width: 700px)').matches;
      targetFrameInterval = 1 / (smallScreen ? 30 : 40);
      maxPixelRatio = Math.min(window.devicePixelRatio || 1, smallScreen ? 1.08 : 1.3);
      currentPixelRatio = currentPixelRatio > 0 ? Math.min(currentPixelRatio, maxPixelRatio) : maxPixelRatio;
      renderer.setPixelRatio(currentPixelRatio);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.position.z = Math.max(9.1, 9.5 / Math.max(.6, Math.min(camera.aspect, 1)));
      camera.lookAt(0, smallScreen ? -.45 : -.18, 0);
      camera.updateProjectionMatrix();
      qualityFrames = 0;
      qualityTime = 0;
      if (reducedMotion) draw(0);
    };

    const setPointerPosition = (clientX: number, clientY: number) => {
      const bounds = host.getBoundingClientRect();
      if (bounds.width < 1 || bounds.height < 1 || clientX < bounds.left || clientX > bounds.right || clientY < bounds.top || clientY > bounds.bottom) {
        pointerX = 0;
        pointerY = 0;
        return;
      }
      pointerX = Math.max(-1, Math.min(1, ((clientX - bounds.left) / bounds.width) * 2 - 1));
      pointerY = Math.max(-1, Math.min(1, ((clientY - bounds.top) / bounds.height) * 2 - 1));
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!reducedMotion) setPointerPosition(event.clientX, event.clientY);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (reducedMotion || event.pointerType !== 'touch') return;
      setPointerPosition(event.clientX, event.clientY);
      interactionPulse = 1;
    };
    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        pointerX *= .3;
        pointerY *= .3;
      }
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
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });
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
      }, { threshold: .01 });
      intersectionObserver.observe(host);
    }

    try {
      const smallScreen = window.matchMedia('(max-width: 700px)').matches;
      renderer = new WebGLRenderer({
        canvas,
        alpha: true,
        antialias: !smallScreen,
        powerPreference: 'low-power',
      });
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = SRGBColorSpace;
      renderer.toneMapping = ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.28;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = PCFShadowMap;

      scene = new Scene();
      scene.environmentIntensity = 1.25;
      camera = new PerspectiveCamera(34, 1, .1, 50);
      camera.position.set(0, .04, 9.1);
      camera.lookAt(0, smallScreen ? -.45 : -.18, 0);

      // A small, procedural studio environment gives the metal a real reflection source without a network fetch.
      const environmentCanvas = document.createElement('canvas');
      environmentCanvas.width = 512;
      environmentCanvas.height = 256;
      const context = environmentCanvas.getContext('2d');
      if (context) {
        const horizon = context.createLinearGradient(0, 0, 0, 256);
        horizon.addColorStop(0, '#302a47');
        horizon.addColorStop(.36, '#8f6a30');
        horizon.addColorStop(.54, '#34271d');
        horizon.addColorStop(1, '#0c1018');
        context.fillStyle = horizon;
        context.fillRect(0, 0, 512, 256);
        const softbox = (x: number, y: number, radius: number, color: string) => {
          const glow = context.createRadialGradient(x, y, 2, x, y, radius);
          glow.addColorStop(0, color);
          glow.addColorStop(.34, color.replace(/,[\s\d.]+\)$/, ', .18)'));
          glow.addColorStop(1, 'rgba(255,255,255,0)');
          context.fillStyle = glow;
          context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
        };
        softbox(92, 72, 88, 'rgba(255,244,196,.92)');
        softbox(254, 102, 66, 'rgba(255,201,74,.8)');
        softbox(418, 62, 94, 'rgba(157,132,255,.72)');
        context.globalAlpha = .56;
        context.fillStyle = '#fff1ba';
        context.fillRect(37, 18, 20, 116);
        context.fillRect(341, 29, 16, 83);
        context.globalAlpha = 1;
        const environment = new CanvasTexture(environmentCanvas);
        environment.mapping = EquirectangularReflectionMapping;
        environment.colorSpace = SRGBColorSpace;
        textures.push(environment);
        scene.environment = environment;
      }

      scene.add(new HemisphereLight(0xfff2d0, 0x171322, 1.5));
      scene.add(new AmbientLight(0xffffff, .48));
      keyLight = new DirectionalLight(0xffd88c, 3.8);
      keyLight.position.set(-3.5, 5.6, 5.8);
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(smallScreen ? 512 : 1024, smallScreen ? 512 : 1024);
      keyLight.shadow.camera.near = .5;
      keyLight.shadow.camera.far = 18;
      keyLight.shadow.camera.left = -5;
      keyLight.shadow.camera.right = 5;
      keyLight.shadow.camera.top = 5;
      keyLight.shadow.camera.bottom = -5;
      keyLight.shadow.bias = -.00045;
      keyLight.shadow.normalBias = .018;
      scene.add(keyLight);
      const violetRim = new DirectionalLight(0x8065ff, 2.1);
      violetRim.position.set(4.8, 2.6, -4.2);
      scene.add(violetRim);
      fillLight = new PointLight(0xffc94a, 12, 12, 2);
      fillLight.position.set(2.8, 2.4, 4.4);
      scene.add(fillLight);

      rig = new Group();
      scene.add(rig);

      const starCount = 156;
      const starPositions = new Float32Array(starCount * 3);
      let seed = 842_091;
      const random = () => {
        seed = (seed * 1_664_525 + 1_013_904_223) >>> 0;
        return seed / 4_294_967_296;
      };
      for (let index = 0; index < starPositions.length; index += 3) {
        starPositions[index] = (random() - .5) * 8.8;
        starPositions[index + 1] = (random() - .5) * 5.6;
        starPositions[index + 2] = (random() - .5) * 5.2 - 1.2;
      }
      const starGeometry = addGeometry(new BufferGeometry());
      starGeometry.setAttribute('position', new Float32BufferAttribute(starPositions, 3));
      starMaterial = addMaterial(new PointsMaterial({
        color: 0xffd580,
        size: .023,
        sizeAttenuation: true,
        transparent: true,
        opacity: .36,
        depthWrite: false,
        blending: AdditiveBlending,
      }));
      starfield = new Points(starGeometry, starMaterial);
      scene.add(starfield);

      const goldBody = addMaterial(new MeshPhysicalMaterial({ color: 0xc58a19, metalness: .82, roughness: .24, clearcoat: .8, clearcoatRoughness: .16, envMapIntensity: 1.55 }));
      const violetBody = addMaterial(new MeshPhysicalMaterial({ color: 0x49328d, metalness: .52, roughness: .25, clearcoat: .88, clearcoatRoughness: .12, envMapIntensity: 1.35 }));
      const inkBody = addMaterial(new MeshPhysicalMaterial({ color: 0x171923, metalness: .62, roughness: .24, clearcoat: .9, clearcoatRoughness: .14, envMapIntensity: 1.45 }));
      const paleRibbon = addMaterial(new MeshPhysicalMaterial({ color: 0xffdf8a, metalness: .87, roughness: .19, clearcoat: .95, clearcoatRoughness: .08, envMapIntensity: 1.8 }));
      const violetRibbon = addMaterial(new MeshPhysicalMaterial({ color: 0xa28cff, metalness: .58, roughness: .2, clearcoat: .95, clearcoatRoughness: .12, envMapIntensity: 1.5 }));
      const coinMaterial = addMaterial(new MeshPhysicalMaterial({ color: 0xffc94a, metalness: .98, roughness: .16, clearcoat: 1, clearcoatRoughness: .08, envMapIntensity: 2.0 }));
      const coinFaceMaterial = addMaterial(new MeshPhysicalMaterial({ color: 0xffe39a, metalness: .91, roughness: .2, clearcoat: .85, clearcoatRoughness: .1, envMapIntensity: 1.8 }));
      const emblemMaterial = addMaterial(new MeshStandardMaterial({ color: 0x9b6813, metalness: .9, roughness: .28, envMapIntensity: 1.25 }));

      const rounded = (width: number, height: number, depth: number, radius: number, material: Material, parent: Group) => {
        const geometry = addGeometry(new RoundedBoxGeometry(width, height, depth, 4, radius));
        return addMesh(geometry, material, parent);
      };
      const ribbonBox = (width: number, height: number, depth: number, material: Material, parent: Group) => {
        return addMesh(addGeometry(new BoxGeometry(width, height, depth)), material, parent);
      };
      const createGift = (bodyMaterial: Material, bowMaterial: Material, scale: number, x: number, y: number, z: number, phase: number) => {
        const gift = new Group();
        gift.scale.setScalar(scale);
        gift.position.set(x, y, z);
        rig!.add(gift);
        rounded(1.24, 1.02, .96, .06, bodyMaterial, gift).position.y = -.04;
        rounded(1.34, .2, 1.04, .045, bodyMaterial, gift).position.y = .55;
        ribbonBox(.18, .99, .028, bowMaterial, gift).position.set(0, -.03, .496);
        ribbonBox(1.18, .13, .028, bowMaterial, gift).position.set(0, .03, .5);
        ribbonBox(.18, .028, .92, bowMaterial, gift).position.set(0, .67, 0);
        ribbonBox(1.28, .028, .16, bowMaterial, gift).position.set(0, .67, 0);

        const loopGeometry = addGeometry(new TorusGeometry(.19, .038, 10, 28));
        const leftLoop = addMesh(loopGeometry, bowMaterial, gift);
        leftLoop.position.set(-.16, .77, .01);
        leftLoop.scale.set(1.25, .56, .52);
        leftLoop.rotation.z = -.34;
        const rightLoop = addMesh(loopGeometry, bowMaterial, gift);
        rightLoop.position.set(.16, .77, .01);
        rightLoop.scale.set(1.25, .56, .52);
        rightLoop.rotation.z = .34;
        rounded(.19, .15, .17, .055, bowMaterial, gift).position.set(0, .77, .06);
        floaters.push({ object: gift, baseX: x, baseY: y, baseRotationX: 0, amplitude: .075, phase, rate: .42 + scale * .08, spin: scale > .8 ? .055 : -.075 });
        return gift;
      };
      createGift(goldBody, paleRibbon, 1.04, .12, -.46, .15, .3);
      createGift(violetBody, paleRibbon, .53, -1.88, -.95, -.55, 2.2);
      createGift(inkBody, violetRibbon, .43, 1.82, .93, -1.15, 4.15);

      const createCoin = (radius: number, x: number, y: number, z: number, scale: number, phase: number, tilt: number) => {
        const coin = new Group();
        coin.position.set(x, y, z);
        coin.scale.setScalar(scale);
        coin.rotation.set(tilt, .3 + phase * .08, -.12);
        rig!.add(coin);
        const disk = addMesh(addGeometry(new CylinderGeometry(radius, radius, radius * .19, 48, 1, false)), coinMaterial, coin);
        disk.rotation.x = Math.PI / 2;
        disk.castShadow = true;
        const frontRim = addMesh(addGeometry(new TorusGeometry(radius * .87, radius * .08, 10, 48)), coinFaceMaterial, coin);
        frontRim.position.z = radius * .105;
        const backRim = addMesh(addGeometry(new TorusGeometry(radius * .87, radius * .08, 10, 48)), coinMaterial, coin);
        backRim.position.z = -radius * .105;
        const face = addMesh(addGeometry(new CircleGeometry(radius * .71, 48)), coinFaceMaterial, coin);
        face.position.z = radius * .105;
        const innerRing = addMesh(addGeometry(new TorusGeometry(radius * .39, radius * .025, 7, 36)), emblemMaterial, coin);
        innerRing.position.z = radius * .116;
        const mark = addMesh(addGeometry(new CylinderGeometry(radius * .12, radius * .12, radius * .055, 6)), emblemMaterial, coin);
        mark.rotation.x = Math.PI / 2;
        mark.rotation.z = Math.PI / 4;
        mark.position.z = radius * .13;
        floaters.push({ object: coin, baseX: x, baseY: y, baseRotationX: tilt, amplitude: .12, phase, rate: .52, spin: .22 + scale * .05 });
      };
      createCoin(.42, -2.35, .98, -.4, .83, .2, .46);
      createCoin(.39, 2.35, .55, .1, .66, 1.6, -.5);
      createCoin(.44, 1.96, -1.22, .3, .88, 3.0, .38);
      createCoin(.35, -.96, -1.72, -1.05, .55, 4.1, -.62);
      createCoin(.3, -2.56, -.58, -1.35, .48, 5.2, .72);

      const addOrbit = (radius: number, rotationX: number, rotationY: number, material: Material) => {
        const orbit = new Group();
        orbit.rotation.set(rotationX, rotationY, .12);
        orbit.add(addMesh(addGeometry(new TorusGeometry(radius, .008, 6, 144)), material, orbit));
        rig!.add(orbit);
        orbitGroups.push(orbit);
      };
      addOrbit(2.63, .82, -.45, addMaterial(new MeshBasicMaterial({ color: 0x8065ff, transparent: true, opacity: .3, depthWrite: false })));
      addOrbit(2.3, 1.12, .42, addMaterial(new MeshBasicMaterial({ color: 0xffc94a, transparent: true, opacity: .24, depthWrite: false })));

      const floorMaterial = addMaterial(new MeshStandardMaterial({ color: 0x090a10, roughness: .88, metalness: .15, transparent: true, opacity: .65 }));
      const floor = addMesh(addGeometry(new PlaneGeometry(18, 16)), floorMaterial, scene);
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = -2.1;
      floor.castShadow = false;
      floor.receiveShadow = true;

      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      maxPixelRatio = Math.min(window.devicePixelRatio || 1, smallScreen ? 1.08 : 1.3);
      currentPixelRatio = maxPixelRatio;
      renderer.setPixelRatio(currentPixelRatio);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.position.z = Math.max(9.1, 9.5 / Math.max(.6, Math.min(camera.aspect, 1)));
      camera.lookAt(0, smallScreen ? -.45 : -.18, 0);
      camera.updateProjectionMatrix();
      draw(0);
      if (!cancelled) setSceneState('ready');
      scheduleFrame();
    } catch {
      if (cancelled) return;
      stopAnimation();
      disposeScene();
      renderer?.renderLists.dispose();
      renderer?.dispose();
      renderer = null;
      if (!cancelled) setSceneState('fallback');
    }

    return () => {
      cancelled = true;
      stopAnimation();
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      motionObserver?.disconnect();
      motionQuery.removeEventListener('change', onMotionPreferenceChange);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      disposeScene();
      renderer?.renderLists.dispose();
      renderer?.dispose();
    };
  }, []);

  return <LandingSceneSurface id={id} className={className} sceneState={sceneState} composition="rewards" hostRef={hostRef} canvasRef={canvasRef} />;
}

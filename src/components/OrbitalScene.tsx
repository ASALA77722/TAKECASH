import { useEffect, useState, type ComponentType, type HTMLAttributes } from 'react';
import { LandingSceneSurface, type LandingSceneComposition } from './LandingSceneSurface';

export type OrbitalSceneVariant = 'dashboard' | 'landing' | 'video' | 'ranking' | 'rewards' | 'profile' | 'ambient';

type OrbitalSceneProps = {
  variant?: OrbitalSceneVariant;
  composition?: LandingSceneComposition;
  className?: string;
} & Pick<HTMLAttributes<HTMLDivElement>, 'id'>;

type LandingSceneProps = Pick<OrbitalSceneProps, 'className' | 'id'> & { composition?: LandingSceneComposition };
type LandingSceneComponent = ComponentType<Pick<LandingSceneProps, 'className' | 'id'>>;

const PARTICLE_COUNT = 12;

/** Load the heavier WebGL scene only for the public hero; member pages keep the CSS-only visual. */
function LandingSceneLoader({ className = '', id, composition = 'orbit' }: LandingSceneProps) {
  const [loadedScene, setLoadedScene] = useState<{ composition: LandingSceneComposition; component: LandingSceneComponent } | null>(null);
  const [failedComposition, setFailedComposition] = useState<LandingSceneComposition | null>(null);
  const Scene = loadedScene?.composition === composition ? loadedScene.component : null;
  const failed = failedComposition === composition;

  useEffect(() => {
    let active = true;
    setFailedComposition(null);
    const loadScene = composition === 'rewards'
      ? import('./RewardOrbitalScene').then((module) => module.RewardOrbitalScene)
      : import('./LandingOrbitalScene').then((module) => module.LandingOrbitalScene);
    void loadScene
      .then((component) => {
        if (active) setLoadedScene({ composition, component });
      })
      .catch(() => {
        if (active) setFailedComposition(composition);
      });
    return () => { active = false; };
  }, [composition]);

  if (Scene) return <Scene id={id} className={className} />;
  return <LandingSceneSurface id={id} className={className} composition={composition} sceneState={failed ? 'fallback' : 'loading'} />;
}

/** Decorative CSS scene for member pages; no canvas, network, or runtime data. */
function CssOrbitalScene({ variant, className = '', id }: Required<Pick<OrbitalSceneProps, 'variant'>> & Pick<OrbitalSceneProps, 'className' | 'id'>) {
  return (
    <div
      id={id}
      className={`orbital-scene orbital-scene--${variant}${className ? ` ${className}` : ''}`}
      aria-hidden="true"
    >
      <span className="orbital-scene__nebula orbital-scene__nebula--one" />
      <span className="orbital-scene__nebula orbital-scene__nebula--two" />
      <div className="orbital-scene__system">
        <span className="orbital-scene__grid" />
        <span className="orbital-scene__ring orbital-scene__ring--outer" />
        <span className="orbital-scene__ring orbital-scene__ring--tilted" />
        <span className="orbital-scene__ring orbital-scene__ring--inner" />
        <span className="orbital-scene__core"><span /></span>
        <span className="orbital-scene__satellite orbital-scene__satellite--one" />
        <span className="orbital-scene__satellite orbital-scene__satellite--two" />
        <span className="orbital-scene__satellite orbital-scene__satellite--three" />
      </div>
      <span className="orbital-scene__horizon" />
      <div className="orbital-scene__particles">
        {Array.from({ length: PARTICLE_COUNT }, (_, index) => <i key={index} />)}
      </div>
    </div>
  );
}

export function OrbitalScene({ variant = 'ambient', composition = 'orbit', className = '', id }: OrbitalSceneProps) {
  if (variant === 'landing') return <LandingSceneLoader id={id} className={className} composition={composition} />;
  return <CssOrbitalScene id={id} variant={variant} className={className} />;
}

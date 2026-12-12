import { useEffect, useState, type ComponentType, type HTMLAttributes } from 'react';
import { LandingSceneSurface } from './LandingSceneSurface';

export type OrbitalSceneVariant = 'dashboard' | 'landing' | 'video' | 'ranking' | 'rewards' | 'profile' | 'ambient';

type OrbitalSceneProps = {
  variant?: OrbitalSceneVariant;
  className?: string;
} & Pick<HTMLAttributes<HTMLDivElement>, 'id'>;

type LandingSceneProps = Pick<OrbitalSceneProps, 'className' | 'id'>;
type LandingSceneComponent = ComponentType<LandingSceneProps>;

const PARTICLE_COUNT = 12;

/** Load Three.js only for the public landing hero; the rest of the app keeps its light CSS scene. */
function LandingSceneLoader({ className = '', id }: LandingSceneProps) {
  const [Scene, setScene] = useState<LandingSceneComponent | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void import('./LandingOrbitalScene')
      .then((module) => {
        if (active) setScene(() => module.LandingOrbitalScene);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => { active = false; };
  }, []);

  if (Scene) return <Scene id={id} className={className} />;
  return <LandingSceneSurface id={id} className={className} sceneState={failed ? 'fallback' : 'loading'} />;
}

/** Decorative, CSS-only orbital scene for member pages; no canvas, network, or runtime data. */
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

export function OrbitalScene({ variant = 'ambient', className = '', id }: OrbitalSceneProps) {
  if (variant === 'landing') return <LandingSceneLoader id={id} className={className} />;
  return <CssOrbitalScene id={id} variant={variant} className={className} />;
}

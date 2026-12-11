import type { HTMLAttributes } from 'react';

export type OrbitalSceneVariant = 'dashboard' | 'landing' | 'video' | 'ranking' | 'rewards' | 'profile' | 'ambient';

type OrbitalSceneProps = {
  variant?: OrbitalSceneVariant;
  className?: string;
} & Pick<HTMLAttributes<HTMLDivElement>, 'id'>;

const PARTICLE_COUNT = 12;

/** Decorative, CSS-only orbital scene: no canvas, WebGL, network, or runtime data. */
export function OrbitalScene({ variant = 'ambient', className = '', id }: OrbitalSceneProps) {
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

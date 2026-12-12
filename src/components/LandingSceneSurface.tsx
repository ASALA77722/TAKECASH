import type { Ref } from 'react';

export type LandingSceneState = 'loading' | 'ready' | 'fallback';
export type LandingSceneComposition = 'orbit' | 'rewards';

type LandingSceneSurfaceProps = {
  id?: string;
  className?: string;
  sceneState: LandingSceneState;
  composition?: LandingSceneComposition;
  hostRef?: Ref<HTMLDivElement>;
  canvasRef?: Ref<HTMLCanvasElement>;
};

export function LandingSceneSurface({
  id,
  className = '',
  sceneState,
  composition = 'orbit',
  hostRef,
  canvasRef,
}: LandingSceneSurfaceProps) {
  return (
    <div
      ref={hostRef}
      id={id}
      className={`orbital-scene orbital-scene--landing${className ? ` ${className}` : ''}`}
      data-scene-state={sceneState}
      data-scene-engine={sceneState === 'ready' ? 'three-webgl' : sceneState === 'fallback' ? (composition === 'rewards' ? 'css-fallback' : 'svg-fallback') : 'pending'}
      data-scene-composition={composition}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="orbital-scene__canvas" />
      {composition === 'rewards' ? (
        <div className="premium-scene__fallback">
          <span className="premium-scene__fallback-halo" />
          <svg className="premium-scene__fallback-orbits orbital-scene__fallback-orbits" viewBox="0 0 480 420" focusable="false">
            <ellipse cx="240" cy="210" rx="194" ry="73" transform="rotate(-19 240 210)" />
            <ellipse cx="240" cy="210" rx="166" ry="62" transform="rotate(34 240 210)" />
            <circle cx="79" cy="152" r="4" />
            <circle cx="393" cy="259" r="3" />
          </svg>
          <span className="premium-scene__fallback-coin premium-scene__fallback-coin--one"><i /></span>
          <span className="premium-scene__fallback-coin premium-scene__fallback-coin--two"><i /></span>
          <span className="premium-scene__fallback-coin premium-scene__fallback-coin--three"><i /></span>
          <span className="premium-scene__fallback-gift"><i /><b /><em /></span>
          <span className="premium-scene__fallback-particle premium-scene__fallback-particle--one" />
          <span className="premium-scene__fallback-particle premium-scene__fallback-particle--two" />
          <span className="premium-scene__fallback-particle premium-scene__fallback-particle--three" />
        </div>
      ) : (
        <div className="orbital-scene__fallback">
          <svg className="orbital-scene__fallback-orbits" viewBox="0 0 320 320" focusable="false" aria-hidden="true">
            <ellipse cx="160" cy="160" rx="138" ry="54" transform="rotate(-24 160 160)" />
            <ellipse cx="160" cy="160" rx="112" ry="42" transform="rotate(36 160 160)" />
            <ellipse cx="160" cy="160" rx="92" ry="31" transform="rotate(78 160 160)" />
            <circle cx="45" cy="133" r="7" />
            <circle cx="258" cy="83" r="5" />
            <circle cx="277" cy="208" r="6" />
          </svg>
          <span className="orbital-scene__fallback-disc">
            <svg viewBox="0 0 48 48" focusable="false"><path d="M17 11.8c0-1.7 1.8-2.7 3.2-1.8l18 12.2a2.2 2.2 0 0 1 0 3.6l-18 12.2c-1.4.9-3.2-.1-3.2-1.8z" /></svg>
          </span>
        </div>
      )}
      <span className="orbital-scene__engine-label">
        {sceneState === 'ready'
          ? 'SCÈNE 3D · INTERACTIVE'
          : sceneState === 'fallback'
            ? composition === 'rewards' ? 'MODE COMPATIBLE · VISUEL DE REMPLACEMENT' : 'APERÇU 2D · MODE COMPATIBLE'
            : 'INITIALISATION 3D'}
      </span>
    </div>
  );
}

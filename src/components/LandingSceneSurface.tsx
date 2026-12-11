import type { Ref } from 'react';

export type LandingSceneState = 'loading' | 'ready' | 'fallback';

type LandingSceneSurfaceProps = {
  id?: string;
  className?: string;
  sceneState: LandingSceneState;
  hostRef?: Ref<HTMLDivElement>;
  canvasRef?: Ref<HTMLCanvasElement>;
};

export function LandingSceneSurface({ id, className = '', sceneState, hostRef, canvasRef }: LandingSceneSurfaceProps) {
  return (
    <div
      ref={hostRef}
      id={id}
      className={`orbital-scene orbital-scene--landing${className ? ` ${className}` : ''}`}
      data-scene-state={sceneState}
      data-scene-engine={sceneState === 'ready' ? 'three-webgl' : sceneState === 'fallback' ? 'svg-fallback' : 'pending'}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="orbital-scene__canvas" />
      <div className="orbital-scene__fallback">
        <span className="orbital-scene__fallback-disc">
          <svg viewBox="0 0 48 48" focusable="false"><path d="M17 11.8c0-1.7 1.8-2.7 3.2-1.8l18 12.2a2.2 2.2 0 0 1 0 3.6l-18 12.2c-1.4.9-3.2-.1-3.2-1.8z" /></svg>
        </span>
      </div>
      <span className="orbital-scene__engine-label">
        {sceneState === 'ready' ? 'SCÈNE 3D · INTERACTIVE' : sceneState === 'fallback' ? 'APERÇU 2D · MODE COMPATIBLE' : 'INITIALISATION 3D'}
      </span>
    </div>
  );
}

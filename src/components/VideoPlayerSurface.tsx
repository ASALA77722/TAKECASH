import { CircleAlert, LockKeyhole, Play, ShieldCheck, Video } from 'lucide-react';
import type { VideoAvailability } from '../domain/video';

export function VideoPlayerSurface({
  availability,
  providerCount,
  onAsk,
}: {
  availability: VideoAvailability;
  providerCount: number;
  onAsk: (topic: 'video-unavailable' | 'video-provider' | 'video-validation') => void;
}) {
  const unavailable = availability === 'unavailable';

  return (
    <section className="video-player-card surface" aria-labelledby="video-player-title">
      <div className="video-player-card__top">
        <span className="video-player-card__label"><Video size={15} aria-hidden="true" /> ESPACE VIDÉO</span>
        <span className={`video-player-status${unavailable ? ' is-unavailable' : ''}`}><i aria-hidden="true" />{unavailable ? 'Indisponible' : 'Catalogue connecté'}</span>
      </div>
      <div className={`video-player-screen${unavailable ? ' video-player-screen--empty' : ''}`} role="group" aria-labelledby="video-player-title" aria-describedby="video-player-description">
        <span className="video-player-screen__ring video-player-screen__ring--outer" aria-hidden="true" />
        <span className="video-player-screen__ring video-player-screen__ring--inner" aria-hidden="true" />
        <div className="video-player-screen__content">
          <span className="video-player-screen__icon"><Video size={25} strokeWidth={1.7} aria-hidden="true" /></span>
          <span className="video-player-screen__eyebrow">CATALOGUE · {providerCount} FOURNISSEUR{providerCount === 1 ? '' : 'S'}</span>
          <h2 id="video-player-title">{unavailable ? 'Aucune vidéo disponible pour le moment.' : 'Vidéos disponibles'}</h2>
          <p id="video-player-description">{unavailable
            ? 'Le catalogue publicitaire sera accessible lorsque notre fournisseur sera opérationnel. Aucun contenu de démonstration n’est lancé.'
            : 'Un catalogue est connecté. La validation reste assurée côté serveur.'}</p>
          <button className="video-player-screen__button" type="button" disabled aria-describedby="video-play-disabled-reason"><Play size={15} aria-hidden="true" /> Lecture indisponible</button>
          <span id="video-play-disabled-reason" className="video-player-screen__reason"><LockKeyhole size={13} /> Aucun lecteur réel n’est branché dans cet aperçu.</span>
        </div>
        <span className="video-player-screen__corner video-player-screen__corner--tl" aria-hidden="true" />
        <span className="video-player-screen__corner video-player-screen__corner--br" aria-hidden="true" />
      </div>
      <div className="video-player-card__foot">
        <span><ShieldCheck size={14} aria-hidden="true" /> Pas de lecture ou de crédit déclenché par le navigateur</span>
        <span>{providerCount} contenu disponible</span>
      </div>
      {unavailable && <div className="video-player-card__help">
        <CircleAlert size={15} aria-hidden="true" />
        <span>Le service est en pré-lancement.</span>
        <button type="button" onClick={() => onAsk('video-unavailable')}>Pourquoi ?</button>
      </div>}
    </section>
  );
}

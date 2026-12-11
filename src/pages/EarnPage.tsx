import { useEffect, useState } from 'react';
import { ArrowRight, BadgeCheck, CircleAlert, Clock3, LockKeyhole, ShieldCheck, Video } from 'lucide-react';
import { Link } from 'react-router-dom';
import { VideoPlayerSurface } from '../components/VideoPlayerSurface';
import { useLocalAssistant } from '../components/LocalAssistant';
import { PageTitle } from '../components/UI';
import { ProgressTrack, SignalTag } from '../components/PlatformUI';
import { calculateProgress, LEADERBOARD_GOAL_ADS } from '../domain/leaderboard';
import type { VideoAvailability } from '../domain/video';
import { ApiError, apiRequest } from '../lib/api';
import { usePublicLeaderboard } from '../hooks/usePublicLeaderboard';
import { providers } from '../data/providers';

type Attempt = {
  id: string;
  state: 'started' | 'completed' | 'validated' | 'rejected' | 'cancelled';
  startedAt: string;
  completedAt: string | null;
  validatedAt: string | null;
  countedAt: string | null;
  cycleNumber: number | null;
};
type HistoryResponse = { attempts: Attempt[] };
type HistoryState = 'loading' | 'ready' | 'anonymous' | 'error';

const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const numberFormat = new Intl.NumberFormat('fr-FR');

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dateFormat.format(date) : 'Date indisponible';
}

export function EarnPage() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';
  const openAssistant = useLocalAssistant();
  const { data, loading: progressLoading, error: progressError } = usePublicLeaderboard();
  const [validatedAttempts, setValidatedAttempts] = useState<Attempt[]>([]);
  const [historyState, setHistoryState] = useState<HistoryState>('loading');

  useEffect(() => {
    let active = true;
    void apiRequest<HistoryResponse>('/video/history?limit=5')
      .then((response) => {
        if (!active) return;
        setValidatedAttempts((response.attempts ?? []).filter((attempt) => attempt.state === 'validated').slice(0, 3));
        setHistoryState('ready');
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        setHistoryState(requestError instanceof ApiError && requestError.status === 401 ? 'anonymous' : 'error');
      });
    return () => { active = false; };
  }, []);

  const contest = data?.current ?? null;
  const progress = contest ? calculateProgress(contest.validatedAds, contest.goalAds) : null;
  const waitingForProgress = progressLoading && !data;
  const progressUnavailable = !data && !progressLoading;
  const providerCount = providers.length;
  // The local provider registry is not an inventory feed; without a server catalog, availability stays unknown.
  const availability: VideoAvailability = 'unknown';

  return (
    <div className="videos-page">
      <PageTitle
        eyebrow="UNE ACTIVITÉ · PUBLICITÉS VIDÉO"
        title="Vidéos"
        description="Aucun fournisseur n’est connecté dans cet aperçu; la disponibilité et la quantité d’annonces ne sont pas communiquées."
        action={<SignalTag tone="warning" dot>{providerCount} fournisseur{providerCount === 1 ? '' : 's'} connecté{providerCount === 1 ? '' : 's'}</SignalTag>}
      />

      <div className="videos-layout">
        <VideoPlayerSurface availability={availability} providerCount={providerCount} onAsk={openAssistant} />
        <aside className="videos-side-column" aria-label="État de la progression et de l’historique">
          <section className="video-progress-card surface" aria-labelledby="video-progress-title">
            <div className="video-panel-heading">
              <span className="video-panel-heading__icon"><Video size={17} aria-hidden="true" /></span>
              <SignalTag tone={syntheticPreview ? 'warning' : progressUnavailable ? 'neutral' : contest ? 'positive' : 'neutral'} dot>
                {syntheticPreview ? 'DÉMO SYNTHÉTIQUE' : progressUnavailable ? 'INDISPONIBLE' : contest ? 'CYCLE SERVEUR' : 'PRÉ-LANCEMENT'}
              </SignalTag>
            </div>
            <span className="video-panel-kicker">PROGRESSION COLLECTIVE</span>
            <h2 id="video-progress-title">{contest ? `Cycle #${String(contest.cycleNumber).padStart(4, '0')}` : 'Objectif prévu'}</h2>
            <div className="video-progress-card__value">
              <strong>{waitingForProgress ? '…' : contest ? numberFormat.format(progress?.validatedAds ?? 0) : '—'}</strong>
              <span>{contest
                ? `/ ${numberFormat.format(contest.goalAds)} vidéos`
                : `Objectif prévu · ${numberFormat.format(LEADERBOARD_GOAL_ADS)} vidéos`}</span>
            </div>
            <ProgressTrack
              value={contest ? progress?.validatedAds ?? 0 : null}
              max={contest?.goalAds ?? LEADERBOARD_GOAL_ADS}
              label={contest ? 'Progression du cycle' : waitingForProgress ? 'Lecture du cycle' : progressUnavailable ? 'Progression indisponible' : 'Aucun cycle actif'}
              valueLabel={contest ? `${progress?.roundedPercentage ?? 0} %` : waitingForProgress ? 'Lecture…' : progressUnavailable ? 'Indisponible' : 'En attente'}
            />
            <p className="video-progress-card__note">
              {syntheticPreview
                ? 'Compteur synthétique de démonstration; aucune vidéo réelle ne l’alimente.'
                : progressError ? 'Progression indisponible; aucun chiffre n’est deviné.'
                  : contest ? 'Seules les validations reçues et contrôlées par le serveur comptent.'
                    : 'Aucun cycle actif ne fournit de compteur.'}
            </p>
          </section>

          <section className="video-history-card video-history-card--compact surface" aria-labelledby="validated-videos-title">
            <div className="video-history-card__header">
              <div><span className="video-panel-kicker">JOURNAL RÉEL</span><h2 id="validated-videos-title">Historique vidéo</h2></div>
              <Link className="video-history-card__link" to="/app/historique" aria-label="Ouvrir l’historique complet">Tout voir <ArrowRight size={14} /></Link>
            </div>
            {historyState === 'loading' ? <div className="video-history-empty" role="status"><Clock3 size={16} /> Lecture du journal…</div>
              : historyState === 'anonymous' ? <div className="video-history-empty"><LockKeyhole size={16} />{syntheticPreview ? 'Aucun compte membre dans cet aperçu.' : 'Connectez-vous pour voir votre historique.'}</div>
                : historyState === 'error' ? <div className="video-history-empty" role="status"><CircleAlert size={16} /> Journal indisponible; aucune donnée locale ne le remplace.</div>
                  : validatedAttempts.length ? <ol className="video-history-list">{validatedAttempts.map((attempt) => <li key={attempt.id}>
                    <span className="video-history-list__icon"><BadgeCheck size={15} /></span>
                    <span className="video-history-list__copy"><strong>Vidéo validée</strong><small>{dateLabel(attempt.validatedAt ?? attempt.countedAt ?? attempt.completedAt ?? attempt.startedAt)}{attempt.cycleNumber ? ` · cycle #${attempt.cycleNumber}` : ''}</small></span>
                    <SignalTag tone="positive">Serveur</SignalTag>
                  </li>)}</ol>
                    : <div className="video-history-empty"><Clock3 size={16} />{syntheticPreview ? 'Journal de démonstration vide.' : 'Aucune vidéo validée pour le moment.'}</div>}
          </section>
        </aside>
      </div>

      <section className="video-help-panel surface" aria-labelledby="video-help-title">
        <div className="video-help-panel__heading"><span className="video-panel-kicker">RÉPONSES RAPIDES</span><h2 id="video-help-title">Comprendre avant de regarder.</h2></div>
        <div className="video-help-grid">
          <details className="video-help-item">
            <summary><span>Pourquoi les vidéos sont-elles indisponibles ?</span><span aria-hidden="true">+</span></summary>
            <p>Le catalogue ne s’ouvrira qu’après validation et connexion d’un fournisseur réel. Pour l’instant, il reste vide et le bouton de lecture est désactivé.</p>
            <button type="button" onClick={() => openAssistant('video-unavailable')}>Demander à l’assistant local</button>
          </details>
          <details className="video-help-item">
            <summary><span>Comment fonctionne la validation ?</span><span aria-hidden="true">+</span></summary>
            <p>La confirmation d’un fournisseur doit être contrôlée et enregistrée côté serveur. Un clic, une animation ou un état du navigateur ne peut créditer un visionnage.</p>
            <button type="button" onClick={() => openAssistant('video-validation')}>Voir les règles de validation</button>
          </details>
          <details className="video-help-item">
            <summary><span>Qui fournit les publicités ?</span><span aria-hidden="true">+</span></summary>
            <p>Aucun partenaire publicitaire n’est connecté dans cet aperçu. Aucun nom, durée ou revenu n’est inventé.</p>
            <button type="button" onClick={() => openAssistant('video-provider')}>Poser la question à l’assistant</button>
          </details>
        </div>
      </section>

      <p className="videos-integrity-note"><ShieldCheck size={15} aria-hidden="true" /> Aucun visionnage rémunéré n’est simulé; la confirmation doit venir du serveur.</p>
    </div>
  );
}

import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  CircleAlert,
  Clock3,
  LockKeyhole,
  Play,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageTitle } from '../components/UI';
import { ProgressTrack, SignalTag } from '../components/PlatformUI';
import { calculateProgress, LEADERBOARD_GOAL_ADS } from '../domain/leaderboard';
import { ApiError, apiRequest } from '../lib/api';
import { usePublicLeaderboard } from '../hooks/usePublicLeaderboard';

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

  return (
    <div className="videos-page">
      <PageTitle
        eyebrow="ESPACE VIDÉO · UNE ACTIVITÉ"
        title="Vidéos"
        description="Retrouve ici les vidéos lorsqu’un fournisseur publicitaire réel sera connecté."
        action={<SignalTag tone="warning" dot>0 fournisseur connecté</SignalTag>}
      />

      <div className="videos-layout">
        <section className="video-player-card surface" aria-labelledby="video-player-title">
          <div className="video-player-card__top">
            <span className="video-player-card__label"><Video size={15} /> LECTEUR TAKECASH</span>
            <SignalTag tone="warning" dot>Indisponible</SignalTag>
          </div>
          <div className="video-player-screen" role="group" aria-labelledby="video-player-title" aria-describedby="video-player-description">
            <span className="video-player-screen__orbit video-player-screen__orbit--one" aria-hidden="true" />
            <span className="video-player-screen__orbit video-player-screen__orbit--two" aria-hidden="true" />
            <div className="video-player-screen__content">
              <span className="video-player-screen__icon"><Video size={26} strokeWidth={1.7} /></span>
              <span className="video-player-screen__eyebrow">LECTEUR EN ATTENTE</span>
              <h2 id="video-player-title">Aucune vidéo disponible</h2>
              <p id="video-player-description">Aucun fournisseur publicitaire réel n’est connecté. Aucune publicité ne sera simulée ou présentée comme rémunérée.</p>
              <button className="video-player-screen__button" type="button" disabled aria-disabled="true"><Play size={15} /> Lecture indisponible</button>
            </div>
            <span className="video-player-screen__corner video-player-screen__corner--tl" aria-hidden="true" />
            <span className="video-player-screen__corner video-player-screen__corner--br" aria-hidden="true" />
          </div>
          <div className="video-player-card__foot"><span><LockKeyhole size={14} /> Aucune lecture ne démarre automatiquement</span><span>0 contenu disponible</span></div>
        </section>

        <aside className="videos-side-column">
          <section className="video-progress-card surface" aria-labelledby="video-progress-title">
            <div className="video-panel-heading">
              <span className="video-panel-heading__icon"><ArrowRight size={17} /></span>
              <SignalTag tone={syntheticPreview ? 'warning' : progressUnavailable ? 'neutral' : 'positive'} dot>
                {syntheticPreview ? 'FICTIF' : progressUnavailable ? 'INDISPONIBLE' : contest ? 'SERVEUR' : 'EN ATTENTE'}
              </SignalTag>
            </div>
            <span className="video-panel-kicker">PROGRESSION COLLECTIVE</span>
            <h2 id="video-progress-title">{contest ? `Cycle #${String(contest.cycleNumber).padStart(4, '0')}` : 'Objectif vidéo'}</h2>
            <div className="video-progress-card__value">
              <strong>{waitingForProgress ? '…' : contest ? numberFormat.format(progress?.validatedAds ?? 0) : '—'}</strong>
              <span>/ {numberFormat.format(contest?.goalAds ?? LEADERBOARD_GOAL_ADS)}</span>
            </div>
            <ProgressTrack
              value={contest ? progress?.validatedAds ?? 0 : null}
              max={contest?.goalAds ?? LEADERBOARD_GOAL_ADS}
              label="Vidéos validées"
              valueLabel={contest ? `${progress?.roundedPercentage ?? 0} %` : waitingForProgress ? 'Lecture…' : 'En attente'}
            />
            <p className="video-progress-card__note">
              {syntheticPreview
                ? 'Compteur de démonstration uniquement. Aucun événement vidéo réel ne l’alimente.'
                : progressError ? 'Progression indisponible; aucun chiffre n’est deviné.'
                  : contest ? 'Seules les validations reçues et contrôlées par le serveur comptent.'
                    : 'Aucun cycle actif ne fournit de compteur.'}
            </p>
          </section>

          <section className="video-availability-card surface" aria-labelledby="available-videos-title">
            <div className="video-availability-card__top"><span className="video-availability-card__icon"><ShieldCheck size={17} /></span><span className="video-availability-card__count">00</span></div>
            <span className="video-panel-kicker">CATALOGUE</span>
            <h2 id="available-videos-title">Aucune vidéo active</h2>
            <p>Le catalogue restera vide tant qu’un partenaire vidéo n’aura pas été validé et connecté.</p>
          </section>
        </aside>
      </div>

      <section className="video-history-card surface" aria-labelledby="validated-videos-title">
        <div className="video-history-card__header">
          <div>
            <span className="video-panel-kicker">TON JOURNAL</span>
            <h2 id="validated-videos-title">Vidéos validées</h2>
            <p>Les validations confirmées restent consultables dans ton historique.</p>
          </div>
          <Link className="video-history-card__link" to="/app/historique">Tout l’historique <ArrowUpRight size={15} /></Link>
        </div>
        {historyState === 'loading' ? <div className="video-history-empty" role="status"><Clock3 size={17} /> Lecture du journal…</div>
          : historyState === 'anonymous' ? <div className="video-history-empty"><LockKeyhole size={17} />{syntheticPreview ? 'L’aperçu public n’utilise aucun compte membre.' : 'Connecte-toi pour voir les validations de ton compte.'}</div>
            : historyState === 'error' ? <div className="video-history-empty"><CircleAlert size={17} /> Le journal est momentanément indisponible.</div>
              : validatedAttempts.length ? <ol className="video-history-list">{validatedAttempts.map((attempt) => <li key={attempt.id}>
                <span className="video-history-list__icon"><BadgeCheck size={16} /></span>
                <span className="video-history-list__copy"><strong>Vidéo validée</strong><small>{dateLabel(attempt.validatedAt ?? attempt.countedAt ?? attempt.completedAt ?? attempt.startedAt)}{attempt.cycleNumber ? ` · cycle #${attempt.cycleNumber}` : ''}</small></span>
                <SignalTag tone="positive">Confirmée</SignalTag>
              </li>)}</ol>
                : <div className="video-history-empty"><Clock3 size={17} />{syntheticPreview ? 'Aucune vidéo de démonstration n’est enregistrée.' : 'Aucune vidéo validée pour le moment.'}</div>}
      </section>

      <p className="videos-integrity-note"><ShieldCheck size={15} /> Aucune publicité factice, aucun revenu inventé et aucune validation issue du navigateur.</p>
    </div>
  );
}

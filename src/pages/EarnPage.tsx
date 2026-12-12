import { useEffect, useState } from 'react';
import { ArrowRight, BadgeCheck, CircleAlert, LockKeyhole, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { VideoPlayerSurface } from '../components/VideoPlayerSurface';
import { useLocalAssistant } from '../components/LocalAssistant';
import { PageTitle } from '../components/UI';
import { SignalTag } from '../components/PlatformUI';
import { ApiError, apiRequest } from '../lib/api';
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

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dateFormat.format(date) : 'Date indisponible';
}

export function EarnPage() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';
  const openAssistant = useLocalAssistant();
  const [validatedAttempts, setValidatedAttempts] = useState<Attempt[]>([]);
  const [historyState, setHistoryState] = useState<HistoryState>('loading');
  const providerCount = providers.length;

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

  return (
    <div className="videos-page videos-page--audit">
      <PageTitle
        eyebrow="UNE ACTIVITÉ · PUBLICITÉS VIDÉO"
        title="Vidéos"
        description="La lecture reste désactivée tant qu’aucune offre réelle et sa disponibilité ne sont confirmées."
        action={<SignalTag tone="warning" dot>{providerCount} fournisseur{providerCount === 1 ? '' : 's'} connecté{providerCount === 1 ? '' : 's'}</SignalTag>}
      />

      <section className="videos-audit-catalog" aria-label="Catalogue vidéo et état de disponibilité">
        <VideoPlayerSurface availability="unknown" providerCount={providerCount} onAsk={openAssistant} />
        <p className="videos-audit-catalog__note"><LockKeyhole size={14} aria-hidden="true" /> Un clic ou un visuel ne démarre aucune lecture et ne crédite aucun visionnage.</p>
      </section>

      {historyState === 'ready' && validatedAttempts.length > 0 && (
        <section className="video-history-card video-history-card--compact surface videos-audit-history" aria-labelledby="validated-videos-title">
          <div className="video-history-card__header">
            <div><span className="video-panel-kicker">JOURNAL PERSONNEL · SERVEUR</span><h2 id="validated-videos-title">Validations récentes</h2></div>
            <Link className="video-history-card__link" to="/app/historique" aria-label="Ouvrir l’historique complet">Tout voir <ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
          <ol className="video-history-list">{validatedAttempts.map((attempt) => <li key={attempt.id}>
            <span className="video-history-list__icon"><BadgeCheck size={15} aria-hidden="true" /></span>
            <span className="video-history-list__copy"><strong>Vidéo validée</strong><small>{dateLabel(attempt.validatedAt ?? attempt.countedAt ?? attempt.completedAt ?? attempt.startedAt)}{attempt.cycleNumber ? ` · cycle #${attempt.cycleNumber}` : ''}</small></span>
            <SignalTag tone="positive">Serveur</SignalTag>
          </li>)}</ol>
        </section>
      )}

      <section className="video-help-panel surface" aria-labelledby="video-help-title">
        <div className="video-help-panel__heading"><span className="video-panel-kicker">RÉPONSES RAPIDES</span><h2 id="video-help-title">Pourquoi la lecture est-elle désactivée ?</h2></div>
        <p className="videos-audit-help-intro">Le catalogue de cet aperçu ne communique aucune publicité disponible. Aucun fournisseur ni contenu n’est inventé.</p>
        <div className="video-help-grid">
          <details className="video-help-item">
            <summary><span>Qu’est-ce qui débloque une offre ?</span><span aria-hidden="true">+</span></summary>
            <p>Une source réelle doit être autorisée, connectée et renvoyer des offres disponibles. L’absence de données ne vaut pas confirmation d’un inventaire nul.</p>
            <button type="button" onClick={() => openAssistant('video-provider')}>Interroger l’assistant local</button>
          </details>
          <details className="video-help-item">
            <summary><span>Quand un visionnage est-il compté ?</span><span aria-hidden="true">+</span></summary>
            <p>Le retour du fournisseur doit être reçu, puis contrôlé et enregistré côté serveur. Un clic, une animation ou un état du navigateur ne valide rien.</p>
            <button type="button" onClick={() => openAssistant('video-validation')}>Voir les règles de validation</button>
          </details>
          <details className="video-help-item">
            <summary><span>Pourquoi ne pas afficher une publicité de démonstration ?</span><span aria-hidden="true">+</span></summary>
            <p>Une publicité fictive pourrait être confondue avec une offre rémunérée. Cette page conserve donc l’état non communiqué sans simuler de lecture ni de gain.</p>
            <button type="button" onClick={() => openAssistant('video-unavailable')}>Comprendre l’indisponibilité</button>
          </details>
        </div>
      </section>

      {historyState === 'error' && <p className="videos-integrity-note" role="status"><CircleAlert size={15} aria-hidden="true" /> Historique indisponible; aucune donnée locale ne le remplace.</p>}
      {historyState === 'anonymous' && !syntheticPreview && <p className="videos-integrity-note"><ShieldCheck size={15} aria-hidden="true" /> Connectez-vous pour consulter vos validations personnelles.</p>}
      <p className="videos-integrity-note"><ShieldCheck size={15} aria-hidden="true" /> Aucun visionnage rémunéré n’est simulé; seule une confirmation du serveur peut compter.</p>
    </div>
  );
}

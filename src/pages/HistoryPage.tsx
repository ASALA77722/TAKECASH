import { useEffect, useState } from 'react';
import { ArrowRight, CircleHelp, FileClock, ListFilter, RefreshCw, Video } from 'lucide-react';
import { Link } from 'react-router-dom';
import { FilterTabs } from '../components/FilterTabs';
import { EmptyState, PageTitle, PreviewNotice, SectionHeading, StatusPill } from '../components/UI';
import { ApiError, apiRequest } from '../lib/api';

type AttemptState = 'started' | 'completed' | 'validated' | 'rejected' | 'cancelled';
type VideoAttempt = {
  id: string;
  cycleNumber: number | null;
  state: AttemptState;
  startedAt: string;
  completedAt: string | null;
  validatedAt: string | null;
  rejectedAt: string | null;
  cancelledAt: string | null;
  rejectionCode: string | null;
  countedAt: string | null;
  corrected: number;
};
type RevenueEntry = {
  id: string;
  attemptId: string;
  stage: 'estimated' | 'confirmed';
  entryType: 'original' | 'correction' | 'cancellation';
  amountMinorUnits: number;
  currencyCode: string;
  reason: string | null;
  recordedAt: string;
  effectiveAt: string | null;
};
type VideoHistoryResponse = { attempts: VideoAttempt[]; revenueEntries: RevenueEntry[] };

const filters = [
  { id: 'all', label: 'Tout' },
  { id: 'started', label: 'Commencées' },
  { id: 'completed', label: 'Terminées' },
  { id: 'validated', label: 'Validées' },
  { id: 'rejected', label: 'Refusées' },
  { id: 'cancelled', label: 'Annulées' },
];

const numberFormat = new Intl.NumberFormat('fr-FR');
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

function formatDate(value: string | null) {
  if (!value) return '—';
  const timestamp = new Date(value);
  return Number.isFinite(timestamp.getTime()) ? dateFormat.format(timestamp) : '—';
}

function formatMoney(minorUnits: number, currencyCode: string) {
  try {
    const formatter = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: currencyCode });
    const factor = 10 ** (formatter.resolvedOptions().maximumFractionDigits ?? 2);
    return formatter.format(minorUnits / factor);
  } catch {
    return `${numberFormat.format(minorUnits)} unités ${currencyCode}`;
  }
}

function attemptDate(attempt: VideoAttempt) {
  if (attempt.state === 'validated') return attempt.validatedAt ?? attempt.countedAt ?? attempt.completedAt ?? attempt.startedAt;
  if (attempt.state === 'rejected') return attempt.rejectedAt ?? attempt.completedAt ?? attempt.startedAt;
  if (attempt.state === 'cancelled') return attempt.cancelledAt ?? attempt.startedAt;
  if (attempt.state === 'completed') return attempt.completedAt ?? attempt.startedAt;
  return attempt.startedAt;
}

function attemptStatus(attempt: VideoAttempt) {
  if (attempt.state === 'started') return { label: 'Commencée · non comptée', tone: 'muted' as const };
  if (attempt.state === 'completed') return { label: 'Terminée · validation attendue', tone: 'amber' as const };
  if (attempt.state === 'validated' && attempt.corrected) return { label: 'Validée · correction enregistrée', tone: 'coral' as const };
  if (attempt.state === 'validated') return { label: 'Validée par le serveur', tone: 'green' as const };
  if (attempt.state === 'rejected') return { label: 'Refusée · non comptée', tone: 'coral' as const };
  return { label: attempt.corrected ? 'Annulée · compteur ajusté' : 'Annulée · non comptée', tone: 'muted' as const };
}

function revenueLabel(entry: RevenueEntry) {
  const stage = entry.stage === 'estimated' ? 'Estimation fournisseur' : 'Confirmation fournisseur';
  const kind = entry.entryType === 'correction' ? ' · correction'
    : entry.entryType === 'cancellation' ? ' · annulation' : '';
  return `${stage}${kind}`;
}

export function HistoryPage() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';
  const [active, setActive] = useState('all');
  const [attempts, setAttempts] = useState<VideoAttempt[]>([]);
  const [revenueEntries, setRevenueEntries] = useState<RevenueEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [sessionRequired, setSessionRequired] = useState(false);
  const [error, setError] = useState('');
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError('');

    void apiRequest<VideoHistoryResponse>('/video/history?limit=200')
      .then((response) => {
        if (!mounted) return;
        setAttempts(Array.isArray(response.attempts) ? response.attempts : []);
        setRevenueEntries(Array.isArray(response.revenueEntries) ? response.revenueEntries : []);
        setSessionRequired(false);
      })
      .catch((requestError: unknown) => {
        if (!mounted) return;
        setAttempts([]);
        setRevenueEntries([]);
        if (requestError instanceof ApiError && requestError.status === 401) {
          setSessionRequired(true);
          return;
        }
        setSessionRequired(false);
        setError(requestError instanceof ApiError
          ? requestError.message
          : 'Impossible de joindre le serveur. Le journal vidéo n’est pas disponible pour le moment.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => { mounted = false; };
  }, [reloadCount]);

  const visibleAttempts = active === 'all'
    ? attempts
    : attempts.filter((attempt) => attempt.state === active);

  return (
    <div className="page-stack">
      <PageTitle
        eyebrow={syntheticPreview ? 'JOURNAL VIDÉO · APERÇU SYNTHÉTIQUE' : 'JOURNAL VIDÉO'}
        title={syntheticPreview ? 'Historique de démonstration.' : 'L’historique de ton compte.'}
        description={syntheticPreview
          ? 'Cette vue contient uniquement un historique fictif vide. Aucun compte ou événement vidéo réel n’est connecté.'
          : 'Les 200 entrées les plus récentes au maximum viennent de l’API authentifiée. Aucun événement n’est reconstitué dans le navigateur.'}
        action={<StatusPill tone={sessionRequired ? 'amber' : error ? 'coral' : 'muted'} dot>{syntheticPreview ? 'Données synthétiques' : sessionRequired ? 'Connexion requise' : loading ? 'Chargement' : error ? 'Indisponible' : 'Données serveur'}</StatusPill>}
      />
      <PreviewNotice />

      {error && <div className="history-error" role="alert">
        <span>{error}</span>
        <button type="button" className="button button--light" onClick={() => setReloadCount((count) => count + 1)} disabled={loading}>
          <RefreshCw size={15} /> Réessayer
        </button>
      </div>}

      {sessionRequired && <section className="panel history-auth-state">
        <EmptyState
          icon={<FileClock size={21} />}
          title="Connecte-toi pour consulter ton historique."
          action={<Link className="button button--dark" to="/compte?mode=login">Ouvrir la connexion <ArrowRight size={15} /></Link>}
        >
          Les événements et revenus éventuels restent privés et sont chargés uniquement pour la session authentifiée.
        </EmptyState>
      </section>}

      {!sessionRequired && <section className="panel history-panel" aria-labelledby="video-history-title">
        <div className="history-panel__top">
          <SectionHeading
            id="video-history-title"
            kicker={syntheticPreview ? 'HISTORIQUE DE DÉMONSTRATION' : 'CYCLE DE VIE VIDÉO'}
            title={syntheticPreview ? 'Aucune tentative fictive.' : 'Tentatives et validations'}
            description={syntheticPreview ? 'Aucune activité réelle, publicité ou validation n’est connectée à cet aperçu.' : 'Seule une vidéo terminée et validée côté serveur peut compter. Une correction reste visible dans le journal.'}
          />
          <FilterTabs filters={filters} active={active} onChange={setActive} label="Filtrer les tentatives vidéo" />
        </div>
        {loading && <div className="history-loading" role="status"><RefreshCw size={16} /> Chargement du journal depuis le serveur…</div>}
        <div className="history-table-wrap">
          <table className="ledger-table history-table">
            <caption className="sr-only">Historique des tentatives et validations de publicités vidéo</caption>
            <thead><tr><th>DATE DE L’ÉTAT</th><th>ACTIVITÉ</th><th>CYCLE</th><th>ÉTAT</th><th>AJUSTEMENT</th></tr></thead>
            <tbody>
              {!loading && !visibleAttempts.length ? <tr><td colSpan={5}>
                <EmptyState
                  icon={error ? <RefreshCw size={21} /> : <ListFilter size={21} />}
                  title={error ? 'Le journal est indisponible.' : attempts.length ? 'Aucune tentative dans ce filtre.' : syntheticPreview ? 'Historique de démonstration vide.' : 'Aucune tentative vidéo enregistrée.'}
                  action={error ? <button type="button" className="button button--dark" onClick={() => setReloadCount((count) => count + 1)} disabled={loading}>Réessayer <RefreshCw size={15} /></button> : undefined}
                >
                  {error
                    ? 'Aucune donnée vide n’est présentée comme un historique complet. Réessaie lorsque le service sera disponible.'
                    : attempts.length
                      ? 'Choisis un autre filtre pour afficher les événements de ton compte.'
                      : syntheticPreview
                        ? 'Aucun compte membre ni événement fournisseur réel n’est connecté.'
                        : 'Le journal est connecté à la session, mais aucun événement fournisseur ne lui a été transmis.'}
                </EmptyState>
              </td></tr> : visibleAttempts.map((attempt) => {
                const status = attemptStatus(attempt);
                return <tr key={attempt.id}>
                  <td>{formatDate(attemptDate(attempt))}</td>
                  <td><span className="history-video-label"><Video size={15} /> Publicité vidéo</span></td>
                  <td>{attempt.cycleNumber ? `#${String(attempt.cycleNumber).padStart(4, '0')}` : '—'}</td>
                  <td><StatusPill tone={status.tone}>{status.label}</StatusPill></td>
                  <td>{attempt.corrected ? 'Compteur ajusté' : attempt.state === 'validated' ? 'Aucune' : '—'}</td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
      </section>}

      {!sessionRequired && revenueEntries.length > 0 && <section className="panel history-revenue-panel" aria-labelledby="history-revenue-title">
        <SectionHeading
          id="history-revenue-title"
          kicker="SUIVI FOURNISSEUR"
          title="Écritures de revenus éventuelles"
          description={syntheticPreview ? 'Aucune écriture de revenu réelle ou fictive n’est disponible.' : 'Une estimation ou une confirmation n’est ni un encaissement, ni un solde disponible, ni une somme due.'}
        />
        <div className="history-table-wrap">
          <table className="ledger-table">
            <caption className="sr-only">Écritures de revenu enregistrées par le serveur</caption>
            <thead><tr><th>DATE</th><th>ÉTAPE</th><th>ÉCRITURE</th><th>MONTANT / DEVISE</th></tr></thead>
            <tbody>{revenueEntries.map((entry) => <tr key={entry.id}>
              <td>{formatDate(entry.effectiveAt ?? entry.recordedAt)}</td>
              <td>{entry.stage === 'estimated' ? 'Estimée' : 'Confirmée · non encaissée'}</td>
              <td>{revenueLabel(entry)}{entry.reason ? <small className="history-entry-reason">{entry.reason}</small> : null}</td>
              <td>{formatMoney(entry.amountMinorUnits, entry.currencyCode)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </section>}

      {!sessionRequired && <section className="history-explainer">
        <span className="history-explainer__icon"><Video size={19} /></span>
        <div><h3>Une correction ne réécrit pas le passé.</h3><p>Les événements sont conservés. Une annulation ou une correction ajoute une écriture séparée et peut exiger une revue humaine.</p></div>
        <span className="history-explainer__pill">Aucune valeur de paiement</span>
      </section>}

      <div className="dashboard-footnote"><CircleHelp size={15} /><span>{syntheticPreview ? 'Aucun compte TAKECASH, fournisseur vidéo ou mouvement financier réel n’est connecté.' : 'Les signatures, secrets et identifiants bruts d’un fournisseur ne sont pas affichés dans le journal membre.'}</span><span className="dashboard-footnote__link"><FileClock size={14} />{syntheticPreview ? ' Aucun compte connecté' : ' Session privée'}</span></div>
    </div>
  );
}

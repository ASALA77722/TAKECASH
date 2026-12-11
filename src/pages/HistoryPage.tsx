import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BadgeCheck, CircleAlert, FileClock, LockKeyhole, RefreshCw, ShieldCheck, Video } from 'lucide-react';
import { Link } from 'react-router-dom';
import { FilterTabs } from '../components/FilterTabs';
import { EmptyState, PageTitle, StatusPill } from '../components/UI';
import { ApiError, apiRequest } from '../lib/api';

export type AttemptState = 'started' | 'completed' | 'validated' | 'rejected' | 'cancelled';
export type VideoAttempt = {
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
export type RevenueEntry = {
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
type HistoryFilter = 'all' | 'validated' | 'pending' | 'rejected';

const filters = [
  { id: 'all', label: 'Tout' },
  { id: 'validated', label: 'Validées' },
  { id: 'pending', label: 'En attente' },
  { id: 'rejected', label: 'Refusées / annulées' },
];

const numberFormat = new Intl.NumberFormat('fr-FR');
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const HISTORY_PAGE_SIZE = 10;

function formatDate(value: string | null) {
  if (!value) return '—';
  const timestamp = new Date(value);
  return Number.isFinite(timestamp.getTime()) ? dateFormat.format(timestamp) : '—';
}

export function formatRevenueAmount(minorUnits: number, currencyCode: string) {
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

export function attemptStatus(attempt: VideoAttempt) {
  if (attempt.state === 'started') return { label: 'Commencée · non comptée', tone: 'muted' as const };
  if (attempt.state === 'completed') return { label: 'Validation en attente', tone: 'amber' as const };
  if (attempt.state === 'validated' && attempt.corrected) return { label: 'Validée · correction', tone: 'coral' as const };
  if (attempt.state === 'validated') return { label: 'Validée par le serveur', tone: 'green' as const };
  if (attempt.state === 'rejected') return { label: 'Refusée · non comptée', tone: 'coral' as const };
  return { label: 'Annulée · non comptée', tone: 'muted' as const };
}

function revenueLabel(entry: RevenueEntry) {
  const stage = entry.stage === 'estimated' ? 'Estimation fournisseur' : 'Confirmation fournisseur';
  const kind = entry.entryType === 'correction' ? ' · correction'
    : entry.entryType === 'cancellation' ? ' · annulation' : '';
  return `${stage}${kind}`;
}

export function matchesHistoryFilter(attempt: VideoAttempt, filter: HistoryFilter) {
  if (filter === 'all') return true;
  if (filter === 'validated') return attempt.state === 'validated';
  if (filter === 'pending') return attempt.state === 'started' || attempt.state === 'completed';
  return attempt.state === 'rejected' || attempt.state === 'cancelled';
}

export function HistoryPage() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';
  const [active, setActive] = useState<HistoryFilter>('all');
  const [displayLimit, setDisplayLimit] = useState(HISTORY_PAGE_SIZE);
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
          : 'Impossible de joindre le serveur. Le journal vidéo est indisponible.');
      })
      .finally(() => { if (mounted) setLoading(false); });

    return () => { mounted = false; };
  }, [reloadCount]);

  const visibleAttempts = useMemo(() => attempts.filter((attempt) => matchesHistoryFilter(attempt, active)), [attempts, active]);
  const displayedAttempts = visibleAttempts.slice(0, displayLimit);
  const validatedCount = attempts.filter((attempt) => attempt.state === 'validated').length;

  return (
    <div className="history-page">
      <PageTitle
        eyebrow={syntheticPreview ? 'JOURNAL · APERÇU SYNTHÉTIQUE' : 'JOURNAL VIDÉO'}
        title="Historique"
        description="Un journal lisible des tentatives et validations confirmées par le serveur."
        action={<StatusPill tone={sessionRequired ? 'amber' : error ? 'coral' : 'muted'} dot>{sessionRequired ? (syntheticPreview ? 'Accès indisponible' : 'Connexion requise') : error ? 'Indisponible' : syntheticPreview ? 'Données fictives' : loading ? 'Chargement' : 'Privé · serveur'}</StatusPill>}
      />

      {error && <div className="history-error" role="alert">
        <span><CircleAlert size={16} /> {error}</span>
        <button type="button" className="button button--light" onClick={() => setReloadCount((count) => count + 1)} disabled={loading}><RefreshCw size={15} /> Réessayer</button>
      </div>}

      {sessionRequired ? <section className="surface history-login-card">
        <EmptyState icon={<LockKeyhole size={21} />} title={syntheticPreview ? 'Service indisponible' : 'Historique privé'}>
          {syntheticPreview ? 'Cet aperçu public ne propose ni compte membre ni connexion. Le journal synthétique n’a pas pu être chargé.' : 'Connecte-toi pour consulter les événements associés à ton compte.'}
        </EmptyState>
        {!syntheticPreview && <Link className="button button--lime" to="/compte?mode=login">Ouvrir la connexion <ArrowRight size={15} /></Link>}
      </section> : <section className="surface history-list-card" aria-labelledby="history-list-title">
        <div className="history-list-card__top">
          <div className="history-list-card__summary">
            <span className="history-list-card__summary-icon"><BadgeCheck size={17} /></span>
            <span><strong>{loading ? '…' : numberFormat.format(validatedCount)}</strong><small>vidéos validées</small></span>
          </div>
          <FilterTabs filters={filters} active={active} onChange={(id) => { setActive(id as HistoryFilter); setDisplayLimit(HISTORY_PAGE_SIZE); }} label="Filtrer l’historique vidéo" />
        </div>
        <div className="history-list-card__heading"><div><span className="video-panel-kicker">ACTIVITÉ</span><h2 id="history-list-title">Tes vidéos</h2></div><span>{loading ? 'Lecture…' : `${visibleAttempts.length} entrée${visibleAttempts.length === 1 ? '' : 's'}`}</span></div>
        {loading ? <div className="history-list-empty" role="status"><RefreshCw size={17} /> Chargement du journal…</div>
          : !visibleAttempts.length ? <div className="history-list-empty"><span><FileClock size={19} /></span><strong>{error ? 'Journal indisponible' : attempts.length ? 'Rien dans ce filtre' : syntheticPreview ? 'Historique fictif vide' : 'Aucune vidéo enregistrée'}</strong><p>{error ? 'Aucune donnée locale n’est substituée au journal serveur.' : attempts.length ? 'Choisis un autre filtre pour voir le reste des événements.' : 'Les validations apparaîtront ici après confirmation du serveur.'}</p></div>
            : <ol className="history-entry-list" id="history-entry-list">{displayedAttempts.map((attempt) => {
              const status = attemptStatus(attempt);
              return <li key={attempt.id} className="history-entry">
                <span className="history-entry__icon"><Video size={17} /></span>
                <span className="history-entry__copy"><strong>Vidéo {attempt.state === 'validated' ? 'validée' : 'tentée'}</strong><small>{formatDate(attemptDate(attempt))}{attempt.cycleNumber ? ` · cycle #${String(attempt.cycleNumber).padStart(4, '0')}` : ''}</small></span>
                <StatusPill tone={status.tone} dot>{status.label}</StatusPill>
                {attempt.corrected > 0 && <small className="history-entry__correction">Compteur corrigé</small>}
              </li>;
            })}</ol>}
        {!loading && visibleAttempts.length > displayedAttempts.length && <button type="button" className="history-show-more" aria-controls="history-entry-list" onClick={() => setDisplayLimit((limit) => Math.min(limit + HISTORY_PAGE_SIZE, visibleAttempts.length))}>
          Afficher les {numberFormat.format(Math.min(HISTORY_PAGE_SIZE, visibleAttempts.length - displayedAttempts.length))} entrées suivantes <ArrowRight size={16} aria-hidden="true" />
        </button>}
      </section>}

      {!sessionRequired && revenueEntries.length > 0 && <details className="surface history-revenue-disclosure">
        <summary><span><CircleAlert size={16} /> Écritures fournisseur éventuelles</span><span>{revenueEntries.length} · ouvrir</span></summary>
        <ul>{revenueEntries.map((entry) => <li key={entry.id}>
          <span><strong>{revenueLabel(entry)}</strong><small>{formatDate(entry.effectiveAt ?? entry.recordedAt)} · {entry.reason ?? 'Aucun motif fourni'}</small></span>
          <span>{formatRevenueAmount(entry.amountMinorUnits, entry.currencyCode)}<small>{entry.stage === 'estimated' ? 'Estimation' : 'Confirmé · non encaissé'}</small></span>
        </li>)}</ul>
        <p>Une estimation ou une confirmation n’est ni un encaissement, ni un solde disponible, ni une somme due.</p>
      </details>}

      {!sessionRequired && <p className="history-integrity-note"><ShieldCheck size={15} /> Les événements restent séparés des revenus. Aucun montant ni paiement n’est déduit de ce journal.</p>}
    </div>
  );
}

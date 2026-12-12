import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowRight, CalendarClock, CircleAlert, Crown, Medal, Search, ShieldCheck, Trophy } from 'lucide-react';
import { Link } from 'react-router-dom';
import { OrbitalScene } from '../components/OrbitalScene';
import { usePublicLeaderboard } from '../hooks/usePublicLeaderboard';
import { apiRequest, type PublicContest, type PublicRankingRow } from '../lib/api';

const numberFormat = new Intl.NumberFormat('fr-FR');
const currencyFormat = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
type SortMode = 'position' | 'videos' | 'name';
const RESULTS_PER_PAGE = 10;
type PersonalLeaderboardResponse = {
  current: { cycleNumber: number } | null;
  currentUser: { position: number; pseudonym: string; validatedAds: number } | null;
};

function euro(cents: number) {
  return currencyFormat.format(cents / 100);
}

function formattedDate(value?: string | null) {
  if (!value) return 'Date indisponible';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dateFormat.format(date) : 'Date indisponible';
}

export function filterRankingRows(rows: PublicRankingRow[], query: string) {
  const normalized = query.trim().toLocaleLowerCase('fr-FR');
  if (!normalized) return rows;
  return rows.filter((row) => row.pseudonym.toLocaleLowerCase('fr-FR').includes(normalized));
}

export function sortRankingRows(rows: PublicRankingRow[], sort: SortMode) {
  return [...rows].sort((left, right) => {
    if (sort === 'videos' && right.validatedAds !== left.validatedAds) return right.validatedAds - left.validatedAds;
    if (sort === 'name') {
      const nameOrder = left.pseudonym.localeCompare(right.pseudonym, 'fr-FR');
      if (nameOrder !== 0) return nameOrder;
    }
    return left.position - right.position;
  });
}

function CyclePhase({ contest, synthetic }: { contest: PublicContest; synthetic: boolean }) {
  if (synthetic) return <span className="lb-cycle-phase lb-cycle-phase--active"><span /> Données fictives</span>;
  if (contest.phase === 'provisional') return <span className="lb-cycle-phase lb-cycle-phase--review"><span /> Provisoire · revue humaine</span>;
  if (contest.phase === 'finalized') return <span className="lb-cycle-phase lb-cycle-phase--final">Finalisé</span>;
  return <span className="lb-cycle-phase lb-cycle-phase--active"><span /> En cours</span>;
}

function RankingTable({
  rows,
  selectedPosition,
  currentPosition,
  onSelect,
  synthetic,
}: {
  rows: PublicRankingRow[];
  selectedPosition: number | null;
  currentPosition: number | null;
  onSelect: (position: number) => void;
  synthetic: boolean;
}) {
  return (
    <>
    <div className="lb-table-scroll" role="region" aria-label="Résultats du classement, défilement horizontal si nécessaire" tabIndex={0}>
      <table className="lb-table">
        <thead><tr><th>RANG</th><th>PSEUDO</th><th className="lb-table__number">VIDÉOS VALIDÉES</th><th className="lb-table__reward">BARÈME INDICATIF</th></tr></thead>
        <tbody>
          {!rows.length ? <tr><td className="lb-table__empty" colSpan={4}>Aucun participant n’est présent dans les données de cette période.</td></tr>
            : rows.map((row) => <tr key={row.position} className={`${selectedPosition === row.position ? 'is-selected ' : ''}${currentPosition === row.position ? 'lb-table__me' : ''}`}>
              <td><button type="button" className={`lb-position${row.position <= 3 ? ` lb-position--${row.position}` : ''}`} aria-pressed={selectedPosition === row.position} aria-label={`Consulter le rang ${row.position}, ${row.pseudonym}`} onClick={() => onSelect(row.position)}>{String(row.position).padStart(2, '0')}</button></td>
              <td><span className="lb-pseudonym">{row.pseudonym}</span>{currentPosition === row.position && <span className="lb-you-tag">Vous</span>}{synthetic && <span className="lb-row-synthetic">SYNTHÉTIQUE</span>}</td>
              <td className="lb-table__number">{numberFormat.format(row.validatedAds)}</td>
              <td className="lb-table__reward"><span className="lb-prize-pill">{euro(row.rewardCents)}</span></td>
            </tr>)}
        </tbody>
      </table>
    </div>
    <ol className="lb-mobile-ranking" aria-label="Classement présenté en cartes">
      {!rows.length ? <li className="lb-mobile-ranking__empty">Aucun participant n’est présent dans les données de cette période.</li>
        : rows.map((row) => <li key={`mobile-${row.position}`} className={`lb-mobile-rank${selectedPosition === row.position ? ' is-selected' : ''}${currentPosition === row.position ? ' is-you' : ''}`}>
          <button type="button" className={`lb-position lb-mobile-rank__position${row.position <= 3 ? ` lb-position--${row.position}` : ''}`} aria-pressed={selectedPosition === row.position} aria-label={`Consulter le rang ${row.position}, ${row.pseudonym}`} onClick={() => onSelect(row.position)}>{String(row.position).padStart(2, '0')}</button>
          <span className="lb-mobile-rank__identity"><strong>{row.pseudonym}</strong>{currentPosition === row.position && <span className="lb-you-tag">Vous</span>}{synthetic && <span className="lb-row-synthetic">Synthétique</span>}<small>{numberFormat.format(row.validatedAds)} vidéos validées</small></span>
          <span className="lb-mobile-rank__reward"><small>Indicatif</small><strong>{euro(row.rewardCents)}</strong></span>
        </li>)}
    </ol>
    </>
  );
}

export function LeaderboardPage() {
  const { data, loading, error } = usePublicLeaderboard();
  const synthetic = data?.syntheticPreview === true;
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortMode>('position');
  const [selectedCycle, setSelectedCycle] = useState('current');
  const [displayLimit, setDisplayLimit] = useState(RESULTS_PER_PAGE);
  const [selectedPosition, setSelectedPosition] = useState<number | null>(null);
  const [memberPosition, setMemberPosition] = useState<number | null>(null);
  const [memberCycleNumber, setMemberCycleNumber] = useState<number | null>(null);

  useEffect(() => {
    if (import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true') return undefined;
    let active = true;
    void (async () => {
      try {
        const session = await apiRequest<{ user: { id: string } | null }>('/auth/me');
        if (!active || !session.user) return;
        const response = await apiRequest<PersonalLeaderboardResponse>('/leaderboard/current');
        if (!active) return;
        setMemberPosition(response.currentUser?.position ?? null);
        setMemberCycleNumber(response.current?.cycleNumber ?? null);
      } catch {
        if (!active) return;
        setMemberPosition(null);
        setMemberCycleNumber(null);
      }
    })();
    return () => { active = false; };
  }, []);

  const history = data?.history ?? [];
  const currentContest = data?.current ?? null;
  const selectedArchive = history.find((cycle) => cycle.id === selectedCycle) ?? null;
  const displayedContest = selectedCycle === 'current' ? currentContest : selectedArchive;
  const sourceRows = selectedCycle === 'current' ? data?.rows ?? [] : selectedArchive?.rows ?? [];
  const visibleRows = useMemo(
    () => sortRankingRows(filterRankingRows(sourceRows, search), sort),
    [sourceRows, search, sort],
  );
  const displayedRows = visibleRows.slice(0, displayLimit);
  const selectedRow = visibleRows.find((row) => row.position === selectedPosition) ?? null;
  const topThree = [...visibleRows].filter((row) => row.position <= 3).sort((a, b) => a.position - b.position);
  const initialLoading = loading && !data;
  const unavailable = !loading && !data;
  const periodLabel = selectedCycle === 'current' ? 'Cycle actuel' : `Cycle #${String(selectedArchive?.cycleNumber ?? '').padStart(4, '0')}`;
  const progress = displayedContest && displayedContest.goalAds > 0
    ? Math.min(100, displayedContest.validatedAds / displayedContest.goalAds * 100)
    : null;
  const currentPosition = selectedCycle === 'current'
    && currentContest
    && memberCycleNumber === currentContest.cycleNumber
    ? memberPosition
    : null;

  return (
    <div className="leaderboard-page leaderboard-page--interactive">
      <div className="leaderboard-content">
        <header className="lb-page-header ranking-orbit-hero">
          <div className="ranking-orbit-hero__copy">
            <div className="lb-eyebrow"><Trophy size={14} /> {synthetic ? 'CLASSEMENT · DONNÉES SYNTHÉTIQUES' : 'CLASSEMENT · VIDÉOS VALIDÉES'}</div>
            <h1>Classement</h1>
            <p>Chaque rang affiché vient des données reçues. Explorez les périodes, filtrez et consultez les résultats sans rangs supposés.</p>
            <div className="lb-header-meta">{displayedContest ? <><span className="lb-cycle-number">CYCLE <strong>#{String(displayedContest.cycleNumber).padStart(4, '0')}</strong></span><CyclePhase contest={displayedContest} synthetic={synthetic} /></> : <span className={`lb-cycle-phase${initialLoading ? ' lb-cycle-phase--loading' : unavailable ? ' lb-cycle-phase--unavailable' : ''}`}>{initialLoading ? 'Lecture serveur' : unavailable ? 'Indisponible' : 'Aucun cycle ouvert'}</span>}</div>
          </div>
          <div className="ranking-orbit-hero__visual">
            <OrbitalScene variant="ranking" />
            <div className="ranking-orbit-hero__signal-card" aria-label={`${data ? numberFormat.format(sourceRows.length) : initialLoading ? 'Lecture en cours' : 'Aucune'} ligne de classement pour la période sélectionnée`}>
              <span>{selectedCycle === 'current' ? 'POSITIONS ACTUELLES' : 'POSITIONS ARCHIVÉES'}</span>
              <strong>{data ? numberFormat.format(sourceRows.length) : initialLoading ? '…' : '—'}</strong>
              <small>{synthetic ? 'Lignes de démonstration' : 'Lignes fournies par le service'}</small>
            </div>
          </div>
        </header>

        {error && data && <div className="lb-simulation-banner" role="status"><span className="lb-sim-icon"><CircleAlert size={15} /></span><p><strong>Mise à jour indisponible.</strong> Les dernières données reçues restent affichées; aucun nouveau chiffre n’est inventé.</p></div>}
        <div className="lb-simulation-banner" role="note"><span className="lb-sim-icon"><ShieldCheck size={15} /></span><p><strong>{synthetic ? 'Données 100 % synthétiques — démonstration.' : 'Pré-lancement — aucun fournisseur réel connecté.'}</strong> Les positions, montants et paiements réels ne sont pas garantis ou activés.</p></div>

        {initialLoading ? <section className="lb-no-cycle-card lb-no-cycle-card--state lb-no-cycle-card--loading" role="status"><div className="lb-no-cycle-card__icon"><CalendarClock size={21} /></div><div><div className="lb-eyebrow">CLASSEMENT · CHARGEMENT</div><h2>Lecture des résultats.</h2><p>Aucun rang n’est affiché avant la réponse du serveur.</p></div></section>
          : unavailable ? <section className="lb-no-cycle-card lb-no-cycle-card--state lb-no-cycle-card--error" role="alert"><div className="lb-no-cycle-card__icon"><CircleAlert size={21} /></div><div><div className="lb-eyebrow">ÉTAT DU CLASSEMENT</div><h2>Résultats indisponibles.</h2><p>{error ? `${error}. Aucun participant ni cycle n’est supposé.` : 'Le service ne fournit aucune donnée. Aucun participant ni cycle n’est supposé.'}</p></div></section>
            : displayedContest ? <section className="lb-live-summary" aria-label={`Résumé ${periodLabel}`}>
              <div className="lb-live-summary__main"><span className="lb-eyebrow">{synthetic ? 'COMPTEUR SYNTHÉTIQUE' : selectedCycle === 'current' ? 'COMPTEUR SERVEUR' : 'ARCHIVE FINALE'}</span><strong>{numberFormat.format(displayedContest.validatedAds)} <small>/ {numberFormat.format(displayedContest.goalAds)}</small></strong><span>{numberFormat.format(displayedContest.goalAds)} vidéos prévues par objectif</span></div>
              <div className="lb-live-summary__progress" role="progressbar" aria-label="Progression de l’objectif configuré" aria-valuemin={0} aria-valuemax={displayedContest.goalAds} aria-valuenow={displayedContest.validatedAds} aria-valuetext={progress === null ? 'Progression indisponible' : `${Math.round(progress)} %`}><span style={{ width: `${progress ?? 0}%` }} /></div>
              <div className="lb-live-summary__foot"><span><ShieldCheck size={14} /> {synthetic ? 'Fixture de démonstration, non réelle.' : 'Seules les confirmations serveur sont comptées.'}</span>{displayedContest.phase === 'finalized' && <span>Finalisé le {formattedDate(displayedContest.finalizedAt)}</span>}</div>
            </section> : <section className="lb-no-cycle-card"><div className="lb-no-cycle-card__icon"><Trophy size={22} /></div><div><div className="lb-eyebrow">AUCUN CYCLE OUVERT</div><h2>Le classement n’est pas actif.</h2><p>Aucune progression ni participant réel n’est affiché sans données de cycle servies.</p></div></section>}

        {topThree.length > 0 && <details className="lb-podium-disclosure">
          <summary><span>Voir les premières places</span><span>{topThree.length} rangs <ArrowDown size={15} aria-hidden="true" /></span></summary>
          <section className="lb-podium-section lb-podium-section--compact"><div className="lb-section-heading"><div><div className="lb-eyebrow">{synthetic ? 'PODIUM SYNTHÉTIQUE' : 'PREMIÈRES POSITIONS'}</div><h2>{selectedCycle === 'current' ? 'Les premières places' : 'Podium archivé'}</h2></div><span>{synthetic ? 'Aucun participant réel' : 'Sélectionnez un rang pour le consulter'}</span></div><div className={`lb-podium${topThree.length === 1 ? ' lb-podium--single' : topThree.length === 2 ? ' lb-podium--double' : ''}`}>{[topThree[1], topThree[0], topThree[2]].map((row) => row && <button type="button" className={`lb-podium-card lb-podium-card--${row.position}${selectedPosition === row.position ? ' is-selected' : ''}${currentPosition === row.position ? ' is-you' : ''}`} key={row.position} aria-pressed={selectedPosition === row.position} onClick={() => setSelectedPosition(row.position)}><span className="lb-podium-card__top"><span className="lb-medal"><Medal size={16} /></span><span className="lb-podium-card__rank">{row.position === 1 ? <Crown size={17} /> : `0${row.position}`}</span></span><span className="lb-podium-card__label">{row.position === 1 ? '1RE PLACE' : `${row.position}E PLACE`}</span>{currentPosition === row.position && <span className="lb-you-tag">Votre place</span>}<strong className="lb-podium-card__name">{row.pseudonym}</strong><span className="lb-podium-card__ads">{numberFormat.format(row.validatedAds)} vidéos validées</span><span className="lb-podium-card__reward"><small>Barème indicatif · non financé</small><strong>{euro(row.rewardCents)}</strong></span></button>)}</div></section>
        </details>}

        <section className="lb-table-section lb-interactive-ranking" aria-labelledby="ranking-table-title">
          <div className="lb-interactive-ranking__heading"><div><div className="lb-eyebrow">CONSULTATION DES RANGS</div><h2 id="ranking-table-title">{selectedCycle === 'current' ? 'Classement disponible' : 'Archive du cycle'}</h2><p>{synthetic ? 'Chaque pseudo et compteur est fictif.' : 'Recherche et tri portent uniquement sur les lignes reçues.'}</p></div></div>
          <div className="lb-ranking-controls">
            <label className="lb-ranking-select"><span>Période</span><select value={selectedCycle} onChange={(event) => { setSelectedCycle(event.target.value); setSelectedPosition(null); setDisplayLimit(RESULTS_PER_PAGE); }} aria-label="Choisir une période de classement">
              <option value="current">Cycle actuel{currentContest ? ` · #${String(currentContest.cycleNumber).padStart(4, '0')}` : ' · aucun cycle'}</option>
              {history.map((cycle) => <option key={cycle.id} value={cycle.id}>Archive · cycle #{String(cycle.cycleNumber).padStart(4, '0')}</option>)}
            </select></label>
            <label className="lb-search"><Search size={16} aria-hidden="true" /><input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setSelectedPosition(null); setDisplayLimit(RESULTS_PER_PAGE); }} placeholder="Rechercher un pseudo" aria-label="Rechercher parmi les participants reçus" /></label>
            <label className="lb-ranking-select"><span>Trier par</span><select value={sort} onChange={(event) => { setSort(event.target.value as SortMode); setDisplayLimit(RESULTS_PER_PAGE); }} aria-label="Trier le classement">
              <option value="position">Position</option><option value="videos">Vidéos validées</option><option value="name">Pseudo A–Z</option>
            </select></label>
          </div>
          <RankingTable rows={displayedRows} selectedPosition={selectedPosition} currentPosition={currentPosition} onSelect={setSelectedPosition} synthetic={synthetic} />
          {data && <div className="lb-results-footer" aria-live="polite">
            <span>Affichage de {numberFormat.format(displayedRows.length)} sur {numberFormat.format(visibleRows.length)} résultat{visibleRows.length === 1 ? '' : 's'}.</span>
            {displayedRows.length < visibleRows.length && <button type="button" className="lb-load-more" onClick={() => setDisplayLimit((limit) => Math.min(limit + RESULTS_PER_PAGE, visibleRows.length))}>
              Afficher les {numberFormat.format(Math.min(RESULTS_PER_PAGE, visibleRows.length - displayedRows.length))} rangs suivants <ArrowRight size={16} aria-hidden="true" />
            </button>}
          </div>}
          {selectedRow && <aside className="lb-selected-rank" aria-live="polite"><span className={`lb-position lb-position--${selectedRow.position <= 3 ? selectedRow.position : 'other'}`}>{String(selectedRow.position).padStart(2, '0')}</span><span><small>POSITION CONSULTÉE {synthetic ? '· SYNTHÉTIQUE' : ''}</small><strong>{selectedRow.pseudonym}</strong></span><span>{numberFormat.format(selectedRow.validatedAds)} vidéos · {euro(selectedRow.rewardCents)} indicatifs, non financés</span><button type="button" aria-label="Effacer la sélection de rang" onClick={() => setSelectedPosition(null)}>×</button></aside>}
          {data && !sourceRows.length && selectedCycle !== 'current' && <p className="lb-history-empty">Aucun rang n’est archivé pour cette période.</p>}
          {data && history.length === 0 && <p className="lb-no-archive">Aucune archive n’est disponible dans les données reçues.</p>}
        </section>

        <details className="lb-rules-disclosure"><summary><span><ShieldCheck size={16} /> Règles du classement</span><span>Ouvrir <ArrowDown size={14} /></span></summary><div><p>Les égalités sont départagées par l’horodatage de validation, puis par un identifiant stable. L’objectif atteint ouvre une revue de 24 heures; une validation humaine et un financement vérifié restent nécessaires avant une finalisation.</p><Link to="/app/recompenses">Comprendre les conditions de récompense <ArrowRight size={14} /></Link></div></details>

        <footer className="lb-disclaimer"><ShieldCheck size={14} /><span>Les montants sont indicatifs. Un rang ou un barème ne prouve ni revenu, ni trésorerie, ni paiement disponible.</span></footer>
      </div>
    </div>
  );
}

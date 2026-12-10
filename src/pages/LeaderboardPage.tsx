import { useState } from 'react';
import {
  ArrowDown,
  CalendarClock,
  CircleAlert,
  CircleHelp,
  Crown,
  Medal,
  RefreshCw,
  Search,
  ShieldCheck,
  Trophy,
} from 'lucide-react';
import { calculateProgress, getPrizeForRank, LEADERBOARD_GOAL_ADS, PRIZE_BUDGET_CENTS, REVIEW_WINDOW_MS, REWARD_WINNER_COUNT } from '../domain/leaderboard';
import { usePublicLeaderboard } from '../hooks/usePublicLeaderboard';
import type { PublicContest, PublicRankingRow } from '../lib/api';

const numberFormat = new Intl.NumberFormat('fr-FR');
const currencyFormat = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

function euro(cents: number) {
  return currencyFormat.format(cents / 100);
}

function formattedDate(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dateFormat.format(date) : '—';
}

function CyclePhase({ contest, syntheticPreview = false }: { contest: PublicContest; syntheticPreview?: boolean }) {
  if (syntheticPreview) return <span className="lb-cycle-phase lb-cycle-phase--active"><span /> Cycle fictif</span>;
  if (contest.phase === 'provisional') return <span className="lb-cycle-phase lb-cycle-phase--review"><span /> Provisoire · revue humaine</span>;
  if (contest.phase === 'finalized') return <span className="lb-cycle-phase lb-cycle-phase--final">Terminé</span>;
  return <span className="lb-cycle-phase lb-cycle-phase--active"><span /> En cours</span>;
}

function RankingTable({ rows, search = '', excludeTopThree = false }: { rows: PublicRankingRow[]; search?: string; excludeTopThree?: boolean }) {
  const query = search.trim().toLocaleLowerCase('fr-FR');
  const rankedRows = rows.filter((row) => !excludeTopThree || row.position >= 4);
  const visibleRows = rankedRows.filter((row) => row.pseudonym.toLocaleLowerCase('fr-FR').includes(query));
  return (
    <div className="lb-table-scroll">
      <table className="lb-table">
        <thead><tr><th>RANG</th><th>PSEUDO</th><th className="lb-table__number">PUBLICITÉS VIDÉO VALIDÉES</th><th className="lb-table__reward">BARÈME INDICATIF</th></tr></thead>
        <tbody>
          {!rows.length ? <tr><td className="lb-table__empty" colSpan={4}>Aucun participant admissible n’est enregistré dans ce cycle.</td></tr>
            : excludeTopThree && !rankedRows.length ? <tr><td className="lb-table__empty" colSpan={4}>Aucun rang au-delà du podium n’est encore enregistré.</td></tr>
              : !visibleRows.length ? <tr><td className="lb-table__empty" colSpan={4}>Aucun pseudo ne correspond dans ce classement.</td></tr>
                : visibleRows.map((row) => <tr key={row.position}>
                <td><span className="lb-position">{String(row.position).padStart(2, '0')}</span></td>
                <td><span className="lb-pseudonym">{row.pseudonym}</span></td>
                <td className="lb-table__number">{numberFormat.format(row.validatedAds)}</td>
                <td className="lb-table__reward"><span className="lb-prize-pill">{euro(getPrizeForRank(row.position))}</span></td>
              </tr>)}
        </tbody>
      </table>
    </div>
  );
}

export function LeaderboardPage() {
  const { data, loading, error } = usePublicLeaderboard();
  const syntheticPreview = data?.syntheticPreview === true;
  const [search, setSearch] = useState('');
  const contest = data?.current ?? null;
  const initialLoading = loading && !data;
  const initialUnavailable = !data && !loading;
  const rows = data?.rows ?? [];
  const history = data?.history ?? [];
  const progress = contest ? calculateProgress(contest.validatedAds, contest.goalAds) : null;
  const topThree = rows.filter((row) => row.position <= 3);
  const reviewHours = REVIEW_WINDOW_MS / 3_600_000;
  const reviewText = syntheticPreview
    ? 'Cycle fictif; aucune échéance ou clôture réelle.'
    : contest?.phase === 'provisional'
      ? `Fenêtre de ${numberFormat.format(reviewHours)} h arrivée à échéance le ${formattedDate(contest.reviewEndsAt)} · approbation humaine requise.`
      : contest?.phase === 'finalized'
        ? `Résultat final publié le ${formattedDate(contest.finalizedAt)}.`
        : `Aucune date de clôture n’est estimée avant ${numberFormat.format(LEADERBOARD_GOAL_ADS)} validations vidéo.`;

  return (
    <div className="leaderboard-page">
      <div className="leaderboard-content">
        <header className="lb-page-header">
          <div><div className="lb-eyebrow"><Trophy size={14} /> {syntheticPreview ? 'CLASSEMENT · DONNÉES SYNTHÉTIQUES' : 'CLASSEMENT · PUBLICITÉS VIDÉO'}</div><h1>{syntheticPreview ? 'Classement de démonstration' : 'Classement TakeCash'}</h1><p>{syntheticPreview ? 'Les pseudonymes, positions et compteurs ci-dessous sont entièrement fictifs.' : 'Seules les publicités vidéo confirmées et enregistrées par le serveur peuvent compter.'}</p></div>
          <div className="lb-header-meta">{contest ? <><span className="lb-cycle-number">{syntheticPreview ? 'DÉMO' : 'CYCLE'} <strong>#{String(contest.cycleNumber).padStart(4, '0')}</strong></span><CyclePhase contest={contest} syntheticPreview={syntheticPreview} /></> : <span className={`lb-cycle-phase${initialUnavailable ? ' lb-cycle-phase--unavailable' : initialLoading ? ' lb-cycle-phase--loading' : ''}`}>{initialLoading ? 'Lecture serveur' : initialUnavailable ? 'Indisponible' : 'Pré-lancement'}</span>}</div>
        </header>

        {error && data && <div className="lb-simulation-banner" role="status"><span className="lb-sim-icon"><CircleAlert size={15}/></span><p><strong>Mise à jour indisponible.</strong> {syntheticPreview ? 'Les fixtures synthétiques restent affichées.' : `Les dernières données reçues du serveur restent affichées. ${error} Aucun chiffre de démonstration n’est utilisé.`}</p></div>}

        <div className="lb-simulation-banner" role="note"><span className="lb-sim-icon"><ShieldCheck size={15}/></span><p><strong>{data?.syntheticPreview ? 'DONNÉES 100 % SYNTHÉTIQUES — classement de démonstration.' : 'PRÉ-LANCEMENT — aucun fournisseur ni callback réel n’est connecté.'}</strong> {data?.syntheticPreview ? 'Les rangs et compteurs sont fictifs; aucun événement vidéo réel n’a été reçu ou validé.' : 'Les revenus, prix et paiements ne sont pas garantis.'} Aucune publicité rémunérée ni aucun paiement n’est activé.</p></div>

        {!contest ? initialLoading ? <section className="lb-no-cycle-card lb-no-cycle-card--state lb-no-cycle-card--loading" role="status">
          <div className="lb-no-cycle-card__icon"><RefreshCw size={21}/></div>
          <div><div className="lb-eyebrow">CLASSEMENT · CHARGEMENT</div><h2>Lecture des résultats du serveur.</h2><p>Le cycle et les rangs apparaîtront après réception des données persistantes.</p></div>
        </section> : initialUnavailable ? <section className="lb-no-cycle-card lb-no-cycle-card--state lb-no-cycle-card--error" role="alert">
          <div className="lb-no-cycle-card__icon"><CircleAlert size={21}/></div>
          <div><div className="lb-eyebrow">ÉTAT DU CLASSEMENT</div><h2>Les résultats ne sont pas disponibles.</h2><p>{error || 'Le service n’a fourni aucune donnée.'} Aucun participant, cycle ou résultat n’est supposé.</p></div>
        </section> : <section className="lb-no-cycle-card">
          <div className="lb-no-cycle-card__icon"><Trophy size={24}/></div>
          <div><div className="lb-eyebrow">AUCUN CYCLE OUVERT</div><h2>Le compteur démarrera après une activation explicite.</h2><p>Un objectif de {numberFormat.format(LEADERBOARD_GOAL_ADS)} publicités vidéo validées est prévu par cycle. Le total reste vide tant qu’aucune activité réelle n’a été reçue et vérifiée.</p></div>
          <div className="lb-no-cycle-card__goal"><span>OBJECTIF PRÉVU</span><strong>{numberFormat.format(LEADERBOARD_GOAL_ADS)}</strong><small>publicités vidéo</small></div>
        </section> : <>
          <section className={`lb-goal-card${progress?.isComplete ? ' lb-goal-card--complete' : ''}${progress?.isNearGoal ? ' lb-goal-card--near' : ''}`} aria-label="Progression de l’objectif collectif">
            <div className="lb-goal-card__top"><div><div className="lb-eyebrow">{syntheticPreview ? 'OBJECTIF FICTIF · DÉMONSTRATION' : `OBJECTIF COLLECTIF · CYCLE #${String(contest.cycleNumber).padStart(4, '0')}`}</div><div className="lb-goal-title">{numberFormat.format(contest.goalAds)} <span>{syntheticPreview ? 'publicités vidéo de démonstration' : 'publicités vidéo validées'}</span></div></div><div className="lb-objective-mark"><span>{syntheticPreview ? 'FICTIF' : 'OBJECTIF'}</span><strong>TC<span>↗</span></strong></div></div>
            <div className="lb-goal-stats"><div><span>{syntheticPreview ? 'COMPTEUR FICTIF' : 'COMPTEUR SERVEUR'}</span><strong>{numberFormat.format(progress?.validatedAds ?? 0)} <small>/ {numberFormat.format(contest.goalAds)}</small></strong></div><div><span>PROGRESSION</span><strong>{progress?.roundedPercentage ?? 0}<small>%</small></strong></div><div><span>{syntheticPreview ? 'ÉCART FICTIF' : 'AVANT LA FIN'}</span><strong>{numberFormat.format(progress?.remainingAds ?? contest.goalAds)} <small>{syntheticPreview ? 'publicités fictives restantes' : 'vidéos restantes'}</small></strong></div></div>
            <div className="lb-progress-wrap"><div className="lb-progress" role="progressbar" aria-label="Progression des publicités vidéo validées" aria-valuemin={0} aria-valuemax={contest.goalAds} aria-valuenow={progress?.validatedAds ?? 0} aria-valuetext={`${progress?.roundedPercentage ?? 0} % de l’objectif`}><div className="lb-progress__fill" style={{ width: `${progress?.percentage ?? 0}%` }} /></div><div className="lb-progress-labels"><span>0</span><span>{numberFormat.format(contest.goalAds)}</span></div></div>
            <div className="lb-goal-footer"><span className="lb-goal-message"><ShieldCheck size={15}/> {syntheticPreview ? 'Aucun événement vidéo réel n’alimente ce compteur fictif.' : 'Compteur alimenté uniquement par des événements vidéo validés côté serveur.'}</span><span className="lb-cycle-time"><CalendarClock size={14}/>{reviewText}</span></div>
          </section>

          <section className="lb-prize-condition"><span className="lb-prize-condition__icon"><CircleAlert size={17}/></span><div><strong>Montants indicatifs — aucune récompense disponible</strong><p>À la clôture, le modèle classe les {numberFormat.format(REWARD_WINNER_COUNT)} participants distincts admissibles les mieux placés; il faut au moins {numberFormat.format(REWARD_WINNER_COUNT)} personnes avec une vidéo validée, sinon la finalisation reste suspendue. Le barème totalise <b>{euro(PRIZE_BUDGET_CENTS)}</b>, mais il n’est ni financé ni dû. Un financement intégral vérifié, la revue humaine et les règles applicables restent requis avant toute annonce ou paiement.</p></div><span className="lb-budget-pill">Aucun paiement activé</span></section>

          <section className="lb-podium-section"><div className="lb-section-heading"><div><div className="lb-eyebrow">{syntheticPreview ? 'PODIUM DE DÉMONSTRATION' : 'LES TROIS PREMIÈRES PLACES'}</div><h2>{syntheticPreview ? 'Rangs fictifs du cycle.' : 'Le podium du cycle'}</h2></div><span>{syntheticPreview ? 'Aucun classement réel' : contest.phase === 'provisional' ? 'Résultats provisoires · revue humaine' : contest.phase === 'finalized' ? 'Résultats définitifs' : 'Classement en cours'}</span></div>
            {!topThree.length ? <div className="lb-history-empty">Le podium apparaîtra après les premières activités validées.</div> : <div className={`lb-podium${topThree.length === 1 ? ' lb-podium--single' : topThree.length === 2 ? ' lb-podium--double' : ''}`}>{[topThree[1], topThree[0], topThree[2]].map((row) => row && <article className={`lb-podium-card lb-podium-card--${row.position}`} key={row.position}><div className="lb-podium-card__top"><span className="lb-medal"><Medal size={16}/></span><span className="lb-podium-card__rank">{row.position === 1 ? <Crown size={17}/> : `0${row.position}`}</span></div><span className="lb-podium-card__label">{row.position === 1 ? 'PREMIÈRE PLACE' : `${row.position}e PLACE`}</span><strong className="lb-podium-card__name">{row.pseudonym}</strong><span className="lb-podium-card__ads">{numberFormat.format(row.validatedAds)} publicités vidéo</span><div className="lb-podium-card__reward"><span>Barème indicatif, non financé</span><strong>{euro(getPrizeForRank(row.position))}</strong></div><div className="lb-podium-card__base" aria-hidden="true" /></article>)}</div>}
          </section>

          <section className="lb-table-section"><div className="lb-section-heading lb-section-heading--table"><div><div className="lb-eyebrow">POSITIONS 4 À 100</div><h2>{syntheticPreview ? 'Classement fictif complet' : 'Le classement complet'}</h2><p>{syntheticPreview ? `${rows.filter((row) => row.position >= 4).length} rangs synthétiques générés pour l’aperçu; ils ne représentent pas des participants réels.` : `${rows.filter((row) => row.position >= 4).length} rangs au-delà du podium, servis par l’API persistante. Égalités : horodatage de validation puis identifiant stable.`}</p></div><label className="lb-search"><Search size={16}/><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher un pseudo" aria-label="Rechercher un pseudo parmi les rangs 4 à 100"/></label></div><RankingTable rows={rows} search={search} excludeTopThree/></section>
        </>}

        <section className="lb-history-section"><div className="lb-section-heading"><div><div className="lb-eyebrow">{syntheticPreview ? 'HISTORIQUE SYNTHÉTIQUE' : 'ARCHIVES PERSISTANTES'}</div><h2>Cycles précédents</h2><p>{syntheticPreview ? 'Aucune archive fictive n’est incluse dans cet aperçu.' : 'Uniquement les snapshots finaux conservés en base serveur.'}</p></div><span className="lb-history-total">{data ? `${history.length} cycle${history.length === 1 ? '' : 's'}` : initialLoading ? 'Chargement…' : 'Indisponible'}</span></div>{!data ? initialLoading ? <div className="lb-history-empty" role="status"><RefreshCw size={16}/> Lecture des archives serveur…</div> : <div className="lb-history-empty" role="note"><CircleAlert size={16}/>Les archives serveur ne sont pas disponibles. Aucun décompte n’est affiché.</div> : !history.length ? <div className="lb-history-empty">{syntheticPreview ? 'Aucun cycle de démonstration antérieur.' : 'Aucun cycle finalisé n’est enregistré.'}</div> : <div className="lb-history-list">{history.map((previous) => <details className="lb-history-card" key={previous.id}><summary><span className="lb-history-number">#{String(previous.cycleNumber).padStart(4, '0')}</span><span className="lb-history-summary"><strong>Classement final</strong><small>Clôturé le {formattedDate(previous.finalizedAt)} · {previous.rows.length} rangs archivés</small></span><span className="lb-history-expand">Voir les résultats <ArrowDown size={14}/></span></summary><RankingTable rows={previous.rows}/></details>)}</div>}</section>

        <footer className="lb-disclaimer"><CircleHelp size={14}/><span>Le barème reste indicatif et ne prouve ni revenu ni trésorerie. Les paiements sont désactivés. En cas de différence, une revue humaine doit précéder toute décision définitive.</span></footer>
      </div>
    </div>
  );
}

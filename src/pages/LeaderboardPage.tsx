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
import { calculateProgress, getPrizeForRank } from '../domain/leaderboard';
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

function CyclePhase({ contest }: { contest: PublicContest }) {
  if (contest.phase === 'provisional') return <span className="lb-cycle-phase lb-cycle-phase--review"><span /> Provisoire · revue humaine</span>;
  if (contest.phase === 'finalized') return <span className="lb-cycle-phase lb-cycle-phase--final">Terminé</span>;
  return <span className="lb-cycle-phase lb-cycle-phase--active"><span /> En cours</span>;
}

function RankingTable({ rows, search = '' }: { rows: PublicRankingRow[]; search?: string }) {
  const query = search.trim().toLocaleLowerCase('fr-FR');
  const visibleRows = rows.filter((row) => row.position >= 4
    && row.pseudonym.toLocaleLowerCase('fr-FR').includes(query));
  return (
    <div className="lb-table-scroll">
      <table className="lb-table">
        <thead><tr><th>RANG</th><th>PSEUDO</th><th className="lb-table__number">PUBLICITÉS VIDÉO VALIDÉES</th><th className="lb-table__reward">BARÈME INDICATIF</th></tr></thead>
        <tbody>
          {!rows.length ? <tr><td className="lb-table__empty" colSpan={4}>Aucun participant admissible n’est enregistré dans ce cycle.</td></tr>
            : !visibleRows.length ? <tr><td className="lb-table__empty" colSpan={4}>Aucun pseudo ne correspond parmi les rangs 4 à 100.</td></tr>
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
  const [search, setSearch] = useState('');
  const contest = data?.current ?? null;
  const rows = data?.rows ?? [];
  const progress = contest ? calculateProgress(contest.validatedAds, contest.goalAds) : null;
  const topThree = rows.filter((row) => row.position <= 3);
  const reviewText = contest?.phase === 'provisional'
    ? `Fenêtre de 24 h arrivée à échéance le ${formattedDate(contest.reviewEndsAt)} · approbation humaine requise.`
    : contest?.phase === 'finalized'
      ? `Résultat final publié le ${formattedDate(contest.finalizedAt)}.`
      : 'Aucune date de clôture n’est estimée avant 1 500 000 validations vidéo.';

  return (
    <div className="leaderboard-page">
      <div className="leaderboard-content">
        <header className="lb-page-header">
          <div><div className="lb-eyebrow"><Trophy size={14} /> CLASSEMENT · PUBLICITÉS VIDÉO</div><h1>Classement TakeCash</h1><p>Seules les publicités vidéo confirmées et enregistrées par le serveur peuvent compter.</p></div>
          <div className="lb-header-meta">{contest ? <><span className="lb-cycle-number">CYCLE <strong>#{String(contest.cycleNumber).padStart(4, '0')}</strong></span><CyclePhase contest={contest} /></> : <span className="lb-cycle-phase lb-cycle-phase--active">Pré-lancement</span>}</div>
        </header>

        {error && <div className="lb-simulation-banner" role="alert"><span className="lb-sim-icon"><CircleAlert size={15}/></span><p><strong>Classement temporairement indisponible.</strong> {error} Aucun chiffre de démonstration n’est affiché.</p></div>}
        {loading && !data && <div className="lb-history-empty"><RefreshCw size={16}/> Lecture du classement persistant…</div>}

        <div className="lb-simulation-banner" role="note"><span className="lb-sim-icon"><ShieldCheck size={15}/></span><p><strong>PRÉ-LANCEMENT — aucun fournisseur ni callback réel n’est connecté.</strong> Les revenus, prix et paiements ne sont pas garantis. Aucun événement n’est créé depuis cette page.</p></div>

        {!contest ? <section className="lb-no-cycle-card">
          <div className="lb-no-cycle-card__icon"><Trophy size={24}/></div>
          <div><div className="lb-eyebrow">AUCUN CYCLE OUVERT</div><h2>Le compteur démarrera après une activation explicite.</h2><p>Un objectif de 1 500 000 publicités vidéo validées est prévu par cycle. Le total reste vide tant qu’aucune activité réelle n’a été reçue et vérifiée.</p></div>
          <div className="lb-no-cycle-card__goal"><span>OBJECTIF PRÉVU</span><strong>1 500 000</strong><small>publicités vidéo</small></div>
        </section> : <>
          <section className={`lb-goal-card${progress?.isComplete ? ' lb-goal-card--complete' : ''}${progress?.isNearGoal ? ' lb-goal-card--near' : ''}`} aria-label="Progression de l’objectif collectif">
            <div className="lb-goal-card__top"><div><div className="lb-eyebrow">OBJECTIF COLLECTIF · CYCLE #{String(contest.cycleNumber).padStart(4, '0')}</div><div className="lb-goal-title">{numberFormat.format(contest.goalAds)} <span>publicités vidéo validées</span></div></div><div className="lb-objective-mark"><span>OBJECTIF</span><strong>TC<span>↗</span></strong></div></div>
            <div className="lb-goal-stats"><div><span>COMPTEUR SERVEUR</span><strong>{numberFormat.format(progress?.validatedAds ?? 0)} <small>/ {numberFormat.format(contest.goalAds)}</small></strong></div><div><span>PROGRESSION</span><strong>{progress?.roundedPercentage ?? 0}<small>%</small></strong></div><div><span>AVANT LA FIN</span><strong>{numberFormat.format(progress?.remainingAds ?? contest.goalAds)} <small>vidéos restantes</small></strong></div></div>
            <div className="lb-progress-wrap"><div className="lb-progress" role="progressbar" aria-label="Progression des publicités vidéo validées" aria-valuemin={0} aria-valuemax={contest.goalAds} aria-valuenow={progress?.validatedAds ?? 0} aria-valuetext={`${progress?.roundedPercentage ?? 0} % de l’objectif`}><div className="lb-progress__fill" style={{ width: `${progress?.percentage ?? 0}%` }} /></div><div className="lb-progress-labels"><span>0</span><span>{numberFormat.format(contest.goalAds)}</span></div></div>
            <div className="lb-goal-footer"><span className="lb-goal-message"><ShieldCheck size={15}/> Compteur alimenté uniquement par des événements vidéo validés côté serveur.</span><span className="lb-cycle-time"><CalendarClock size={14}/>{reviewText}</span></div>
          </section>

          <section className="lb-prize-condition"><span className="lb-prize-condition__icon"><CircleAlert size={17}/></span><div><strong>Montants indicatifs — aucun fonds confirmé</strong><p>Le barème de 100 rangs totalise <b>{euro(346_500)}</b>. Il ne constitue pas une promesse : un budget intégralement disponible, des validations humaines et les règles applicables doivent être confirmés avant toute annonce ou paiement.</p></div><span className="lb-budget-pill">Aucun paiement activé</span></section>

          <section className="lb-podium-section"><div className="lb-section-heading"><div><div className="lb-eyebrow">LES TROIS PREMIÈRES PLACES</div><h2>Le podium du cycle</h2></div><span>{contest.phase === 'provisional' ? 'Résultats provisoires · revue humaine' : contest.phase === 'finalized' ? 'Résultats définitifs' : 'Classement en cours'}</span></div>
            {!topThree.length ? <div className="lb-history-empty">Le podium apparaîtra après les premières activités validées.</div> : <div className="lb-podium">{[topThree[1], topThree[0], topThree[2]].map((row) => row && <article className={`lb-podium-card lb-podium-card--${row.position}`} key={row.position}><div className="lb-podium-card__top"><span className="lb-medal"><Medal size={16}/></span><span className="lb-podium-card__rank">{row.position === 1 ? <Crown size={17}/> : `0${row.position}`}</span></div><span className="lb-podium-card__label">{row.position === 1 ? 'PREMIÈRE PLACE' : `${row.position}e PLACE`}</span><strong className="lb-podium-card__name">{row.pseudonym}</strong><span className="lb-podium-card__ads">{numberFormat.format(row.validatedAds)} publicités vidéo</span><div className="lb-podium-card__reward"><span>Barème indicatif, non financé</span><strong>{euro(getPrizeForRank(row.position))}</strong></div><div className="lb-podium-card__base" aria-hidden="true" /></article>)}</div>}
          </section>

          <section className="lb-table-section"><div className="lb-section-heading lb-section-heading--table"><div><div className="lb-eyebrow">POSITIONS 4 À 100</div><h2>Le classement complet</h2><p>{rows.length} rangs servis par l’API persistante. Égalités : horodatage de validation puis identifiant stable.</p></div><label className="lb-search"><Search size={16}/><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher un pseudo" aria-label="Rechercher un pseudo parmi les rangs 4 à 100"/></label></div><RankingTable rows={rows} search={search}/></section>
        </>}

        <section className="lb-history-section"><div className="lb-section-heading"><div><div className="lb-eyebrow">ARCHIVES PERSISTANTES</div><h2>Cycles précédents</h2><p>Uniquement les snapshots finaux conservés en base serveur.</p></div><span className="lb-history-total">{data?.history.length ?? 0} cycle{data?.history.length === 1 ? '' : 's'}</span></div>{!data?.history.length ? <div className="lb-history-empty">Aucun cycle finalisé n’est enregistré.</div> : <div className="lb-history-list">{data.history.map((previous) => <details className="lb-history-card" key={previous.id}><summary><span className="lb-history-number">#{String(previous.cycleNumber).padStart(4, '0')}</span><span className="lb-history-summary"><strong>Classement final</strong><small>Clôturé le {formattedDate(previous.finalizedAt)} · {previous.rows.length} rangs archivés</small></span><span className="lb-history-expand">Voir les résultats <ArrowDown size={14}/></span></summary><RankingTable rows={previous.rows}/></details>)}</div>}</section>

        <footer className="lb-disclaimer"><CircleHelp size={14}/><span>Le barème reste indicatif et ne prouve ni revenu ni trésorerie. Les paiements sont désactivés. En cas de différence, une revue humaine doit précéder toute décision définitive.</span></footer>
      </div>
    </div>
  );
}

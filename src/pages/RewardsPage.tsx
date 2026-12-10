import { ArrowRight, BadgeCheck, CircleAlert, Clock3, Gift, LockKeyhole, ShieldCheck, Trophy } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageTitle } from '../components/UI';
import { SignalTag } from '../components/PlatformUI';
import { LEADERBOARD_GOAL_ADS, PRIZE_BUDGET_CENTS, PRIZE_TIERS, REVIEW_WINDOW_MS, REWARD_WINNER_COUNT } from '../domain/leaderboard';

const numberFormat = new Intl.NumberFormat('fr-FR');
const currencyFormat = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

function euro(cents: number) {
  return currencyFormat.format(cents / 100);
}

export function RewardsPage() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';

  return (
    <div className="rewards-page">
      <PageTitle
        eyebrow={syntheticPreview ? 'BARÈME FICTIF · APERÇU' : 'BARÈME DU PROGRAMME'}
        title="Récompenses"
        description="Consulte le barème et ses conditions. Aucun versement n’est actuellement activé."
        action={<SignalTag tone="warning" dot>Non financé</SignalTag>}
      />

      <section className="rewards-overview-card" aria-labelledby="rewards-overview-title">
        <div className="rewards-overview-card__copy">
          <span className="rewards-overview-card__eyebrow"><Gift size={15} /> {syntheticPreview ? 'ILLUSTRATION SYNTHÉTIQUE' : 'BARÈME CONFIGURÉ'}</span>
          <h2 id="rewards-overview-title">Aucune récompense disponible.</h2>
          <p>Le montant indicatif du barème ne constitue ni un solde, ni une somme due. Le financement et les paiements sont désactivés.</p>
          <div className="rewards-overview-card__tags"><SignalTag tone="warning" dot>Pas de paiement</SignalTag><SignalTag tone="neutral">Aucun fonds confirmé</SignalTag></div>
        </div>
        <div className="rewards-overview-card__amount" aria-label={`Budget indicatif ${euro(PRIZE_BUDGET_CENTS)}, non financé`}>
          <span>BARÈME TOTAL</span><strong>{euro(PRIZE_BUDGET_CENTS)}</strong><small>indicatif · non financé</small>
        </div>
        <div className="rewards-overview-card__foot"><LockKeyhole size={14} /> Le cycle exige un financement intégral vérifié et une revue humaine.</div>
      </section>

      <section className="rewards-quick-grid" aria-label="État des récompenses">
        <article className="rewards-quick-card"><span className="rewards-quick-card__icon"><Trophy size={18} /></span><span><small>PLACES PRÉVUES</small><strong>{numberFormat.format(REWARD_WINNER_COUNT)}</strong></span><span className="rewards-quick-card__detail">Barème indicatif</span></article>
        <article className="rewards-quick-card"><span className="rewards-quick-card__icon"><BadgeCheck size={18} /></span><span><small>OBJECTIF PAR CYCLE</small><strong>{numberFormat.format(LEADERBOARD_GOAL_ADS)}</strong></span><span className="rewards-quick-card__detail">Vidéos validées côté serveur</span></article>
        <article className="rewards-quick-card"><span className="rewards-quick-card__icon"><Clock3 size={18} /></span><span><small>REVUE MINIMALE</small><strong>{numberFormat.format(REVIEW_WINDOW_MS / 3_600_000)} h</strong></span><span className="rewards-quick-card__detail">Approbation humaine requise</span></article>
      </section>

      <section className="rewards-conditions-card surface" aria-labelledby="rewards-conditions-title">
        <div className="rewards-section-heading">
          <div><span className="video-panel-kicker">AVANT TOUTE ATTRIBUTION</span><h2 id="rewards-conditions-title">Quatre contrôles, aucun automatisme.</h2></div>
          <ShieldCheck size={19} />
        </div>
        <ol className="rewards-condition-list">
          <li><span>01</span><div><strong>Objectif atteint</strong><small>{numberFormat.format(LEADERBOARD_GOAL_ADS)} vidéos confirmées par le serveur.</small></div></li>
          <li><span>02</span><div><strong>Participants admissibles</strong><small>{numberFormat.format(REWARD_WINNER_COUNT)} personnes distinctes au minimum.</small></div></li>
          <li><span>03</span><div><strong>Période de revue terminée</strong><small>Contestations examinées et décision humaine enregistrée.</small></div></li>
          <li><span>04</span><div><strong>Financement vérifié</strong><small>Fonds encaissés, justifiés et approuvés séparément.</small></div></li>
        </ol>
        <p className="rewards-condition-note"><CircleAlert size={15} /> Une place au classement ou une ligne de barème ne signifie pas qu’un paiement est prévu ou disponible.</p>
      </section>

      <details className="rewards-schedule-disclosure surface">
        <summary><span><Gift size={17} /> Voir le barème détaillé</span><span>Répartition indicative <ArrowRight size={15} /></span></summary>
        <div className="rewards-table-wrap">
          <table className="rewards-table">
            <caption className="sr-only">Montants indicatifs par tranche de rang; ils ne sont ni financés ni dus</caption>
            <thead><tr><th>RANGS</th><th>PLACES</th><th>PAR PLACE</th><th>TOTAL INDICATIF</th></tr></thead>
            <tbody>{PRIZE_TIERS.map((tier) => {
              const places = tier.lastRank - tier.firstRank + 1;
              return <tr key={`${tier.firstRank}-${tier.lastRank}`}>
                <td>{tier.firstRank === tier.lastRank ? `#${tier.firstRank}` : `#${tier.firstRank}–${tier.lastRank}`}</td>
                <td>{numberFormat.format(places)}</td>
                <td>{euro(tier.rewardCents)}</td>
                <td>{euro(places * tier.rewardCents)}</td>
              </tr>;
            })}</tbody>
            <tfoot><tr><th colSpan={3}>Total prévu · non garanti</th><th>{euro(PRIZE_BUDGET_CENTS)}</th></tr></tfoot>
          </table>
        </div>
      </details>

      <Link className="rewards-ranking-link" to="/app/classement">Consulter le classement <ArrowRight size={15} /></Link>
    </div>
  );
}

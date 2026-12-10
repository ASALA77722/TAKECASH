import { ArrowRight, Check, CircleAlert, Clock3, Gift, LockKeyhole, ShieldCheck, Trophy } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageTitle } from '../components/UI';
import { SignalTag, SurfaceHeading } from '../components/PlatformUI';
import { LEADERBOARD_GOAL_ADS, PRIZE_BUDGET_CENTS, PRIZE_TIERS, REVIEW_WINDOW_MS, REWARD_WINNER_COUNT } from '../domain/leaderboard';

const numberFormat = new Intl.NumberFormat('fr-FR');
const currencyFormat = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

function euro(cents: number) {
  return currencyFormat.format(cents / 100);
}

export function RewardsPage() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';

  return (
    <div className="page-stack rewards-page">
      <PageTitle
        eyebrow={syntheticPreview ? 'BARÈME DE DÉMONSTRATION · SYNTHÉTIQUE' : 'BARÈME DU PROGRAMME'}
        title={syntheticPreview ? 'Aucune récompense réelle.' : 'Récompenses prévues. Conditions visibles.'}
        description={syntheticPreview
          ? 'Les valeurs ci-dessous illustrent un barème configuré; elles ne représentent ni des gains disponibles, ni une dette, ni un paiement.'
          : 'Les montants viennent du barème configuré. Ils restent indicatifs, non financés et non dus tant que toutes les conditions ne sont pas réunies.'}
        action={<SignalTag tone="gold" dot>Non financé · non payable</SignalTag>}
      />

      <section className="rewards-hero" aria-labelledby="rewards-hero-title">
        <div className="rewards-hero__copy">
          <span className="rewards-hero__eyebrow"><Gift size={15} /> {syntheticPreview ? 'MONTANT FICTIF · NON FINANCÉ · SANS PAIEMENT' : 'ENVELOPPE MODÉLISÉE · SANS PAIEMENT'}</span>
          <h2 id="rewards-hero-title">{euro(PRIZE_BUDGET_CENTS)}</h2>
          <p>Budget total du barème actuel pour les {numberFormat.format(REWARD_WINNER_COUNT)} premières places admissibles.</p>
          <SignalTag tone="warning" dot>Aucune récompense disponible</SignalTag>
        </div>
        <div className="rewards-hero__seal" aria-hidden="true"><Trophy size={26} /><span>{numberFormat.format(REWARD_WINNER_COUNT)}</span><small>PLACES PRÉVUES</small></div>
        <div className="rewards-hero__foot"><LockKeyhole size={15} /><span>Un cycle ne peut pas démarrer sans financement intégral, vérifié, disponible et réservé.</span></div>
      </section>

      <section className="rewards-content-grid">
        <article className="surface rewards-schedule">
          <SurfaceHeading
            eyebrow="BARÈME ACTUEL · SOURCE CONFIGURÉE"
            title="Répartition indicative"
            description="Les rangs et montants ci-dessous reflètent le barème du produit, pas une créance ni un versement."
          />
          <div className="rewards-table-wrap">
            <table className="rewards-table">
              <caption className="sr-only">Montants indicatifs prévus par plage de rang</caption>
              <thead><tr><th>RANGS</th><th>PLACES</th><th>MONTANT PAR PLACE</th><th>TOTAL DU PALIER</th></tr></thead>
              <tbody>
                {PRIZE_TIERS.map((tier) => {
                  const places = tier.lastRank - tier.firstRank + 1;
                  const totalCents = places * tier.rewardCents;
                  return (
                    <tr key={`${tier.firstRank}-${tier.lastRank}`}>
                      <td>{tier.firstRank === tier.lastRank ? `#${tier.firstRank}` : `#${tier.firstRank}–${tier.lastRank}`}</td>
                      <td>{numberFormat.format(places)}</td>
                      <td>{euro(tier.rewardCents)}</td>
                      <td>{euro(totalCents)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot><tr><th colSpan={3}>Total prévu · non garanti</th><th>{euro(PRIZE_BUDGET_CENTS)}</th></tr></tfoot>
            </table>
          </div>
        </article>

        <aside className="rewards-conditions surface">
          <SurfaceHeading eyebrow="CONDITIONS D’ATTRIBUTION" title="Aucune étape n’est automatique" />
          <ol className="rewards-conditions__list">
            <li><span><Check size={14} /></span><div><strong>Atteindre l’objectif du cycle</strong><small>{numberFormat.format(LEADERBOARD_GOAL_ADS)} publicités vidéo validées côté serveur.</small></div></li>
            <li><span><Check size={14} /></span><div><strong>Réunir les participants requis</strong><small>Au moins {numberFormat.format(REWARD_WINNER_COUNT)} participants distincts admissibles avant la finalisation.</small></div></li>
            <li><span><Clock3 size={14} /></span><div><strong>Terminer la période de revue</strong><small>La fenêtre de contestation de {numberFormat.format(REVIEW_WINDOW_MS / 3_600_000)} h et l’approbation humaine doivent être traitées.</small></div></li>
            <li><span><ShieldCheck size={14} /></span><div><strong>Vérifier les fonds</strong><small>L’enveloppe complète doit être réellement encaissée, prouvée et approuvée indépendamment.</small></div></li>
          </ol>
          <div className="rewards-conditions__warning"><CircleAlert size={16} /><p>Les paiements ne sont pas activés. Une ligne de barème, un rang ou une allocation comptable ne signifie pas qu’un montant est disponible ou envoyé.</p></div>
          <Link className="text-link rewards-conditions__link" to="/app/classement">Voir le classement serveur <ArrowRight size={15} /></Link>
        </aside>
      </section>
    </div>
  );
}

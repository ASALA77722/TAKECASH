import { useState } from 'react';
import { ArrowRight, BadgeCheck, CircleAlert, Clock3, Gift, LockKeyhole, ShieldCheck, Trophy } from 'lucide-react';
import { Link } from 'react-router-dom';
import { OrbitalScene } from '../components/OrbitalScene';
import { SignalTag } from '../components/PlatformUI';
import { LEADERBOARD_GOAL_ADS, PRIZE_BUDGET_CENTS, PRIZE_TIERS, REVIEW_WINDOW_MS, REWARD_WINNER_COUNT, type PrizeTier } from '../domain/leaderboard';

const numberFormat = new Intl.NumberFormat('fr-FR');
const currencyFormat = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

function euro(cents: number) {
  return currencyFormat.format(cents / 100);
}

function tierTotal(tier: PrizeTier) {
  return (tier.lastRank - tier.firstRank + 1) * tier.rewardCents;
}

function tierLabel(tier: PrizeTier) {
  return tier.firstRank === tier.lastRank ? `Rang ${tier.firstRank}` : `Rangs ${tier.firstRank} à ${tier.lastRank}`;
}

export function RewardsPage() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';
  const [selectedIndex, setSelectedIndex] = useState(0);
  const selectedTier = PRIZE_TIERS[selectedIndex] ?? PRIZE_TIERS[0];
  const selectedPlaces = selectedTier.lastRank - selectedTier.firstRank + 1;

  return (
    <div className="rewards-page rewards-page--interactive">
      <section className="rewards-orbit-hero" aria-labelledby="rewards-orbit-title">
        <OrbitalScene variant="rewards" />
        <div className="rewards-orbit-hero__copy">
          <span className="video-panel-kicker">{syntheticPreview ? 'BARÈME SYNTHÉTIQUE · APERÇU' : 'BARÈME CONFIGURÉ · NON FINANCÉ'}</span>
          <h1 id="rewards-orbit-title">Récompenses, en toute transparence.</h1>
          <p>Explorez la répartition indicative. Un barème théorique n’est ni un solde, ni une attribution; aucune somme n’est disponible ou due.</p>
          <div className="rewards-orbit-hero__status"><SignalTag tone="warning" dot>Pas de paiement</SignalTag><SignalTag tone="neutral">Aucune somme disponible ou due</SignalTag></div>
        </div>
        <div className="rewards-orbit-hero__visual" aria-label={`Budget indicatif ${euro(PRIZE_BUDGET_CENTS)}, non financé`}>
          <span className="rewards-orbit-hero__orbit-label"><Gift size={15} /> ENVELOPPE THÉORIQUE</span>
          <strong>{euro(PRIZE_BUDGET_CENTS)}</strong>
          <span>CONFIGURÉ · NON FINANCÉ · NON DÛ</span>
          <div className="rewards-orbit-hero__rings" aria-hidden="true"><i /><i /><i /></div>
        </div>
      </section>

      <section className="rewards-overview-card rewards-overview-card--compact" aria-labelledby="rewards-overview-title">
        <div className="rewards-overview-card__copy">
          <span className="rewards-overview-card__eyebrow"><Gift size={15} />{syntheticPreview ? 'DÉMONSTRATION · VALEURS FICTIVES' : 'MODÈLE THÉORIQUE'}</span>
          <h2 id="rewards-overview-title">Un barème ne crée pas un solde.</h2>
          <p>Objectif, admissibilité, revue humaine et financement vérifié restent nécessaires avant toute décision.</p>
          <div className="rewards-overview-card__tags"><SignalTag tone="warning" dot>Non financé</SignalTag><SignalTag tone="neutral">Aucun retrait</SignalTag></div>
        </div>
        <div className="rewards-overview-card__amount" aria-label={`Total indicatif ${euro(PRIZE_BUDGET_CENTS)}, non financé et non dû`}>
          <span>TOTAL INDICATIF</span><strong>{euro(PRIZE_BUDGET_CENTS)}</strong><small>{syntheticPreview ? 'synthétique · non financé' : 'non financé · non dû'}</small>
        </div>
        <div className="rewards-overview-card__foot"><LockKeyhole size={14} /> Aucun paiement ni portefeuille n’est activé.</div>
      </section>

      <section className="rewards-quick-grid" aria-label="Repères des règles">
        <article className="rewards-quick-card"><span className="rewards-quick-card__icon"><Trophy size={18} /></span><span><small>PLACES THÉORIQUES</small><strong>{numberFormat.format(REWARD_WINNER_COUNT)}</strong></span><span className="rewards-quick-card__detail">Barème non garanti</span></article>
        <article className="rewards-quick-card"><span className="rewards-quick-card__icon"><BadgeCheck size={18} /></span><span><small>OBJECTIF CONFIGURÉ</small><strong>{numberFormat.format(LEADERBOARD_GOAL_ADS)}</strong></span><span className="rewards-quick-card__detail">Vidéos confirmées serveur</span></article>
        <article className="rewards-quick-card"><span className="rewards-quick-card__icon"><Clock3 size={18} /></span><span><small>REVUE MINIMALE</small><strong>{numberFormat.format(REVIEW_WINDOW_MS / 3_600_000)} h</strong></span><span className="rewards-quick-card__detail">Contrôle humain requis</span></article>
      </section>

      <section className="reward-explorer surface" aria-labelledby="reward-explorer-title">
        <div className="reward-explorer__heading"><div><span className="video-panel-kicker">RÉPARTITION INTERACTIVE</span><h2 id="reward-explorer-title">Sélectionnez une tranche de rang.</h2><p>Chaque segment représente une part du barème théorique, pas des fonds disponibles.</p></div><SignalTag tone="gold">{syntheticPreview ? 'Valeurs fictives' : 'Indicatif'}</SignalTag></div>
        <div className="reward-budget-bar" role="group" aria-label="Sélectionner une tranche dans la répartition indicative, aucun financement confirmé">
          {PRIZE_TIERS.map((tier, index) => <button
            key={`${tier.firstRank}-${tier.lastRank}`}
            type="button"
            className={`reward-budget-segment reward-budget-segment--${index + 1}${selectedIndex === index ? ' is-selected' : ''}`}
            style={{ width: `${tierTotal(tier) / PRIZE_BUDGET_CENTS * 100}%` }}
            aria-label={`${tierLabel(tier)}, ${euro(tierTotal(tier))} au total, non financé`}
            aria-pressed={selectedIndex === index}
            onClick={() => setSelectedIndex(index)}
          />)}
        </div>
        <div className="reward-tier-tabs" role="group" aria-label="Choisir une tranche de classement">
          {PRIZE_TIERS.map((tier, index) => <button key={`${tier.firstRank}-${tier.lastRank}`} type="button" aria-pressed={selectedIndex === index} className={`reward-tier-tab${selectedIndex === index ? ' is-selected' : ''}`} onClick={() => setSelectedIndex(index)}>
            <span>{tierLabel(tier)}</span><small>{numberFormat.format(tier.lastRank - tier.firstRank + 1)} place{tier.lastRank === tier.firstRank ? '' : 's'}</small>
          </button>)}
        </div>
        <div className="reward-tier-detail" id="reward-tier-detail" aria-live="polite">
          <span className="reward-tier-detail__rank"><Trophy size={18} />{tierLabel(selectedTier)}</span>
          <div><small>BARÈME PAR PLACE · {syntheticPreview ? 'FICTIF' : 'INDICATIF'}</small><strong>{euro(selectedTier.rewardCents)}</strong></div>
          <div><small>{numberFormat.format(selectedPlaces)} PLACE{selectedPlaces === 1 ? '' : 'S'} · TOTAL DE TRANCHE</small><strong>{euro(tierTotal(selectedTier))}</strong></div>
          <p>{syntheticPreview ? 'Montants de démonstration synthétiques. Aucune personne n’a reçu ou ne doit cette somme.' : 'Montants théoriques non financés et non dus. Aucun versement n’est possible dans cette version.'}</p>
        </div>
      </section>

      <details className="rewards-conditions-card surface">
        <summary><span><ShieldCheck size={17} /> Conditions avant toute attribution</span><span>4 contrôles <ArrowRight size={15} /></span></summary>
        <ol className="rewards-condition-list">
          <li><span>01</span><div><strong>Objectif atteint</strong><small>{numberFormat.format(LEADERBOARD_GOAL_ADS)} vidéos confirmées côté serveur.</small></div></li>
          <li><span>02</span><div><strong>Participants admissibles</strong><small>{numberFormat.format(REWARD_WINNER_COUNT)} personnes distinctes au minimum.</small></div></li>
          <li><span>03</span><div><strong>Période de revue terminée</strong><small>Contestations examinées; décision humaine enregistrée.</small></div></li>
          <li><span>04</span><div><strong>Financement vérifié</strong><small>Fonds encaissés, justifiés et approuvés séparément.</small></div></li>
        </ol>
        <p className="rewards-condition-note"><CircleAlert size={15} /> Un rang ou une ligne de barème ne signifie pas qu’un paiement est prévu ou disponible.</p>
      </details>

      <section className="rewards-history-empty surface" aria-labelledby="rewards-history-title"><span className="rewards-history-empty__icon"><Clock3 size={17} /></span><div><span className="video-panel-kicker">HISTORIQUE RÉEL</span><h2 id="rewards-history-title">Aucune attribution enregistrée.</h2><p>Aucune récompense n’est fournie par les données de cet aperçu; aucun historique n’est fabriqué.</p></div></section>
      <Link className="rewards-ranking-link" to="/app/classement">Consulter les règles du classement <ArrowRight size={15} /></Link>
    </div>
  );
}

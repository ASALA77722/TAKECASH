import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  CircleHelp,
  CirclePlus,
  Clock3,
  Coins,
  FileClock,
  Fingerprint,
  ShieldCheck,
  Sparkles,
  Trophy,
  WalletCards,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState, MetricCard, PageTitle, PreviewNotice, SectionHeading, StatusPill } from '../components/UI';
import { calculateProgress } from '../domain/leaderboard';
import { usePublicLeaderboard } from '../hooks/usePublicLeaderboard';

const numberFormat = new Intl.NumberFormat('fr-FR');

export function DashboardPage() {
  const { data, loading, error } = usePublicLeaderboard();
  const contest = data?.current ?? null;
  const progress = contest ? calculateProgress(contest.validatedAds, contest.goalAds) : null;

  return (
    <div className="page-stack">
      <PageTitle eyebrow="ESPACE PERSONNEL" title="Un aperçu, sans chiffres inventés." description="Le classement collectif vient de la base serveur. Aucun solde ni événement fictif n’est affiché." action={<span className="date-chip"><span className="date-chip__dot" /> Pré-lancement</span>} />
      <PreviewNotice />

      <section className="dashboard-hero-grid" aria-label="État du compte et du service">
        <article className="balance-card">
          <div className="balance-card__texture" aria-hidden="true" />
          <div className="balance-card__top"><div className="balance-card__identity"><span className="balance-card__symbol"><WalletCards size={18} /></span><span>PORTEFEUILLE TAKECASH</span></div><StatusPill tone="muted" dot>Non connecté</StatusPill></div>
          <div className="balance-card__main"><span className="balance-card__label">Solde disponible</span><div className="balance-card__amount">— <small>€</small></div><span className="balance-card__caption"><Clock3 size={14} /> Aucun portefeuille réel ni mouvement financier.</span></div>
          <div className="balance-card__bottom"><Link to="/app/gagner" className="button button--lime">État des publicités vidéo <ArrowRight size={16} /></Link><Link to="/app/portefeuille" className="balance-card__text-link">Transparence financière <ArrowUpRight size={15} /></Link></div>
          <span className="balance-card__large-mark" aria-hidden="true">TC</span>
        </article>

        <article className="next-step-card">
          <div className="next-step-card__top"><span className="next-step-card__icon"><Sparkles size={18} /></span><StatusPill tone="amber" dot>Pré-lancement</StatusPill></div>
          <div><div className="next-step-card__eyebrow">AVANT L’OUVERTURE</div><h2>Une seule activité.<br />La vidéo.</h2><p>Les publicités vidéo ne seront affichées qu’après autorisation documentée et connexion vérifiée d’un fournisseur.</p></div>
          <div className="next-step-card__bottom"><span className="next-step-card__status-dot" /><span>Aucun fournisseur connecté</span><Link to="/app/gagner" aria-label="Voir les prérequis"><ArrowUpRight size={17} /></Link></div>
        </article>
      </section>

      <section className="metric-grid" aria-label="État financier">
        <MetricCard label="Revenus estimés" value="—" detail="Aucune source fournisseur" icon={<Clock3 size={17} />} />
        <MetricCard label="Revenus confirmés" value="—" detail="Aucun événement vidéo intégré" icon={<Coins size={17} />} tone="lime" />
        <MetricCard label="Montants encaissés" value="—" detail="Aucun rapprochement bancaire" icon={<ArrowUpRight size={17} />} tone="coral" />
      </section>

      <Link to="/app/classement" className="leaderboard-dashboard-teaser"><span className="leaderboard-dashboard-teaser__icon"><Trophy size={20}/></span><span className="leaderboard-dashboard-teaser__copy"><small>OBJECTIF COLLECTIF · BASE SERVEUR</small><strong>{contest ? `Classement vidéo · cycle #${String(contest.cycleNumber).padStart(4, '0')}` : 'Classement des publicités vidéo'}</strong><span>{loading && !data ? 'Lecture du statut persistant…' : error ? 'API indisponible · aucun chiffre de démonstration' : contest ? `${numberFormat.format(progress?.validatedAds ?? 0)} / ${numberFormat.format(contest.goalAds)} vidéos · ${progress?.roundedPercentage ?? 0} %` : 'Aucun cycle ouvert · compteur non démarré'}</span></span><span className="leaderboard-dashboard-teaser__arrow"><ArrowUpRight size={18}/></span></Link>

      <div className="dashboard-lower-grid">
        <section className="panel activity-panel">
          <SectionHeading kicker="VOTRE SUIVI" title="Historique vidéo" action={<Link className="subtle-action" to="/app/historique">Voir l’état <ArrowRight size={14} /></Link>} />
          <EmptyState icon={<FileClock size={21} />} title="Aucun historique de compte à afficher">Aucun fournisseur ni compte membre n’est relié à cette vue. Les événements validés devront être récupérés depuis l’API authentifiée, jamais depuis le navigateur.</EmptyState>
        </section>
        <section className="panel trust-panel">
          <div className="trust-panel__head"><span className="trust-panel__icon"><Fingerprint size={19} /></span><div><div className="eyebrow">CONÇU POUR ÊTRE LISIBLE</div><h2>Chaque étape compte.</h2></div></div>
          <div className="trust-list">
            <div className="trust-list__row"><span className="trust-list__icon trust-list__icon--green"><BadgeCheck size={16} /></span><span><strong>Vidéo terminée</strong><small>Une activité commencée ne compte pas.</small></span><span className="trust-list__status">Prévu</span></div>
            <div className="trust-list__row"><span className="trust-list__icon trust-list__icon--amber"><CirclePlus size={16} /></span><span><strong>Validation serveur</strong><small>Événement et correction traçables.</small></span><span className="trust-list__status">Prévu</span></div>
            <div className="trust-list__row"><span className="trust-list__icon trust-list__icon--muted"><ShieldCheck size={16} /></span><span><strong>Revue humaine</strong><small>Pas de clôture automatique approuvée.</small></span><span className="trust-list__status">Requise</span></div>
          </div>
          <Link to="/app/portefeuille" className="trust-panel__link">Voir les règles financières <ArrowUpRight size={14} /></Link>
        </section>
      </div>

      <section className="partner-preview-section">
        <SectionHeading kicker="PRÉREQUIS D’INTÉGRATION" title="Aucun fournisseur configuré" description="Nous n’affichons ni catalogue d’offres ni noms de partenaires non approuvés." action={<Link className="subtle-action" to="/app/gagner">Voir les prérequis <ArrowRight size={14} /></Link>} />
        <div className="video-readiness-grid"><div><span>01</span><strong>Autorisation écrite</strong><small>Trafic récompensé et argent réel confirmés.</small></div><div><span>02</span><strong>Callback vérifié</strong><small>Signature et anti-rejeu côté serveur.</small></div><div><span>03</span><strong>Revenus rapprochés</strong><small>Montants par devise et étape distincts.</small></div></div>
      </section>

      <div className="dashboard-footnote"><CircleHelp size={15} /><span>{error ? `Le service de classement n’est pas joignable : ${error}` : 'Aucun solde, revenu, événement publicitaire ou paiement n’est simulé dans cette interface.'}</span><Link to="/app/assistance">En savoir plus</Link></div>
    </div>
  );
}

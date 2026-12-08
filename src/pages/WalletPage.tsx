import { ArrowDownLeft, ArrowUpRight, Banknote, CircleAlert, CircleDollarSign, Clock3, FileLock2, WalletCards } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState, MetricCard, PageTitle, PreviewNotice, SectionHeading, StatusPill } from '../components/UI';

export function WalletPage() {
  return (
    <div className="page-stack">
      <PageTitle eyebrow="INFORMATIONS FINANCIÈRES" title="Aucun portefeuille actif." description="Cette interface ne tient pas de solde ni de compte de récompenses. Aucun montant n’est dû ou disponible." action={<StatusPill tone="muted" dot>Non connecté</StatusPill>} />
      <PreviewNotice />

      <section className="wallet-overview-grid">
        <article className="wallet-overview-card"><div className="wallet-overview-card__top"><span><WalletCards size={18}/> PORTEFEUILLE</span><span className="wallet-overview-card__eye">AUCUNE DONNÉE</span></div><div className="wallet-overview-card__amount">— <small>€</small></div><p>Aucun compte de paiement ni mouvement financier n’est relié.</p><div className="wallet-overview-card__rule"/><div className="wallet-overview-card__bottom"><span><ArrowDownLeft size={15}/> Revenu encaissé</span><strong>—</strong><span className="wallet-overview-card__divider"/><span><ArrowUpRight size={15}/> Retrait</span><strong>—</strong></div><div className="wallet-overview-card__shape" aria-hidden="true">€</div></article>
        <article className="withdraw-card"><div className="withdraw-card__top"><span className="withdraw-card__icon"><Banknote size={19}/></span><StatusPill tone="coral" dot>Désactivé</StatusPill></div><div><div className="eyebrow">PAIEMENTS</div><h2>Aucun retrait<br/>n’est possible.</h2><p>Aucun prestataire de paiement, compte bancaire, seuil ou délai n’est configuré.</p></div><button type="button" className="button button--disabled" disabled>Retraits non activés <ArrowUpRight size={15}/></button><small className="withdraw-card__disclaimer">Aucun paiement réel n’a été envoyé.</small></article>
      </section>

      <section className="metric-grid metric-grid--wallet"><MetricCard label="Revenus estimés" value="—" detail="Aucune source publicitaire" icon={<Clock3 size={17}/>} /><MetricCard label="Revenus confirmés" value="—" detail="Aucun événement fournisseur" icon={<CircleDollarSign size={17}/>} tone="lime"/><MetricCard label="Revenus encaissés" value="—" detail="Aucun rapprochement disponible" icon={<ArrowUpRight size={17}/>} tone="coral"/></section>

      <section className="panel ledger-panel"><SectionHeading kicker="REGISTRE FINANCIER" title="Aucune écriture disponible" description="Les revenus estimés, confirmés et encaissés devront rester séparés par devise et par étape." action={<Link className="subtle-action" to="/app/historique">Voir l’historique <ArrowUpRight size={14}/></Link>} /><div className="ledger-table-wrap"><table className="ledger-table"><thead><tr><th>ÉTAPE</th><th>FOURNISSEUR</th><th>DATE</th><th>STATUT</th><th className="ledger-table__amount">MONTANT / DEVISE</th></tr></thead><tbody><tr><td colSpan={5}><EmptyState icon={<FileLock2 size={21}/>} title="Aucun revenu n’est enregistré">Le registre serveur est append-only et n’alimente pas un portefeuille utilisateur. Aucun montant de revenu ne peut être supposé.</EmptyState></td></tr></tbody></table></div></section>

      <section className="finance-explainer-grid"><article className="panel finance-explainer"><div className="finance-explainer__top"><span className="finance-explainer__icon"><CircleDollarSign size={18}/></span><StatusPill tone="muted">Non configuré</StatusPill></div><div className="eyebrow">RÉPARTITION</div><h2>Aucune formule<br/>de crédit active.</h2><p>Les revenus ne sont pas calculés à partir d’un barème théorique. Une éventuelle répartition nécessitera une décision documentée, des fonds encaissés et des règles juridiques confirmées.</p></article><article className="wallet-safety-card"><div className="wallet-safety-card__icon"><FileLock2 size={21}/></div><div className="eyebrow">SÉPARER LES STATUTS</div><h2>Une somme estimée<br/>n’est pas encaissée.</h2><p>Le modèle distingue l’estimation, la confirmation du fournisseur et le rapprochement de trésorerie. Il n’envoie aucun paiement.</p><div className="wallet-safety-card__footer"><CircleAlert size={15}/><span>Rapprochement humain requis avant toute annonce.</span></div></article></section>

      <div className="dashboard-footnote"><CircleAlert size={15}/><span>Aucun montant affiché ici ne constitue un solde, une dette, une estimation de revenu ou un engagement de paiement.</span></div>
    </div>
  );
}

import { ArrowLeft, ArrowUpRight, Ban, ChartNoAxesCombined, Circle, CircleAlert, ClipboardList, Database, LockKeyhole, ShieldCheck, Users, WalletCards } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AssistantShortcut } from '../components/LocalAssistant';
import { MetricCard, PageTitle, SectionHeading, StatusPill } from '../components/UI';

const financeLines = [
  ['Revenus annoncés', '—', 'Données fournisseur indisponibles'],
  ['Revenus validés', '—', 'Aucune conversion reçue'],
  ['Revenus encaissés', '—', 'Aucun rapprochement financier'],
  ['Récompenses dues', '—', 'Aucune écriture de portefeuille'],
  ['Retraits en attente / payés', '—', 'Prestataire non configuré'],
  ['Réserve · frais · marge nette', '—', 'Aucun calcul de production'],
];

const launchGates = [
  'Contrat vidéo et autorisation écrite du trafic récompensé',
  'Pays, âge et règles de paiement en argent réel confirmés',
  'API et SQLite sur un volume persistant avec restauration testée',
  'Adaptateur serveur : signature cryptographique, horodatage et anti-rejeu',
  'Revue humaine de clôture après 24 h et traitement des contestations',
  'Fonds rapprochés, réviseur juridique et paiement toujours désactivé',
  'Revue de sécurité indépendante, MFA, RGPD et surveillance opérationnelle',
];

export function AdminPage() {
  return (
    <div className="admin-page">
      <header className="admin-header"><Link className="admin-back" to="/app"><ArrowLeft size={16}/> Retour à l’aperçu</Link><span className="admin-header__brand"><span className="admin-header__mark">TC</span> TAKECASH <span>· CONSOLE OPÉRATEUR</span></span><div className="admin-header__actions"><AssistantShortcut label="Aide" /><StatusPill tone="coral" dot>Lecture seule · non sécurisée</StatusPill></div></header>
      <main className="admin-content page-stack">
        <div className="admin-warning"><span className="admin-warning__icon"><Ban size={18}/></span><div><strong>Aperçu opérateur public — cette page n’est pas une console réelle.</strong><p>Elle reste en lecture seule et ne lit aucune donnée financière. La route serveur authentifiée se trouve sur la console sécurisée ; toute administration réelle doit aussi passer par l’API protégée par rôle.</p></div></div>
        <PageTitle eyebrow="APERÇU ADMINISTRATEUR" title="La visibilité avant l’action." description="Structure visuelle du centre de pilotage. Les indicateurs réels attendent un déploiement durable et des intégrations autorisées." action={<div className="admin-title-actions"><Link to="/admin/securise" className="button button--dark button--small">Console authentifiée <LockKeyhole size={14}/></Link><span className="admin-view-label"><LockKeyhole size={14}/> API LOCALE</span></div>} />

        <section className="admin-kpi-grid"><MetricCard label="Comptes" value="—" detail="SQLite local vide · non hébergé" icon={<Users size={17}/>} /><MetricCard label="Publicités validées" value="—" detail="Aucun fournisseur connecté" icon={<ClipboardList size={17}/>} tone="lime"/><MetricCard label="Revenus encaissés" value="—" detail="Aucun rapprochement disponible" icon={<ChartNoAxesCombined size={17}/>} tone="coral"/><MetricCard label="Retraits payés" value="—" detail="Aucun paiement réel effectué" icon={<WalletCards size={17}/>} /></section>

        <section className="admin-main-grid"><article className="panel admin-finance"><SectionHeading kicker="CONTRÔLE FINANCIER" title="Des montants qui ne se confondent pas." description="Aucune donnée de production n’est disponible."/><div className="admin-finance-list">{financeLines.map(([label,value,detail])=><div className="admin-finance-row" key={label}><div><strong>{label}</strong><small>{detail}</small></div><span>{value}</span></div>)}</div><div className="admin-finance__foot"><CircleAlert size={16}/><span>Chiffre d’affaires, trésorerie et bénéfice net doivent rester distincts.</span></div></article><article className="admin-readiness"><span className="admin-readiness__icon"><Database size={20}/></span><div className="eyebrow">PRÉPARATION DU LANCEMENT</div><h2>Une API locale est préparée, aucune intégration n’est connectée.</h2><p>SQLite, l’authentification par rôle et la console serveur existent en local. Il n’y a ni hébergement persistant configuré, ni fournisseur publicitaire, ni paiement réel.</p><div className="admin-readiness__meta"><span>Déploiement & fournisseurs inactifs</span><StatusPill tone="amber">À préparer</StatusPill></div></article></section>

        <section className="admin-launch panel"><div className="admin-launch__head"><div><div className="eyebrow">BLOQUEURS DE MISE EN PRODUCTION</div><h2>La liste avant le lancement.</h2><p>Chaque point est un prérequis réel. Aucun n’est considéré comme validé par cette démo.</p></div><span className="admin-launch__badge"><ShieldCheck size={20}/></span></div><div className="admin-launch__list">{launchGates.map((item)=><div className="admin-launch__item" key={item}><span className="admin-launch__empty"><Circle size={15}/></span><span>{item}</span><StatusPill tone="muted">À faire</StatusPill></div>)}</div></section>

        <section className="admin-provider-section"><SectionHeading kicker="PÉRIMÈTRE DU PRODUIT" title="Une seule catégorie : publicité vidéo." description="Les sondages, jeux, applications et autres activités ne sont pas disponibles dans cette version."/><div className="video-readiness-grid"><div><span>01</span><strong>Pas de liste de candidats</strong><small>Aucun nom de fournisseur n’est affiché comme approuvé.</small></div><div><span>02</span><strong>Pas de callback public</strong><small>Le contrat interne ne vérifie aucune signature cryptographique.</small></div><div><span>03</span><strong>Pas de paiement</strong><small>La trésorerie et le prestataire ne sont pas connectés.</small></div></div></section>
        <div className="admin-footer-note"><CircleAlert size={16}/><span>Ne pas déployer l’espace opérateur avant MFA, journal central, sauvegardes restaurables, hébergement durable et revue de sécurité indépendante.</span><Link to="/app">Retour <ArrowUpRight size={14}/></Link></div>
      </main>
    </div>
  );
}

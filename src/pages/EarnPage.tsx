import { AlertCircle, ArrowUpRight, Check, CircleHelp, Globe2, ShieldCheck, Timer, Video } from 'lucide-react';
import { PageTitle, PreviewNotice, SectionHeading, StatusPill } from '../components/UI';

const checks = [
  'Autorisation écrite des récompenses en argent réel',
  'Pays, âge et règles de trafic récompensé confirmés',
  'Callback signé, anti-rejeu et déduplication vérifiés côté serveur',
  'Annulations et revenus rapprochés par étape et devise',
  'Ouverture décidée explicitement par une personne habilitée',
];

export function EarnPage() {
  return (
    <div className="page-stack">
      <PageTitle eyebrow="PUBLICITÉS VIDÉO UNIQUEMENT" title="Aucune offre active." description="TAKECASH ne présente pas de sondage, jeu, application ou autre activité dans cette version." action={<StatusPill tone="muted" dot>0 fournisseur connecté</StatusPill>} />
      <PreviewNotice />

      <section className="earn-intro-panel">
        <div className="earn-intro-panel__copy"><div className="earn-intro-panel__badge"><Video size={16} /> PÉRIMÈTRE ACTUEL</div><h2>Une activité.<br /><em>La publicité vidéo.</em></h2><p>Une publicité ne pourra apparaître qu’après validation documentaire du partenaire et vérification de son callback par le serveur.</p><div className="earn-intro-panel__status"><span /><span>Aucune intégration activée</span><span className="earn-intro-panel__separator">·</span><span>France · pré-lancement</span></div></div>
        <div className="earn-intro-panel__art" aria-hidden="true"><div className="offer-orbit offer-orbit--one"/><div className="offer-orbit offer-orbit--two"/><div className="offer-center"><span>VIDEO</span><Video size={27}/><span>ONLY</span></div><span className="offer-art-star">✳</span></div>
      </section>

      <section className="offer-empty-card" aria-live="polite">
        <div className="offer-empty-card__side"><div className="offer-empty-card__icon"><Video size={25} strokeWidth={1.6} /></div><StatusPill tone="amber" dot>Indisponible</StatusPill></div>
        <div className="offer-empty-card__main"><div className="eyebrow">PUBLICITÉS VIDÉO</div><h2>Aucun fournisseur approuvé ou connecté.</h2><p>Aucune publicité, redirection ou activité n’est lancée. Il n’y a ni compteur alimenté depuis le navigateur, ni rémunération garantie.</p><div className="offer-empty-card__tags"><span><Timer size={14}/> Aucune durée annoncée</span><span><Globe2 size={14}/> Éligibilité non confirmée</span></div></div>
        <div className="offer-empty-card__zero"><span>OFFRES</span><strong>0</strong><small>actives</small></div>
      </section>

      <section className="provider-evaluation panel">
        <div className="provider-evaluation__head"><div><div className="eyebrow">ÉTAPE DE VALIDATION</div><h2>Conditions avant toute activation.</h2><p>Un nom de fournisseur ou une liste d’étude n’est pas une intégration autorisée.</p></div><span className="provider-evaluation__icon"><ShieldCheck size={21}/></span></div>
        <div className="validation-checklist">{checks.map((check) => <div className="validation-check" key={check}><span><Check size={14}/></span><span>{check}</span><StatusPill tone="muted">À confirmer</StatusPill></div>)}</div>
        <div className="provider-evaluation__note"><AlertCircle size={16}/><span>Aucun fournisseur réel, revenu, événement ou paiement n’est configuré. Le code de persistance n’expose pas de callback public.</span></div>
      </section>

      <section className="panel video-only-note"><SectionHeading kicker="PÉRIMÈTRE PRODUIT" title="Pourquoi vidéo uniquement ?" description="Ce périmètre évite de mélanger des événements et des règles de rémunération différentes."/><p>Seule une publicité vidéo terminée et confirmée par un fournisseur autorisé pourra alimenter le classement. Les événements refusés, annulés ou déjà comptés ne créent pas de crédit.</p></section>
      <div className="dashboard-footnote"><CircleHelp size={15}/><span>Aucune offre n’est affichée parce qu’aucun partenaire ni callback de production n’est connecté.</span><span className="dashboard-footnote__link"><ArrowUpRight size={14}/> Aucune redirection automatique</span></div>
    </div>
  );
}

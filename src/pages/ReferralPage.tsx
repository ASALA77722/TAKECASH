import { CircleHelp, Copy, Gift, Handshake, Link2, ShieldAlert, Sparkles, Users, UserPlus } from 'lucide-react';
import { PageTitle, PreviewNotice, SectionHeading, StatusPill } from '../components/UI';

const proposedBonuses = [
  { milestone: 'Inscription seule', reward: 'Aucun bonus', detail: 'Aucune prime ne sera déclenchée par la création d’un compte.' },
  { milestone: 'Publicité vidéo validée', reward: 'À définir', detail: 'Un éventuel bonus reste hors périmètre et non configuré.' },
  { milestone: 'Filleuls actifs', reward: 'Non activé', detail: 'Aucun seuil, montant ou mécanisme de parrainage n’est en production.' },
];

export function ReferralPage() {
  return (
    <div className="page-stack">
      <PageTitle eyebrow="PARRAINAGE · UN SEUL NIVEAU" title="Grandir, sans spam." description="Un programme simple, déclenché uniquement par des activités partenaires réellement validées." action={<StatusPill tone="muted" dot>Non activé</StatusPill>} />
      <PreviewNotice />

      <section className="referral-hero">
        <div className="referral-hero__copy"><div className="referral-hero__tag"><Gift size={15}/> LE PARRAINAGE TAKECASH</div><h2>Partagez la découverte.<br/><em>Pas des promesses.</em></h2><p>Votre lien personnel sera créé côté serveur après la mise en place des comptes. Aucun lien ni code n’est disponible dans cet aperçu.</p><button type="button" className="button button--disabled referral-hero__button" disabled><Link2 size={16}/> Lien personnel indisponible</button><span className="referral-hero__footnote"><ShieldAlert size={14}/> Aucun bonus n’est actuellement actif ou dû.</span></div>
        <div className="referral-hero__visual" aria-hidden="true"><div className="referral-graphic referral-graphic--one"><Users size={25}/></div><div className="referral-graphic referral-graphic--two"><UserPlus size={21}/></div><div className="referral-graphic referral-graphic--three"><Sparkles size={18}/></div><div className="referral-graphic__core"><span>TAKE</span><strong>+</strong></div><div className="referral-graphic__line referral-graphic__line--one"/><div className="referral-graphic__line referral-graphic__line--two"/></div>
      </section>

      <section className="referral-stats-grid"><article className="referral-stat"><span className="referral-stat__icon"><Users size={17}/></span><span className="referral-stat__label">Invitations</span><strong>—</strong><small>aucun compte connecté</small></article><article className="referral-stat"><span className="referral-stat__icon"><UserPlus size={17}/></span><span className="referral-stat__label">Filleuls actifs</span><strong>—</strong><small>aucune activité validée</small></article><article className="referral-stat"><span className="referral-stat__icon"><Gift size={17}/></span><span className="referral-stat__label">Bonus en attente</span><strong>—</strong><small>programme non activé</small></article><article className="referral-stat"><span className="referral-stat__icon"><Sparkles size={17}/></span><span className="referral-stat__label">Bonus disponibles</span><strong>—</strong><small>programme non activé</small></article></section>

      <div className="referral-content-grid">
        <section className="panel referral-rules"><SectionHeading kicker="RÈGLES ENVISAGÉES" title="Récompenser l’activité réelle." description="Montants proposés dans le cahier des charges. Ils ne sont pas activés et restent à valider."/><div className="bonus-list">{proposedBonuses.map(({milestone,reward,detail},index)=><div className="bonus-row" key={milestone}><span className="bonus-row__index">0{index+1}</span><span className="bonus-row__copy"><strong>{milestone}</strong><small>{detail}</small></span><span className="bonus-row__amount">{reward}</span></div>)}</div><div className="referral-rules__footer"><Handshake size={16}/><span>Un seul niveau de parrainage. Pas de prime d’inscription seule.</span></div></section>
        <section className="referral-guard"><div className="referral-guard__icon"><ShieldAlert size={20}/></div><div className="eyebrow">PARTAGE RESPONSABLE</div><h2>Le naturel<br/>avant le volume.</h2><p>Le programme devra refuser l’auto-parrainage et les comptes artificiels, sans sanction automatique sur un signal incertain.</p><ul><li>Un seul niveau</li><li>Pas de bonus pour une inscription seule</li><li>Vérification et voie de contestation</li></ul></section>
      </div>
      <div className="dashboard-footnote"><CircleHelp size={15}/><span>Le lien de parrainage, les compteurs et les bonus ne sont pas générés ni stockés dans cette version.</span><span className="dashboard-footnote__link"><Copy size={14}/> Aucun code à copier</span></div>
    </div>
  );
}

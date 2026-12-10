import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  CircleDollarSign,
  Clock3,
  Eye,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Logo, ThemeToggle } from '../components/UI';

const steps = [
  { number: '01', icon: Eye, title: 'Une publicité vidéo', body: 'Seule une activité vidéo autorisée pourra être lancée ; aucune autre catégorie d’offre n’est proposée.' },
  { number: '02', icon: BadgeCheck, title: 'Une confirmation vérifiée', body: 'La vidéo ne comptera qu’après validation du fournisseur par le serveur et contrôle anti-rejeu.' },
  { number: '03', icon: ShieldCheck, title: 'Une revue humaine', body: 'L’objectif ouvre une période de contestation de 24 h. Une approbation humaine reste nécessaire.' },
];

const principles = [
  { icon: ShieldCheck, title: 'Pas de promesse floue', text: 'Un compteur, un revenu partenaire et des fonds disponibles sont des notions distinctes.' },
  { icon: LockKeyhole, title: 'La sécurité d’abord', text: 'La confirmation est réservée au serveur ; une empreinte ne remplace pas une signature vérifiée.' },
  { icon: CircleDollarSign, title: 'Aucun paiement simulé', text: 'Aucune récompense ne sera présentée comme financée sans trésorerie réellement disponible.' },
];

export function LandingPage() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';

  return (
    <div className="marketing-page">
      <header className="public-header">
        <div className="public-header__inner content-wrap">
          <Logo />
          <nav className="public-nav-links" aria-label="Navigation principale">
            <a href="#fonctionnement">Comment ça marche</a>
            <a href="#cycle">Règles du cycle</a>
            <a href="#transparence">Notre engagement</a>
            <a href="#partenaires">Intégration vidéo</a>
          </nav>
          <div className="public-header__actions"><ThemeToggle />{!syntheticPreview && <Link className="account-header-login" to="/compte?mode=login">Connexion</Link>}<Link className="button button--dark button--small" to="/app">Explorer l’aperçu <ArrowUpRight size={15} /></Link></div>
        </div>
      </header>

      <main>
        <section className="landing-hero content-wrap">
          <div className="landing-hero__copy">
            <div className="hero-kicker"><span className="live-dot" /> {syntheticPreview ? 'APERÇU PUBLIC · DONNÉES SYNTHÉTIQUES' : 'PLATEFORME EN PRÉ-LANCEMENT'}</div>
            <h1>Publicités vidéo.<br />Un classement.<br /><span>De la clarté.</span></h1>
            <p className="landing-hero__lead">{syntheticPreview ? 'Explorez l’interface TAKECASH sans compte. Les profils, rangs et compteurs visibles sont fictifs; aucune publicité ni opération financière réelle n’est active.' : 'Un aperçu pré-lancement centré sur une seule activité. Aucun fournisseur, événement vidéo ou paiement réel n’est connecté.'}</p>
            <div className="landing-hero__actions">
              <Link className="button button--lime" to="/app/gagner">Voir le périmètre vidéo <ArrowRight size={17} /></Link>
              <a className="text-link" href="#fonctionnement">Comment ça marche <ArrowDownRight size={15} /></a>
            </div>
            <div className="hero-footnote"><span className="hero-footnote__icon"><ShieldCheck size={15} /></span><span>Aucune offre rémunérée ni aucun paiement réel n’est activé pour le moment.</span></div>
          </div>

          <div className="landing-hero__visual" aria-label="Aperçu illustratif du portefeuille TAKECASH, sans données réelles">
            <div className="visual-orbit visual-orbit--one" />
            <div className="visual-orbit visual-orbit--two" />
            <div className="visual-sticker visual-sticker--top"><Sparkles size={17} /><span>Une seule activité.<br />Plus de clarté.</span></div>
            <div className="visual-sticker visual-sticker--side"><span className="sticker-dot" /> APERÇU · SANS DONNÉES</div>
            <div className="mock-wallet">
              <div className="mock-wallet__header"><div className="mock-wallet__brand"><span className="mock-wallet__mark"><Trophy size={18} /></span><span>TAKECASH</span></div><span className="mock-wallet__menu" aria-hidden="true">•••</span></div>
              <div className="mock-wallet__label">CLASSEMENT VIDÉO</div>
              <div className="mock-wallet__amount">— <span></span></div>
              <div className="mock-wallet__state"><span className="mock-wallet__state-dot" /> Aucun cycle réel ouvert</div>
              <div className="mock-wallet__divider" />
              <div className="mock-wallet__footer"><div><small>OBJECTIF PRÉVU</small><strong>1,5 M</strong></div><div><small>FOURNISSEUR</small><strong>0 connecté</strong></div><span className="mock-wallet__arrow"><ArrowUpRight size={17} /></span></div>
            </div>
            <div className="visual-coin" aria-hidden="true"><span>TC</span><i /></div>
            <div className="visual-note"><Clock3 size={14} /><span>Clair avant de commencer</span></div>
          </div>
        </section>

        <section className="value-strip content-wrap" aria-label="Principes TAKECASH">
          <div className="value-strip__lead"><span className="value-strip__mark"><Sparkles size={17} /></span><span>Une expérience pensée autour de la confiance.</span></div>
          <div className="value-strip__item"><span className="value-check">✓</span> Conditions visibles</div>
          <div className="value-strip__item"><span className="value-check">✓</span> Barème indicatif, non garanti</div>
          <div className="value-strip__item"><span className="value-check">✓</span> Aucun paiement simulé</div>
        </section>

        <section className="steps-section" id="fonctionnement">
          <div className="content-wrap">
            <div className="steps-section__heading">
              <div><div className="section-kicker section-kicker--light"><span /> SIMPLE, DU PREMIER CLIC AU SUIVI</div><h2>Une expérience qui<br /><em>ne laisse rien dans le flou.</em></h2></div>
              <p>Une activité unique, une validation côté serveur et une revue humaine avant toute clôture. Aucun fournisseur ni paiement n’est connecté.</p>
            </div>
            <div className="steps-grid">
              {steps.map(({ number, icon: Icon, title, body }) => <article className="step-card" key={number}><div className="step-card__top"><span className="step-card__number">{number}</span><span className="step-card__icon"><Icon size={20} strokeWidth={1.8} /></span></div><h3>{title}</h3><p>{body}</p><span className="step-card__line" /></article>)}
            </div>
            <div className="steps-disclaimer"><span className="steps-disclaimer__asterisk">*</span> Aucun gain n’est garanti. Le montant indicatif ne peut être annoncé qu’après financement vérifié et décision humaine.</div>
          </div>
        </section>

        <section className="cycle-brief content-wrap" id="cycle" aria-labelledby="cycle-brief-title">
          <div className="cycle-brief__heading">
            <div><div className="section-kicker"><span /> RÈGLES PRÉVUES · NON ACTIVÉES</div><h2 id="cycle-brief-title">Un cycle, trois repères.</h2></div>
            <p>Les chiffres ci-dessous décrivent le modèle paramétré, pas une activité en cours ni un financement acquis.</p>
          </div>
          <div className="cycle-brief__grid">
            <article className="cycle-brief__card cycle-brief__card--goal"><span className="cycle-brief__number">01</span><span className="cycle-brief__label">OBJECTIF PAR CYCLE</span><strong>1 500 000</strong><p>Publicités vidéo terminées et validées côté serveur.</p></article>
            <article className="cycle-brief__card"><span className="cycle-brief__number">02</span><span className="cycle-brief__label">GAGNANTS PRÉVUS</span><strong>100</strong><p>Les 100 participants distincts admissibles les mieux classés. Avec moins de 100 participants admissibles, aucun résultat final n’est produit.</p></article>
            <article className="cycle-brief__card cycle-brief__card--budget"><span className="cycle-brief__number">03</span><span className="cycle-brief__label">ENVELOPPE INDICATIVE</span><strong>3 465 €</strong><p>Total du barème, non financé et non dû à ce stade.</p></article>
          </div>
          <div className="cycle-brief__gate" role="note"><span className="cycle-brief__gate-icon"><LockKeyhole size={17} /></span><p><strong>Pas de cycle sans financement intégral.</strong> Les fonds doivent être disponibles, vérifiés et réservés avant l’ouverture. Aucun financement réel n’est vérifié aujourd’hui : aucune récompense n’est disponible et aucun paiement n’est activé. Le barème reste indicatif; toute attribution dépendra de la clôture et des contrôles.</p><span className="cycle-brief__status">AUCUN CYCLE RÉEL ACTIF</span></div>
        </section>

        <section className="promise-section content-wrap" id="transparence">
          <div className="promise-section__visual">
            <div className="promise-graphic">
              <div className="promise-graphic__ring promise-graphic__ring--outer" />
              <div className="promise-graphic__ring promise-graphic__ring--inner" />
              <div className="promise-graphic__center"><ShieldCheck size={36} strokeWidth={1.5} /></div>
              <span className="promise-tag promise-tag--one">Aucune conversion<br />en double</span>
              <span className="promise-tag promise-tag--two">Un historique<br />traçable</span>
              <span className="promise-graphic__spark promise-graphic__spark--one">✳</span>
              <span className="promise-graphic__spark promise-graphic__spark--two">✳</span>
            </div>
          </div>
          <div className="promise-section__copy">
            <div className="section-kicker"><span /> L’ENGAGEMENT TAKECASH</div>
            <h2>La confiance<br />se construit <em>dans les détails.</em></h2>
            <p>Une publicité vidéo autorisée. Une validation reçue et contrôlée côté serveur. Un journal append-only pour les états et corrections. C’est le socle préparé avant toute ouverture.</p>
            <ul className="promise-list">{principles.map(({ icon: Icon, title, text }) => <li key={title}><span className="promise-list__icon"><Icon size={17} /></span><span><strong>{title}</strong><small>{text}</small></span></li>)}</ul>
            <Link className="text-link text-link--dark" to="/app">Voir l’aperçu du produit <ArrowUpRight size={15} /></Link>
          </div>
        </section>

        <section className="partner-section" id="partenaires">
          <div className="content-wrap">
            <div className="partner-section__head"><div><div className="section-kicker"><span /> INTÉGRATION VIDÉO EN PRÉPARATION</div><h2>Pas de fournisseur<br /><em>sans validation.</em></h2></div><p>Aucun nom de partenaire n’est présenté comme candidat ou approuvé. Le catalogue reste fermé tant que les autorisations, contrats et tests techniques ne sont pas documentés.</p></div>
            <div className="partner-name-grid"><div className="partner-name"><span className="partner-name__mark partner-name__mark--0">01</span><span className="partner-name__text"><strong>Autorisation</strong><small>Trafic récompensé à confirmer</small></span><span className="partner-name__status" title="À confirmer"><span /> À faire</span></div><div className="partner-name"><span className="partner-name__mark partner-name__mark--1">02</span><span className="partner-name__text"><strong>Callback sécurisé</strong><small>Signature côté serveur requise</small></span><span className="partner-name__status" title="Non connecté"><span /> À faire</span></div><div className="partner-name"><span className="partner-name__mark partner-name__mark--2">03</span><span className="partner-name__text"><strong>Rapprochement</strong><small>Revenus réels par étape et devise</small></span><span className="partner-name__status" title="Non connecté"><span /> À faire</span></div></div>
            <div className="partner-note"><ShieldCheck size={16} /> Aucun fournisseur, callback public ou paiement n’est intégré à ce stade.</div>
          </div>
        </section>

        <section className="final-cta content-wrap">
          <div className="final-cta__panel"><div className="final-cta__ornament" aria-hidden="true"><span /><span /><span /></div><div className="final-cta__copy"><div className="section-kicker section-kicker--light"><span /> TAKECASH · APERÇU PRODUIT</div><h2>Un classement plus clair.<br /><em>Une prochaine étape à la fois.</em></h2><p>Découvrez l’interface vidéo en cours de construction. Aucun compte, événement ou mouvement financier n’est créé depuis cet aperçu.</p><Link className="button button--lime" to="/app">Entrer dans l’aperçu <ArrowRight size={17} /></Link></div><div className="final-cta__seal"><span>FAIT AVEC</span><strong>CLARTÉ</strong><span>ET MESURE</span><Sparkles size={19} /></div></div>
        </section>
      </main>

      <footer className="public-footer content-wrap">
        <div className="public-footer__top"><div><Logo /><p>Publicités vidéo, classement, transparence.</p></div><div className="public-footer__links"><a href="#fonctionnement">Fonctionnement</a><a href="#transparence">Transparence</a><Link to="/confidentialite">Confidentialité</Link><Link to="/app/assistance">Aide</Link>{!syntheticPreview && <Link to="/admin">Aperçu administration</Link>}</div><div className="footer-social"><span>PROTOTYPE EN COURS</span><span>OPÉRATIONS NON ACTIVÉES</span></div></div>
        <div className="public-footer__bottom"><span>© 2026 TAKECASH · Tous droits réservés.</span><span>Prototype de pré-lancement · offres, comptes et paiements réels non activés.</span><span className="footer-legal-note">Documents juridiques à valider avant ouverture.</span></div>
      </footer>
    </div>
  );
}

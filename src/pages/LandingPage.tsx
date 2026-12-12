import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  CalendarClock,
  CircleDollarSign,
  Gift,
  Home,
  LockKeyhole,
  Menu,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserRound,
  Video,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { AssistantShortcut, useLocalAssistant } from '../components/LocalAssistant';
import { LandingLeaderboardPreview } from '../components/LandingLeaderboardPreview';
import { OrbitalScene } from '../components/OrbitalScene';
import { VideoPlayerSurface } from '../components/VideoPlayerSurface';
import { Logo, ThemeToggle } from '../components/UI';
import { providers } from '../data/providers';

export function LandingPage() {
  const openAssistant = useLocalAssistant();
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';
  const providerCount = providers.length;
  const providerStatus = providerCount === 0
    ? 'Aucun fournisseur public connecté.'
    : `${providerCount} fournisseur${providerCount === 1 ? '' : 's'} enregistré${providerCount === 1 ? '' : 's'}; disponibilité non communiquée.`;

  return (
    <div className="takecash-landing audit-landing premium-home">
      <div className="tc-home-atmosphere" aria-hidden="true" />
      <header className="tc-home-header audit-home-header premium-home-header">
        <div className="tc-home-brand">
          <Logo light />
          <span className="tc-home-brand__descriptor">PUBLICITÉS · VALIDATION CÔTÉ SERVEUR</span>
        </div>
        <nav className="tc-home-header__links" aria-label="Navigation principale">
          <a href="#fonctionnement">Fonctionnement</a>
          <Link to="/app/classement">Classement</Link>
          <Link to="/app/recompenses">Récompenses</Link>
        </nav>
        <div className="tc-home-header__actions">
          {!syntheticPreview && <Link className="tc-home-login" to="/compte?mode=login">Connexion</Link>}
          <AssistantShortcut label="Aide" />
          <ThemeToggle />
          <Link className="tc-home-profile" to="/app/profil" aria-label="Ouvrir les préférences" title="Préférences"><UserRound size={18} aria-hidden="true" /></Link>
        </div>
      </header>

      <main className="tc-home-main audit-home-main premium-home-main">
        <section className="audit-hero premium-hero" aria-labelledby="premium-hero-title">
          <div className="audit-hero__copy premium-hero__copy">
            <span className="audit-kicker premium-kicker"><i aria-hidden="true" /> UNE EXPÉRIENCE DE RÉCOMPENSES, SANS PROMESSE FLOUE</span>
            <h1 id="premium-hero-title"><span>REGARDE.</span><span>GAGNE.</span><em>PROFITE.</em></h1>
            <p>Regarde les offres disponibles. Le visionnage ne compte qu’après confirmation du fournisseur, puis le contrôle du serveur.</p>
          </div>

          <div className="premium-hero__availability" role="status">
            <span className="premium-hero__availability-dot" aria-hidden="true" />
            <span><strong>Disponibilité non communiquée</strong><small>{providerStatus}</small></span>
            <LockKeyhole size={15} aria-hidden="true" />
          </div>

          <div className="premium-hero__actions">
            <a className="premium-button premium-button--primary" href="#catalogue">Consulter les vidéos <ArrowDown size={16} aria-hidden="true" /></a>
            <a className="premium-button premium-button--secondary" href="#fonctionnement">Comprendre le parcours <ArrowRight size={16} aria-hidden="true" /></a>
          </div>

          <div className="audit-hero__visual premium-hero__visual" role="img" aria-label="Composition décorative tridimensionnelle de coffrets cadeaux et pièces dorées. Aucun objet représenté n’a de valeur de paiement.">
            <OrbitalScene variant="landing" composition="rewards" className="audit-hero__scene premium-hero__scene" />
            <span className="premium-hero__visual-label"><span>OBJETS DE RÉCOMPENSE</span><span>RENDU THREE.JS</span></span>
            <span className="audit-hero__visual-orbit-note audit-hero__visual-orbit-note--top"><Sparkles size={14} aria-hidden="true" /> Offre à confirmer</span>
            <span className="audit-hero__visual-orbit-note audit-hero__visual-orbit-note--bottom"><BadgeCheck size={14} aria-hidden="true" /> Validation serveur</span>
          </div>

          <p className="premium-hero__fineprint"><ShieldCheck size={15} aria-hidden="true" /> « Gagne » n’est pas une garantie : offres, validation et éventuelles récompenses dépendent de confirmations réelles.</p>
          <div className="audit-hero__trust premium-hero__trust"><ShieldCheck size={16} aria-hidden="true" /><span>Une pub, <strong>si disponible.</strong> Une validation. Jamais une animation ou un clic.</span></div>
        </section>

        <section className="premium-rewards-section" id="recompenses" aria-labelledby="premium-rewards-title">
          <div className="premium-section-heading">
            <div>
              <span className="premium-section-kicker"><Gift size={14} aria-hidden="true" /> RÉCOMPENSES · SOUS CONDITIONS</span>
              <h2 id="premium-rewards-title">Du concret, à chaque étape.</h2>
              <p>Un parcours clair avant toute activité. Aucune offre, récompense ou somme n’est supposée.</p>
            </div>
            <Link className="premium-text-link" to="/app/recompenses">Lire les conditions <ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
          <div className="premium-rewards-grid">
            <article className="premium-reward-card">
              <span className="premium-reward-card__index">01</span>
              <span className="premium-reward-card__icon"><Video size={19} aria-hidden="true" /></span>
              <h3>Offre confirmée</h3>
              <p>Une publicité ne s’affiche que si un fournisseur en confirme réellement la disponibilité.</p>
              <span className="premium-reward-card__status"><i aria-hidden="true" /> Offre à confirmer</span>
            </article>
            <article className="premium-reward-card">
              <span className="premium-reward-card__index">02</span>
              <span className="premium-reward-card__icon"><ShieldCheck size={19} aria-hidden="true" /></span>
              <h3>Activité vérifiée</h3>
              <p>La lecture seule ne suffit pas : la confirmation fournisseur puis le contrôle serveur font foi.</p>
              <span className="premium-reward-card__status"><i aria-hidden="true" /> Validation serveur</span>
            </article>
            <article className="premium-reward-card">
              <span className="premium-reward-card__index">03</span>
              <span className="premium-reward-card__icon"><CircleDollarSign size={19} aria-hidden="true" /></span>
              <h3>Récompense conditionnelle</h3>
              <p>Tout barème reste indicatif, non financé, non dû et non retirable tant que les conditions ne sont pas réunies.</p>
              <Link to="/app/recompenses">Détails des conditions <ArrowRight size={14} aria-hidden="true" /></Link>
            </article>
          </div>
        </section>

        <section className="audit-flow premium-flow" id="fonctionnement" aria-labelledby="audit-flow-title">
          <div className="audit-section-heading audit-section-heading--compact premium-section-heading">
            <div><span className="audit-kicker premium-section-kicker">DU FOURNISSEUR AU SERVEUR</span><h2 id="audit-flow-title">Trois étapes. Une seule validation.</h2></div>
          </div>
          <ol className="audit-flow__steps premium-flow__steps">
            <li><span className="audit-flow__number">01</span><span className="audit-flow__icon"><Video size={19} aria-hidden="true" /></span><h3>Une annonce disponible</h3><p>Une offre n’apparaît qu’après confirmation d’une source publicitaire réelle.</p></li>
            <li><span className="audit-flow__number">02</span><span className="audit-flow__icon"><ArrowUpRight size={19} aria-hidden="true" /></span><h3>Un visionnage transmis</h3><p>La lecture seule ne suffit pas : le retour du fournisseur doit être reçu.</p></li>
            <li><span className="audit-flow__number">03</span><span className="audit-flow__icon"><BadgeCheck size={19} aria-hidden="true" /></span><h3>Une validation serveur</h3><p>Seule une confirmation contrôlée côté serveur peut compter une activité.</p></li>
          </ol>
        </section>

        <section className="audit-catalog premium-catalog" id="catalogue" aria-labelledby="audit-catalog-title">
          <div className="audit-section-heading premium-section-heading">
            <div><span className="audit-kicker premium-section-kicker">ICI, L’ÉTAT RÉEL DES OFFRES</span><h2 id="audit-catalog-title">Catalogue publicitaire</h2><p>Les annonces ne s’affichent que si une source réelle les confirme.</p></div>
            <span className="audit-catalog__status"><i aria-hidden="true" /> {providerCount} fournisseur{providerCount === 1 ? '' : 's'} connecté{providerCount === 1 ? '' : 's'}</span>
          </div>
          <VideoPlayerSurface availability="unknown" providerCount={providerCount} onAsk={openAssistant} />
          <div className="audit-catalog__footnote"><LockKeyhole size={14} aria-hidden="true" /><span>Aucun lecteur publicitaire n’est branché ici; aucun contenu de démonstration ne remplace une offre.</span></div>
        </section>

        <LandingLeaderboardPreview />

        <aside className="audit-reward-note premium-reward-note" aria-label="Information sur les récompenses">
          <span className="audit-reward-note__icon"><Gift size={17} aria-hidden="true" /></span>
          <p>Tout barème affiché reste <strong>indicatif, non financé, non dû et non retirable</strong>.</p>
          <Link to="/app/recompenses">Voir les conditions <ArrowRight size={14} aria-hidden="true" /></Link>
        </aside>

        <footer className="tc-home-footer audit-home-footer premium-home-footer">
          <Logo compact light />
          <span>Aucune offre, activité ou récompense n’est supposée.</span>
          <div><Link to="/confidentialite">Confidentialité</Link><Link to="/app/assistance">Aide</Link><Link to="/app">Espace membre <ArrowRight size={14} aria-hidden="true" /></Link></div>
          <small><CalendarClock size={14} aria-hidden="true" /> Disponibilité et validation dépendent des réponses réellement reçues.</small>
        </footer>
      </main>

      <nav className="tc-home-bottom-nav audit-bottom-nav premium-bottom-nav" aria-label="Navigation rapide">
        <Link className="is-active" to="/" aria-current="page"><Home size={19} aria-hidden="true" /><span>Accueil</span></Link>
        <Link to="/app/gagner"><Video size={19} aria-hidden="true" /><span>Vidéos</span></Link>
        <Link to="/app/classement"><Trophy size={19} aria-hidden="true" /><span>Classement</span></Link>
        <details className="audit-home-more premium-home-more">
          <summary aria-label="Ouvrir Plus"><Menu size={19} aria-hidden="true" /><span>Plus</span></summary>
          <div className="audit-home-more__panel">
            <Link to="/app/recompenses"><Gift size={16} aria-hidden="true" /> Récompenses</Link>
            <Link to="/app/profil"><UserRound size={16} aria-hidden="true" /> Préférences</Link>
            <Link to="/app/assistance"><ShieldCheck size={16} aria-hidden="true" /> Aide</Link>
          </div>
        </details>
      </nav>
    </div>
  );
}

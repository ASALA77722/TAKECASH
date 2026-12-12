import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  CalendarClock,
  Gift,
  Home,
  LockKeyhole,
  Menu,
  ShieldCheck,
  Trophy,
  UserRound,
  Video,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { AssistantShortcut, useLocalAssistant } from '../components/LocalAssistant';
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
    <div className="takecash-landing audit-landing">
      <div className="tc-home-atmosphere" aria-hidden="true" />
      <header className="tc-home-header audit-home-header">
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

      <main className="tc-home-main audit-home-main">
        <section className="audit-hero" aria-labelledby="audit-hero-title">
          <div className="audit-hero__copy">
            <span className="audit-kicker"><i aria-hidden="true" /> LE PARCOURS, SANS PROMESSE FLOUE</span>
            <h1 id="audit-hero-title">Une pub réelle.<br /><span>Un visionnage.</span><br /><em>Une validation.</em></h1>
            <p>Le visionnage ne compte qu’après la confirmation du fournisseur, puis le contrôle du serveur. Sans offre réellement disponible, aucun bouton de lecture ni gain n’est activé.</p>
            <div className="audit-hero__actions">
              <a className="audit-primary-action" href="#catalogue">Consulter le catalogue <ArrowDown size={17} aria-hidden="true" /></a>
              <Link className="audit-secondary-action" to="/app/gagner">Ouvrir l’état des vidéos <ArrowRight size={16} aria-hidden="true" /></Link>
            </div>
            <div className="audit-availability" role="status">
              <span className="audit-availability__dot" aria-hidden="true" />
              <span><strong>Disponibilité non communiquée</strong><small>{providerStatus}</small></span>
              <LockKeyhole size={15} aria-hidden="true" />
            </div>
          </div>

          <div className="audit-hero__visual" aria-label="Symbole Play tridimensionnel entouré de trois orbites animées">
            <OrbitalScene variant="landing" className="audit-hero__scene" />
            <span className="audit-hero__visual-label"><span>TC / 3D SIGNAL</span><span>SCÈNE INTERACTIVE</span></span>
            <span className="audit-hero__visual-orbit-note audit-hero__visual-orbit-note--top"><Video size={14} aria-hidden="true" /> Offre réelle</span>
            <span className="audit-hero__visual-orbit-note audit-hero__visual-orbit-note--bottom"><BadgeCheck size={14} aria-hidden="true" /> Validation serveur</span>
          </div>

          <div className="audit-hero__trust"><ShieldCheck size={16} aria-hidden="true" /><span>Une animation ou un clic ne peut jamais valider un visionnage.</span></div>
        </section>

        <section className="audit-catalog" id="catalogue" aria-labelledby="audit-catalog-title">
          <div className="audit-section-heading">
            <div><span className="audit-kicker">ICI, L’ÉTAT RÉEL DES OFFRES</span><h2 id="audit-catalog-title">Catalogue publicitaire</h2><p>Les annonces ne s’affichent que si une source réelle les confirme.</p></div>
            <span className="audit-catalog__status"><i aria-hidden="true" /> {providerCount} fournisseur{providerCount === 1 ? '' : 's'} connecté{providerCount === 1 ? '' : 's'}</span>
          </div>
          <VideoPlayerSurface availability="unknown" providerCount={providerCount} onAsk={openAssistant} />
          <div className="audit-catalog__footnote"><LockKeyhole size={14} aria-hidden="true" /><span>Aucun lecteur publicitaire n’est branché ici; aucun contenu de démonstration ne remplace une offre.</span></div>
        </section>

        <section className="audit-flow" id="fonctionnement" aria-labelledby="audit-flow-title">
          <div className="audit-section-heading audit-section-heading--compact">
            <div><span className="audit-kicker">DU FOURNISSEUR AU SERVEUR</span><h2 id="audit-flow-title">Trois étapes, trois états distincts.</h2></div>
          </div>
          <ol className="audit-flow__steps">
            <li><span className="audit-flow__number">01</span><span className="audit-flow__icon"><Video size={19} aria-hidden="true" /></span><h3>Une annonce disponible</h3><p>Une offre n’apparaît qu’après confirmation d’une source publicitaire réelle.</p></li>
            <li><span className="audit-flow__number">02</span><span className="audit-flow__icon"><ArrowUpRight size={19} aria-hidden="true" /></span><h3>Un visionnage transmis</h3><p>La lecture seule ne suffit pas : le retour du fournisseur doit être reçu.</p></li>
            <li><span className="audit-flow__number">03</span><span className="audit-flow__icon"><BadgeCheck size={19} aria-hidden="true" /></span><h3>Une validation serveur</h3><p>Seule une confirmation contrôlée côté serveur peut compter une activité.</p></li>
          </ol>
        </section>

        <aside className="audit-reward-note" aria-label="Information sur les récompenses">
          <span className="audit-reward-note__icon"><Gift size={17} aria-hidden="true" /></span>
          <p>Tout barème affiché reste <strong>indicatif, non financé, non dû et non retirable</strong>.</p>
          <Link to="/app/recompenses">Voir les conditions <ArrowRight size={14} aria-hidden="true" /></Link>
        </aside>

        <footer className="tc-home-footer audit-home-footer">
          <Logo compact light />
          <span>Aucune offre, activité ou récompense n’est supposée.</span>
          <div><Link to="/confidentialite">Confidentialité</Link><Link to="/app/assistance">Aide</Link><Link to="/app">Espace membre <ArrowRight size={14} aria-hidden="true" /></Link></div>
          <small><CalendarClock size={14} aria-hidden="true" /> Disponibilité et validation dépendent des réponses réellement reçues.</small>
        </footer>
      </main>

      <nav className="tc-home-bottom-nav audit-bottom-nav" aria-label="Navigation rapide">
        <Link className="is-active" to="/" aria-current="page"><Home size={19} aria-hidden="true" /><span>Accueil</span></Link>
        <Link to="/app/gagner"><Video size={19} aria-hidden="true" /><span>Vidéos</span></Link>
        <Link to="/app/classement"><Trophy size={19} aria-hidden="true" /><span>Classement</span></Link>
        <details className="audit-home-more">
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

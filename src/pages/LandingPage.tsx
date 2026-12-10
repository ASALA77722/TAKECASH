import { ArrowRight, ArrowUpRight, BadgeCheck, CircleAlert, LockKeyhole, ShieldCheck, Video } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Logo, ThemeToggle } from '../components/UI';

const steps = [
  { number: '01', title: 'Une vidéo', description: 'Un seul parcours, sans catalogue confus.' },
  { number: '02', title: 'Une validation serveur', description: 'Seuls les événements vérifiés peuvent compter.' },
  { number: '03', title: 'Une revue claire', description: 'Les conditions restent visibles avant toute décision.' },
];

export function LandingPage() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';

  return (
    <div className="redesign-landing marketing-page">
      <header className="redesign-public-header">
        <div className="redesign-public-header__inner">
          <Logo />
          <div className="redesign-public-header__actions">
            <ThemeToggle />
            {!syntheticPreview && <Link className="redesign-login-link" to="/compte?mode=login">Connexion</Link>}
            <Link className="button button--lime" to="/app">Explorer l’aperçu <ArrowRight size={16} /></Link>
          </div>
        </div>
      </header>

      <main>
        <section className="redesign-landing-hero">
          <div className="redesign-landing-hero__copy">
            <span className="redesign-landing-kicker"><span /> {syntheticPreview ? 'APERÇU PUBLIC · DONNÉES SYNTHÉTIQUES' : 'TAKECASH · PRÉ-LANCEMENT'}</span>
            <h1>La vidéo<br />au centre.<br /><em>La confiance d’abord.</em></h1>
            <p>{syntheticPreview
              ? 'Découvre une interface de démonstration. Profils, rangs et compteurs sont fictifs; aucune publicité, aucun compte et aucun paiement réel ne sont actifs.'
              : 'Une expérience simple pour suivre les vidéos, la progression et le classement — sans fournisseur ni paiement actif à ce stade.'}</p>
            <div className="redesign-landing-hero__actions">
              <Link className="button button--lime" to="/app">Explorer l’aperçu <ArrowRight size={17} /></Link>
              <Link className="redesign-landing-text-link" to="/app/gagner">Découvrir Vidéos <ArrowUpRight size={15} /></Link>
            </div>
            <div className="redesign-landing-assurance"><ShieldCheck size={15} /><span>Aucune publicité rémunérée ni récompense présentée comme disponible.</span></div>
          </div>

          <div className="redesign-landing-visual" aria-label="Lecteur vidéo TAKECASH, aucun fournisseur connecté">
            <div className="redesign-landing-visual__orbit redesign-landing-visual__orbit--one" aria-hidden="true" />
            <div className="redesign-landing-visual__orbit redesign-landing-visual__orbit--two" aria-hidden="true" />
            <div className="redesign-landing-visual__scanline" aria-hidden="true" />
            <div className="redesign-landing-visual__top"><span><span /> TAKECASH / VIDEO</span><span>01 — PREVIEW</span></div>
            <div className="redesign-landing-visual__center">
              <span className="redesign-landing-visual__icon"><Video size={27} /></span>
              <span className="redesign-landing-visual__state"><CircleAlert size={13} /> FLUX NON CONNECTÉ</span>
              <strong>Aucune vidéo<br />à lancer.</strong>
              <small>Aucun contenu publicitaire n’est simulé.</small>
            </div>
            <div className="redesign-landing-visual__bottom"><span><LockKeyhole size={13} /> LECTURE DÉSACTIVÉE</span><span>0 FOURNISSEUR</span></div>
          </div>
        </section>

        <section className="redesign-proof-row" aria-label="Principes du produit">
          <div><span className="redesign-proof-row__icon"><BadgeCheck size={16} /></span><span><strong>Une activité</strong><small>Vidéos uniquement</small></span></div>
          <div><span className="redesign-proof-row__icon"><ShieldCheck size={16} /></span><span><strong>Traçabilité</strong><small>Validation côté serveur</small></span></div>
          <div><span className="redesign-proof-row__icon"><LockKeyhole size={16} /></span><span><strong>Pas de promesse</strong><small>Pas de paiement actif</small></span></div>
        </section>

        <section className="redesign-steps-section" id="fonctionnement">
          <div className="redesign-section-heading"><span className="redesign-landing-kicker"><span /> SIMPLE PAR DESIGN</span><h2>Une prochaine étape<br /><em>à la fois.</em></h2></div>
          <div className="redesign-steps-grid">{steps.map((step) => <article className="redesign-step-card" key={step.number}><span>{step.number}</span><div><h3>{step.title}</h3><p>{step.description}</p></div><ArrowUpRight size={16} /></article>)}</div>
        </section>

        <section className="redesign-trust-note" id="transparence">
          <span className="redesign-trust-note__icon"><ShieldCheck size={19} /></span>
          <div><strong>La transparence fait partie du produit.</strong><p>Un compteur n’est pas un revenu, un barème n’est pas un solde et aucun paiement n’est activé.</p></div>
          <Link to="/confidentialite">Confidentialité <ArrowUpRight size={14} /></Link>
        </section>
      </main>

      <footer className="redesign-landing-footer"><Logo compact /><span>TAKECASH · APERÇU {syntheticPreview ? 'SYNTHÉTIQUE' : 'PRÉ-LANCEMENT'}</span><span>Les offres, comptes et paiements réels ne sont pas activés.</span></footer>
    </div>
  );
}

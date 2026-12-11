import { ArrowRight, ShieldCheck, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { DiscoveryGuide } from '../components/DiscoveryGuide';
import { AssistantShortcut } from '../components/LocalAssistant';
import { OrbitalScene } from '../components/OrbitalScene';
import { Logo, ThemeToggle } from '../components/UI';

export function LandingPage() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';

  return (
    <div className="discovery-landing marketing-page landing-orbital-world">
      <header className="discovery-public-header">
        <Logo />
        <div className="discovery-public-header__actions">
          <span className="discovery-public-header__status"><i aria-hidden="true" /> {syntheticPreview ? 'APERÇU PUBLIC · SYNTHÉTIQUE' : 'PRÉ-LANCEMENT'}</span>
          <AssistantShortcut label="Aide" />
          <ThemeToggle />
          <Link className="button button--light discovery-public-header__direct" to="/app" aria-label="Explorer TAKECASH sans le parcours guidé">Explorer sans le parcours <ArrowRight size={15} /></Link>
        </div>
      </header>

      <main className="discovery-landing__main landing-orbital-main">
        <section className="landing-orbit-hero" aria-labelledby="landing-orbit-title">
          <OrbitalScene variant="landing" />
          <div className="landing-orbit-hero__copy">
            <span className="landing-orbit-hero__eyebrow"><Sparkles size={16} aria-hidden="true" /> TAKECASH · UNE EXPÉRIENCE PLUS CLAIRE</span>
            <h1 id="landing-orbit-title">La transparence, au centre de tout.</h1>
            <p>Un parcours guidé, des règles visibles et des données clairement distinguées. Explorez à votre rythme, sans compteur décoratif ni promesse de paiement.</p>
            <div className="landing-orbit-hero__actions">
              <Link className="button button--lime" to="/app">Explorer l’espace membre <ArrowRight size={18} /></Link>
              <a className="button button--light" href="#parcours-decouverte">Lancer le parcours guidé</a>
            </div>
            <div className="landing-orbit-hero__signals" aria-label="Principes TAKECASH">
              <span><i /> Suivi côté serveur</span><span><i /> Aucune activité simulée</span>
            </div>
          </div>
          <div className="landing-orbit-hero__visual" aria-hidden="true">
            <span className="landing-orbit-hero__coordinate">TC / ORBITAL FIELD · 01</span>
            <div className="landing-orbit-hero__floating-card landing-orbit-hero__floating-card--one"><span>PRINCIPE</span><strong>Clarté avant tout</strong></div>
            <div className="landing-orbit-hero__floating-card landing-orbit-hero__floating-card--two"><span>DONNÉES</span><strong>Servies, jamais déduites</strong></div>
            <span className="landing-orbit-hero__axis">N° 01 · ESPACE DE DÉCOUVERTE</span>
          </div>
        </section>

        <section className="landing-discovery-section" id="parcours-decouverte" aria-labelledby="landing-discovery-title">
          <div className="discovery-landing__eyebrow" id="landing-discovery-title"><span aria-hidden="true" /> PLATEFORME TAKECASH · DÉCOUVERTE INTERACTIVE</div>
          <DiscoveryGuide />
          <div className="discovery-integrity-strip" role="note">
            <span><ShieldCheck size={16} /> Aucune publicité ni aucun visionnage rémunéré simulé.</span>
            <span>Barème indicatif · aucun paiement réel activé</span>
            <Link to="/confidentialite">Confidentialité <ArrowRight size={13} /></Link>
          </div>
        </section>
      </main>

      <footer className="discovery-landing__footer"><Logo compact /><span>{syntheticPreview ? 'Les rangs visibles dans l’aperçu sont synthétiques.' : 'Aucun fournisseur publicitaire n’est connecté.'}</span><span>TAKECASH · ÉTAT DE PRÉ-LANCEMENT</span></footer>
    </div>
  );
}

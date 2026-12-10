import { ArrowRight, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { DiscoveryGuide } from '../components/DiscoveryGuide';
import { Logo, ThemeToggle } from '../components/UI';

export function LandingPage() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';

  return (
    <div className="discovery-landing marketing-page">
      <header className="discovery-public-header">
        <Logo />
        <div className="discovery-public-header__actions">
          <span className="discovery-public-header__status"><i aria-hidden="true" /> {syntheticPreview ? 'APERÇU PUBLIC · SYNTHÉTIQUE' : 'PRÉ-LANCEMENT'}</span>
          <ThemeToggle />
          <Link className="button button--light discovery-public-header__direct" to="/app">Explorer sans le parcours <ArrowRight size={15} /></Link>
        </div>
      </header>

      <main className="discovery-landing__main">
        <div className="discovery-landing__eyebrow"><span aria-hidden="true" /> PLATEFORME TAKECASH · DÉCOUVERTE INTERACTIVE</div>
        <DiscoveryGuide />
        <div className="discovery-integrity-strip" role="note">
          <span><ShieldCheck size={16} /> Aucune publicité ni aucun visionnage rémunéré simulé.</span>
          <span>Barème indicatif · aucun paiement réel activé</span>
          <Link to="/confidentialite">Confidentialité <ArrowRight size={13} /></Link>
        </div>
      </main>

      <footer className="discovery-landing__footer"><Logo compact /><span>{syntheticPreview ? 'Les rangs visibles dans l’aperçu sont synthétiques.' : 'Aucun fournisseur publicitaire n’est connecté.'}</span><span>TAKECASH · ÉTAT DE PRÉ-LANCEMENT</span></footer>
    </div>
  );
}

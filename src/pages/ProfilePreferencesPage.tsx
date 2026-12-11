import { Monitor } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AppearancePreferencesPanel } from '../components/AppearancePreferencesPanel';
import { OrbitalScene } from '../components/OrbitalScene';
import { PageTitle, StatusPill } from '../components/UI';

export function ProfilePreferencesPage() {
  return (
    <div className="profile-preferences-page">
      <section className="profile-orbit-hero" aria-label="Espace de réglages de l’appareil">
        <OrbitalScene variant="profile" />
        <span className="profile-orbit-hero__signal">INTERFACE LOCALE · CONTRÔLES UTILISATEUR</span>
        <p>Un espace personnel, réglé pour vous. Vos préférences restent sur cet appareil.</p>
        <span className="profile-orbit-hero__chip"><Monitor size={15} /> APPAREIL UNIQUEMENT</span>
      </section>
      <PageTitle
        eyebrow="PROFIL · APPAREIL UNIQUEMENT"
        title="Vos préférences d’interface"
        description="Aucun compte n’est nécessaire : ces choix restent dans le stockage local de ce navigateur."
        action={<StatusPill tone="muted" dot>Local · sans compte</StatusPill>}
      />

      <section className="profile-preferences-note" role="note">
        <span className="profile-preferences-note__icon"><Monitor size={18} /></span>
        <div><strong>Pas de profil TAKECASH connecté dans cet aperçu.</strong><p>Aucune identité, adresse e-mail ou préférence personnelle n’est envoyée au serveur. L’inscription et les paramètres de compte restent désactivés.</p></div>
      </section>

      <AppearancePreferencesPanel />

      <Link className="profile-disabled-link" to="/app/parametres">Voir pourquoi les paramètres de compte sont désactivés <span aria-hidden="true">→</span></Link>
    </div>
  );
}

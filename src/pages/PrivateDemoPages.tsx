import { LockKeyhole, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageTitle, StatusPill } from '../components/UI';

type DisabledFeature = 'account' | 'settings' | 'admin';

const disabledCopy: Record<DisabledFeature, { title: string; description: string }> = {
  account: {
    title: 'Les comptes TAKECASH ne sont pas activés.',
    description: 'La connexion Cloudflare Access autorise seulement l’accès à cette démo. Elle ne crée pas de compte TAKECASH.',
  },
  settings: {
    title: 'Les paramètres de compte sont désactivés.',
    description: 'Aucun e-mail, mot de passe, session membre, MFA ou droit sur des données réelles ne peut être modifié depuis cette démo.',
  },
  admin: {
    title: 'La console d’administration est désactivée.',
    description: 'Cette démo ne contient aucun compte administrateur ni API d’administration.',
  },
};

export function PrivateDemoUnavailablePage({
  feature,
  standalone = false,
}: {
  feature: DisabledFeature;
  standalone?: boolean;
}) {
  const copy = disabledCopy[feature];

  return (
    <div className={standalone ? 'private-demo-standalone' : 'page-stack'}>
      <PageTitle
        eyebrow="FONCTION DÉSACTIVÉE · DÉMO PRIVÉE"
        title={copy.title}
        description={copy.description}
        action={<StatusPill tone="muted" dot>Lecture seule</StatusPill>}
      />
      <section className="surface private-demo-notice" role="note">
        <span className="private-demo-notice__icon"><LockKeyhole size={20} /></span>
        <div>
          <strong>Seules les données synthétiques sont disponibles.</strong>
          <p>Aucune inscription, action de sécurité, opération financière ou action d’administration n’est exécutée.</p>
        </div>
        <Link className="button button--dark" to="/app">Revenir à la démo</Link>
      </section>
    </div>
  );
}

export function PrivateDemoProfilePage() {
  return (
    <div className="page-stack">
      <PageTitle
        eyebrow="IDENTITÉ FICTIVE"
        title="Profil de démonstration."
        description="Cette fiche est une fixture fictive de l’interface, pas un compte TAKECASH ni une session utilisateur réelle."
        action={<StatusPill tone="muted" dot>Fictif · lecture seule</StatusPill>}
      />
      <section className="surface private-demo-profile" aria-label="Profil fictif du membre de démonstration">
        <div className="private-demo-profile__heading"><span><ShieldCheck size={18} /></span><strong>MEMBRE SYNTHÉTIQUE</strong></div>
        <dl>
          <div><dt>Pseudo de démonstration</dt><dd>SYNTHÉTIQUE · MEMBRE DÉMO</dd></div>
          <div><dt>Adresse fictive</dt><dd>demo-member@takecash.invalid</dd></div>
          <div><dt>Rôle</dt><dd>Membre fictif · aucun rôle administrateur</dd></div>
        </dl>
        <p>La fiche n’est ni enregistrée ni modifiable. Les paramètres, changements d’adresse, export, clôture et sessions TAKECASH sont désactivés.</p>
        <Link className="button button--light" to="/app/parametres">Voir les fonctions désactivées</Link>
      </section>
    </div>
  );
}

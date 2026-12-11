import { LockKeyhole } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AssistantShortcut } from '../components/LocalAssistant';
import { PageTitle, StatusPill } from '../components/UI';

type DisabledFeature = 'account' | 'settings' | 'admin';

const disabledCopy: Record<DisabledFeature, { title: string; description: string }> = {
  account: {
    title: 'Les comptes TAKECASH ne sont pas activés.',
    description: 'Cet aperçu est accessible publiquement sans connexion. Aucun compte TAKECASH ne peut être créé ou utilisé ici.',
  },
  settings: {
    title: 'Les paramètres de compte sont désactivés.',
    description: 'Aucun e-mail, mot de passe, session, facteur d’authentification ou donnée réelle ne peut être consulté ou modifié depuis cet aperçu.',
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
        eyebrow="FONCTION DÉSACTIVÉE · APERÇU PUBLIC"
        title={copy.title}
        description={copy.description}
        action={<div className="private-demo-head-actions"><AssistantShortcut label="Aide" /><StatusPill tone="muted" dot>Lecture seule</StatusPill></div>}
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

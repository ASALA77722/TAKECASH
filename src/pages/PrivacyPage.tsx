import { ArrowLeft, ArrowUpRight, Clock3, FileText, LockKeyhole, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AssistantShortcut } from '../components/LocalAssistant';
import { Logo, ThemeToggle } from '../components/UI';

export function PrivacyPage() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';

  return (
    <div className="marketing-page privacy-page">
      <header className="public-header">
        <div className="public-header__inner content-wrap">
          <Logo />
          <nav className="public-nav-links" aria-label="Navigation de confidentialité">
            <a href="#donnees">Données</a>
            <a href="#classement">Classement</a>
            <a href="#durees">Durées</a>
            <a href="#droits">Demandes</a>
          </nav>
          <div className="public-header__actions">
            <AssistantShortcut label="Aide" />
            <ThemeToggle />
            <Link className="account-header-login" to="/">Accueil</Link>
            {!syntheticPreview && <Link className="button button--dark button--small" to="/compte?mode=login">Connexion <ArrowUpRight size={14} /></Link>}
          </div>
        </div>
      </header>

      <main className="privacy-content content-wrap">
        <div className="section-kicker"><span /> {syntheticPreview ? 'CONFIDENTIALITÉ · APERÇU PUBLIC' : 'INFORMATIONS DE CONFIDENTIALITÉ · PRÉ-LANCEMENT'}</div>
        <h1>Vie privée et données personnelles</h1>
        <p className="privacy-content__lead">{syntheticPreview
          ? 'Aperçu public : les rangs et compteurs du classement sont synthétiques; aucun compte membre ni aucune donnée de production ne sont connectés.'
          : 'Cette page décrit les traitements visibles dans le code TAKECASH examiné. Elle ne décrit pas une instance hébergée ni des paramètres de production qui n’ont pas été vérifiés.'}</p>

        {syntheticPreview && <aside className="privacy-alert" role="note">
          <ShieldCheck size={20} />
          <div>
            <strong>Aperçu public sans compte TAKECASH.</strong>
            <p>Aucune inscription ni connexion TAKECASH n’est proposée. Le fournisseur d’hébergement peut traiter des données techniques nécessaires à l’acheminement et à la sécurité des requêtes; les modalités, journaux et durées applicables doivent être vérifiés avant une exploitation réelle.</p>
          </div>
        </aside>}

        <aside className="privacy-alert" role="note">
          <ShieldCheck size={20} />
          <div>
            <strong>Informations à compléter avant toute ouverture publique.</strong>
            <p>{syntheticPreview
              ? 'Cette version ne précise pas encore l’entité responsable, son contact, les bases juridiques ou les durées de conservation des données techniques éventuellement traitées par l’hébergeur. Cette page ne revendique pas la conformité au RGPD et ne remplace pas une validation juridique.'
              : 'Le dépôt ne permet pas d’identifier l’entité responsable, ses coordonnées, les bases juridiques, les durées générales de conservation, les prestataires d’un futur hébergement ni les éventuels transferts. Cette page ne revendique pas la conformité au RGPD et ne remplace pas une validation juridique.'}</p>
          </div>
        </aside>

        {syntheticPreview ? (
          <>
            <section className="privacy-section" aria-labelledby="privacy-demo-data-title">
              <div className="privacy-section__heading"><span><ShieldCheck size={18} /></span><div><span className="eyebrow">DONNÉES DE DÉMONSTRATION</span><h2 id="privacy-demo-data-title">Ce que cette démo contient</h2></div></div>
              <p>Les pseudonymes, rangs, compteurs et cycle affichés dans le classement sont des données fictives codées pour l’aperçu. Le barème reprend des montants indicatifs du produit : il n’est pas financé, dû ou associé à un paiement réel. Le classement contient 100 lignes marquées « SYNTHÉTIQUE »; aucune identité de membre ni donnée de production n’est utilisée.</p>
              <p>Le Worker expose seulement quatre réponses GET synthétiques : classement, état de session sans compte, résumé de cycle sans position personnelle et historique vidéo vide. Il est sans état, sans D1/SQLite/KV, sans source de production et sans liaison au backend TAKECASH. Les autres routes sont refusées et toutes les mutations API renvoient une erreur.</p>
            </section>

            <section className="privacy-section" aria-labelledby="privacy-demo-hosting-title">
              <div className="privacy-section__heading"><span><LockKeyhole size={18} /></span><div><span className="eyebrow">ACCÈS PUBLIC ET HÉBERGEMENT</span><h2 id="privacy-demo-hosting-title">Aucun compte requis</h2></div></div>
              <p>L’aperçu public ne comporte pas de connexion et ne lit ni ne conserve l’identité des visiteurs dans une base TAKECASH. L’hébergeur peut traiter des données techniques liées aux requêtes et à la sécurité; ses paramètres, journaux et durées de conservation restent à vérifier.</p>
              <p>Les réponses API sont fixes, synthétiques, sans état et limitées à la lecture. Aucun secret, e-mail de membre, identifiant réel ou donnée de production n’est inclus dans le bundle.</p>
            </section>

            <section className="privacy-section" aria-labelledby="privacy-demo-actions-title">
              <div className="privacy-section__heading"><span><FileText size={18} /></span><div><span className="eyebrow">FONCTIONS LIMITÉES</span><h2 id="privacy-demo-actions-title">Aucune action réelle n’est exécutée</h2></div></div>
              <p>Connexion et inscription TAKECASH, paramètres de compte, MFA, administration, publicités, parrainage, récompenses réelles, portefeuille réel et paiements sont désactivés. Aucun formulaire de support ni champ d’adresse e-mail n’est présenté dans cet aperçu. Le thème, la densité d’affichage et la réduction des animations peuvent être conservés localement dans le navigateur, sans profil ni donnée personnelle.</p>
            </section>
          </>
        ) : (
          <>
        <section className="privacy-section" aria-labelledby="privacy-controller-title">
          <div className="privacy-section__heading"><span><FileText size={18} /></span><div><span className="eyebrow">RESPONSABLE ET CONTACT</span><h2 id="privacy-controller-title">Qui traite les données ?</h2></div></div>
          <p>Aucune dénomination juridique, identité de responsable de traitement, adresse postale ou adresse e-mail de contact n’est fournie dans le dépôt. Ces éléments, ainsi qu’un canal réellement suivi pour les demandes, doivent être renseignés et validés avant l’ouverture. Le formulaire d’assistance visible dans l’aperçu ne transmet ni n’enregistre de message.</p>
        </section>

        <section className="privacy-section" id="donnees" aria-labelledby="privacy-data-title">
          <div className="privacy-section__heading"><span><LockKeyhole size={18} /></span><div><span className="eyebrow">CATÉGORIES DE DONNÉES</span><h2 id="privacy-data-title">Ce que le code peut traiter</h2></div></div>
          <ul className="privacy-list">
            <li><strong>Compte et connexion :</strong> adresse e-mail, pseudo, identifiant de compte, état et dates du compte; dérivés salés du mot de passe. Les demandes de vérification, récupération et changement d’adresse ont des états et horodatages; les jetons sont conservés sous forme d’empreintes. Les mots de passe en clair ne sont pas enregistrés.</li>
            <li><strong>Sécurité et sessions :</strong> identifiants et empreintes de jetons, dates de création, activité, expiration ou révocation; pour les administrateurs, secret TOTP chiffré et empreintes des codes de secours. Les journaux de sécurité utilisent des empreintes HMAC de source/navigateur et des codes d’événement; ils ne sont pas conçus pour stocker une adresse IP ou un jeton brut.</li>
            <li><strong>Activité vidéo et classement :</strong> cycle, états et horodatages d’une tentative, identifiants d’événement et de conversion du fournisseur, confirmations, empreinte SHA-256 de charge utile, compteur validé, rang, pseudo figé dans les snapshots et montant indicatif associé au rang.</li>
            <li><strong>Contestations :</strong> référence publique, catégorie, message, état, résolution et identité des administrateurs intervenants, avec les actions et motifs enregistrés dans l’audit.</li>
            <li><strong>Registres financiers et demandes :</strong> montants par devise/étape, références et empreintes de justificatifs, décisions, états de récompense, demandes de clôture et historique de leurs décisions. Aucun paiement réel n’est connecté dans le runtime du dépôt.</li>
            <li><strong>Préférences du navigateur :</strong> thème, densité d’affichage et réduction des animations sont conservés localement, sans donnée personnelle. Une session authentifiée utilise un cookie protégé par les attributs configurés par l’application.</li>
          </ul>
          <p>Le runtime fourni ne connecte aucun fournisseur publicitaire, transport d’e-mail ou prestataire de paiement. Les données réellement présentes dans une éventuelle instance ne sont pas vérifiées par cette page.</p>
        </section>

        <section className="privacy-section" aria-labelledby="privacy-purpose-title">
          <div className="privacy-section__heading"><span><ShieldCheck size={18} /></span><div><span className="eyebrow">FINALITÉS PRÉVUES PAR LE CODE</span><h2 id="privacy-purpose-title">Pourquoi ces traitements existent</h2></div></div>
          <ul className="privacy-list privacy-list--columns">
            <li>Créer et sécuriser un compte; vérifier une adresse; gérer les sessions, la récupération et les alertes de sécurité.</li>
            <li>Recevoir, contrôler et rapprocher les événements vidéo lorsqu’un fournisseur compatible et autorisé sera intégré.</li>
            <li>Calculer et afficher le classement, conserver les snapshots historiques et traiter les contestations avec une trace d’audit.</li>
            <li>Documenter les rapprochements financiers, les contrepassations et les états de récompense; le code ne déclenche pas de paiement.</li>
            <li>Produire un export des données rattachées au compte et examiner une demande de clôture sans effacer automatiquement les écritures historiques.</li>
            <li>Limiter les tentatives abusives et assurer le fonctionnement technique du service.</li>
          </ul>
          <p>Les bases juridiques applicables à chacune de ces finalités ne sont pas déterminées dans le dépôt et doivent être établies par le responsable avant collecte de données réelles.</p>
        </section>

        <section className="privacy-section" id="classement" aria-labelledby="privacy-ranking-title">
          <div className="privacy-section__heading"><span><ShieldCheck size={18} /></span><div><span className="eyebrow">VISIBILITÉ DU CLASSEMENT</span><h2 id="privacy-ranking-title">Ce qui peut être public</h2></div></div>
          <p>L’API publique du classement expose le pseudo (ou un libellé neutre), la position, le nombre de vidéos validées et le montant indicatif associé au rang. Les snapshots finals conservent ces éléments dans l’historique public. L’adresse e-mail, les identifiants de compte, les messages de contestation, les secrets d’authentification et les justificatifs financiers ne font pas partie de ces lignes publiques.</p>
          <p>Une clôture de compte masque le pseudo par « Compte fermé » dans les vues publiques, mais le code conserve les lignes de classement, la position historique, les contestations et les écritures de récompense/audit/comptabilité. La portée et la durée de cette visibilité doivent être expliquées et validées avant une ouverture.</p>
        </section>

        <section className="privacy-section" id="durees" aria-labelledby="privacy-retention-title">
          <div className="privacy-section__heading"><span><Clock3 size={18} /></span><div><span className="eyebrow">DURÉES CONNUES DANS LE CODE</span><h2 id="privacy-retention-title">Délais techniques, pas durée générale de conservation</h2></div></div>
          <p>Les délais ci-dessous expirent des sessions ou des liens d’accès; ils ne fixent pas la durée de conservation des données du compte, du classement ou des registres. Les valeurs réellement configurées pour une instance ne sont pas connues ici.</p>
          <ul className="privacy-list">
            <li>Session membre : 7 jours au maximum; session administrateur : 8 heures au maximum, avec expiration après 30 minutes d’inactivité.</li>
            <li>Confirmation MFA administrative : 5 minutes; défi MFA de connexion : 5 minutes; enrôlement MFA en attente : 10 minutes.</li>
            <li>Par défaut, lien de vérification d’e-mail : 24 heures (configuration admise : 1 à 168 heures); récupération de mot de passe : 60 minutes (5 à 120 minutes); changement d’adresse : 24 heures (1 à 72 heures).</li>
            <li>Le code de sauvegarde chiffrée prévoit par défaut une exécution quotidienne et 14 fichiers conservés; la fréquence et le nombre sont configurables. Ce nombre de fichiers ne donne pas une durée fixe, et aucun stockage distant effectif n’a été vérifié.</li>
          </ul>
          <p>Aucune durée générale validée ni procédure complète de purge n’est définie ici pour les comptes, journaux, événements vidéo, contestations, snapshots, données financières ou sauvegardes. Certaines écritures peuvent devoir être conservées pour des obligations légales, comptables ou la gestion d’un litige; les fondements, catégories, durées et règles de purge restent à déterminer, notamment pour les sauvegardes.</p>
        </section>

        <section className="privacy-section" id="droits" aria-labelledby="privacy-rights-title">
          <div className="privacy-section__heading"><span><FileText size={18} /></span><div><span className="eyebrow">ACCÈS, EXPORT ET CLÔTURE</span><h2 id="privacy-rights-title">Demandes disponibles dans l’aperçu</h2></div></div>
          <ul className="privacy-list">
            <li>Le profil permet de modifier le pseudo; le changement d’adresse e-mail passe par une confirmation. Certaines écritures de classement, d’audit et de comptabilité ne sont pas modifiables depuis le profil.</li>
            <li>Un membre connecté peut télécharger un export JSON limité aux données rattachées à son compte; les secrets, jetons et données des autres membres sont exclus.</li>
            <li>La demande de clôture est examinée avant toute action et peut être retirée avant approbation. L’exécution nécessite un administrateur différent de l’approbateur; elle révoque l’accès et masque les identifiants directs, mais ne supprime pas automatiquement les écritures historiques.</li>
          </ul>
          <p>Les autres demandes et droits applicables — notamment accès, rectification, opposition, limitation ou effacement — doivent être organisés et traités par le responsable selon le cadre applicable. Aucun contact opérationnel n’étant connu dans ce dépôt, les modalités de contact et de réponse sont à compléter avant l’ouverture.</p>
          <div className="privacy-actions">
            <Link className="button button--dark button--small" to="/app/parametres">Ouvrir les paramètres du compte <ArrowUpRight size={14} /></Link>
            <Link className="privacy-actions__back" to="/"><ArrowLeft size={14} /> Revenir à l’accueil</Link>
          </div>
        </section>

        <section className="privacy-section" aria-labelledby="privacy-vendors-title">
          <div className="privacy-section__heading"><span><LockKeyhole size={18} /></span><div><span className="eyebrow">PRESTATAIRES ET TRANSFERTS</span><h2 id="privacy-vendors-title">État vérifiable dans ce dépôt</h2></div></div>
          <p>Aucun prestataire publicitaire, de paiement ou d’envoi d’e-mail n’est connecté au runtime présent. Aucun hébergeur, région de stockage ou transfert international réel n’est identifié par le code examiné. L’hébergement, les sous-traitants, leurs rôles, les pays d’accès/transfert et les garanties applicables devront être renseignés après choix des services et revue des contrats. Cela ne permet pas de conclure qu’un futur déploiement n’entraînera aucun transfert.</p>
        </section>

        <aside className="privacy-completion-note" role="note">
          <strong>À valider avant ouverture :</strong> identité et coordonnées du responsable; finalités et bases juridiques; pays et publics autorisés; destinataires et sous-traitants; transferts; durées par catégorie et sauvegarde; cookies/traceurs; modalités effectives d’exercice des droits; conditions de service et règles de classement/récompense.
        </aside>
          </>
        )}
      </main>

      <footer className="public-footer content-wrap">
        <div className="public-footer__top">
          <div><Logo /><p>{syntheticPreview ? 'Aperçu public avec données synthétiques uniquement.' : 'Informations de pré-lancement à valider avant toute ouverture.'}</p></div>
          <div className="public-footer__links"><Link to="/">Accueil</Link><Link to="/confidentialite" aria-current="page">Confidentialité</Link>{!syntheticPreview && <Link to="/compte?mode=login">Connexion</Link>}</div>
          <div className="footer-social"><span>DOCUMENT À COMPLÉTER</span><span>NON VALIDÉ JURIDIQUEMENT</span></div>
        </div>
        <div className="public-footer__bottom"><span>{syntheticPreview ? 'TAKECASH · APERÇU PUBLIC SYNTHÉTIQUE' : 'TAKECASH · APERÇU PRÉ-LANCEMENT'}</span><span>Les coordonnées de contact et durées générales de conservation restent à établir.</span></div>
      </footer>
    </div>
  );
}

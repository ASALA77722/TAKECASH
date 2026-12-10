# TAKECASH — état initial de la refonte UX

Date de l’audit : 8 décembre 2026<br>
Branche : `arena/05bd05ec-takecash`<br>
Révision examinée : `276392a` (`Refactor TAKECASH product experience`)<br>
Périmètre : état local déjà présent avant les changements de cette refonte. Les modifications et fichiers non suivis préexistants ont été conservés.

> Les deux vidéos de référence mentionnées dans le brief ne sont pas présentes dans le dépôt ou dans l’espace de travail (aucun fichier vidéo `.mp4`, `.mov`, `.webm` ou `.m4v` trouvé). L’audit et la refonte s’appuient donc sur le brief écrit et sur l’interface existante, sans prétendre avoir visionné ces références.

## Référence visuelle et mesures existantes

Le dépôt contenait déjà les captures et diagnostics de revue visuelle sous `artifacts/visual-review/`. Ils constituent le point de comparaison local disponible, et n’ont pas été écrasés :

- `landing-desktop.jpg`, `landing-tablet.jpg`, `landing-mobile.jpg`
- `dashboard-desktop.jpg`, `dashboard-mobile.jpg`
- `earn-desktop.jpg`, `leaderboard-desktop.jpg`, `leaderboard-tablet.jpg`, `leaderboard-mobile.jpg`
- captures de portefeuille, historique, parrainage, assistance, compte, profil, paramètres, erreurs et console opérateur
- `initial-inspection.json`, `route-matrix.json`, `flow-tests.json`, `error-states.json`

L’inspection antérieure rapporte 20 pages visitées et 21 routes testées à 390, 768 et 1440 px. Aucun débordement horizontal n’y était signalé à ces trois largeurs. Les hauteurs constatées illustrent une densité importante : accueil public 4 020 px, accueil membre 1 519 px sur ordinateur et 2 613 px sur téléphone, page Vidéos 1 479 px sur ordinateur et 2 126 px sur téléphone. Ces captures sont un état antérieur conservé, pas une nouvelle validation des breakpoints 360, 375, 390, 402 et 430 px demandés.

## Architecture, routes et composants

- Stack : React 19, TypeScript, React Router 7, Vite, CSS maison et `lucide-react`; aucun besoin initial d’ajouter une bibliothèque d’interface.
- Routes publiques : `/`, `/confidentialite`, `/compte` et ses modes de connexion/récupération/vérification.
- Espace membre sous `/app` : accueil, Vidéos (`/app/gagner`), Classement, Récompenses, Portefeuille, Parrainage, Historique, Aide, Profil et Paramètres.
- Administration : aperçu `/admin`, console sécurisée `/admin/securise`; redirection de `/admin/classements`; `/dashboard` redirige vers `/app`; route 404.
- Composants réutilisables existants : `AppShell`, `PageTitle`, `StatusPill`, `PreviewNotice`, `EmptyState`, `MetricCard`, `SectionHeading`, `SignalTag`, `ProgressTrack`, `FilterTabs`, `Toast`, `ThemeProvider`, `AnimatedNumber`, `ProviderCard`.
- Styles déjà en place : `styles.css`, `redesign.css`, `leaderboard.css`; une couche responsive `experience.css` était déjà présente dans le worktree.

## Données et état réel des services

- Le catalogue de fournisseurs du client est vide (`src/data/providers.ts`). Aucun lecteur publicitaire n’est connecté.
- Le Worker public Cloudflare ne sert que des réponses de démonstration explicitement synthétiques et ne propose que des routes API GET : classement public, profil de démo, position de démo et journal vidéo vide. Les mutations API répondent 405; les routes inconnues sont refusées.
- Les profils, rangs et compteurs du Worker sont des fixtures, marquées synthétiques dans les réponses et dans le bandeau public. Aucun historique vidéo n’est simulé.
- Le code serveur contient des routes d’authentification et d’administration protégées pour les modes privés; elles ne sont pas exposées par le Worker public en lecture seule. Le registre d’adaptateurs de fournisseur n’est relié à aucun callback HTTP. Aucune intégration publicitaire, trésorerie, retrait ou paiement réel n’est configurée.
- Le barème, ses règles et son objectif proviennent de `src/domain/leaderboard.ts`; le budget est indicatif et non financé. Ne pas les présenter comme gains dus ou disponibles.
- Les routes compte, paramètres et administration de l’aperçu public sont déjà explicitement désactivées; l’inscription n’est pas réactivée par cette refonte.

## Interactions déjà présentes et limites observées

- Navigation React Router, barre latérale repliable, menu mobile avec fermeture Escape/gestion du focus, navigation mobile inférieure et raccourci Vidéos.
- Classement : recherche de pseudo et accordéons d’archives; pas encore de sélection de période, tri ou consultation interactive d’un rang.
- Historique : filtres par statut, états de chargement/401/erreur et rechargement.
- Récompenses : détail du barème via `<details>`, sans sélection interactive de catégorie.
- Aide : FAQ native en accordéons; dans le build public le formulaire est remplacé par un message indiquant que le support est désactivé. Le mode local non synthétique conserve un formulaire de prévisualisation qui n’envoie rien.
- Contrôles déjà honnêtement désactivés : lecture vidéo, retraits, lien de parrainage et fonctions compte/administration de l’aperçu public.
- Aucun assistant contextuel ni parcours de découverte guidé commun n’existait.

## Contrôles de fiabilité à préserver

- Ne pas toucher à `.env` ni `.data`.
- Ne pas ajouter de requête d’écriture au client ou au Worker public; conserver le refus des mutations et les protections existantes.
- Garder les données synthétiques identifiables; ne pas transformer un objectif en progression réelle, une fixture en compte réel, un barème en solde ou un bouton indisponible en fausse réussite.
- Stocker les préférences d’interface uniquement côté navigateur et sans donnée personnelle.
- Ne pas déployer ni modifier un compte ou une configuration Cloudflare.

# TAKECASH

> **Publicités vidéo, classement, transparence.**

Prototype web français de pré-lancement, avec identité visuelle originale vert forêt / citron / corail et une priorité : ne jamais présenter un fournisseur, un revenu, un gain ou un paiement fictif comme réel.

## État actuel — infrastructure locale, pas service de production

L’interface a été recentrée sur les **publicités vidéo uniquement**. Les compteurs, profils, revenus et événements fictifs en `localStorage` ainsi que la console de simulation ont été retirés ; en mode normal, `/app/classement` lit l’API persistante sans inventer de cycle ou de participant. Une exception de classement d’affichage, exclusivement privée et entièrement synthétique, est décrite dans [`docs/private-demo-deployment.md`](docs/private-demo-deployment.md).

Une API Node et une base SQLite persistante fournissent les comptes/sessions, le cycle de vie vidéo, le classement, les contestations, les corrections compensatoires, le registre financier par étape/devise et l’audit. La console `/admin/securise` utilise cette API. La finalisation d’un cycle après les 24 h attend une approbation explicite et motivée d’un administrateur actif. Le premier admin se crée par commande CLI et les rôles sont vérifiés côté serveur. Docker, la configuration de production et les sauvegardes chiffrées locales sont préparés ; aucun serveur distant, volume hébergé ou stockage de sauvegarde hors site n’est connecté.

**En mode normal, aucune donnée de démonstration n’est importée dans SQLite.** Le backend ne compte actuellement aucun événement réel : aucun fournisseur, adaptateur protocolaire, callback public ni secret réel n’est intégré. Le helper HMAC générique sert uniquement aux tests et ne prouve la compatibilité d’aucun fournisseur. Aucun fonds réel n’a été rapproché et aucun paiement ou portefeuille n’est connecté. Les brouillons PostgreSQL dans `database/001_core.sql` et `database/002_leaderboards.sql` restent non exécutés ; la seule base locale prise en charge est SQLite, avec les migrations additives `001` à `008`. La migration `003` préserve les lignes historiques et ajoute des contrôles financiers sans préremplir de fournisseur, revenu, justificatif, fonds ou paiement. Les migrations `004` et `005` ajoutent les structures d’authentification et d’e-mail sans toucher aux sessions membre, au registre financier, au classement ni aux snapshots existants. La migration `006` ajoute un pool global de fonds prouvés et approuvés indépendamment, sans préremplir aucun encaissement, ainsi que des réservations transactionnelles obligatoires avant l’ouverture de chaque nouveau cycle. Les migrations `007` et `008` ajoutent respectivement les contre-écritures financières revues indépendamment et le workflow des droits membre. Aucun fournisseur, fonds ni paiement n’est ajouté par ces migrations. Le détail des impacts est dans [`database/README.md`](database/README.md).

Le mode démo privée est une préparation distincte, jamais activée par défaut : accès Basic Auth/TLS, rangs en mémoire explicitement synthétiques et, après autorisation seulement, un compte membre `@takecash.invalid` sur une nouvelle base dédiée. Il n’inclut aucun admin, fournisseur, paiement ou donnée personnelle réelle. Voir [`docs/private-demo-deployment.md`](docs/private-demo-deployment.md) et le guide Railway Free [`docs/railway-private-demo.md`](docs/railway-private-demo.md) ; aucun compte ni service n’a été créé et rien n’a été déployé.

Une seconde variante est préparée pour un aperçu public strictement synthétique sur Cloudflare Workers Static Assets Free : interface complète, API GET-only pour quatre fixtures, aucune inscription, identité TAKECASH, base distante, publicité, paiement ou administration. Le parcours Pages n’étant pas visible dans le tableau de bord présenté, le Worker Free est la cible envisagée. La procédure, les limites Free et les commandes sont dans [`cloudflare-demo/README.md`](cloudflare-demo/README.md). **Cette variante n’a pas été déployée : aucune URL publique n’est encore disponible ou testée.**

### Présent dans le dépôt

- Aperçu pré-lancement du tableau de bord, des publicités vidéo, du classement, de l’historique et des informations financières ; aucune activité secondaire ni offre candidate n’est présentée.
- Parcours dédiés `/compte`, `/compte/verifier-email`, `/compte/recuperation`, `/compte/changer-email`, `/app/profil` et `/app/parametres`, avec états de chargement/erreur, libellés accessibles, mobile et bureau.
- Classement public read-only alimenté par l’API SQLite ; aucun cycle ou participant n’est fabriqué si la base est vide.
- SQLite local : migrations additives versionnées, comptes/sessions, journal append-only du cycle vidéo (`started`, `completed`, `validated`, `rejected`, `cancelled`), corrections compensatoires, déduplication des conversions fournisseur, registre de revenus par étape/devise et revues de finalisation.
- Registre admin financier séparant estimations, revenus confirmés, encaissements par cycle et pool global vérifié. Un reçu antérieur ou hors cycle peut rejoindre le pool après preuve et revue indépendante; le budget complet de **3 465 € doit être réservé atomiquement avant l’ouverture de tout nouveau cycle**. Estimations, recettes non encaissées, preuves en attente et fonds déjà réservés ne comptent pas. Les récompenses finalisées restent séparées des réservations; aucun paiement n’est connecté.
- Authentification serveur par mots de passe scrypt (14 caractères minimum pour création/récupération), cookies HttpOnly, e-mails à jeton unique, sessions révocables, limitation persistante des tentatives, événements de sécurité minimisés et console `/admin/securise` protégée par rôle.
- MFA TOTP obligatoire pour les administrateurs, secrets chiffrés AES-256-GCM, codes de secours à usage unique et confirmation MFA récente pour chaque écriture administrative sensible. La clé stable `TAKECASH_MFA_ENCRYPTION_KEY` est obligatoire en production; aucun fournisseur de courrier ni de MFA externe n’est activé.
- Architecture e-mail indépendante, modèles français/anglais, jetons hashés à usage unique, changement d’adresse différé jusqu’à confirmation, récupérations non énumérables, tentatives bornées et suppression des destinataires en rebond. Aucun adaptateur réel n’est injecté; l’absence de transport est explicitement annoncée. Voir [`docs/email-security.md`](docs/email-security.md).
- Finalisation bloquée sans 100 participants distincts, snapshot provisoire complet, contestations résolues, délai de 24 h écoulé et approbation humaine motivée.
- Barème indicatif : 1 050 €, 525 €, 280 €, 70 €, 35 €, 14 €, 7 € aux rangs définis ; **100 rangs et 3 465 € au total par cycle**, sans promesse de financement ni paiement.
- Tests front-end et serveur : règles de classement, migrations SQLite, cycle de vie vidéo, déduplication, corrections/annulations, approbation humaine, règles de mot de passe, vérification e-mail/récupération, TOTP et codes de secours à usage unique, sessions/révocation, limitation persistante, rôle, origine, MFA step-up, sauvegarde chiffrée/restauration et persistance après redémarrage complet.
- Dockerfile multi-étape générique, validation des secrets/proxy/origines/HTTPS en production, serveur statique sécurisé et CLI de sauvegarde/restauration SQLite chiffrée AES-256-GCM.

### Non connecté / bloquant pour production

- Fournisseur publicitaire réel, autorisation écrite du trafic récompensé, callback et vérification cryptographique de signature ; aucune route de callback ne compte actuellement d’événement.
- Hébergement distant, disque distant effectivement testé, sauvegarde hors site/restauration fournisseur, supervision et stockage de secrets. Les sauvegardes AES-GCM locales et CLI sont prêtes, mais aucune copie distante n’est configurée.
- Adaptateur de courrier nécessaire à l’envoi réel des liens de vérification et de récupération (interface d’injection préparée, aucun fournisseur configuré), vérification d’âge/pays, consentements, rétention/effacement RGPD, approbation à deux personnes et revue de sécurité indépendante. La MFA TOTP admin et les parcours de récupération sont implémentés mais exigent une clé d’exécution stable; ils ne remplacent pas une revue indépendante.
- Paiement réel, compte bancaire ou prestataire de paiement ; aucun endpoint ne transmet un paiement.
- Parrainage, support réellement stocké, notifications et opérations financières réelles.
- Avis juridique, approbation du représentant légal/professionnels lorsque requis, domaine/hébergement de production et coûts d’exploitation.

L’inscription HTTP est désactivée par défaut et toujours bloquée lorsque `NODE_ENV=production`. Le drapeau local `TAKECASH_ENABLE_MEMBER_REGISTRATION=true` ne suffit pas : l’API refuse aussi l’inscription tant qu’un adaptateur de courrier de sécurité n’est pas explicitement injecté dans `createApiServer`. Aucun fournisseur externe n’est configuré dans `server/api.mjs`; les liens ne sont donc pas envoyés dans ce dépôt. La protection d’inscription inclut un défi à usage unique, un délai minimal, un champ honeypot et des limites persistantes. La finalisation est suspendue si moins de 100 participants sont admissibles, si des contestations restent ouvertes ou si le snapshot manque ; après les 24 h, un administrateur actif doit approuver explicitement le snapshot avec un motif. Voir [`docs/production-checklist.md`](docs/production-checklist.md).

## Installation et démarrage local

Prérequis : Node.js 22.12+ et npm 10.9+.

```bash
npm install
cp .env.example .env
npm run db:migrate
```

Dans deux terminaux :

```bash
npm run start:api   # terminal 1, API sur 127.0.0.1:3001
npm run dev         # terminal 2, Vite sur 127.0.0.1:5173
```

Vite transmet `/api` à l’API par un proxy serveur même origine. Le navigateur utilise des URLs relatives et n’appelle pas `localhost` directement. Les binds locaux sont limités à loopback; pour le preview Arena derrière son proxy, utiliser les scripts distincts `npm run dev:arena` et `npm run preview:arena`. Voir [`docs/run-modes.md`](docs/run-modes.md). Contrôle de disponibilité : `GET /api/health`.

Créer un admin de développement en ajoutant temporairement `TAKECASH_ADMIN_EMAIL` et `TAKECASH_ADMIN_PASSWORD` dans le fichier `.env` (ignoré par Git), puis :

```bash
npm run admin:create
```

Avant la première connexion admin, générer une clé stable de 32 octets (`openssl rand -base64 32`) et la définir comme `TAKECASH_MFA_ENCRYPTION_KEY`; ne jamais la remplacer tant que des secrets MFA chiffrés existent. Au premier login, l’administrateur doit enrôler une application TOTP et conserver ses codes de secours. Supprimer le mot de passe bootstrap du fichier après création. Ne jamais passer des secrets en argument de commande ni les inclure dans Git, une conversation ou un ticket. L’API de ce dépôt n’a pas d’adaptateur de courrier : l’inscription reste donc refusée même si le drapeau local `TAKECASH_ENABLE_MEMBER_REGISTRATION=true` est présent. La production bloque toujours l’inscription.

L’API crée `.data/takecash.sqlite` par défaut. Ce fichier est ignoré par Git et n’est pas partagé entre machines. Le serveur de production peut créer des sauvegardes AES-256-GCM selon un intervalle et un nombre de rétention configurables ; `npm run backup:create` et `npm run backup:restore` permettent de les gérer. Les archives sur le même volume ne remplacent pas une copie hors site, qui reste à configurer et tester sur un hébergeur choisi. SQLite reste monoprocès/single-instance, sans haute disponibilité ni partage multi-instance.

## Vérifications

```bash
npm test
npm run build
npm audit
```

Le classement `/app/classement` affiche uniquement le contenu public persisté ; `/admin/classements` redirige vers la console sécurisée et aucune console de simulation locale n’est maintenue. L’aperçu opérateur `/admin` reste informatif et en lecture seule. L’administration authentifiée est sur `/admin/securise` et `/api/admin/*`. Pour tester l’interface admin avec des fixtures explicitement synthétiques dans une base temporaire séparée, voir [`docs/synthetic-preview.md`](docs/synthetic-preview.md) ; ce parcours refuse le mode production et ne peuple pas `.data/takecash.sqlite`.

## Règles financières, d’âge et de conformité

Ne compter que les publicités vidéo terminées et confirmées par un fournisseur autorisé ; exclure toute autre activité et toute impression non confirmée. Ne jamais annoncer de gains réels avant l’autorisation écrite du fournisseur, le revenu effectivement encaissé, le budget intégral de **3 465 € par cycle**, la conformité juridique et les règles d’âge/paiement vérifiées. Toute finalisation ou correction exige une revue humaine motivée et traçable.

Le porteur a indiqué être mineur : faire intervenir son représentant légal et des professionnels lorsque requis, et ne contourner aucune limite d’âge. Aucun coût de prestataire n’est inventé ici ; demander un devis et l’expliquer avant le recours à un service payant.

Voir [`docs/hosting-comparison.md`](docs/hosting-comparison.md) pour les limites/coûts des offres et [`docs/deployment-runbook.md`](docs/deployment-runbook.md) pour la configuration, les tests de routes et la restauration. Les détails du schéma et de l’architecture sont dans [`database/README.md`](database/README.md), [`docs/architecture.md`](docs/architecture.md) et [`docs/leaderboard.md`](docs/leaderboard.md).

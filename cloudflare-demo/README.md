# TAKECASH — aperçu public Cloudflare Pages

Ce sous-projet prépare une version publique, statique et en lecture seule de l’interface TAKECASH. Les pages et l’API de démonstration n’utilisent que des fixtures explicitement synthétiques. Aucun backend Node, SQLite, compte TAKECASH, identité visiteur, D1, fournisseur publicitaire, email, paiement ou versement n’est connecté.

## Périmètre

- Interface React/Vite responsive : accueil, publicités, classement, récompenses indicatives, portefeuille, parrainage, historique, profil fictif, aide et informations.
- Le bandeau global identifie les données comme synthétiques. Les pseudonymes de classement portent également un préfixe synthétique; les montants de barème ne sont ni financés, ni dus, ni payables.
- Inscription, connexion, compte, paramètres, administration, support par formulaire, publicités et opérations financières sont désactivés. Les pages qui les concernent l’indiquent; aucun endpoint d’administration ou d’écriture n’existe.
- La Pages Function ne sert que quatre réponses `GET` fixes : classement, profil fictif, position fictive et historique vide. Les mutations renvoient `405`, les routes non prévues `404`.
- `_routes.json` n’envoie que `/api` et `/api/*` vers une Function. Les pages et fichiers statiques restent servis directement par Pages.
- Aucun D1, KV, R2, email, Worker Cron, Cloudflare Access ou autre binding n’est configuré. Le bundle ne contient pas de sourcemaps et Vite n’expose pas les variables `VITE_*` héritées.

## Coût et limites — rester strictement sur Free

La cible est Pages Free avec une Pages Function minime pour servir les fixtures. D’après les limites Free publiées lors de la préparation, les appels Pages Functions partagent le quota Workers Free du compte (100 000 requêtes/jour; 10 ms CPU maximum par invocation). Si le quota est atteint, l’API peut échouer; cette version ne doit pas être mise à niveau ni basculer sur une offre payante pour contourner la limite. Les pages statiques ne dépendent pas de ces invocations.

Aucune base, tâche planifiée ou option payante n’est nécessaire. Avant de créer le compte ou le projet, vérifier les écrans de facturation : ne saisir aucune carte, n’activer ni Workers Paid ni dépassement facturable. Si une carte, un paiement ou une autorisation Cloudflare supplémentaire est demandé, s’arrêter. Ne pas utiliser Cloudflare Access : son forfait Free limité en utilisateurs exige une carte selon l’audit préalable.

Les limites et conditions d’offre peuvent évoluer; les vérifier de nouveau avant toute action distante : [Pages Functions pricing](https://developers.cloudflare.com/pages/functions/pricing/) et [Workers limits](https://developers.cloudflare.com/workers/platform/limits/).

## Build, tests et aperçu locaux

Depuis la racine du dépôt :

```bash
npm ci
npm run build:cloudflare
npm run test:cloudflare
npm test
```

`build:cloudflare` lance le contrôle TypeScript et produit les fichiers dans `cloudflare-demo/site/` (ignoré par Git). La configuration Vite utilise uniquement `cloudflare-demo/env/`, ne charge pas les `.env` du dépôt et ne publie aucune variable `VITE_*` héritée. Le build ne lit ni `.env`, ni `.data`, ni SQLite/D1 et n’a pas besoin du réseau.

Pour parcourir le site localement, y compris les quatre routes API synthétiques :

```bash
npm run dev:cloudflare
```

Vite écoute sur `0.0.0.0` pour permettre l’aperçu du sandbox. Les tests Node vérifient le handler Pages Function, les mutations, les routes interdites, le Worker adaptateur optionnel, les en-têtes et l’isolation du build. Ils ne remplacent pas un test sur une URL Cloudflare réellement déployée.

## Réglages d’un futur projet Pages

Uniquement après autorisation de l’utilisateur et vérification que le compte reste sans carte ni frais :

- **Dépôt** : ce dépôt GitHub.
- **Root directory** : `cloudflare-demo`.
- **Build command** : `npm --prefix .. ci && npm --prefix .. run build:cloudflare`.
- **Build output directory** : `site`.
- **Variables / secrets** : aucun.
- **Bindings** : aucun.
- **Cloudflare Access** : désactivé.

Le fichier `wrangler.jsonc` propose le nom `takecash-public-preview` et le dossier de sortie `site`; le nom du projet doit être choisi dans le compte seulement si libre et sans option payante. Le premier déploiement devrait fournir un hostname `*.pages.dev`. **Aucune URL publique n’existe ou n’a été testée pour l’instant.**

## Modification et republication

1. Modifier l’interface ou les fixtures localement; garder toutes les données fictives et les fonctions sensibles désactivées.
2. Exécuter les tests Cloudflare et le build; ouvrir `npm run dev:cloudflare` pour vérifier le parcours et les formats d’écran.
3. Après autorisation de publication, envoyer les changements vers la branche de production choisie dans les réglages Git de Pages. Pages relancera le même build et republiera le site. Ne pas connecter de secrets ou de bindings.
4. Après chaque publication, ouvrir l’URL `pages.dev` sur ordinateur et Safari iPhone, vérifier les routes, les en-têtes, le classement synthétique et les réponses `405`/`404`. Ne pas déclarer l’objectif public atteint avant ce test réel.

Aucun compte Cloudflare, projet, domaine, binding ou déploiement n’est créé par ces fichiers. Ne toucher ni à Railway ni à l’application historique pour publier cette variante.

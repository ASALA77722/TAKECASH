# TAKECASH — aperçu public Cloudflare Workers Free

Cette variante utilise **Workers Static Assets** pour servir l’interface TAKECASH et un Worker sans état pour quelques réponses API synthétiques en lecture seule. Elle n’utilise ni le backend Node, ni SQLite, ni D1/KV/R2, ni comptes réels, identité visiteur, publicité, email, paiement ou versement. Cette cible est choisie car l’interface Cloudflare actuellement présentée propose la création d’un Worker, pas un parcours Pages visible.

## Périmètre

- Interface React/Vite responsive : accueil guidé, vidéos, classement, récompenses indicatives, portefeuille, parrainage, historique, préférences locales de profil, aide contextuelle et informations.
- Le bandeau global identifie les données comme synthétiques. Les pseudonymes portent un préfixe synthétique; les montants de barème ne sont ni financés, ni dus, ni payables.
- Inscription, connexion, paramètres de compte, administration, support par formulaire, publicités et opérations financières sont désactivés. Les seules préférences modifiables restent dans le navigateur. Aucun endpoint d’administration ou d’écriture n’existe.
- Le Worker ne traite que `/api` et `/api/*` : quatre réponses `GET` fixes (classement synthétique, session sans compte, résumé sans position personnelle et historique vide). Les mutations renvoient `405`; les routes API non prévues renvoient `404`.
- Les fichiers statiques sont servis par le binding `ASSETS`; `run_worker_first` ne dirige vers le Worker que les routes API. Les chemins SPA inconnus retombent sur `index.html`.
- Aucun D1, KV, R2, cron, email, Cloudflare Access ou autre binding n’est configuré. Le bundle ne contient pas de sourcemaps et Vite n’expose pas les variables `VITE_*` héritées.

## Coût et limites — rester strictement sur Free

La cible est Workers Free avec Static Assets et une petite API synthétique. Les limites Free consultées lors de la préparation sont de 100 000 requêtes Worker par jour, partagées au niveau du compte, et 10 ms CPU maximum par invocation. Les routes API consomment ce quota; si le quota est atteint, l’API peut échouer et doit rester en échec fermé. Les fichiers statiques sont servis par le binding Assets et ne sont pas envoyés au handler Worker par cette configuration.

Ne pas activer Workers Paid, les dépassements facturables, D1 ou une autre ressource payante. Avant le déploiement, vérifier l’écran de facturation : ne saisir aucune carte et s’arrêter si une carte, un paiement, une mise à niveau ou une autorisation supplémentaire est demandé. Cloudflare Access reste désactivé.

Les limites et conditions peuvent évoluer; les vérifier de nouveau avant toute action distante : [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) et [Workers limits](https://developers.cloudflare.com/workers/platform/limits/).

## Build, tests et aperçu locaux

Le projet npm est **à la racine du dépôt** : `package.json` et son `package-lock.json` version 3 sont à la racine, et leurs dépendances sont synchronisées. `cloudflare-demo/` contient la configuration Worker/Vite, pas un projet npm autonome; il n’y a volontairement ni `package.json` ni lockfile dans ce sous-répertoire. Ne créez pas un deuxième lockfile et n’utilisez pas `npm ci --prefix cloudflare-demo` : cette commande cible un dossier sans lockfile et échoue avec `EUSAGE`.

Depuis la racine du dépôt :

```bash
npm ci
npm run build:cloudflare
npm run test:cloudflare
npm test
```

Dans les réglages de build Cloudflare, le **répertoire de travail doit être la racine du dépôt** et la commande de build est `npm ci && npm run build:cloudflare`. Si le processus démarre explicitement dans `cloudflare-demo/` au sein du checkout complet, ciblez le même projet racine sans dupliquer ses dépendances :

```bash
npm ci --prefix .. && npm run build:cloudflare --prefix ..
```

`build:cloudflare` lance le contrôle TypeScript et produit les fichiers dans `cloudflare-demo/site/` (ignoré par Git). Vite utilise uniquement `cloudflare-demo/env/` et `cloudflare-demo/public/`, ne charge pas les `.env` du dépôt et ne publie aucune variable `VITE_*` héritée. Les assets statiques partagés par l’accueil, dont la couronne 3D, doivent donc aussi être présents dans `cloudflare-demo/public/assets/`. Le build ne lit ni `.env`, ni `.data`, ni SQLite/D1.

Pour parcourir le site localement, y compris les quatre routes API synthétiques :

```bash
npm run dev:cloudflare
```

Les tests Node vérifient le handler GET-only, les mutations et routes interdites, l’adaptateur Worker, les en-têtes et l’isolation du build. Ils ne remplacent pas un test sur une URL Cloudflare réellement déployée.

## Réglages du parcours Worker depuis Git

Uniquement après vérification que le compte reste Free, sans carte ni frais :

- **Dépôt** : `ASALA77722/TAKECASH`.
- **Branche de production** : `arena/05bd05ec-takecash`.
- **Répertoire de travail** : racine du dépôt (obligatoire pour que `npm ci` utilise le manifeste et le lockfile suivis par Git).
- **Nom de projet** : `takecash-public-preview` (doit correspondre au `name` Wrangler; choisir un autre nom seulement s’il est déjà pris et rester sur Free).
- **Build command** : `npm ci && npm run build:cloudflare`.
- **Deploy command** : `npx wrangler deploy --config cloudflare-demo/wrangler.jsonc`.
- **Preview command** : `npx wrangler dev --config cloudflare-demo/wrangler.jsonc` si les builds preview restent activés.
- **Variables, secrets et bindings** : aucun.
- **Preview builds** : facultatifs; les désactiver pour le premier déploiement si non nécessaires.
- **Protect with Cloudflare Access** : désactivé.

Le fichier `wrangler.jsonc` pointe vers `worker/index.mjs` et `site/`, sans D1 ou autre stockage. Le premier déploiement devrait fournir un hostname `*.workers.dev`. **Aucune URL publique n’existe ou n’a été testée pour l’instant.**

## Modification et republication

1. Modifier l’interface ou les fixtures localement; conserver les données fictives et toutes les fonctions sensibles désactivées.
2. Exécuter les tests et le build, puis vérifier l’aperçu local et les largeurs mobile/bureau.
3. Après autorisation de publication et vérification Free, envoyer les changements vers la branche de production configurée. Cloudflare relancera les commandes ci-dessus.
4. Après chaque déploiement, vérifier l’URL `workers.dev` sur ordinateur et Safari iPhone, les routes, le classement synthétique et les réponses `405`/`404`. Ne pas déclarer l’objectif public atteint avant ce test réel.

Aucun déploiement Cloudflare n’a été effectué par ces fichiers. Ne toucher ni à Railway ni à l’application historique.

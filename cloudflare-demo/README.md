# TAKECASH — aperçus Cloudflare synthétiques

Le dépôt contient deux cibles indépendantes, limitées à l’aperçu synthétique en lecture seule : le Worker Static Assets existant (`wrangler.jsonc`, `worker/`, `site/`) et la cible Pages préparée localement dans [`pages/`](pages/). La configuration du Worker n’est pas modifiée par cette préparation.

La cible Pages n’est ni créée, ni réservée, ni déployée; la disponibilité de `takecash.pages.dev` reste à vérifier dans le compte Cloudflare. Aucune de ces cibles ne remplace l’application complète : elles n’utilisent ni le backend Node, ni SQLite, ni des données ou comptes réels, ni D1/KV/R2, email, paiement ou versement. Les étapes Pages sont détaillées dans [`pages/README.md`](pages/README.md).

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
npm run build:cloudflare-pages
npm run test:cloudflare
npm test
```

Dans les réglages de build Cloudflare, le **répertoire de travail doit être la racine du dépôt** et la commande de build est `npm ci && npm run build:cloudflare`. Si le processus démarre explicitement dans `cloudflare-demo/` au sein du checkout complet, ciblez le même projet racine sans dupliquer ses dépendances :

```bash
npm ci --prefix .. && npm run build:cloudflare --prefix ..
```

Pour un projet Pages dont la racine est `cloudflare-demo/pages/`, la commande de build correspondante est `npm ci --prefix ../.. && npm run build:cloudflare-pages --prefix ../..`; le dossier de sortie est `site` et le fichier Wrangler dédié est `pages/wrangler.jsonc`.

`build:cloudflare` lance le contrôle TypeScript et produit les assets du Worker dans `cloudflare-demo/site/`; `build:cloudflare-pages` les produit séparément dans `cloudflare-demo/pages/site/`. Les deux sorties sont ignorées par Git et le build Pages ne remplace donc pas les fichiers du Worker. Vite utilise `cloudflare-demo/env/` et `cloudflare-demo/public/`, ne charge pas les `.env` du dépôt et n’expose aucune variable `VITE_*` héritée. Le build Pages garde les polices sous forme de fichiers pour respecter `font-src 'self'`. Les assets partagés, dont la couronne 3D, doivent rester dans `cloudflare-demo/public/assets/`. Aucun build ne lit `.env`, `.data` ou SQLite/D1.

Pour parcourir le site localement, y compris les quatre routes API synthétiques :

```bash
npm run dev:cloudflare
```

Les tests Node vérifient le handler GET-only, les mutations et routes interdites, les adaptateurs Worker et Pages, les en-têtes et l’isolation des builds. Ils ne remplacent pas un test sur une URL Cloudflare réellement déployée.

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

Le fichier `wrangler.jsonc` pointe vers `worker/index.mjs` et `site/`, sans D1 ou autre stockage. L’adresse Workers `greg-0110.workers.dev` signalée par l’utilisateur n’a pas été vérifiée ici. Le projet Pages dans `pages/` reste distinct, local et non déployé.

## Cible Pages préparée localement

La configuration Pages vit sous `pages/` pour ne pas modifier `wrangler.jsonc` ni le handler du Worker existant. Depuis le tableau de bord, les réglages proposés plus tard sont : dépôt `ASALA77722/TAKECASH`, branche `arena/05bd05ec-takecash`, racine `cloudflare-demo/pages`, commande `npm ci --prefix ../.. && npm run build:cloudflare-pages --prefix ../..`, sortie `site` et nom souhaité `takecash`. Aucun secret, variable, binding, domaine personnalisé ou changement DNS n’est prévu.

Le nom et le statut Free n’ont pas été vérifiés dans le compte Cloudflare. Créer ou connecter le projet peut déclencher son premier déploiement : ne pas le faire sans nouvelle autorisation. Si le nom est pris, ne pas choisir un autre nom sans validation.

## Modification et republication

1. Modifier l’interface ou les fixtures localement; conserver les données fictives et toutes les fonctions sensibles désactivées.
2. Exécuter les tests et le build, puis vérifier l’aperçu local et les largeurs mobile/bureau.
3. Après autorisation de publication et vérification Free, envoyer les changements vers la branche de production configurée. Cloudflare relancera les commandes ci-dessus.
4. Après chaque déploiement, vérifier l’URL `workers.dev` sur ordinateur et Safari iPhone, les routes, le classement synthétique et les réponses `405`/`404`. Ne pas déclarer l’objectif public atteint avant ce test réel.

Aucun déploiement Cloudflare n’a été effectué par ces fichiers. Ne toucher ni à Railway ni à l’application historique.

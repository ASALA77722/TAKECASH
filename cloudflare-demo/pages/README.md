# Cloudflare Pages — aperçu synthétique seulement

Ce dossier est un **candidat Pages local**, indépendant du Worker existant (`../wrangler.jsonc`). Il sert la même interface Vite responsive et le même handler API synthétique en lecture seule; il ne se connecte ni au backend Node, ni à SQLite, ni à une base Cloudflare. Les comptes réels, l’administration, les fournisseurs, les paiements et les écritures restent désactivés. Les préférences locales existantes restent dans le navigateur.

Aucun service n’a été créé, aucun nom n’a été réservé et aucun déploiement n’a été effectué. La disponibilité réelle de `takecash.pages.dev` doit encore être vérifiée dans le compte Cloudflare avant création du projet. Le dossier ne contient ni secrets, ni variables d’environnement, ni bindings, et le build Pages a son propre dossier de sortie (`pages/site/`) pour ne pas écraser les assets du Worker (`../site/`).

## Vérification locale

Depuis la racine du dépôt :

```bash
npm run build:cloudflare-pages
npm run test:cloudflare
npm test
```

Le build utilise le manifeste et le lockfile à la racine, ainsi que les réglages Vite isolés du projet Worker. Pour l’aperçu visuel local (qui sert les mêmes assets et réponses synthétiques) :

```bash
npm run dev:cloudflare
```

## Réglages à saisir plus tard dans Cloudflare — ne pas appliquer sans nouvelle autorisation

Après vérification du nom dans le compte et confirmation que tout reste gratuit :

- Produit : **Workers & Pages → Pages**, pas Worker.
- Dépôt : `ASALA77722/TAKECASH`.
- Branche de production : `arena/05bd05ec-takecash`.
- Répertoire racine du projet Pages : `cloudflare-demo/pages`.
- Commande de build (répertoire courant = racine Pages) : `npm ci --prefix ../.. && npm run build:cloudflare-pages --prefix ../..`.
- Répertoire de sortie : `site`.
- Fichier Wrangler Pages : `wrangler.jsonc` dans ce répertoire; il fixe `pages_build_output_dir` à `./site`.
- Variables, secrets et bindings : **aucun**.

Le nom de projet souhaité est `takecash`, ce qui donnerait par défaut `https://takecash.pages.dev` si le nom est encore disponible et accepté par Cloudflare. Cela ne constitue pas une réservation. La création/connexion du projet et son premier build peuvent publier une version automatiquement : il faudra donc une autorisation explicite avant de les lancer. N’ajouter aucun domaine personnalisé et ne toucher à aucun DNS.

Si l’écran demande une carte, un moyen de paiement, une mise à niveau ou l’activation d’une offre payante, arrêter sans continuer. Si `takecash` n’est pas disponible, ne choisir ni créer un autre nom sans validation.

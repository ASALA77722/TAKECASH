# Modes de lancement et adresses d’écoute

Le lancement local, le preview Arena et le service de production ont des binds distincts. Le choix d’adresse n’est pas un réglage de validation de production.

## Développement local — loopback uniquement

```bash
npm run start:api   # API sur 127.0.0.1:3001
npm run dev         # Vite sur 127.0.0.1:5173
```

La configuration Vite fixe explicitement `server.host` et `preview.host` à `127.0.0.1`; les scripts `dev` et `preview` n’ajoutent pas d’override. L’API refuse aussi un `TAKECASH_API_HOST` non-loopback en développement. Le proxy Vite transmet `/api` à `http://127.0.0.1:3001`; le navigateur utilise des URL relatives et n’appelle pas `localhost` directement. `.env.example` indique les valeurs locales.

`npm run preview` sert le build Vite localement sur `127.0.0.1`. Ces commandes ne publient pas le service sur le réseau local.

## Preview Arena — bind accessible au proxy Arena

Pour un preview lancé explicitement depuis le dépôt :

```bash
npm run dev:arena
npm run preview:arena
```

Ces deux scripts lient Vite à `0.0.0.0`, nécessaire au proxy de preview. Le Vite configuré par le dépôt n’autorise que le suffixe `.e2b.app` en plus des hôtes loopback/IP autorisés intrinsèquement par Vite. Le proxy Arena utilise un nom dynamique sous ce suffixe; une liste d’hôtes exacte ne survivrait pas au changement de sandbox. Les hôtes sans correspondance sont refusés. `allowedHosts` n’est pas `true`.

Le lanceur généré par Arena, hors dépôt, peut également ajouter `--host 0.0.0.0` à `npm run dev`; cette option CLI conserve le bind requis même si le script local par défaut est loopback. Aucun fichier généré n’est édité par le projet et le processus de preview déjà lancé n’est pas reconfiguré par ces changements.

## Production — validations réseau inchangées

Le démarrage reste `node server/api.mjs` (ou `npm start`) avec `NODE_ENV=production`. Avant d’ouvrir la base ou le port, le CLI applique `validateProductionConfig`: `TAKECASH_API_HOST` doit être `0.0.0.0` et le port doit être un entier compris entre 1 et 65535. Les contrôles de proxy TLS, chemins absolus, secrets, origine HTTPS et build `dist/` restent requis. Voir [`deployment-runbook.md`](deployment-runbook.md).

Le démarrage interne accepte une configuration déjà validée; le CLI de production ne lui passe aucun bind de remplacement. La surcharge réservée au test d’intégration est un argument de code, absent des variables d’environnement et limité à `127.0.0.1:0`. Elle ne peut pas assouplir la configuration du service de production.

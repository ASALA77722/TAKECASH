# Aperçu interactif — données synthétiques uniquement

Ce parcours sert à tester l’interface admin sans fournisseur, revenu, justificatif, bénéficiaire ou paiement réel. Le bandeau jaune `ENVIRONNEMENT DE TEST · DONNÉES 100 % SYNTHÉTIQUES` est affiché sur toutes les pages de cette instance. Ne retire pas ce bandeau et ne saisis aucune donnée personnelle ou bancaire.

## Lancer un nouvel environnement temporaire

Le script refuse `NODE_ENV=production`, exige une confirmation explicite et crée une base SQLite neuve dans un répertoire privé de `os.tmpdir()` — jamais dans `.data/takecash.sqlite` :

```bash
TAKECASH_SYNTHETIC_PREVIEW=true NODE_ENV=development node server/test/seed-synthetic-preview.mjs
```

Il imprime le chemin temporaire de la base et deux mots de passe aléatoires à usage exclusif de cette démo. Garde les comptes dans l’aperçu seulement; ne réutilise pas ces mots de passe ailleurs.

Démarrer l’API sur un port local distinct, avec le chemin imprimé par le script :

```bash
NODE_ENV=development TAKECASH_API_HOST=127.0.0.1 TAKECASH_API_PORT=3002 \
TAKECASH_DATABASE_PATH='<chemin-imprimé>/takecash.sqlite' \
TAKECASH_ENABLE_MEMBER_REGISTRATION=false TAKECASH_AUTO_START_FIRST_CYCLE=false \
node server/api.mjs
```

Dans un autre terminal, démarrer l’interface avec son proxy vers cette API :

```bash
TAKECASH_VITE_API_TARGET=http://127.0.0.1:3002 VITE_SYNTHETIC_PREVIEW=true \
npm run dev -- --port 5174
```

Vite écoute sur `0.0.0.0`; le navigateur utilise `/api` sur la même origine. L’API reste liée à `127.0.0.1` et n’est pas appelée directement par le navigateur.

## Scénarios visibles

- `/app/classement` : cycle actif de démonstration et pseudonyme marqué `SYNTHÉTIQUE`.
- `/admin/securise` : connexion admin avec l’un des comptes affichés par le script.
- Cycle 1 : 100 récompenses fictives en attente et un rapprochement fictif lié au cycle en attente de revue. Le compte **réviseur indépendant** peut approuver ou rejeter la preuve marquée `SYNTHETIC ONLY`; l’autre compte peut soumettre une nouvelle version. Il faut garder deux comptes distincts pour la revue indépendante.
- Après approbation du rapprochement du cycle 1, le réviseur peut affecter les fonds synthétiques aux récompenses avec l’action « Réserver ». Cela ne déclenche aucun paiement. `paymentEnabled` reste `false`.
- Cycle 2 : ouvert par le service normal après approbation indépendante d’un reçu de pool explicitement synthétique de 3 465 €, réservé atomiquement avant le démarrage. Il inclut un événement vidéo accepté, un événement refusé, ainsi que des montants `estimated` et `confirmed`; ceux-ci ne deviennent pas des fonds disponibles.

Les montants et utilisateurs sont des fixtures de test. L’empreinte SHA-256 fournie ne correspond pas à une preuve bancaire; aucune transaction réelle n’existe et l’application ne vérifie pas de document.

## Arrêt et remise à zéro

Arrêter les deux processus de preview avant de supprimer **uniquement** le répertoire temporaire exact imprimé par le script. Pour repartir de zéro, exécuter à nouveau le script : il génère une base distincte et de nouveaux mots de passe. Ne jamais copier cette base vers l’environnement normal ou une production.

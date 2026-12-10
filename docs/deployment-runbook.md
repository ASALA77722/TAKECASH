# Runbook de déploiement TakeCash (à appliquer après choix de l’hébergeur)

**Ce document prépare une mise en service ; aucune instance distante, domaine ou dépense n’a été créé.** Ne pas placer de vrais comptes ou données personnelles sur un service gratuit sans vérification des conditions, de la région, de la conservation et des sauvegardes.

## 1. Conditions avant l’ouverture au public

Les binds réseau local, preview Arena et production sont distincts; voir [`run-modes.md`](run-modes.md) pour leurs commandes et l’allowlist Host de Vite.

- Choisir un hébergeur, une région et le type de volume **après comparaison des coûts** (`docs/hosting-comparison.md`). Confirmer la persistance réelle par un test de redémarrage dans un environnement isolé.
- Pour SQLite : un processus/une réplique unique, fichier et WAL sur disque local persistant. Ne pas attacher le même fichier SQLite à plusieurs machines ou réplicas.
- Le service doit lancer `node server/api.mjs` (ou `npm start`) à partir de l’image préparée par le `Dockerfile`; le build doit contenir `dist/index.html`, `server/` et les migrations contiguës de `database/sqlite/`.
- Un proxy TLS de confiance termine HTTPS, remplace les en-têtes `X-Forwarded-Host`, `X-Forwarded-Proto` et `X-Forwarded-For`, et bloque tout accès public direct au port Node.
- Évaluer séparément les prérequis juridiques, de sécurité, d’âge, de fournisseur, de paiements, de confidentialité et de support listés dans `production-checklist.md`. Le code seul ne les valide pas.

## 2. Volume et variables de production

Le `Dockerfile` utilise ces chemins par défaut. Monter un volume persistant, accessible au compte système exécutant Node, sur `/var/lib/takecash` ou remplacer les deux chemins par ceux fournis par l’hébergeur :

```text
TAKECASH_DATABASE_PATH=/var/lib/takecash/data/takecash.sqlite
TAKECASH_BACKUP_DIR=/var/lib/takecash/backups
```

Configurer les valeurs suivantes dans le gestionnaire de variables/secrets de l’hébergeur, jamais dans Git, une image ou les logs :

```text
NODE_ENV=production
TAKECASH_API_HOST=0.0.0.0
PORT=<port fourni par l’hébergeur, si applicable>
TAKECASH_DATABASE_PATH=<chemin absolu du volume persistant>/takecash.sqlite
TAKECASH_BACKUP_DIR=<chemin absolu du stockage de sauvegarde>/backups
TAKECASH_STATIC_DIR=/app/dist
TAKECASH_BACKUP_INTERVAL_MS=86400000
TAKECASH_BACKUP_RETENTION_COUNT=14
TAKECASH_COOKIE_SECURE=true
TAKECASH_TRUST_PROXY=true
TAKECASH_PUBLIC_ORIGIN=https://<domaine-exact>
TAKECASH_ALLOWED_ORIGINS=https://<domaine-exact>
TAKECASH_RATE_LIMIT_SECRET=<au moins 32 octets aléatoires, identique sur toutes les instances et stable>
TAKECASH_MFA_ENCRYPTION_KEY=<base64 ou hex de 32 octets aléatoires, stable>
TAKECASH_BACKUP_ENCRYPTION_KEY=<base64 canonique de 32 octets aléatoires>
TAKECASH_ENABLE_MEMBER_REGISTRATION=false
TAKECASH_EMAIL_VERIFICATION_TTL_HOURS=24
TAKECASH_PASSWORD_RECOVERY_TTL_MINUTES=60
TAKECASH_EMAIL_CHANGE_TTL_HOURS=24
TAKECASH_AUTO_START_FIRST_CYCLE=false
```

Le démarrage en `NODE_ENV=production` échoue volontairement si le proxy de confiance, l’origine HTTPS exacte, les secrets, les chemins absolus ou le build statique sont absents/invalides. `PORT` et `TAKECASH_API_PORT` sont reconnus. Les cookies de session portent `HttpOnly; Secure; SameSite=Strict`; les réponses du site appliquent CSP et HSTS quand le proxy annonce HTTPS.

### Racine des fichiers statiques

En production, `TAKECASH_STATIC_DIR` doit résoudre exactement vers le répertoire public `dist/` du projet; une autre racine ou un `dist/` qui est lui-même un lien symbolique est refusé. Le serveur ne sert jamais de dotfile : `/.env`, `/.env.example` et tout autre chemin dont un segment commence par `.` répondent `404`. Les extensions de clés, certificats, bases locales et configurations privées (`.pem`, `.key`, `.p12`, `.pfx`, `.sqlite`, `.db`, `.conf`, `.ini`, `.yaml`, `.yml`, `.toml`, entre autres) sont également refusées. Seuls les assets publics du build doivent être placés dans `dist/`; ne jamais y copier des secrets. Les contrôles de chemin et de `realpath` continuent de refuser les traversées et liens symboliques sortants. Pour que le quota de contestations partagé reste cohérent, toutes les instances pointant vers la même SQLite doivent aussi utiliser la même valeur stable de `TAKECASH_RATE_LIMIT_SECRET` et des horloges UTC synchronisées.

Aucun adaptateur e-mail n’est branché dans `server/api.mjs`; une réponse ne doit donc jamais être interprétée comme une livraison. L’inscription reste bloquée, et les demandes publiques de vérification/récupération indiquent qu’aucun message n’a été envoyé. Avant l’activation, suivre [`email-security.md`](email-security.md), faire approuver le service/coût et ses traitements de données, injecter un adaptateur vérifié et tester en préproduction. La file d’envoi actuelle est bornée mais en mémoire; elle n’assure pas la reprise des tâches après un redémarrage.

Créer les trois secrets **indépendamment** avec un générateur cryptographique, puis les enregistrer dans le gestionnaire de secrets. Exemple de génération locale sans afficher les valeurs : `openssl rand -hex 32` pour `TAKECASH_RATE_LIMIT_SECRET`, `openssl rand -base64 32` pour `TAKECASH_MFA_ENCRYPTION_KEY` et une autre clé aléatoire pour `TAKECASH_BACKUP_ENCRYPTION_KEY`. Ne jamais confondre les clés. Garder la clé MFA stable tant que des secrets TOTP existent; sa perte rend les comptes admin inutilisables. Conserver la clé de sauvegarde hors du serveur : sa perte rend les archives indéchiffrables. Lors d’une rotation de sauvegarde, garder l’ancienne clé tant qu’une archive chiffrée avec elle doit rester restaurable.

Dimensionner le volume pour la base SQLite, les fichiers temporaires plaintext/ciphertext pendant la sauvegarde et les archives retenues. Un volume de 0,5 Go peut être trop petit. Les sauvegardes de l’application sont chiffrées mais locales ; si `TAKECASH_BACKUP_DIR` reste sur le même volume que SQLite, elles ne couvrent ni perte de volume, ni suppression de projet, ni fermeture du compte. Activer aussi des snapshots du fournisseur et une copie indépendante chiffrée, puis tester leur restauration. Aucun stockage objet externe n’est intégré.

## 3. Domaine, DNS et HTTPS

1. Le propriétaire choisit et achète un domaine après vérification du coût de renouvellement et des droits sur le nom ; aucun domaine n’a été acheté.
2. Configurer chez le registrar les enregistrements DNS demandés par l’hébergeur, puis attendre la propagation. Ne pas exposer l’origine HTTP directe du serveur Node.
3. Activer le certificat TLS automatique de la plateforme ou d’un proxy maintenu. Vérifier que l’URL publique redirige/sert en HTTPS avant d’activer les cookies sécurisés.
4. Définir `TAKECASH_PUBLIC_ORIGIN` et `TAKECASH_ALLOWED_ORIGINS` comme l’origine exacte `https://domaine`, sans chemin ni slash final. Ne pas utiliser `*`.
5. Confirmer que le proxy réécrit les trois en-têtes `X-Forwarded-*`. N’activer `TAKECASH_TRUST_PROXY=true` que si le port direct est privé.

Le certificat TLS et un sous-domaine fourni par l’hébergeur peuvent être inclus dans certaines formules, mais un domaine personnalisé, son renouvellement et les dépassements de trafic peuvent coûter plus. Aucun tarif de registrar n’est supposé ici.

## 4. Création unique du premier administrateur

Ne jamais créer d’admin via une route HTTP : aucune route de bootstrap web n’existe. Après avoir monté le même volume que le service et appliqué la migration, lancer **une seule tâche ponctuelle** avec la même image, le même volume et le gestionnaire de secrets :

```bash
npm run admin:create
```

Fournir `TAKECASH_ADMIN_EMAIL` et `TAKECASH_ADMIN_PASSWORD` uniquement à cette tâche via son mécanisme secret temporaire, sans les placer dans la configuration durable du service web. Le CLI vérifie les paramètres, stocke uniquement un hash scrypt salé et n’affiche pas le mot de passe. Retirer les deux secrets temporaires immédiatement après succès. Le compte est persistant dans SQLite. À la première connexion, terminer l’enrôlement TOTP, conserver hors ligne les codes de secours et valider une action administrative non financière après step-up MFA; puis garder l’identifiant selon la procédure interne.

La création du premier admin n’active ni cycle ni paiement. La variable `TAKECASH_AUTO_START_FIRST_CYCLE=true` est refusée en production : le démarrage du premier cycle reste une décision humaine après validations externes. De même, l’expiration des 24 h ne finalise pas le classement : un admin actif doit approuver le snapshot exact avec un motif, après résolution des contestations et vérification des 100 rangs.

## 5. Vérifications avant et après redémarrage

Depuis un navigateur ou un client HTTP externe, sur le domaine HTTPS :

| Contrôle | Résultat attendu |
| --- | --- |
| `GET /api/health` | `200`, `{"status":"ok"}` |
| `GET /app/classement` | `200`, l’application React chargée directement sur la route |
| `GET /api/leaderboard/public` | `200`, contenu public persistant en production normale; un fixture synthétique n’est permis que dans le mode démo privée protégé décrit dans [`private-demo-deployment.md`](private-demo-deployment.md) |
| `GET /api/admin/overview` sans cookie | `403` |
| `POST /api/auth/register` même avec l’origine publique | `403`, `registration_disabled` |
| Connexion initiale au compte admin | `202`, défi d’enrôlement MFA et cookie de pré-authentification sécurisé |
| Confirmation TOTP de l’enrôlement | `200`, session et cookie `HttpOnly`, `Secure`, `SameSite=Strict`, codes de secours affichés une seule fois |
| `GET /api/admin/overview` avec cookie admin | `200` |
| Écriture admin sans MFA récent | `403`, `admin_mfa_step_up_required`; code TOTP récent puis écriture contrôlée |

Pour valider la persistance en préproduction : créer seulement un compte de test, se connecter, redémarrer complètement le processus et vérifier que `/api/auth/me` retrouve la session/compte ainsi que l’aperçu admin. La base locale est ouverte avec WAL et `synchronous=FULL`; ce test de processus ne prouve pas que le disque distant est durable — c’est au propriétaire de le refaire sur le volume de l’hébergeur.

Ne pas utiliser de données réelles pour valider les routes admin. Les déploiements normaux ne chargent aucun fixture synthétique. Une démo Internet privée doit suivre [`private-demo-deployment.md`](private-demo-deployment.md) : Basic Auth côté serveur, classement d’affichage explicitement synthétique et non persistant, compte membre `@takecash.invalid` sur une base neuve, sans compte admin. Le parcours admin synthétique de [`synthetic-preview.md`](synthetic-preview.md) reste local et ne doit pas être réutilisé pour cette démo.

## 6. Sauvegarde et restauration

En production, le serveur crée une sauvegarde chiffrée au démarrage puis selon `TAKECASH_BACKUP_INTERVAL_MS` (24 h par défaut), en conserve le nombre défini par `TAKECASH_BACKUP_RETENTION_COUNT` (14). Le CLI manuel est également disponible :

```bash
npm run backup:create
npm run backup:restore -- /chemin/absolu/archive.sqlite.aesgcm /chemin/absolu/nouvelle-restauration.sqlite
```

`backup:restore` refuse d’écraser un fichier existant, vérifie l’authentification AES-GCM, l’intégrité SQLite et la version du schéma ; il écrit dans un nouveau fichier en permissions privées. Le second chemin doit être nouveau et sur un stockage persistant. En production, le CLI exige les mêmes variables/secrets et le build `dist`.

**Exercice de restauration contrôlé :**

1. Sur une préproduction isolée, identifier la bonne archive, la clé correspondante et un nouveau chemin de restauration.
2. Exécuter `npm run backup:restore` vers ce nouveau fichier ; vérifier le résultat, puis ouvrir une copie avec SQLite et contrôler `PRAGMA integrity_check` et `schema_migrations`.
3. Pour un échange réel, arrêter le service proprement, conserver la base originale et ses éventuels fichiers `-wal`/`-shm` sous un nom de quarantaine, placer la copie restaurée à l’emplacement attendu, puis redémarrer et vérifier les routes/session. Ne jamais faire la permutation en laissant le processus SQLite ouvert.
4. Garder l’ancienne base jusqu’à validation, puis appliquer la politique de conservation/suppression approuvée.

Les tests automatisés couvrent chiffrement, mauvais secret, restauration vers un nouveau fichier, rétention, routes protégées et redémarrage de l’API dans un répertoire temporaire. Ils ne prouvent ni les sauvegardes distantes ni la durabilité d’un fournisseur qui n’a pas été choisi.

## 7. Limites non levées

Aucun hébergement, domaine, adaptateur de courrier, paiement, fournisseur publicitaire ou stockage de sauvegarde hors site n’est connecté. La MFA admin, la récupération par jetons, le contrôle e-mail, les limites persistantes et les journaux locaux sont implémentés mais restent à tester/revoir sur la configuration cible. La vérification d’âge/pays, une protection centralisée si plusieurs instances, alertes hors base, audit indépendant, RGPD et supervision demeurent bloquants avant un lancement public ou financier.

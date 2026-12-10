# Railway Free — préparation de la démo privée TAKECASH

**Préparation locale seulement.** Aucun compte, projet, service, domaine, volume ou secret Railway n’a été créé. Aucun déploiement ni seed n’a été lancé. Cette procédure ne vaut pas autorisation de création ou de mise en ligne.

Le dépôt indique que Railway Free a été examiné le **8 décembre 2026**; ses conditions ci-dessous viennent de [`hosting-comparison.md`](hosting-comparison.md), pas d’une vérification en direct pendant cette passe. L’accès aux pages officielles de Railway et le CLI Railway n’ont pas été utilisés. Reconfirmer prix, quotas, facturation et comportement de suspension directement dans Railway avant toute action. Si Railway demande une carte, propose un upgrade payant obligatoire ou ne garantit pas l’arrêt sans dépassement, **ne pas continuer**.

## 1. Compatibilité technique

| Élément | Résultat de l’inspection du dépôt | Condition / limite Railway |
| --- | --- | --- |
| Runtime | Node.js 22; `Dockerfile.private-demo` utilise `node:22-bookworm-slim`. Le lockfile est installé par `npm ci`, puis `npm run build` compile le client et le serveur démarre par `node server/api.mjs`. | Railway doit construire le Dockerfile dédié et injecter son `PORT`. `railway.toml` sélectionne ce Dockerfile. Ce fichier de configuration n’a pas été validé avec Railway CLI. |
| Adresse/port | L’API se lie à `0.0.0.0`; en production elle prend `PORT` et accepte une origine HTTPS exacte. | Ne pas définir `TAKECASH_API_PORT`; laisser la plateforme fournir `PORT`. La portée réseau réelle et l’absence d’accès direct au port doivent être contrôlées dans le service créé ultérieurement. |
| SQLite | `better-sqlite3`, WAL et un seul processus applicatif. Le chemin prévu est `/var/lib/takecash/data/takecash.sqlite`. | Monter un volume Railway sur **`/var/lib/takecash`** avant le démarrage; garder une seule réplique, ne pas partager le fichier et ne pas compter sur le filesystem éphémère du conteneur. Le montage de volume n’est pas défini par `railway.toml`. Si Free ne permet pas le volume annoncé, c’est un blocage — ne pas remplacer par du stockage éphémère ou payant. |
| Sauvegardes | Le dossier est `/var/lib/takecash/backups`, sur le même volume que SQLite; l’image dédiée conserve deux archives locales et en produit au démarrage puis selon l’intervalle configuré. | Ce n’est **pas** une sauvegarde hors volume. Perdre ou supprimer le volume perdrait la base et ses archives. Le service gratuit peut dormir, donc l’intervalle interne n’est pas une garantie d’exécution. Ne pas activer les snapshots gérés ou un stockage externe potentiellement payants. |
| HTTPS / Basic Auth | L’image dédiée active Basic Auth et le mode synthétique; elle exige les identifiants Basic et la configuration de production pour démarrer. Les requêtes non HTTPS reçoivent `426`; les cookies sont sécurisés et l’application fait confiance au proxy explicitement configuré. | Utiliser uniquement le domaine HTTPS Railway fourni et vérifier que le proxy transmet `X-Forwarded-Proto: https`. Si ce test échoue, arrêter; ne pas assouplir le contrôle HTTPS. `/api/health` exige aussi Basic Auth et HTTPS; elle ne révèle que `ok`/`unavailable`. |
| Publicité / argent / administration | Pas de fournisseur, callback ni e-mail; paiement désactivé; inscription fermée; aucun admin n’est créé par le seed. Le classement privé est un fixture en mémoire, marqué synthétique. | Ne configurer aucun service/add-on externe ni compte admin. Les API admin continuent d’exiger une session admin; aucun compte admin de démo n’est fourni. |

La base et les sauvegardes se trouvent donc bien sous le point de montage attendu **si le volume est attaché au bon chemin**. Le démarrage privé de production refuse l’ouverture de SQLite tant que `TAKECASH_DEMO_VOLUME_MOUNTED=true` n’a pas été confirmé. Cette variable est une confirmation opérateur, pas une preuve système : vérifier le montage dans le tableau de bord et faire un test de redémarrage contrôlé, après autorisation, en surveillant le crédit consommé.

## 2. Offre Free et garde-fous de coût

Le comparatif local rapporte pour Free : **0 $/mois sans carte**, **5 $ d’usage mensuel inclus**, jusqu’à **0,5 Go de RAM par service** et un volume de **0,5 Go**. Il indique aussi une veille après environ **5–10 minutes sans trafic sortant**, un réveil à la requête, et l’arrêt des services lorsque le crédit est épuisé. Il n’y a pas de domaine personnalisé ni de cron sur cette formule selon ce comparatif. Ce sont des informations datées à revalider; elles ne garantissent ni disponibilité ni pérennité du plan.

Les conditions d’exploitation proposées sont strictes :

- rester sur **Free uniquement**; aucune bascule vers Hobby, aucun abonnement, aucune carte et aucun moyen de paiement;
- un seul service, une instance, pas de mise à l’échelle ni de réplique supplémentaire;
- utiliser le sous-domaine HTTPS fourni; ne pas acheter de domaine;
- n’activer ni snapshots payants, ni sauvegarde hors site, ni e-mail, monitoring ou add-on externe;
- vérifier l’usage avant et après chaque séance. Quand le crédit est épuisé, accepter l’arrêt/la suspension et attendre le renouvellement éventuel; ne pas ajouter de carte ni cliquer sur un upgrade;
- si l’interface ne permet pas de garantir l’absence de facturation au-delà du crédit, ne pas créer le service.

**Scénario de test indicatif :** un service Node, une réplique, le volume de 0,5 Go, le domaine fourni et une courte séance Safari d’environ 30 minutes, sans service externe. Le **montant payable visé est 0 $** si l’offre Free actuelle fonctionne réellement sans carte et sans mise à niveau. L’usage exact (build, RAM/CPU, stockage, trafic et réveils) n’est pas calculable avec les données locales; il consommera une partie du crédit annoncé, jusqu’à 5 $/mois. Ni le coût exact en unités de consommation, ni la disponibilité du crédit pour une période future ne sont vérifiés. Un test plus long peut simplement s’arrêter en épuisant le crédit; ne pas tenter de le faire fonctionner en payant.

Le tarif exact du domaine personnalisé est inconnu et un domaine n’est pas nécessaire. La formule Hobby est explicitement exclue, même si l’interface la présente comme une option.

## 3. Fichiers de configuration préparés

- [`../railway.toml`](../railway.toml) : sélectionne le builder Docker et `Dockerfile.private-demo`; aucun plan, volume, domaine, health check ni paiement n’est configuré par ce fichier.
- [`../Dockerfile.private-demo`](../Dockerfile.private-demo) : image réservée à la démo. Elle compile le bandeau synthétique, fixe les protections du mode privé, désactive l’inscription et l’ouverture automatique d’un cycle, utilise les chemins du volume et démarre `node server/api.mjs`. Le démarrage exige les identifiants privés, les secrets de production et la confirmation du montage du volume.
- [`../deploy/private-demo/server.env.template`](../deploy/private-demo/server.env.template) : noms et chemins de variables avec placeholders uniquement; ne pas le déposer comme fichier `.env`.
- [`private-demo-deployment.md`](private-demo-deployment.md) : architecture, seed gardé, coût comparatif et risques communs.

`railway.toml` ne peut pas sélectionner ni verrouiller l’offre Free, refuser une carte, poser un plafond de dépenses, créer un volume, ou empêcher un opérateur de choisir un plan payant. Ces contrôles restent des étapes manuelles et vérifiables dans Railway.

## 4. Étapes manuelles — uniquement après autorisation explicite

### A. Précontrôles et création du service

1. Utiliser seulement un compte Railway **déjà existant** et admissible à Free. Ne pas créer de compte. Confirmer dans le compte que le plan est bien gratuit, sans carte ni moyen de paiement, que l’usage s’arrête au plafond gratuit et qu’aucun upgrade automatique n’est activé. Si l’un de ces points est impossible à confirmer, arrêter.
2. Créer un projet/service privé vide uniquement après accord explicite. La configuration doit être lue depuis la racine du dépôt, où `railway.toml` désigne `Dockerfile.private-demo`. Ne créer ni service public ni service de production.
3. Le checkout actuel contient des changements locaux non commités/non poussés. Une intégration Railway qui lit GitHub ne peut donc pas récupérer cet état sans push, qui reste interdit. Après autorisation distincte de mise en ligne, l’alternative est un déploiement depuis le checkout local via Railway CLI, ce qui téléverse le code et **déploie**; ne pas exécuter `railway up` avant cette autorisation. Ne pas déployer `main` à la place des changements locaux.
4. Si Railway demande une carte, une mise à niveau, un add-on payant ou un réglage qui autorise des dépassements facturés, quitter sans confirmer.

### B. Volume et service

1. Attacher un volume neuf de **0,5 Go** au service, monté exactement sur `/var/lib/takecash`, avant son premier démarrage. Pas de réplique supplémentaire. Le volume n’est pas décrit dans `railway.toml` et doit être vérifié dans l’interface.
2. La base sera `/var/lib/takecash/data/takecash.sqlite`; les sauvegardes locales seront sous `/var/lib/takecash/backups`, donc sur **ce même volume**. Garder une rétention locale de deux archives; ne pas activer de backup/snapshot géré payant.
3. Ne pas réutiliser `.data`, une base de production, un volume partagé ou une ancienne base. Le volume gratuit est petit; surveiller l’espace et le crédit.

### C. Variables et secrets

1. Copier les variables non secrètes et générer les secrets uniquement dans l’interface Railway, d’après `deploy/private-demo/server.env.template`. Le modèle n’est pas à charger comme `.env`.
2. Railway fournit `PORT`; ne pas définir `TAKECASH_API_PORT`. Conserver les valeurs de l’image privée : `NODE_ENV=production`, bind `0.0.0.0`, `TAKECASH_PRIVATE_DEMO=true`, `TAKECASH_SYNTHETIC_PREVIEW=true`, `TAKECASH_ENABLE_MEMBER_REGISTRATION=false`, `TAKECASH_AUTO_START_FIRST_CYCLE=false`, cookies sécurisés et proxy de confiance. Après vérification du volume attaché à `/var/lib/takecash`, définir `TAKECASH_DEMO_VOLUME_MOUNTED=true`; sans ce marqueur, le processus refuse l’ouverture de SQLite.
3. Générer un identifiant/mot de passe Basic Auth forts (mot de passe aléatoire d’au moins 24 octets), un rate-limit secret d’au moins 32 octets et deux clés indépendantes de 32 octets pour MFA/sauvegardes. Le mot de passe Basic Auth et celui du membre synthétique doivent être distincts. Ne les mettre ni dans Git, ni dans ce dépôt, ni dans la conversation, ni dans une commande shell.
4. Générer le domaine Railway fourni avant le premier démarrage si possible. Puis remplir `TAKECASH_PUBLIC_ORIGIN` et `TAKECASH_ALLOWED_ORIGINS` avec la même origine exacte, par exemple `https://<nom-fourni>.up.railway.app`, sans chemin ni slash final. Le domaine concret est inconnu jusqu’à sa création. Aucun domaine personnalisé ne doit être ajouté.
5. Ne pas définir `TAKECASH_ADMIN_EMAIL`, `TAKECASH_ADMIN_PASSWORD` ni un fournisseur publicitaire, e-mail, paiement ou callback. Les variables `TAKECASH_DEMO_*` sont réservées à la tâche ponctuelle de seed, jamais au service web.

Le premier démarrage doit échouer proprement tant que le montage du volume n’est pas confirmé, ou que les identifiants Basic, les clés, l’origine HTTPS et la configuration de production sont incomplets; ne pas désactiver les contrôles pour obtenir un démarrage.

### D. Démarrage, domaine et contrôles

La commande du conteneur est `node server/api.mjs`; Railway doit injecter `PORT`. Pas de cron et pas de commande de paiement. Aucun `healthcheckPath` n’est mis dans `railway.toml` : le serveur privé renvoie `426` aux requêtes directes non HTTPS, ce qui peut faire échouer un health check interne en HTTP. Le test de disponibilité doit se faire sur le domaine public HTTPS; si Railway exige un probe interne, confirmer qu’il passe par un proxy de confiance HTTPS avant de configurer quoi que ce soit. Ne jamais affaiblir la vérification HTTPS.

Après autorisation de déploiement, contrôler depuis le domaine généré :

- `GET https://<domaine>/api/health` sans Basic Auth : `401`; après le challenge Basic, `200` et seulement `{"status":"ok"}`. HTTPS reste obligatoire même pour cette route de santé;
- `GET https://<domaine>/` sans Basic Auth : `401` et challenge Basic;
- l’écran de connexion Basic Auth, puis le bandeau global synthétique; sur la page classement, confirmer `syntheticPreview: true`, les pseudonymes `SYNTHÉTIQUE` et la mention que les rangs sont fictifs;
- inscription refusée (`403`), routes admin refusées sans rôle/session admin, et aucun paiement/retrait/fournisseur connecté;
- Safari sur iPhone : page en HTTPS, prompt Basic, navigation responsive et compte membre de démo seulement après le seed autorisé;
- après une séance, usage Railway et espace du volume. Un test de redémarrage pour la persistance est nécessaire avant de considérer le stockage confirmé, mais il consomme du crédit et doit être autorisé.

Le point d’en-tête `X-Forwarded-Proto: https`, le certificat, le routage et le volume **ne peuvent pas être vérifiés sans un service Railway réel**. Un refus `426`, un `401` de santé après Basic Auth, ou l’absence de volume signifie arrêt de la procédure, pas désactivation de la sécurité.

### E. Compte synthétique (optionnel, non exécuté)

Le compte membre n’est créé que si un accès de démonstration authentifié est nécessaire. Il faut lancer `npm run demo:seed` avec **la même image et le même volume déjà monté**, une seule fois, avec `TAKECASH_DEMO_VOLUME_MOUNTED=true`, `TAKECASH_DEMO_SEED_CONFIRM=I_CONFIRM_NEW_PRIVATE_DEMO_DATABASE`, une adresse `@takecash.invalid` et un mot de passe fictif fort. Ne jamais le lancer depuis le checkout local avec des variables Railway : cela viserait une base locale, pas le volume distant.

La disponibilité d’une tâche de commande ponctuelle Railway Free attachée au même volume n’a pas été vérifiée. C’est un **blocage** pour le compte de démo : ne pas improviser avec `railway run`, un service temporaire ou un volume différent. Si Railway ne permet pas cette tâche sans coût supplémentaire et avec le même volume, garder la démo sans connexion membre ou demander une autre décision; ne pas ajouter de service payé.

### F. Arrêt et suppression

1. Finir la séance et arrêter/suspendre le service depuis le tableau de bord Railway; si le crédit gratuit est épuisé, le laisser arrêté. Ne pas ajouter de carte, ne pas upgrader vers Hobby et ne pas redémarrer en boucle.
2. Pour mettre définitivement fin à l’essai, supprimer le service puis vérifier séparément l’état du volume et de tout add-on. Supprimer également le volume si aucune donnée synthétique n’est à conserver et si son maintien peut consommer du crédit. La suppression du volume efface définitivement SQLite **et** les sauvegardes qui s’y trouvent; aucun backup hors volume n’est prévu.
3. Contrôler ensuite l’écran d’usage/facturation : aucun service, volume, snapshot, domaine payant ou autre ressource ne doit rester actif. Les intitulés exacts des commandes d’arrêt/suppression peuvent évoluer; ne confirmer une suppression de volume qu’après avoir accepté la perte de toutes les données fictives.

## 5. Blocages connus aujourd’hui

- Les limites et le tarif Railway sont ceux d’un comparatif local daté, pas vérifiés en direct. L’arrêt à épuisement du crédit, l’absence de carte, les conditions du volume et la disponibilité actuelle de Free doivent être confirmés avant création.
- Aucun service n’existe pour valider le build Railway, le routage `PORT`, le proxy HTTPS, le domaine, le volume ou le comportement de veille.
- Le dépôt n’a pas été poussé; l’intégration GitHub ne verra pas ces changements locaux. Aucun commit/push n’est autorisé. Un futur upload via CLI serait déjà un déploiement et exige son propre accord.
- La création d’un compte membre distant est suspendue tant que la tâche ponctuelle sur le même volume n’est pas confirmée sans coût additionnel.
- Pas de sauvegarde indépendante gratuite préparée; perte/suppression du volume = perte de la base et des archives locales.
- Aucune vérification visuelle Safari/iPhone n’a été faite. Aucun coût d’usage exact ni disponibilité permanente ne peut être promis.

Tant que ces points ne sont pas résolus et qu’une autorisation explicite n’est pas donnée, rester en préparation locale. **Ne créer aucun compte, service, volume, domaine ou déploiement.**

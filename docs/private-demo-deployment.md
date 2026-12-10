# TAKECASH — préparation d’une démo privée

**État : préparation locale uniquement. Aucun compte d’hébergement, volume, domaine, déploiement ou secret distant n’a été créé.** Ce document et la configuration sous `deploy/private-demo/` ne valent pas autorisation de mise en ligne.

## Architecture et adéquation

TAKECASH est une application React/Vite servie en production par son API Node.js. L’API utilise `better-sqlite3`; la base doit rester sur un **volume persistant local à une seule instance**. Les migrations et sauvegardes chiffrées sont intégrées, mais les sauvegardes de l’application restent sur le volume configuré : elles ne protègent pas contre la perte de ce même volume.

La préparation ajoute un mode de démo optionnel sans modifier le parcours de production par défaut :

- Le build Docker normal (`Dockerfile`) garde `VITE_SYNTHETIC_PREVIEW=false`. L’image dédiée `Dockerfile.private-demo` intègre cette bannière à `true` et force aussi au démarrage le mode privé/synthétique; elle exige les secrets Basic Auth et la configuration de production avant d’écouter.
- `TAKECASH_PRIVATE_DEMO=true` active une authentification HTTP Basic côté serveur devant les pages statiques et les API. Le mot de passe reste dans les variables secrètes du service; il n’est pas inclus dans le JavaScript.
- Toutes les pages et routes API, y compris `GET /api/health`, exigent Basic Auth. La santé ne révèle que `ok` ou `unavailable`; elle exige aussi HTTPS en production. Les requêtes que le proxy ne signale pas comme HTTPS reçoivent `426`.
- `TAKECASH_SYNTHETIC_PREVIEW=true` est refusé si le gate privé n’est pas actif. Dans ce mode, `/api/leaderboard/public` renvoie un fixture **en lecture seule**, non écrit dans SQLite, avec pseudonymes préfixés `SYNTHÉTIQUE`, compteurs fictifs et champ `syntheticPreview: true`. Il ne crée aucun événement vidéo, revenu, reçu, fonds, récompense payable ou paiement.
- `npm run demo:seed` est un outil ponctuel distinct : avec confirmation explicite et une base vide sur un volume dédié, il peut créer **un membre** avec une adresse `@takecash.invalid`. Il refuse un chemin dans le dépôt (dont `.data`), toute base qui contient des enregistrements, un schéma ancien, un gate absent ou une configuration de production invalide. Il ne crée aucun admin. Le mot de passe de démo n’est pas imprimé.
- L’inscription HTTP reste désactivée en production. Le rôle admin, la MFA et les contrôles d’écriture existants restent en place. Ne pas lancer `npm run admin:create` pour cette démo.

Le fichier de paramètres indicatif est [`../deploy/private-demo/server.env.template`](../deploy/private-demo/server.env.template). Il ne contient aucun secret utilisable.

## Hébergement et coût

Le dépôt contient une comparaison de tarifs datée du **8 décembre 2026** dans [`hosting-comparison.md`](hosting-comparison.md). Les offres changent : contrôler les conditions sur les pages officielles juste avant toute création de service. Aucun prix ci-dessous ne constitue un devis ni une autorisation de dépense.

| Option | Coût documenté | Compatibilité et risque | Avis pour cette démo |
| --- | ---: | --- | --- |
| **Railway Free** | **0 $/mois**, sans carte, crédit d’usage annoncé de 5 $/mois | Volume persistant de **0,5 Go**; le service peut dormir et s’arrêter si le crédit est épuisé. Pas de domaine personnalisé sur Free; utiliser le sous-domaine HTTPS fourni. Les conditions de conservation du volume et les quotas doivent être reconfirmés avant création. | **Retenu pour préparer la démo**, sous réserve de reconfirmer que le plan est à 0 $, sans carte ni bascule payante. Une seule instance SQLite; voir le [guide Railway dédié](railway-private-demo.md). |
| **Oracle Cloud Always Free** | **0 $ dans les quotas Always Free** | VM et disque durables possibles, mais administration Linux/TLS complète, capacité régionale incertaine et risque de reprise des ressources inactives. Un domaine n’est pas inclus. | Possible sans abonnement si les quotas sont respectés; plus d’opérations et de risques de configuration. Pas retenu pour l’instant. |
| **Google Cloud Always Free** | **0 $ dans les limites mensuelles** | Compte de facturation requis, dépassements facturables et VM gratuite limitée à certaines régions américaines. | Moins adapté au besoin Paris/Europe et à l’interdiction de dépenses. |
| **Render Free** | **0 $/mois** | Système de fichiers éphémère : SQLite serait perdue à l’arrêt ou au redéploiement. | **Incompatible** avec cette base. |
| **Fly.io** | Crédit ponctuel et consommation ensuite; carte et dépassement facturable possibles | SQLite sur volume techniquement possible, mais tarifs régionaux et risque de facturation. | À écarter pour la contrainte « aucune dépense ». |

Une formule Render payante est évaluée dans la comparaison du dépôt à environ **7 $/mois + 0,25 $/Go/mois** (≈ **7,25 $/mois pour 1 Go**, hors bande passante). Elle n’est pas retenue et ne doit pas être activée. Le coût d’un domaine personnalisé dépend du registrar et n’est pas vérifié ici; il n’est pas nécessaire si le sous-domaine gratuit du fournisseur est conservé. Taxes, quotas, prix après crédit et conditions de suppression de volume restent à confirmer avant toute action.

**Choix de préparation :** Railway Free avec sous-domaine fourni, aucune carte bancaire, un seul service, une seule instance, un volume de 0,5 Go et aucune mise à l’échelle. Ce choix n’est pas une vérification actuelle de l’offre ni une autorisation de créer le service. Si une de ces conditions n’est plus vraie, arrêter la procédure; ne jamais basculer vers Hobby ou un service payant.

## Configuration distincte

1. Pour Railway, utiliser la configuration `railway.toml` à la racine, qui sélectionne `Dockerfile.private-demo`; ne pas sélectionner le `Dockerfile` générique. Voir [`railway-private-demo.md`](railway-private-demo.md) pour la procédure Railway et ses limites non vérifiées en direct.
2. Sur le service web, utiliser `NODE_ENV=production`, le proxy HTTPS du fournisseur, `TAKECASH_COOKIE_SECURE=true`, `TAKECASH_TRUST_PROXY=true`, `TAKECASH_PRIVATE_DEMO=true`, `TAKECASH_SYNTHETIC_PREVIEW=true`, `TAKECASH_ENABLE_MEMBER_REGISTRATION=false` et `TAKECASH_AUTO_START_FIRST_CYCLE=false`. Après avoir monté le volume dédié, définir aussi `TAKECASH_DEMO_VOLUME_MOUNTED=true` (confirmation opérateur, à vérifier contre le montage réel).
3. Monter un volume **neuf et dédié** à `/var/lib/takecash`, avec la base sous `/var/lib/takecash/data/takecash.sqlite` et les sauvegardes sous `/var/lib/takecash/backups`. Ne pas réutiliser `.data`, une base locale, une base de production ou un volume partagé entre instances.
4. Après attribution du sous-domaine HTTPS par le fournisseur, configurer `TAKECASH_PUBLIC_ORIGIN` et `TAKECASH_ALLOWED_ORIGINS` avec **exactement** `https://<sous-domaine>`, sans chemin ni slash final. Vérifier que le proxy transmet `X-Forwarded-Proto: https` et que l’origine directe de Node n’est pas publiée.
5. Ajouter au gestionnaire de secrets, sans les mettre dans Git : un identifiant et un mot de passe Basic Auth aléatoire d’au moins 24 octets; un `TAKECASH_RATE_LIMIT_SECRET` d’au moins 32 octets; des clés distinctes de 32 octets pour MFA et sauvegarde. L’identifiant/mot de passe d’accès privé et le mot de passe du membre de démo sont deux secrets différents.
6. **Après autorisation et sur le volume neuf uniquement**, lancer une seule fois `npm run demo:seed` comme tâche ponctuelle, avec le même volume et les variables dédiées `TAKECASH_DEMO_VOLUME_MOUNTED=true`, `TAKECASH_DEMO_SEED_CONFIRM=I_CONFIRM_NEW_PRIVATE_DEMO_DATABASE`, `TAKECASH_DEMO_MEMBER_EMAIL=demo-member@takecash.invalid` et un mot de passe de démo fort. Ne pas ajouter ce mot de passe au service web; le transmettre uniquement aux testeurs autorisés par un canal sûr.
7. Vérifier les réponses attendues avant d’envoyer l’URL : sans Basic Auth, `/`, les API et `/api/health` répondent `401`; avec Basic Auth et HTTPS, la santé renvoie seulement `ok`/`unavailable`; inscription `403`; routes admin refusées sans session admin; classement explicitement synthétique; aucune connexion publicitaire, financière, e-mail ou paiement. Vérifier ensuite l’ouverture du sous-domaine HTTPS et la connexion du compte démo sur Safari iPhone.

Les étapes 1–7 n’ont pas été exécutées. Railway est retenu pour la préparation, mais le tarif et les quotas n’ont pas été revérifiés en direct. La création de compte/service, la génération/installation des secrets, l’attachement d’un volume, le seed et toute exposition réseau attendent une autorisation explicite. Les spécificités manuelles et blocages connus sont dans [`railway-private-demo.md`](railway-private-demo.md).

## Mesures et limites

- **Accès privé :** le gate Basic Auth protège toutes les pages et routes API, y compris `/api/health`, avec un mot de passe partagé. Les cookies TAKECASH restent séparés, `HttpOnly`, `Secure` et `SameSite=Strict` en production.
- **Comptes :** pas d’inscription publique; le seed crée un membre synthétique `@takecash.invalid`, aucun admin, aucune adresse e-mail réelle. Aucun fournisseur d’e-mail n’est ajouté.
- **Classement :** les fausses lignes sont un fixture API seulement, explicitement signalé; elles ne sont ni persistées ni transformées en événements validés.
- **Argent et publicité :** aucun fournisseur ni callback n’est configuré; `paymentEnabled` reste désactivé et aucun paiement/retrait n’est déclenché. Le barème à l’écran reste indicatif et non financé.
- **Stockage :** SQLite exige une seule instance et un volume durable. Le plafond de 0,5 Go peut être serré; les sauvegardes applicatives sont sur le même volume et ne sont pas une copie indépendante. N’utiliser que des données fictives et ne saisir aucune donnée personnelle ou bancaire.
- **Confidentialité :** Basic Auth utilise un secret commun, transmis à chaque requête sous TLS et mémorisé par le navigateur; si le secret est partagé au-delà des testeurs, le révoquer/renouveler. L’adresse `.invalid` n’est pas une vraie boîte et la récupération e-mail ne peut pas fonctionner.
- **Disponibilité :** le gratuit peut dormir, limiter les ressources ou retirer le service/volume selon ses conditions. La démo n’est ni une production ni un service commercial.

## Décisions attendues avant la suite

1. Après accès manuel à l’offre Railway actuelle, vérifier qu’elle reste **Free à 0 $ payable**, ne demande pas de carte et arrête/suspend le service au lieu de facturer après le crédit; sinon, ne pas continuer.
2. Conserver le sous-domaine HTTPS Railway fourni, sans acheter de domaine.
3. Donner séparément une autorisation explicite de création/déploiement; cette mission n’en est pas une.
4. Saisir les secrets uniquement dans le gestionnaire Railway, jamais dans la conversation.

Sans ces décisions, le dépôt reste préparé localement et rien n’est publié.

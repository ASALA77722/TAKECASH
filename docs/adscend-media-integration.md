# Pré-intégration Adscend Media — état vérifié et décision fail-closed

**Revue documentaire : 8 décembre 2026**

**Statut : investigation et architecture proposée uniquement — aucune intégration ni activation**

## Décision en bref

Adscend documente des intégrations web pour PixelPointTV/Offer Wall, des APIs d’offres, ainsi que des postbacks serveur-à-serveur pour l’Offer Wall et le Rewarded Video des SDK mobiles. Cela ne suffit pas à établir que le parcours **PixelPointTV vidéo autonome sur le site web** fournit à TAKECASH un callback par visionnage avec une identité de transaction unique, une signature vérifiable, une politique de rejeu/réessai connue et des événements de correction. La documentation publique consultée ne décrit pas la signature du postback; la page détaillée de variables renvoie vers une partie du tableau de bord qui demande une connexion.

**Conséquence : aucun adaptateur Adscend, endpoint de callback, appel d’API, compte, identifiant, clé, offre ou vidéo n’a été créé, testé contre le fournisseur ou activé.** Le helper HMAC existant dans TAKECASH n’est pas une implémentation Adscend. N’accepter aucun signal navigateur comme preuve de visionnage et ne compter aucune vidéo Adscend tant que les questions bloquantes de ce document ne sont pas résolues par des documents ou une confirmation écrite du fournisseur.

Cette revue n’a créé aucun compte Adscend, n’a utilisé aucune clé ou donnée d’exemple comme identifiant réel, n’a interrogé aucun endpoint d’offres, n’a engagé aucun frais, n’a touché ni `.env` ni `.data`, et n’a modifié aucun déploiement Cloudflare.

## Audit de l’état TAKECASH

| Zone | État vérifié | Limite importante |
| --- | --- | --- |
| Fournisseurs | `src/data/providers.ts` est vide; `database/sqlite/001_initial.sql` ne sème aucun fournisseur. | Aucun adaptateur/approbation Adscend n’est déclaré dans le code audité. La seule autre occurrence existante est un sélecteur CSS `--adscend` inutilisé, pas une offre ni une fiche affichée. Le contenu d’un éventuel `.data` n’a pas été inspecté ni modifié. |
| Adaptateurs | `ProviderAdapterRegistry` est vide. `verifyTimestampedHmacSha256` est une primitive générique de test (timestamp millisecondes, format `sha256=<hex>`), explicitement non liée à un fournisseur. | Ce format ne doit surtout pas être présenté ni utilisé comme protocole Adscend. La fenêtre temporelle ne suffit pas, à elle seule, à empêcher le rejeu d’un même message; la déduplication persistante reste nécessaire. |
| Callback HTTP | La liste de routes de `server/http.mjs` ne contient pas de callback public fournisseur; les routes inconnues retournent 404. | `recordProviderVideoLifecycleEvent` est une frontière interne, pas une route utilisable par Adscend. |
| Contrat vidéo | `server/video-ad-event-contract.mjs` valide une enveloppe interne normalisée après authentification par un futur adaptateur. | Il ne vérifie ni signature ni protocole Adscend. Ses états et identifiants ne constituent pas le schéma d’un postback Adscend. |
| Cycle de vie et doublons | Le service et les tables SQLite imposent des transitions, une unicité des événements par fournisseur et une revendication unique des conversions; les journaux/corrections concernés sont append-only. | Le service actuel attend une séquence interne `started → completed → validated`. La documentation Rewarded Video consultée décrit un postback quand la vidéo est regardée jusqu’au bout, pas un contrat public Adscend de trois callbacks distincts. Un adaptateur et une frontière atomique adaptés au vrai message seraient nécessaires. |
| Revenus et finances | `video_ad_revenue_entries` sépare les stades `estimated` et `confirmed`; `recordProviderRevenueEntry` est interne, idempotent, et n’est pas appelé par une route publique. Les recettes encaissées font l’objet de rapprochements séparés avec justificatif référencé et revue indépendante. | Rien n’importe automatiquement un rapport Adscend ni ne vérifie une pièce bancaire. Une empreinte SHA-256 identifie une preuve, mais ne prouve pas son contenu ou l’encaissement. |
| Solde utilisateur et paiement | Un événement accepté peut augmenter le compteur du classement. Il n’existe pas de portefeuille crédité par callback ni d’intégration d’envoi de paiement; les migrations bloquent les états de paiement `processing`/`paid`. | Un compteur de vidéos, un revenu estimé/confirmé et un paiement encaissé sont des notions distinctes. |

Les migrations pertinentes sont `database/sqlite/002_video_only_and_reviews.sql`, `003_financial_controls.sql`, `006_verified_cycle_funding.sql` et `007_financial_receipt_reversals.sql`. L’exigence de financement du cycle (346 500 centimes EUR dans le modèle actuel) concerne le budget de prix du produit; elle n’est ni un revenu Adscend ni une preuve d’encaissement.

## Ce que les sources officielles établissent

### Parcours web et disponibilité

- L’article [Getting Started with Our Offer Wall and PixelPointTV](https://helpcenter.adscendmedia.com/hc/en-us/articles/4407785839252-Getting-Started-with-Our-Offer-Wall-and-PixelPointTV) distingue l’Offer Wall et la vidéo autonome. Pour le web, il cite l’intégration par embed/iFrame, URL de webview avec catégorie vidéo seule ou liens par catégorie; il indique aussi que l’API d’offres peut être utilisée pour rechercher des liens vidéo, tout en recommandant plutôt le profil ou les liens par catégorie pour la vidéo autonome.
- La page [Configuring Adscend Solutions for Websites](https://helpcenter.adscendmedia.com/hc/en-us/articles/4407782066836-Configuring-Adscend-Solutions-for-Websites) décrit PixelPointTV comme une solution vidéo et indique des pays de disponibilité généraux, avec une liste qui se termine par « and more ». Ces indications ne démontrent ni l’inventaire actuel, ni l’éligibilité d’un utilisateur particulier, ni la disponibilité en France pour un profil TAKECASH. Aucune offre/vidéo réelle n’a été observée.
- La page [Getting Started](https://developer.adscendmedia.com/web/get-started.php) indique qu’un compte Publisher doit être demandé puis approuvé et qu’un profil est configuré dans le tableau de bord. Aucune démarche de compte n’a été lancée.

### APIs et identifiants

- L’[Offers API v1 — réponse et paramètres](https://developer.adscendmedia.com/api/offers/v1/respDetails.php) documente une liste générale d’offres, des champs `video_url`, `video_streaming_url` et `video_streaming_ios_url`, et précise que `product_id` **8** correspond à Rewarded Video. Elle expose aussi `payout`, `allowed_traffic`, pays/caps et des statistiques parfois absentes/en calcul. Ce sont des champs de schéma et des exemples documentaires, pas des vidéos actuellement disponibles pour TAKECASH. Une absence d’offre peut donner HTTP 204.
- L’[authentification Offers API](https://developer.adscendmedia.com/api/offers/v1/auth.php) indique une authentification HTTP Basic avec le publisher ID comme nom et l’API key comme mot de passe. Si cette API est retenue, l’appel devra être exclusivement côté serveur; ces identifiants ne doivent jamais aller au navigateur, au bundle `VITE_*`, à une URL ou à un journal.
- L’[Offer Wall API v1.1 — Get Offers](https://developer.adscendmedia.com/api/wall/v1.1/get-offers.php) est distincte : elle vise un utilisateur/profil, exige `subid1` comme identifiant unique statique de l’utilisateur (60 caractères maximum dans cette documentation), et explique le ciblage par User-Agent et IP. Elle peut renvoyer HTTP 204 s’il n’y a aucune offre pour les paramètres demandés. Cette documentation ne prouve pas, à elle seule, que son flux de transactions correspond aux complétions PixelPointTV web.
- L’[API Offer Wall — historique des transactions](https://developer.adscendmedia.com/api/wall/v1.1/get-user-transactions.php) illustre un `transaction_id` dans l’historique d’offres d’un utilisateur. Le [SDK Android — Completed Offer Notifications](https://developer.adscendmedia.com/android/lead-events.php) décrit également `TransactionID` pour des offres complétées. Ce sont des pistes d’identifiant côté Offer Wall/SDK; il faut obtenir confirmation qu’un identifiant équivalent existe pour **chaque visionnage PixelPointTV web** et connaître son espace d’unicité.
- Plusieurs exemples d’URLs de l’API Offer Wall dans la documentation affichent `http://`. Avant d’envoyer une clé, un identifiant utilisateur ou une autre donnée à cette API, obtenir de l’éditeur l’URL HTTPS actuelle et les modalités d’authentification à jour; ne jamais transmettre de secret sur HTTP en clair.

### Postbacks et vidéo

- La documentation web des [postbacks Offer Wall](https://developer.adscendmedia.com/web/postbacks.php) décrit une notification serveur-à-serveur lorsqu’une lead est enregistrée, avec des paramètres d’URL tels que l’heure et l’identifiant d’utilisateur. Elle renvoie vers la liste de variables du tableau de bord.
- Les pages [Android Rewarded Video Profile Setup](https://developer.adscendmedia.com/android/setup-rewarded-video.php) et [iOS Rewarded Video Profile Setup](https://developer.adscendmedia.com/ios/setup-rewarded-video.php) décrivent un postback configuré pour les vidéos Rewarded Video qui se déclenche quand la vidéo est regardée du début à la fin. Elles montrent notamment `SB1` (ID utilisateur), `IP`, `UTS`, `DVC` et `PRF` comme variables possibles. Cela établit l’existence d’un mécanisme S2S pour le parcours SDK documenté; cela ne documente pas le protocole de sécurité de PixelPointTV web.
- Les pages [Android Rewarded Video Integration](https://developer.adscendmedia.com/android/integrate-rewarded-video.php) et [iOS Rewarded Video Integration](https://developer.adscendmedia.com/ios/integrate-rewarded-video.php) exposent aussi des callbacks SDK tels que `onUserCredited`/`onUserNotCredited` pour l’interface cliente. Un callback dans une application ou un navigateur ne constitue pas, pour TAKECASH, une preuve serveur authentifiée et ne doit jamais créditer le compteur.
- La page de variables détaillées liée depuis les postbacks est derrière une connexion au tableau de bord lorsqu’on la consulte sans authentification. Les pages publiques consultées ne donnent donc pas le détail requis pour coder un vérificateur cryptographique.
- L’article Adscend sur [la configuration des solutions web](https://helpcenter.adscendmedia.com/hc/en-us/articles/4407782066836-Configuring-Adscend-Solutions-for-Websites) avertit que plusieurs complétions peuvent concerner le même identifiant de campagne PixelPointTV. Un identifiant de campagne/offre n’est donc pas une clé d’idempotence par visionnage. Il faut l’identifiant unique de transaction/complétion, ou un mécanisme serveur équivalent explicitement garanti par Adscend.

### Règles commerciales, pays et règlement

- L’Offers API décrit `allowed_traffic` par offre : `0` sans incitation, `1` incitations sauf points ou espèces, `2` points mais pas d’espèces, `3` points ou espèces. L’article [Generally Allowed Traffic Types](https://helpcenter.adscendmedia.com/hc/en-us/articles/4407786122260-Generally-Allowed-Traffic-Types) dit que le trafic incitatif et le cash peuvent être généralement permis sur les offres admissibles, mais renvoie aux restrictions de chaque offre, aux conditions éditeur et aux consignes publicitaires. Cela **n’autorise pas automatiquement** un classement TAKECASH à récompenses en espèces ni PixelPointTV sur le web. Obtenir une confirmation écrite ciblant le produit, le format de classement, le modèle exact de récompense et les pays concernés.
- L’article [Payment Information and Quick Reference Guide](https://helpcenter.adscendmedia.com/hc/en-us/articles/4407782481300-Payment-Information-and-Quick-Reference-Guide) indique un calendrier vidéo normalement net 60 jours, avec une option net 30 moyennant 7 %, et précise que le paiement vidéo a un calendrier différent des autres offres. Ces modalités publiques doivent être reconfirmées; l’option payante n’a pas été choisie. Il faut également confirmer devise de paiement, seuils, frais, conversion, relevés, ajustements et référence de règlement avant tout rapprochement.
- La documentation web de l’iframe mentionne des paramètres de confidentialité/consentement (dont `gdpr`, `gdpr_consent`, `gpp` et `privacy_opt_out`). Les valeurs ne doivent pas être inventées. Avant toute intégration réelle, définir la collecte minimale et obtenir l’avis du fournisseur sur les paramètres requis et le traitement des données pour les utilisateurs EEE.

## Faits établis / inconnues bloquantes

| Sujet | Établi par les pages publiques | Non établi — ne pas supposer |
| --- | --- | --- |
| Postback | Des postbacks S2S sont documentés pour les leads Offer Wall; le Rewarded Video SDK mobile documente un postback après vidéo terminée. | Que PixelPointTV **web** envoie un postback pour chaque vidéo terminée et que ce postback signifie une conversion définitivement approuvée. |
| Signature | Aucun algorithme ou en-tête de signature n’est décrit dans les pages publiques consultées. | HMAC, clé partagée, clé publique, paramètre de hash, liste d’IP, canonisation, corps signé, horodatage, nonce, rotation de secret ou signature absente. L’absence de documentation publique ne prouve pas l’absence de fonctionnalité. |
| Rejeu et livraison | Des IDs de transaction sont montrés pour des historiques de transactions Offer Wall/SDK. | ID et unicité par vue PixelPointTV web, réessais, ordre des événements, codes HTTP d’acquittement, délais, politique de reprise ou fenêtre de rejeu. |
| Annulations | L’Offers API montre que certaines offres ont des notes de conversion/retard; le guide indique des restrictions variables selon offre. | Callback d’annulation, invalidation, chargeback, correction après validation, période de finalité, motif et autorité de statut du revenu. |
| Revenu | L’API expose des champs de payout/EPC et l’aide décrit un règlement vidéo différé. | Variable de revenu exacte par vidéo, devise, net/brut, point auquel une somme devient confirmée, endpoint de relevé ou export stable pour PixelPointTV, référence de rapprochement bancaire. |
| Éligibilité | Des options web et des pays généraux sont décrits. | Approbation du domaine TAKECASH, autorisation écrite du modèle cash/concours, disponibilité actuelle en France et inventaire d’un utilisateur/profil précis. |

## Architecture proposée — isolée et inactive par défaut

Cette architecture est un plan; aucun composant ci-dessous n’a été ajouté ou activé dans cette revue.

1. **Séparer catalogue et validation des événements.** Un adaptateur Offers API en lecture seule et un adaptateur de postback seraient deux modules serveur distincts. Les clés API resteraient dans le coffre de secrets serveur, sans valeur d’exemple dans la configuration et sans exposition au client. Le module de catalogue n’invente ni offre ni vidéo; la réponse réelle, une réponse vide ou une indisponibilité du fournisseur est affichée comme telle.
2. **Conserver un identifiant opaque propre au fournisseur.** Générer et stocker un identifiant Adscend stable, non parlant et sans adresse e-mail, IP ou donnée directe d’identité. Le transmettre seulement dans le champ d’identification approprié (`subid1` si confirmé pour le parcours retenu). Vérifier la limite et le jeu de caractères auprès du fournisseur pour PixelPointTV web.
3. **Ne jamais faire confiance au navigateur pour le crédit.** Un clic ou callback UI signifie uniquement « parcours ouvert/terminé côté client ». Il peut afficher une confirmation en attente ou rafraîchir l’historique; il ne crée ni événement accepté, ni compteur, ni revenu. Toute validation de compteur vient d’un message S2S authentifié selon le protocole réel d’Adscend, ou d’une vérification serveur Adscend officiellement documentée.
4. **Créer une route S2S dédiée uniquement après obtention du protocole.** Elle ne réutilisera pas une route d’écriture navigateur/CORS/CSRF. Elle doit traiter la méthode et le format documentés, vérifier la signature sur les octets exacts concernés, la fraîcheur et le rejeu selon les règles réelles, limiter taille/fréquence, valider les identifiants et refuser en cas de doute. Tant que ces règles et des exemples de test officiels ne sont pas disponibles, cette route n’existe pas et aucun postback n’est accepté.
5. **Faire de l’idempotence une contrainte de stockage.** La clé logique devra être un identifiant immuable de transaction/complétion par vue, unique dans son espace documenté, avec une clé secondaire de conversion si distincte. Les contraintes SQL uniques existantes constituent une barrière utile, mais ne remplacent pas le protocole d’identifiants du fournisseur. Ne jamais dédupliquer par campaign ID si plusieurs visionnages valides partagent ce même ID. Les insertions d’événement, la revendication d’idempotence, la validation et l’incrément du compteur devront réussir atomiquement.
6. **Adapter le cycle de vie au message réel.** Le contrat TAKECASH prévoit actuellement plusieurs états internes. Si Adscend ne fournit qu’un postback de fin, ne pas fabriquer plusieurs faux callbacks. Adapter la frontière de persistance pour traiter ce message vérifié comme une seule transition métier complète, ou suivre une API de statut officielle; décider avec le fournisseur si « vidéo terminée » équivaut à une conversion confirmée ou peut encore être rejetée/annulée.
7. **Garder le fournisseur désactivé par défaut.** Pour une future livraison, l’absence de configuration et le défaut du kill switch devront laisser l’adaptateur non enregistré, l’endpoint absent/inactif et le fournisseur non approuvé en base. L’activation exigera une configuration explicite, une approbation métier écrite et une validation de sécurité; désactiver l’adaptateur doit bloquer les nouvelles écritures sans effacer l’historique. Rien de cela n’est implémenté ici.
8. **Minimiser les données et les journaux.** Ne pas demander `IP`/`DVC` à Adscend à moins d’un besoin et d’une base validés. Ne pas persister le corps complet du postback, les secrets ou les données de ciblage; conserver les seules références minimales, empreinte de contenu, temps de réception/vérification et décision. Définir la rétention et les paramètres de consentement avant activation.

## Comptabilité à préserver

| Stade | Signification TAKECASH | Peut-il créditer un utilisateur ou financer un prix? |
| --- | --- | --- |
| `estimated` | Prévision ou montant estimatif, conservé séparément par tentative/devise. Un EPC ou payout de catalogue n’est pas un paiement dû. | Non. Ne crédite ni compteur ni portefeuille, et ne finance pas le pool de prix. |
| `confirmed` | Montant reconnu selon le statut fournisseur réellement documenté et une conversion vérifiée. Le sens exact de « confirmé » reste à fixer avec Adscend. | Non, pas à lui seul. Il ne s’agit toujours pas d’argent encaissé. |
| `collected` / rapprochement | Règlement effectivement reçu, identifié par référence, devise/montant et preuve, puis vérifié séparément. Le modèle TAKECASH exige une revue indépendante pour les rapprochements de financement. | Seul un montant encaissé, éligible et rapproché peut contribuer au pool selon les contrôles de financement existants; aucun callback ne crée cette écriture. |

Le classement et le ledger de revenus ne sont pas le wallet Adscend ni un registre de paiement TAKECASH. Le rapprochement futur devrait confronter période, transactions/vidéos, montants estimés et confirmés, corrections/annulations, relevé Adscend, devise et dépôt effectivement reçu. L’API publique consultée ne documente pas un endpoint de règlement PixelPointTV qui pourrait automatiser cette chaîne. Conserver le processus de preuve/revue actuel comme saisie manuelle tant qu’une source de règlement officielle et vérifiable n’est pas confirmée.

## Questions à obtenir d’Adscend avant le moindre code connecté

À poser à un Account Manager / support Adscend, sans partager de secret TAKECASH :

1. Confirmez-vous par écrit que TAKECASH peut utiliser **PixelPointTV vidéo autonome sur un site web** avec une récompense en espèces associée à un classement/concours, et dans quels pays, notamment en France? Quelles clauses, catégories et restrictions propres aux campagnes s’appliquent?
2. Quel parcours web est approuvé pour une vidéo seule (iframe, URL/catégorie, API)? Le postback Offer Wall générique couvre-t-il PixelPointTV web ou faut-il un profil/endpoint séparé? Quel est exactement l’événement déclencheur (fin de lecture, durée/vue admissible, validation ultérieure)?
3. Fournissez la documentation du postback PixelPointTV web : méthode HTTP, content type, champs obligatoires, exemples expurgés, encodage, fuseau horaire, variables d’identification, montant/devise et différences avec les SDK iOS/Android.
4. Comment authentifier l’origine et l’intégrité du message? Y a-t-il signature cryptographique (algorithme, secret/clé, canonisation, en-tête ou champ, format, rotation), timestamp/nonce, tolérance d’horloge, plage IP officielle ou API serveur de vérification? Quelle procédure est prévue si aucune signature n’est disponible?
5. Quel identifiant unique est émis pour **chaque visionnage** et quelle est sa garantie d’unicité/durée de rétention? Confirmez le traitement de plusieurs visionnages sur la même campagne, des messages dupliqués, tardifs ou hors ordre.
6. Quelle politique de retry et quels codes HTTP d’acquittement sont attendus? Existe-t-il des notifications de rejet, d’annulation, d’invalidation, de chargeback ou de correction après une fin de vidéo? Quel délai rend une conversion financièrement finale?
7. Existe-t-il un endpoint/report exportable côté serveur pour rapprocher par profil, période, `subid1` et ID de transaction les vues, statuts, montants bruts/nets, devises et corrections? Quelle référence relie ce relevé au paiement effectivement envoyé?
8. Pour le revenu, quelle différence opérationnelle faites-vous entre `PAY`, `CUR`, payout, estimation, lead confirmé et revenu payable pour PixelPointTV? Les montants ou taux peuvent-ils changer après notification? Quels calendriers, seuils, frais, devises et documents de règlement s’appliquent actuellement à l’activité vidéo?
9. Quels paramètres de consentement/privacy doivent être transmis pour la France/EEE, quelles données sont nécessaires, et quelle est la politique de conservation pour `subid1`, IP et device ID?

## Critères d’autorisation future

Aucun appel réel, compte, callback ou événement fournisseur ne devrait être activé avant que tous les points suivants soient satisfaits :

- autorisation écrite du domaine, du produit PixelPointTV web, du trafic incitatif et du modèle exact de récompenses cash/concours;
- documentation officielle actuelle du postback, des identifiants, de signature/authentification, rejeu, retries, corrections et finalité; si un protocole ne permet pas d’établir une origine fiable, intégration bloquée;
- contrat d’événement et clé d’idempotence démontrés par des cas de test officiels expurgés; tests des signatures invalides, doublons concurrents, rejeu, mauvais utilisateur, mauvaise devise, fournisseur désactivé et annulations;
- séparation confirmée en stockage et interface entre estimations, revenus confirmés, sommes encaissées et montants alloués; rapprochement documenté et revue indépendante;
- validation confidentialité/consentement et collecte minimale, notamment pour les paramètres EEE;
- fonction d’activation explicitement opt-in, désactivée par défaut, sans récompense ni fournisseur réel avant autorisation distincte.

## Sources officielles consultées

- [Adscend Media Developer — Web postbacks](https://developer.adscendmedia.com/web/postbacks.php)
- [Adscend Media Developer — Web Offer Wall iframe](https://developer.adscendmedia.com/web/integrate-webView-adwall.php)
- [Adscend Media Developer — Offers API auth](https://developer.adscendmedia.com/api/offers/v1/auth.php)
- [Adscend Media Developer — Offers API response](https://developer.adscendmedia.com/api/offers/v1/respDetails.php)
- [Adscend Media Developer — Offer Wall API: get offers](https://developer.adscendmedia.com/api/wall/v1.1/get-offers.php)
- [Adscend Media Developer — Offer Wall API: user transactions](https://developer.adscendmedia.com/api/wall/v1.1/get-user-transactions.php)
- [Adscend Media Developer — Android Rewarded Video profile](https://developer.adscendmedia.com/android/setup-rewarded-video.php)
- [Adscend Media Developer — Android Rewarded Video integration](https://developer.adscendmedia.com/android/integrate-rewarded-video.php)
- [Adscend Media Developer — Android completed offer notifications](https://developer.adscendmedia.com/android/lead-events.php)
- [Adscend Media Developer — iOS Rewarded Video profile](https://developer.adscendmedia.com/ios/setup-rewarded-video.php)
- [Adscend Media Developer — iOS Rewarded Video integration](https://developer.adscendmedia.com/ios/integrate-rewarded-video.php)
- [Adscend Media Help Center — Getting started with Offer Wall and PixelPointTV](https://helpcenter.adscendmedia.com/hc/en-us/articles/4407785839252-Getting-Started-with-Our-Offer-Wall-and-PixelPointTV)
- [Adscend Media Help Center — Configuring solutions for websites](https://helpcenter.adscendmedia.com/hc/en-us/articles/4407782066836-Configuring-Adscend-Solutions-for-Websites)
- [Adscend Media Help Center — Generally allowed traffic types](https://helpcenter.adscendmedia.com/hc/en-us/articles/4407786122260-Generally-Allowed-Traffic-Types)
- [Adscend Media Help Center — Payment information](https://helpcenter.adscendmedia.com/hc/en-us/articles/4407782481300-Payment-Information-and-Quick-Reference-Guide)

Aucune source privée derrière le tableau de bord n’a été consultée; aucune réponse d’Adscend n’a été sollicitée ou reçue. Revalider ces informations avant toute future intégration, car les produits, politiques, pays et conditions de paiement peuvent évoluer.

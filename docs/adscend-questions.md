# Dossier de validation — questions à adresser à Adscend Media

**Projet :** TAKECASH

**Objet évalué :** PixelPointTV vidéo autonome sur le Web, avec une éventuelle récompense d’utilisateur et un classement par cycle

**Statut :** dossier préparé pour envoi manuel; aucune question n’a été envoyée et aucune réponse n’a été reçue.

## 1. Objet de la demande et périmètre à confirmer

TAKECASH évalue la faisabilité d’un parcours de vidéos récompensées sur le Web, destiné notamment à des utilisateurs en France. Le modèle envisagé pourrait comporter un classement/concours par cycle et une récompense ayant une valeur monétaire ou convertible en argent. Ce modèle, son autorisation et son économie ne sont **pas** considérés comme approuvés par Adscend.

La demande vise spécifiquement **PixelPointTV vidéo autonome sur le Web**. Elle ne suppose pas que les instructions du Rewarded Video SDK iOS/Android, de l’Offer Wall, de l’Offers API ou de l’Offer Wall API s’appliquent à PixelPointTV Web. Ces produits et parcours doivent être distingués dans chaque réponse.

Le rapport de recherche préalable est [adscend-media-integration.md](adscend-media-integration.md). Il indique notamment que les pages publiques décrivent certains postbacks S2S, mais ne fournissent pas le contrat de sécurité ni la sémantique complète des transactions pour PixelPointTV Web. La présente demande est un document à envoyer manuellement; elle n’ouvre pas de compte, ne déclenche aucun appel API et ne promet aucun volume de trafic.

## 2. Questions techniques

Merci de répondre pour **PixelPointTV vidéo autonome sur le Web**, et de préciser lorsqu’une réponse s’applique plutôt à l’Offer Wall ou à un SDK mobile.

### T-01 — Parcours et événement envoyé

1. PixelPointTV Web émet-il une notification serveur-à-serveur à chaque visionnage admissible/terminé? Le postback Offer Wall générique s’applique-t-il à ce produit ou faut-il un profil, une configuration ou une URL distincte?
2. Quel fait déclenche la notification : démarrage, impression, fin de lecture, durée minimale, validation ultérieure ou autre? Une lecture complète est-elle immédiatement admissible, provisoire, ou susceptible d’être rejetée ensuite?
3. La notification arrive-t-elle directement du serveur Adscend à l’éditeur? Quel protocole de transport, méthode HTTP, URL HTTPS, content type, encodage et format (query string, formulaire, JSON, etc.) sont supportés?

### T-02 — Authentification, signature et vérification serveur

1. Comment l’éditeur vérifie-t-il que le message vient réellement d’Adscend et qu’il n’a pas été altéré? Le message porte-t-il une signature cryptographique ou une autre authentification serveur documentée?
2. Si une signature est fournie, merci de préciser l’algorithme, la représentation des octets signés, l’ordre/canonisation des champs, l’emplacement et l’encodage de la signature, la clé/secret à utiliser, la procédure de rotation et les vecteurs de test expurgés.
3. Un timestamp, nonce ou identifiant de requête est-il signé? Quelle tolérance d’horloge et quelle fenêtre de rejeu sont prévues? Existe-t-il une liste d’IP publiée/maintenue ou une API serveur officielle permettant de vérifier une transaction?
4. Si PixelPointTV Web ne signe pas le postback, quelle méthode Adscend recommande-t-il pour valider côté serveur chaque conversion avant tout crédit? Une liste d’IP seule ou un événement navigateur ne sera pas considéré par TAKECASH comme une preuve suffisante sans revue de sécurité distincte.

### T-03 — Identité unique et doublons

1. Quel identifiant immuable est fourni pour **chaque visionnage** (ID d’événement, transaction, conversion ou équivalent)? Quelle est sa portée d’unicité : par éditeur, profil, utilisateur, campagne ou réseau? Peut-il être réutilisé ou modifié?
2. Plusieurs visionnages valides peuvent-ils partager un identifiant de campagne/offre? Quel identifiant doit être utilisé pour dédupliquer des visionnages répétés de la même campagne?
3. Adscend livre-t-il au moins une fois, exactement une fois ou selon une autre garantie? Le même message peut-il être renvoyé avec le même ID? Comment sont traités une requête concurrente, un callback retardé, ou un callback reçu après une mise à jour de statut?
4. Quelles valeurs de `subid1` ou autre identifiant partenaire sont acceptées pour PixelPointTV Web (longueur, caractères, stabilité)? Un identifiant opaque propre à TAKECASH est-il recommandé?

### T-04 — Rejets, annulations, remboursements et corrections

1. Quels statuts sont possibles avant et après la complétion (pending, approved/confirmed, rejected, reversed, etc.)? Quelle est leur définition exacte pour un visionnage vidéo?
2. Adscend envoie-t-il une notification distincte pour rejet, invalidation, annulation, remboursement, chargeback ou récupération d’une commission déjà déclarée? Quels identifiants relient cette correction à la conversion initiale?
3. Une correction peut-elle arriver après plusieurs jours/semaines, ou après paiement à l’éditeur? Quelle est la période de finalité financière et quelles conséquences s’appliquent au solde éditeur et aux récompenses déjà affichées aux utilisateurs?
4. Les motifs et codes de rejet/correction sont-ils fournis et documentés? Peut-on les consulter ultérieurement dans un historique serveur?

### T-05 — Nouvelle tentative et disponibilité

1. Quelle politique de nouvelle tentative s’applique si notre serveur est indisponible ou retourne une erreur/timeout? Merci de préciser le calendrier, le nombre/durée des tentatives et la durée de conservation de la file.
2. Quels codes HTTP, délais de réponse et corps de réponse Adscend attend-il pour reconnaître un postback accepté? Un `5xx`, `4xx` ou timeout entraîne-t-il une nouvelle tentative?
3. Peut-on demander une nouvelle livraison/relecture d’une période ou d’un identifiant précis? Existe-t-il un rapport des livraisons échouées?

### T-06 — Délais de validation

1. Quel est le délai usuel et maximal entre la fin d’une vidéo, le postback initial, la validation commerciale du visionnage et la prise en compte du revenu éditeur?
2. La durée varie-t-elle par pays, campagne, profil ou contrôle antifraude? Quels états peuvent encore être annulés après affichage d’une confirmation?
3. Quel signal ou champ fait foi pour marquer un visionnage comme validé et financièrement final?

### T-07 — Historique et rapprochement technique

1. Existe-t-il une API serveur, un export ou un rapport par période pour l’historique **PixelPointTV Web**? Merci de distinguer les endpoints Offer Wall/SDK de ceux qui couvrent réellement la vidéo autonome.
2. L’historique inclut-il l’ID unique du visionnage, profil, `subid1`, date/heure et fuseau, statut courant et historique, montant, devise, références de correction/reversal et information sur les tentatives de callback?
3. Quelles sont les modalités d’accès, l’authentification, la pagination, les quotas, la rétention, le délai de fraîcheur et la disponibilité HTTPS de l’API/rapport?

### T-08 — Documentation et cas de test

Pouvez-vous fournir la spécification officielle à jour et des exemples expurgés ou vecteurs de test pour un succès, une signature invalide, un doublon, un rejeu, une livraison tardive, un rejet et une annulation — sans créer de trafic ou de compte TAKECASH?

## 3. Questions commerciales

### C-01 — France et admissibilité du produit

1. TAKECASH peut-il proposer PixelPointTV Web à des utilisateurs situés en France? Cette disponibilité est-elle actuelle et applicable à un nouvel éditeur web, ou dépend-elle d’une validation du compte, du domaine, du profil ou du volume?
2. L’inventaire et le remplissage vidéo sont-ils garantis, ou variables selon utilisateur, pays, appareil, profil et période? Quels éléments peuvent être communiqués sans présenter d’offre comme certaine?

### C-02 — Récompenses en argent réel

1. Adscend autorise-t-il **explicitement et par écrit** que les utilisateurs reçoivent de l’argent réel ou des récompenses monétaires pour des visionnages PixelPointTV Web?
2. Le fait de participer à un classement, concours ou cycle avec des prix en argent change-t-il cette autorisation? Quelles règles s’appliquent à un modèle où la récompense utilisateur est financée par l’éditeur plutôt que versée directement par Adscend?
3. Les restrictions sont-elles définies par produit, campagne, pays ou type de récompense? Merci de confirmer l’autorisation applicable au modèle décrit, et non seulement les règles générales de l’Offer Wall.

### C-03 — Versements aux utilisateurs et à l’éditeur

1. Adscend verse-t-il directement les gains à l’utilisateur final, ou l’éditeur doit-il fournir et payer toutes les récompenses? Les utilisateurs peuvent-ils recevoir des fonds via PayPal ou virement bancaire dans le modèle PixelPointTV Web?
2. Ces moyens de retrait sont-ils permis pour des utilisateurs en France? Quelles conditions d’identité/KYC, de seuil, d’âge, de frais ou de conformité s’appliquent? Les paiements éditeur et les paiements utilisateurs sont-ils des flux entièrement distincts?
3. Pour les versements **à l’éditeur**, quelles méthodes sont actuellement disponibles pour une entité française, avec quelles devises, seuils minimums, frais, conversion et exigences de facturation?
4. Quel est le calendrier de paiement appliqué spécifiquement aux revenus vidéo PixelPointTV (période de calcul, statut payable, délai de règlement, retenues/ajustements et exceptions)? Merci de distinguer les règles actuelles des exemples ou d’options accélérées payantes.

### C-04 — Revenus et tarifs observés

1. Quels revenus moyens ou fourchettes Adscend a-t-il **réellement constatés** pour PixelPointTV Web en France, sur quelle période, pour quel type d’éditeur et avec quel échantillon/volume? Si les données France sont indisponibles, merci de le dire.
2. Pour chaque chiffre, préciser la définition et le dénominateur : impressions éligibles, démarrages, vidéos terminées, vues validées ou 1 000 sessions; brut/net, devise, revenu éditeur ou valeur de récompense utilisateur; inclusion/exclusion des téléchargements et autres conversions.
3. Quels facteurs font varier le revenu (remplissage, fréquence, pays, appareil, demande publicitaire, invalidations)? Les chiffres sont-ils des moyennes, médianes, estimations, revenus effectivement réglés ou valeurs promotionnelles? Aucun revenu ne sera présenté comme garanti sans engagement contractuel explicite.

### C-05 — Trafic, capacité et volume

1. Existe-t-il un minimum de trafic, d’utilisateurs actifs, de sessions, de visionnages, de contenu ou d’ancienneté pour être accepté ou conserver le compte? Quels volumes et sources de trafic sont interdits ou soumis à approbation?
2. Quelles limites/caps s’appliquent par utilisateur, jour, campagne, éditeur, pays, profil ou cycle? Quelles règles de fréquence et de prévention de fraude doivent être appliquées?
3. Un volume de **plusieurs millions de visionnages validés au cours d’un cycle** est-il techniquement et commercialement envisageable pour un éditeur web? Quelle capacité d’inventaire/remplissage, quels caps et quelle concentration géographique le limiteraient? Cette question est une étude de capacité, pas une prévision ni un engagement de trafic TAKECASH.

## 4. Questions contractuelles, légales et de conformité

### L-01 — Éligibilité et procédure

1. Quelles catégories d’éditeurs, formes juridiques, sites, domaines et contenus sont admissibles? L’approbation du domaine TAKECASH est-elle requise avant la création d’un profil ou l’affichage de PixelPointTV?
2. Quels justificatifs de société, propriété du site, paiement et identité fiscale sont nécessaires? Une entité établie en France peut-elle candidater? Merci de distinguer critères obligatoires et éléments évalués au cas par cas.

### L-02 — Plateforme de récompenses et restrictions de trafic

1. Les plateformes GPT/rewards qui récompensent les utilisateurs pour une action publicitaire sont-elles admissibles pour PixelPointTV Web? Le classement et les prix de cycle sont-ils permis?
2. Quelles sources de trafic, incitations, campagnes payantes, références, sous-éditeurs, catégories, appareils ou pratiques de promotion sont prohibés ou soumis à accord préalable?
3. Où se trouvent les conditions contractuelles et les consignes publicitaires actuellement applicables? Merci d’indiquer la version/date et les dispositions propres aux vidéos, aux incitations et aux récompenses monétaires.

### L-03 — Obligations fiscales, données et pays autorisés

1. Quelles obligations fiscales et de facturation Adscend impose-t-il à un éditeur français/non américain (formulaires, retenues, déclarations, seuils et devise)? Merci d’indiquer les formulaires exigés et le processus, sans substituer cette réponse à un conseil fiscal indépendant.
2. Quels pays, territoires, âges et catégories d’utilisateurs sont autorisés pour PixelPointTV Web? Des règles différentes s’appliquent-elles aux utilisateurs mineurs ou aux utilisateurs de l’EEE?
3. Quelles obligations de consentement, paramètres GDPR/TCF/GPP, information utilisateur, transfert international, conservation et suppression des données s’appliquent? Adscend fournit-il un DPA et la liste de ses sous-traitants?

### L-04 — Suspension, résiliation et sommes en attente

1. Quels faits peuvent entraîner une suspension immédiate, une limitation de compte ou une résiliation? Une notification préalable, un délai de correction et une procédure d’appel sont-ils prévus?
2. Que devient le trafic, les postbacks, les revenus validés mais non réglés, les retenues et les corrections lors d’une suspension ou résiliation? Quels délais et recours s’appliquent?
3. Quelles sont les règles de préavis de résiliation, de suppression/rétention des données et de fermeture des profils? Quel droit applicable et quelle procédure de règlement des différends figurent au contrat?

## 5. Réponses indispensables avant toute intégration — critères Go/No-Go

Toutes les réponses suivantes sont des **conditions préalables**; une réponse positive sur un seul point ne suffit pas.

- **Autorisation écrite du cas d’usage :** PixelPointTV vidéo autonome sur le Web, site/domaine TAKECASH, France, trafic récompensé, classement/concours et récompenses en argent réel explicitement couverts.
- **Parcours réel de conversion :** événement par visionnage défini, critères d’admissibilité documentés, et séparation claire entre PixelPointTV Web, Offer Wall et SDK mobile.
- **Origine serveur vérifiable :** signature cryptographique correctement spécifiée ou autre méthode officielle de vérification serveur jugée suffisante. Un signal navigateur ou une liste d’IP non corroborée ne constitue pas une base d’acceptation.
- **Idempotence démontrée :** identifiant unique immuable par visionnage, portée de l’unicité, règle de doublon/rejeu et tests expurgés documentés. Un ID de campagne n’est pas suffisant si plusieurs visionnages peuvent partager cet ID.
- **Cycle d’état complet :** statuts et délais, rejets, annulations/invalidations/chargebacks, corrections, finalité et traitement des conversions tardives connus.
- **Livraison fiable :** méthode HTTP et contenu exacts, signature sur les données reçues, comportement des retries/ACK, reprise manuelle et historique de livraison établis.
- **Réconciliation accessible :** historique/export/API PixelPointTV Web avec identifiants par visionnage, statuts/corrections et données financières; lien vérifiable aux relevés et paiements de l’éditeur.
- **Économie mesurable :** revenus observés avec période, marché, échantillon et définition; revenus estimés distincts des montants confirmés et des sommes encaissées. Minimums, frais, devise, paiement vidéo et volumes précisés.
- **Retraits des utilisateurs permis :** confirmation de qui paie les utilisateurs et autorisation explicite des retraits PayPal/virement en France si ces méthodes font partie du modèle.
- **Éligibilité et conformité :** conditions éditeur signifiées, pays/âges/sources autorisés, exigences fiscales et de données/consentement comprises et revues séparément par les responsables compétents.
- **Tests puis autorisation distincte :** environnement ou vecteurs de test officiels disponibles et cas d’échec couverts; toute décision de créer un compte, saisir des identifiants, coder, déployer ou activer sera demandée séparément et ne découle pas de la réception d’une réponse.

**Règles de décision :** refus explicite d’un point indispensable = **No-Go pour le modèle concerné**; réponse manquante, conditionnelle, générique ou non spécifique à PixelPointTV Web = **En attente**, sans intégration. Si la méthode de vérification du serveur n’est pas fiable, aucune vidéo n’est comptée. Des réponses commerciales prometteuses ou un eCPM estimatif ne lèvent pas ces blocages.

## 6. Tableau de suivi des réponses

Le tableau est initialisé à **En attente**. Ne passer à **Confirmée** qu’après réception d’une réponse écrite explicite, spécifique au produit/cas d’usage, cohérente avec la documentation contractuelle et enregistrée avec sa date/version. **Refusée** signifie refus explicite; **En attente** couvre aussi le silence, l’ambiguïté, une réponse partielle, les conditions non résolues ou des documents contradictoires. Une réponse « oui, sous réserve » reste en attente jusqu’à clarification des conditions.

| ID | Réponse à classer | Statut initial | Référence écrite / date | Notes, conditions ou action requise |
| --- | --- | --- | --- | --- |
| T-01 | Postback PixelPointTV Web par visionnage et définition de l’événement | En attente | — | — |
| T-02 | Signature/authentification et vérification serveur documentées | En attente | — | — |
| T-03 | ID unique, portée d’unicité, déduplication et prévention des rejeux | En attente | — | — |
| T-04 | Rejets, annulations, remboursements/chargebacks, corrections et finalité | En attente | — | — |
| T-05 | Retry, délais d’ACK, reprise et récupération de callbacks échoués | En attente | — | — |
| T-06 | Délais de validation et états provisoires/définitifs | En attente | — | — |
| T-07 | API/rapport d’historique PixelPointTV Web et données de rapprochement | En attente | — | — |
| T-08 | Spécification technique et vecteurs/cas de test expurgés | En attente | — | — |
| C-01 | Disponibilité et admissibilité d’éditeurs/utilisateurs en France | En attente | — | — |
| C-02 | Autorisation explicite des récompenses cash et du classement/concours | En attente | — | — |
| C-03 | PayPal/virement pour l’utilisateur final; responsabilité du paiement | En attente | — | — |
| C-04 | Revenus réellement observés, période, échantillon, définitions et devise | En attente | — | — |
| C-05 | Moyens, seuils, frais, devises et échéances de paiement éditeur | En attente | — | — |
| C-06 | Minimums de trafic, règles de source et caps/fréquence | En attente | — | — |
| C-07 | Faisabilité/capacité de plusieurs millions de visionnages validés par cycle | En attente | — | — |
| L-01 | Éligibilité de l’éditeur, domaine, société et procédure d’approbation | En attente | — | — |
| L-02 | Restrictions pour plateformes rewards, trafic incitatif et cash-out | En attente | — | — |
| L-03 | Obligations fiscales/facturation pour éditeur établi en France | En attente | — | — |
| L-04 | Pays, âges, catégories d’utilisateurs et règles EEE | En attente | — | — |
| L-05 | Consentement, protection des données, DPA, transfert et rétention | En attente | — | — |
| L-06 | Suspension, délai de correction, appel, résiliation et revenus en attente | En attente | — | — |
| L-07 | Conditions contractuelles, version, droit applicable et litiges | En attente | — | — |

## 7. Rapport — étapes après réception des réponses d’Adscend

1. **Archiver sans exposer de secrets.** Conserver le courriel reçu, ses pièces jointes, les liens, les versions et dates des conditions officielles dans un emplacement contrôlé. Ne pas copier de clés, jetons, coordonnées bancaires ou données personnelles dans ce tableau ou dans l’audit Git.
2. **Qualifier chaque point.** Reporter la réponse et sa source dans le tableau. Classer explicitement chaque ligne `Confirmée`, `Refusée` ou `En attente` suivant les définitions ci-dessus. Une réponse orale, promotionnelle, générique Offer Wall/SDK ou non spécifique à PixelPointTV Web ne suffit pas à confirmer une exigence.
3. **Faire le tri Go/No-Go commercial et contractuel.** Vérifier séparément l’autorisation du site, de la France, du trafic rewards, du classement/concours et du cash; confirmer les limites de volume, les conditions de rémunération, les méthodes de retrait et les obligations d’éditeur. Tout refus mène au No-Go du modèle concerné ou à une nouvelle proposition soumise à TAKECASH; aucune règle n’est contournée.
4. **Faire le tri sécurité et données.** Un responsable technique examine la signature ou le mécanisme de vérification serveur, les vecteurs, les IDs par vue, les doublons/rejeux, les retries, les annulations, les délais et l’historique. Un responsable compétent examine séparément consentement, données, fiscalité et contrat. Les inconnues critiques restent bloquantes.
5. **Si les prérequis sont tous confirmés, demander une décision distincte avant de poursuivre.** Présenter à TAKECASH une synthèse des réponses, risques, économie non garantie, coûts éventuels et choix de produit. Ne pas créer de compte, demander/ingérer d’identifiants, appeler une API ou coder un callback avant une autorisation expresse séparée.
6. **Après autorisation séparée seulement, concevoir et tester hors production.** Produire un contrat de données et un diagramme de flux basés sur les documents réels; traiter le callback dans un module isolé et inactif par défaut; utiliser des vecteurs officiels expurgés ou un environnement de test; vérifier signatures incorrectes, rejeu, doublons concurrents, mauvais utilisateur, statuts inversés, retards et corrections. Aucun test ne doit créditer un vrai utilisateur.
7. **Valider les comptes sans confondre les stades.** Rapprocher les vues/transactions et statuts du rapport Adscend, distinguer estimations, montants confirmés, encaissement éditeur et fonds alloués; vérifier le règlement réel à partir de preuves et de la procédure de revue indépendante TAKECASH. Ne jamais transformer les chiffres marketing en revenus réels garantis.
8. **Activer uniquement sur une nouvelle autorisation explicite.** Après tests, revue contractuelle/confidentialité, décisions de financement et approbation de déploiement distinctes, présenter un plan de lancement avec kill switch désactivé par défaut, critères de retrait et procédure de suspension. Sans cette approbation finale, le fournisseur demeure inactif.

**État à ce jour :** toutes les réponses du tableau sont en attente; aucun contact n’a été effectué. Les étapes 1 à 8 sont un plan conditionnel, non une autorisation d’exécution.

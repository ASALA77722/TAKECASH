# E-mails de sécurité TAKECASH

## État livré

L’architecture est indépendante d’un fournisseur. **Aucun fournisseur, compte externe, API key ou service payant n’est connecté.** `server/api.mjs` ne passe aucun adaptateur à `createApiServer`; la livraison reste donc désactivée, les inscriptions publiques restent bloquées et aucune réponse ne prétend qu’un e-mail a été envoyé. L’inscription est désactivée par défaut et la garde actuelle l’interdit toujours en production; le seul ajout d’un adaptateur ou d’une variable d’environnement ne l’ouvrirait pas.

Le contrat se trouve dans `server/email/service.mjs` : un adaptateur explicitement injecté expose `send({ to, subject, text, html, templateKey, locale, requestId, idempotencyKey })` et doit répondre avec un état documenté (`accepted`, `deferred`, `failed`, `bounced` ou `complained`). `accepted` signifie que le service a accepté la demande, pas que la boîte destinataire l’a reçue. Sans adaptateur, `enqueue` répond `unconfigured` et n’appelle aucun transport.

## Jetons et parcours

- Les jetons sont produits par un générateur cryptographique (32 octets), transmis seulement dans le lien d’action et stockés en base uniquement sous forme de hash SHA-256 à usage unique. Le lien les place dans le fragment d’URL (`#token=…`), pas dans la requête HTTP initiale; la politique `no-referrer` évite aussi de transmettre l’URL aux pages/API référencées. L’interface retire le fragment après validation réussie.
- Les liens expirent et sont invalidés au remplacement, à l’utilisation, au changement de mot de passe ou en cas d’échec final de livraison. Les tentatives de vérification/récupération sont limitées et la durée minimale de réponse réduit les différences temporelles lors d’une demande publique.
- L’expiration est réglable via `.env` : `TAKECASH_EMAIL_VERIFICATION_TTL_HOURS` (1–168 h, défaut 24), `TAKECASH_PASSWORD_RECOVERY_TTL_MINUTES` (5–120 min, défaut 60) et `TAKECASH_EMAIL_CHANGE_TTL_HOURS` (1–72 h, défaut 24).
- Une demande de récupération retourne le même statut et le même texte que l’adresse corresponde ou non à un compte. Sans adaptateur, le texte indique explicitement qu’aucun e-mail n’a été envoyé. Avec un adaptateur, le texte n’affirme pas une remise effective.
- Le changement d’adresse exige une session et le mot de passe courant; l’admin doit également avoir une confirmation MFA récente. L’adresse active n’est modifiée et marquée vérifiée qu’après validation du jeton envoyé à la nouvelle adresse. L’ancienne adresse est notifiée après confirmation, si un adaptateur est actif.
- Une récupération de mot de passe remplace le hash scrypt, révoque les sessions et défis en cours et prépare une notification de sécurité. La MFA admin reste exigée.

## Modèles et localisation

`server/email/templates.mjs` prépare des e-mails texte/HTML simples pour : confirmation d’adresse, réinitialisation, nouvelle connexion sensible, mot de passe modifié, paramètres de sécurité modifiés et avis administratif important. Les versions française et anglaise sont intégrées (`fr` par défaut; `Accept-Language: en` choisit l’anglais). Les valeurs injectées sont normalisées et échappées en HTML. Les modèles n’incluent jamais le mot de passe, un cookie, un jeton MFA ou un code de secours.

## File, erreurs et rebonds

- Une file **en mémoire**, bornée, traite au plus deux tentatives par message avec un bref délai sur les erreurs explicitement temporaires. Un échec final invalide tout jeton d’action associé et écrit un état minimal.
- Le contenu et le lien porteur du jeton ne sont pas persistés dans un outbox. C’est volontaire : une file durable ne pourrait stocker ce secret qu’avec chiffrement et une nouvelle clé d’exploitation. Si le processus s’arrête avant l’envoi, la demande en mémoire est perdue; l’utilisateur devra redemander le lien. Les jetons expirés/consommés restent en base uniquement sous forme de hash, sans purge physique dans ces parcours; définir une politique de rétention avant toute production.
- `email_delivery_events` ne conserve que l’empreinte HMAC du destinataire, l’identifiant de modèle, un état normalisé, un code d’erreur sur liste blanche et des empreintes HMAC d’identifiants fournisseur. Aucun destinataire, texte, URL, jeton ou message d’erreur brut n’est journalisé.
- `recordVerifiedEmailProviderEvent` refuse les notifications non marquées vérifiées et déduplique les événements. Un futur adaptateur doit d’abord valider cryptographiquement la signature propre à son fournisseur. Les rebonds permanents et plaintes inscrivent une suppression HMAC qui bloque les prochains envois. Aucun endpoint webhook n’existe actuellement.
- Les erreurs de transport ne bloquent pas une connexion ou une modification de mot de passe déjà terminée; elles sont journalisées sans données sensibles. La livraison d’une notification de sécurité n’est jamais garantie.

## Contrôles

Les mutations utilisent les contrôles d’origine/CSRF déjà imposés par l’API et les cookies restent `HttpOnly; SameSite=Strict` (`Secure` en production/HTTPS). Les pages et réponses API émettent `Referrer-Policy: no-referrer` pour éviter la propagation des liens d’action. Les routes publiques ont des limites persistantes par source et par empreinte d’adresse; un changement d’adresse a aussi une limite par compte et par destination. Les événements d’authentification utilisent des codes fixes et des empreintes, jamais des mots de passe, jetons ou adresses en clair.

## Étapes d’activation ultérieure

1. Obtenir l’accord du propriétaire sur le fournisseur, les coûts éventuels, la région de traitement, le DPA, la rétention et les règles de sortie. Rien dans ce patch ne sélectionne ou ne souscrit un service.
2. Écrire un adaptateur `send` propre au fournisseur et vérifier ses garanties de TLS, idempotence, codes d’erreur et statut d’acceptation. N’ajouter aucune clé au dépôt; utiliser un gestionnaire de secrets, SPF/DKIM/DMARC et un domaine d’envoi validé.
3. Injecter l’adaptateur dans `server/api.mjs` seulement après configuration des secrets, de l’origine HTTPS, des modèles, des limites et des durées. Garder les inscriptions fermées jusqu’à un test indépendant en préproduction; leur ouverture en production exige ensuite une modification de code revue et un accord séparé (un simple flag ou l’adaptateur ne suffit pas).
4. Implémenter un endpoint webhook dédié uniquement si nécessaire; vérifier sa signature et son anti-rejeu avec la documentation officielle avant d’appeler `recordVerifiedEmailProviderEvent`. Tester les rebonds, plaintes, doublons et suppression de destinataires.
5. Tester confirmation, expiration, rejeu, réémission, récupération, révocation de sessions, changement d’adresse, MFA admin, délivrabilité et échecs. Confirmer explicitement avec le propriétaire avant d’activer un envoi réel ou des inscriptions.

Aucune migration de production n’a été appliquée pour ce travail. La migration additive `database/sqlite/005_email_security.sql` ne modifie pas les données existantes, les sessions, le registre financier, le classement ni les snapshots.

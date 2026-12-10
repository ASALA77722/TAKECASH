# Pré-requis de publication — TAKECASH

**État au 8 décembre 2026 : préparation locale uniquement.** Une configuration Node/Docker de production, un serveur de fichiers statiques, des sauvegardes SQLite chiffrées et des tests locaux existent. Aucun fournisseur d’hébergement, domaine, stockage distant ou service payant n’a été choisi, souscrit ou déployé. Rien ne prouve encore la persistance d’un disque distant.

## Préparé et vérifié dans le dépôt

- [x] Recentrer l’interface sur la vidéo, retirer la simulation locale, préserver SQLite et la migration historique `database/sqlite/001_initial.sql`; ajouter les migrations additives 002–008 sans importer de faux événement, fournisseur, preuve, fonds, paiement ou gain dans la base opérationnelle normale. Les migrations 006–008 ajoutent le pool global vérifié et les réservations obligatoires avant cycle, les contre-écritures revues et le workflow des droits membre. Les anciens cycles/compteurs restent inchangés et ne constituent pas une preuve de fonds. Le seeder distinct de la démo privée ne peut créer qu’un compte `@takecash.invalid` dans une base neuve dédiée; le classement synthétique reste en mémoire et aucun seed de démo ne doit être exécuté pour la production. Voir [`private-demo-deployment.md`](private-demo-deployment.md).
- [x] Configuration de production stricte : chemins DB/sauvegarde absolus, build statique requis, port d’hébergeur, origine HTTPS exacte, cookie sécurisé, reverse proxy explicitement de confiance, secret anti-limite et clé AES-GCM.
- [x] Image Docker multi-étape générique et script `npm start`; elle ne cible aucun fournisseur choisi et attend un volume persistant monté et accessible à Node.
- [x] Production sert l’application Vite/React et l’API sur la même origine; CSP, HSTS derrière HTTPS, types MIME, cache d’assets et contrôle de confinement des chemins statiques.
- [x] Routes HTTP de mutation protégées par origine et proxy; inscription publique toujours bloquée en production; routes admin exigent une session `admin` côté serveur.
- [x] Bootstrap d’admin par CLI seulement (`npm run admin:create`), sans endpoint HTTP; le mot de passe n’est pas imprimé et est stocké sous forme de hash scrypt salé.
- [x] Sauvegarde SQLite cohérente via l’API `backup`, chiffrement AES-256-GCM, contrôle d’intégrité/schéma, permissions privées, rétention, sauvegarde immédiate au démarrage puis périodique en production.
- [x] CLI `npm run backup:create` et `npm run backup:restore`; restauration vers un nouveau fichier, refus d’écraser une cible existante, authentification et intégrité contrôlées.
- [x] Tests automatisés pour mots de passe, vérification/récupération/changement d’adresse, expiration/rejeu/révocation de jetons, absence/échec/rebond de transport e-mail, prévention de l’énumération, TOTP admin, limites persistantes, révocation des sessions, step-up MFA, origine/rôles, configuration de production, migrations et build statique/CSP. Le financement B2 vérifie le seuil exact de 346 500 centimes, le refus à 346 499/0, les preuves et revues indépendantes, l’exclusion des revenus non encaissés, les réservations atomiques/concurrentes, le renouvellement, et le maintien de l’API si l’auto-démarrage est sans fonds. Aucun fixture n’est importé dans la base opérationnelle.
- [x] Comparaison officielle des offres gratuites et coûts : [`hosting-comparison.md`](hosting-comparison.md).

## À décider ou faire par le propriétaire avant toute mise en ligne

### Hébergeur, disque et sauvegardes distantes

- [ ] Choisir une région et une offre après validation du prix, de la juridiction, de la capacité, des limites de trafic, du support et du risque de mise en veille/récupération de VM.
- [ ] Pour SQLite, ne lancer qu’une instance et monter un volume réellement persistant sur `TAKECASH_DATABASE_PATH`. Faire le test de redémarrage décrit dans [`deployment-runbook.md`](deployment-runbook.md) avec un compte de préproduction.
- [ ] Dimensionner le volume pour SQLite, fichiers temporaires et archives locales retenues. Les sauvegardes locales sont sur le volume si aucun autre chemin n’est choisi : elles ne résistent pas à la perte de ce volume.
- [ ] Activer un snapshot fournisseur et une copie de sauvegarde indépendante/hors volume, chiffrée, avec politique de rétention et contrôle d’accès ; faire un exercice de restauration. Aucun bucket ou transfert hors site n’est connecté par ce patch.
- [ ] Conserver la clé de chiffrement de sauvegarde hors de l’hébergeur et s’assurer qu’elle reste récupérable ; la perdre rend les archives inutilisables.
- [ ] Confirmer permissions/propriétaire du montage pour l’UID Node, accès SSH/console de reprise et procédure de restauration sans processus SQLite ouvert.

### Domaine, HTTPS, variables et admin

- [ ] Choisir le registrar, contrôler le coût du renouvellement et acquérir le domaine seulement après accord ; aucun domaine n’a été acheté.
- [ ] Configurer les enregistrements DNS fournis par l’hébergeur, le certificat TLS, la redirection HTTPS et le blocage du port direct Node.
- [ ] Injecter tous les secrets dans le gestionnaire de secrets : `TAKECASH_RATE_LIMIT_SECRET` aléatoire/stable, `TAKECASH_MFA_ENCRYPTION_KEY` de 32 octets/stable et `TAKECASH_BACKUP_ENCRYPTION_KEY`, sans les commiter, les mettre dans Docker ou les exposer dans les logs. Sauvegarder les clés hors du service et tester leur récupération.
- [ ] Définir `TAKECASH_PUBLIC_ORIGIN` et `TAKECASH_ALLOWED_ORIGINS` à l’origine HTTPS exacte (sans chemin ni slash final), `TAKECASH_COOKIE_SECURE=true`, `TAKECASH_TRUST_PROXY=true` seulement derrière un proxy qui réécrit `X-Forwarded-*`, et `TAKECASH_AUTO_START_FIRST_CYCLE=false`.
- [ ] Créer l’admin via une tâche ponctuelle avec la même image et le même volume, injecter les identifiants juste pour cette opération et les retirer immédiatement. Au premier login, enrôler un authentificateur TOTP et conserver les codes de secours hors de la machine. Vérifier `/admin/securise`, le step-up MFA et le rôle côté serveur.
- [ ] Vérifier sur l’hébergement les routes publiques/privées et le cookie `HttpOnly; Secure; SameSite=Strict`; les tests locaux ne valident pas la configuration réelle du proxy.

### Sécurité, conformité, produit et coûts

- [ ] Revue indépendante des dépendances, routes, sessions/cookies, sécurité du serveur, migrations, sauvegardes et procédure d’incident.
- [ ] Injecter et tester un adaptateur de courrier approuvé pour les liens de vérification/récupération, les notifications et les rebonds signés; l’API présente n’en configure aucun et bloque les inscriptions. Suivre [`email-security.md`](email-security.md), obtenir l’accord sur le coût/traitement des données, puis compléter l’éligibilité d’âge/pays, alertes hors SQLite, supervision et procédure d’incident. La MFA TOTP admin, la récupération/changement d’adresse par jeton, les limites persistantes et les événements minimisés exigent encore une revue indépendante avant production.
- [ ] Définir rétention, export/rectification/effacement RGPD, consentement, sous-traitants, régions de traitement et journalisation distante. Les triggers SQLite ne protègent pas contre le propriétaire du fichier.
- [ ] Conserver approbation humaine et à deux personnes pour les actes sensibles. Ne pas placer de données personnelles, bancaires, cookies ou payloads bruts inutiles dans les sauvegardes/audits.
- [ ] Obtenir l’autorisation écrite d’un fournisseur publicitaire avant tout événement réel ; implémenter la signature cryptographique, anti-rejeu, annulations et rapprochements. Aucun fournisseur publicitaire/callback n’est connecté.
- [ ] Obtenir l’avis juridique/professionnel requis sur les récompenses, financement, consommation, fiscalité, mineurs, sanctions et protection des données ; le porteur doit faire intervenir son représentant légal lorsque requis.
- [ ] Ne connecter aucun paiement ni annoncer de gains réels avant autorisation, revenus encaissés, budget intégral disponible et vérifications juridiques/âge/pays. Aucune intégration de paiement n’est incluse.
- [ ] Demander et présenter les coûts d’hébergement, domaine, volume, sauvegarde distante, e-mail, monitoring, conseil juridique et maintenance avant toute souscription. **Aucun service payant ne sera déployé sans accord préalable.**

## Contrôles locaux reproductibles

```bash
npm test
npm run build
npm audit
npm audit --omit=dev
```

Voir le détail des variables, bootstrap, routes et exercices de restauration dans [`deployment-runbook.md`](deployment-runbook.md). Le classement `/app/classement` lit l’API publique persistante ; `/admin/classements` redirige vers `/admin/securise`. La finalisation d’un cycle arrivé à échéance attend une approbation humaine explicite et auditée.

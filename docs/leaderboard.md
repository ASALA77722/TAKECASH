# Classement TAKECASH — périmètre vidéo et finalisation humaine

## Périmètre

Le classement ne concerne que les **publicités vidéo**. Les sondages, jeux, applications, missions, installations, lancements et simples impressions ne peuvent pas alimenter le compteur. La migration SQLite `002_video_only_and_reviews.sql` ajoute une garde sur les nouvelles lignes historiques d’événements pour refuser tout `kind` autre que `video_ad`; `003_financial_controls.sql` ajoute des revendications de conversion uniques par fournisseur et les contrôles financiers; `006_verified_cycle_funding.sql` ajoute le pool global vérifié et les réservations obligatoires avant cycle. Les migrations historiques 001/002 restent inchangées et les lignes déjà présentes sont conservées.

L’objectif prévu est de **1 500 000 publicités vidéo validées** par cycle. Une tentative suit les états canoniques `started → completed → validated` ou `rejected` / `cancelled`. Tous les états exigent un fournisseur actuellement approuvé, autorisé pour le trafic récompensé et pour les récompenses monétaires ; seule une validation après complétion et confirmation fournisseur contrôlée ajoute un événement accepté et incrémente le classement. Les identifiants externes fournisseur sont dédupliqués. Les événements de cycle de vie et les revenus sont conservés sous forme append-only ; une annulation dans un cycle corrigeable crée une écriture compensatoire, tandis qu’un cas ambigu ou déjà finalisé exige une revue humaine, jamais une réécriture de l’événement source.

Aucun fournisseur n’est intégré. `server/video-ad-event-contract.mjs` valide seulement l’enveloppe normalisée; `server/provider-adapter-registry.mjs` propose un helper HMAC horodaté générique pour les tests, pas un protocole fournisseur. Le registre est vide, aucun secret réel n’est configuré et aucune route publique de callback n’existe. Aucun événement réel ne peut actuellement être compté. La revue ciblée Adscend Media et ses exigences non résolues sont consignées dans [`adscend-media-integration.md`](adscend-media-integration.md); elle n’active aucun code. Ne pas exposer `recordProviderVideoLifecycleEvent` avant vérification des conditions officielles du fournisseur, autorisation écrite, adaptateur indépendant avec son protocole cryptographique/anti-rejeu propre, annulations et tests de sécurité.

## Classement et barème indicatif

Les rangs sont ordonnés par nombre de publicités validées décroissant, horodatage serveur de la dernière validation croissant, puis identifiant stable. Le barème indicatif reste :

| Rangs | Montant par rang | Total de tranche |
| --- | ---: | ---: |
| 1 | 1 050 € | 1 050 € |
| 2 | 525 € | 525 € |
| 3 | 280 € | 280 € |
| 4–10 | 70 € | 490 € |
| 11–20 | 35 € | 350 € |
| 21–50 | 14 € | 420 € |
| 51–100 | 7 € | 350 € |
| **Total** | **100 rangs** | **3 465 €** |

Ces montants ne constituent ni un revenu ni une promesse de paiement. Le paiement reste désactivé. Les écritures séparent revenus `estimated`/`confirmed` (par tentative, cycle, fournisseur et devise), corrections append-only, encaissements EUR rattachés à un cycle et pool global de fonds disponibles/réservés. Les recettes encaissées avant ou hors cycle peuvent rejoindre le pool après preuve et approbation indépendante; elles ne sont pas déclarées par callback. La console admin exige une référence de transaction, une référence et une empreinte SHA-256 de justificatif, puis une approbation par un autre admin actif portant sur la version actuelle. Cette empreinte ne remplace pas la vérification de la pièce ou du mouvement bancaire. L’ouverture initiale, manuelle ou automatique d’un nouveau cycle est impossible tant que **346 500 centimes EUR** vérifiés ne peuvent pas être réservés atomiquement; les réservations déjà prises sont soustraites du solde disponible. Les revenus estimés/confirmés, fonds non encaissés, preuves en attente/rejetées et anciens compteurs ne comptent pas. Après finalisation, une récompense reste `waiting_funds` jusqu’à allocation complète depuis la réservation du cycle ou ses rapprochements directs; aucune intégration de paiement n’existe.

## Fenêtre provisoire et approbation obligatoire

Quand le compteur atteint l’objectif, le serveur passe le cycle à `provisional`, crée un snapshot immuable et ouvre une fenêtre de contestation de **24 heures**. À l’expiration, le serveur ne finalise pas automatiquement le cycle : `finalizeExpiredContests` retourne `awaiting_human_approval` tant qu’un administrateur actif n’a pas approuvé le snapshot exact.

L’approbation via `POST /api/admin/contests/approve-finalization` exige un motif de 8 à 240 caractères, une session admin active, la fenêtre expirée, aucune contestation ouverte, au moins 100 participants admissibles et exactement 100 rangs dans le snapshot provisoire. L’avis de revue et l’audit sont append-only. Un administrateur peut consulter l’état dans `/admin/securise`; les erreurs, l’absence de snapshot ou les prérequis non remplis suspendent la finalisation. Le cycle a déjà dû réserver son budget complet avant ouverture, mais ses récompenses restent `waiting_funds` jusqu’à allocation comptable après finalisation; cette action n’envoie aucun paiement. Aucun endpoint de paiement n’existe.

## Surface web

- `GET /api/leaderboard/public` : statut du cycle, pseudonymes du classement public et snapshots finaux archivés, sans identifiants de compte.
- `GET /api/leaderboard/current`, `/api/leaderboard/history` et `/api/video/history` : vues personnelles, session membre requise.
- `/app/classement` consomme uniquement l’API publique ; la base vide n’est pas remplacée par un jeu de données local.
- `/admin/securise` est la console opérateur authentifiée. `/admin/classements` redirige vers cette console ; le simulateur `localStorage` a été retiré.

## Vérification locale

```bash
npm test
npm run build
```

Les tests serveur couvrent la migration, le refus des nouveaux événements non vidéo, les transitions et doublons, les annulations compensatoires, les seuils de finalisation, l’attente d’approbation humaine et le contrôle des routes protégées. Ils n’authentifient aucun fournisseur réel et ne déclenchent aucun paiement.

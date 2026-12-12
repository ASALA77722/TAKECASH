# Audit responsive et scène 3D — TAKECASH

**Date :** 8 décembre 2026
**Périmètre :** interface mobile, navigation, routes et scène Three.js de l’accueil. Aucune donnée métier, financière, récompense, connexion ou intégration publicitaire n’a été modifiée.

## Résultats mesurés — mobile

- Émulation mobile Playwright à **320, 375, 390, 402 et 430 px** de large, hauteur **844 px**, tactile activé.
- **80 combinaisons route/largeur** contrôlées : 16 routes × 5 largeurs. `document.documentElement.scrollWidth` est resté égal au viewport dans toutes les vues; **aucun débordement horizontal** détecté.
- Routes parcourues : `/`, `/app`, `/app/gagner`, `/app/classement`, `/app/recompenses`, `/app/portefeuille`, `/app/parrainage`, `/app/historique`, `/app/assistance`, `/app/profil`, `/app/parametres`, `/confidentialite`, `/compte?mode=login`, `/admin`, `/admin/securise` et une route 404.
- Sur l’accueil, les cibles visibles du DOM sont maintenant toutes au moins **44 px** dans chaque dimension : icônes d’en-tête **44 × 44**, actions secondaires **44 px** de haut, CTA principal **54 px**, destinations de la barre inférieure **54 px** de haut (largeur mesurée de 73 à 99 px selon le viewport). Le lien interne « Comment ça marche » rend cette section accessible depuis le mobile.
- Le panneau d’état de la scène, auparavant recouvert par la barre inférieure, a été compacté. Hauteur mesurée : **99,2 px à 320 px**, **80,4 px de 375 à 430 px**. Son bord inférieur reste au-dessus de la barre fixe : **0 px de chevauchement mesuré** aux cinq largeurs. À 320 px, le chevauchement initial mesuré était de 88 px.
- La copie explicative répétée à l’intérieur du panneau est retirée visuellement sur mobile pour conserver ce format compact; le statut « — annonces disponibles », l’état de disponibilité dans le texte principal et le libellé accessible de la scène restent présents. Aucun chiffre zéro ni inventaire publicitaire n’a été déduit.
- Les libellés mobiles de l’accueil ont été relevés à 9–10 px; le texte de navigation est à 10 px. À 320 px, le libellé de coordonnées « TC / ORBITAL PLAY SIGNAL » est visible sur deux lignes dans la scène, sans rognage ni collision avec le cartouche de validation. Les paragraphes redondants masqués dans le panneau répètent une information déjà contenue dans le nom accessible de la scène (« Aucune quantité d’annonces n’est publiée par le serveur » et le statut du fournisseur); le tiret demeure le compteur non communiqué. Les contrôles « Tout voir » sur Vidéos et « Comprendre les conditions » sur Classement ont aussi une hauteur minimale de 44 px.

Les captures viewport actualisées sont dans `final/landing-320.png`, `final/landing-375.png`, `final/landing-390.png`, `final/landing-402.png`, `final/landing-430.png`, `final/dashboard-390.png`, `final/videos-390.png` et `final/leaderboard-390.png`.

## Navigation et fonctionnement

- Le CTA catalogue mène à `/app/gagner`.
- Le menu mobile s’ouvre, se ferme avec `Escape`, navigue vers une rubrique puis se referme.
- Le thème clair/sombre bascule et revient à son état initial.
- Le nouveau lien interne atteint `#fonctionnement`; le parcours facultatif `<details>` s’ouvre.
- La navigation de l’application et les routes 404 ont été vérifiées sur les cinq largeurs.
- **Aucune requête réseau échouée ni réponse 5xx** pendant l’audit des routes. `/api/health` renvoie `200` (`{"status":"ok"}`). Les 20 réponses HTTP d’erreur observées dans les 80 chargements sont des `401` attendus, sans session, pour `/api/video/history?limit=5` et `/api/video/history?limit=200` (10 appels chacun). Aucune exception JavaScript; le seul message console dédupliqué correspond à un de ces `401`.

## Scène 3D — inventaire et comportement

**Constats du code et des géométries construites :**

- Import Three.js dynamique, limité à l’accueil; le build produit un chunk séparé `LandingOrbitalScene` (**573,89 kB brut / 144,78 kB gzip**).
- La scène comporte **13 géométries / meshes**, soit **13 360 triangles**, plus un champ de **196 points**. Elle utilise deux lumières (ambiante et directionnelle), neuf matériaux `MeshStandardMaterial`, trois `MeshBasicMaterial` et un `PointsMaterial`; **aucune texture et aucune ombre calculée**.
- Taille estimée des tableaux d’attributs et d’indices de géométrie : **341 720 octets (≈334 KiB)**. C’est une estimation des buffers typés de géométrie, **pas** une mesure de VRAM; les allocations du renderer et du pilote ne sont pas incluses.
- La boucle conserve les rotations du rig, du cœur et des trois orbites ainsi que le mouvement/pulsation des étoiles. La scène se met en pause hors viewport et lorsque `visibilitychange` indique une page cachée; elle repart au retour. `prefers-reduced-motion` conserve une image statique (4 rendus d’initialisation, puis 4 après 500 ms) et les scènes CSS passent à `animation: none`.
- Les scènes CSS des pages membres restent visibles, sans canvas WebGL; les variantes Dashboard, Vidéos, Classement, Récompenses et Profil déclarent leur animation CSS normale (`orbital-spin`). En mode réduit, elles restent affichées et leurs animations sont coupées.

**FPS mesurés, émulation Playwright/Chromium en rendu logiciel SwiftShader, après chauffe :**

| Largeur viewport | FPS mesurés | Ratio canvas/CSS observé |
|---:|---:|---:|
| 320 px | 21 | 0,90 |
| 375 px | 22 | 0,78 |
| 390 px | 21 | 0,78 |
| 402 px | 19 | 0,78 |
| 430 px | 20 | 0,78 |

Ces valeurs **ne sont pas des mesures sur iPhone physique** et ne permettent pas de conclure sur les FPS d’un appareil réel. Aucun gain de FPS n’est revendiqué. Une réduction expérimentale des segments de géométrie n’a pas produit d’amélioration mesurable; la tessellation, les matériaux et les animations ont donc été laissés intacts plutôt que de dégrader le style pour un gain non établi. Le build conserve également l’avertissement Vite de chunks supérieurs à 500 kB.

## Limites observées et périmètre protégé

Le contrôle DOM a encore repéré quelques cibles étroites sur des vues hors de l’accueil, notamment des segments du baromètre interactif Récompenses (environ 18–38 px de large) et un lien icône de Portefeuille (17 × 17 px). Ces vues relèvent des systèmes récompenses/financiers que la consigne demandait de ne pas modifier; ils sont restés intacts. Quelques liens textuels Compte/Confidentialité/Admin sont aussi plus petits que 44 px.

Les tests utilisent un navigateur headless et des réponses anonymes. Ils ne remplacent pas une vérification tactile sur appareils iOS réels ni une session authentifiée. Aucun commit, push ou déploiement n’a été effectué.

## Validation finale

- `npm test` : **58 tests Vitest et 123 tests Node réussis**.
- `npm run build` : réussi; avertissement de taille des chunks >500 kB conservé.
- `git diff --check` : réussi.

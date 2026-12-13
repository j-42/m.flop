# Consignes pour intervenir sur ce dépôt

Monsieur Flop est un jeu de pronostics sur la présidentielle 2027, construit sur PocketBase 0.40.6 (hooks JavaScript) avec une interface en JavaScript sans compilation.

## À lire avant de modifier

1. [NOTES-TECHNIQUES.md](NOTES-TECHNIQUES.md) : architecture, modèle de données, routes, logique, pièges de PocketBase.
2. [guide-admin.md](guide-admin.md) : comportement attendu, vu de l'administrateur.
3. [README.md](README.md) : déploiement, personnalisation, structure du dépôt.

## Règles

- Partir de la dernière version du dépôt : ne jamais réécrire un fichier à partir d'une copie plus ancienne.
- Toute la logique serveur va dans `pb_hooks/jeu_lib.js`, sauf les emails aux joueurs, dans `pb_hooks/mails_lib.js`. Les deux sont exportées par `module.exports`. Les routes de `pb_hooks/main.pb.js` y accèdent par `` require(`${__hooks}/jeu_lib.js`) `` et `` require(`${__hooks}/mails_lib.js`) ``.
- Une évolution du schéma passe par une nouvelle migration numérotée et idempotente. Ne pas modifier une migration existante.
- Les valeurs partagées entre `jeu_lib.js` et `app.js` (`LIENS`, `ETAPE_DES_LIENS`, `BORDS`, `PLAFOND_POINTS`) se modifient des deux côtés.
- Une seule source par donnée. Les résultats des parrainages et des deux tours viennent uniquement du tableau des candidats.
- Toute règle de calcul modifiée se répercute dans la page Règles (`app.js`), le guide d'administration (deux copies identiques : `guide-admin.md` et `pb_public/guide-admin.md`) le README et `tests/LISEZMOI.md` si besoin. Toute route ou structure de données modifiée se répercute dans `NOTES-TECHNIQUES.md` et dans les tests.
- Fichiers en UTF-8, fins de ligne LF. Code, commentaires et interface en français ; libellés explicites et factuels.
- Aucune ressource externe dans l'interface : la politique de sécurité du contenu l'interdit.
- Le dossier `_custom_media/` est une archive personnelle : l'application ne l'utilise pas et il n'est pas copié dans l'image. Ne pas le modifier sans demande. Image d'accueil, musique, sons et pubs sont gardés dans PocketBase et gérés depuis l'administration (collections `medias` et `guildes`).

## Vérifier

- Syntaxe : `node --check pb_hooks/main.pb.js pb_public/app.js` et `node -e "require('./pb_hooks/jeu_lib.js')"`.
- Routes : `tests/scenario_api.py`, puis `tests/parcours_complet.py`, chacun sur une instance locale vierge (voir `tests/LISEZMOI.md`).
- Interface : contrôle dans un navigateur, sur ordinateur et sur téléphone.

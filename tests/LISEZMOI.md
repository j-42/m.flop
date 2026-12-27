# Tests

## scenario_api.py

Vérifie de bout en bout les routes principales : comptes et invitations, droits d'accès, création d'un pari, pari d'un joueur, clôture anticipée, résultat et points, nettoyage (effacement, remise à zéro, suppression), lecture, enregistrement et contrôles du tableau des candidats, liste des médias, préférence publicitaire, création et suppression de guildes, calendrier de l'élection, joueur hors calcul de sa guilde, pari non relié à l'événement, cotes du prochain désistement et des ralliements, journal des réponses et historique du joueur, clôture avancée puis repoussée (réponses écartées puis rétablies), relance d'un pari en nouvelle manche, trophée du Malhonnête, file des emails (préférences, annonce, regroupement, récapitulatif, désabonnement ; l'envoi SMTP n'est pas testé).

Le script ne tourne que sur une base vide : il s'arrête si un compte existe déjà. Il crée ses propres comptes de test.

### Lancer

1. Démarrer une instance vierge, avec un dossier de données jetable :

   ```
   pocketbase serve --http 127.0.0.1:8091 --dir /tmp/flop-test \
     --hooksDir ./pb_hooks --migrationsDir ./pb_migrations --publicDir ./pb_public
   ```

2. Dans un autre terminal :

   ```
   FLOP_URL=http://127.0.0.1:8091 python3 tests/scenario_api.py
   ```

3. Arrêter l'instance et supprimer `/tmp/flop-test`.

Variables : `FLOP_URL` (par défaut `http://127.0.0.1:8090`), `FLOP_MDP_TEST` (mot de passe des comptes de test créés par le script).

Python 3, bibliothèque standard seulement. Code de sortie 0 si tout passe, 1 sinon.

## parcours_complet.py

Joue tout le jeu dans le temps, côté joueurs et côté admin, sur une instance vierge : comptes et invitations ; tableau des candidats ; campagne (pari à la main, prochain désistement, prochaine candidature avec nom écrit par le joueur) ; parrainages (liste officielle) ; 1er tour (podium, scores, abstention, « Mon vote ») ; 2nd tour (élu) ; duels, classement et rivalités, récapitulatif avec les duels ; corrections de l'admin (barème, réouverture) ; pubs, médias et guildes ; remise à zéro. Le temps est simulé par l'ordre des actions : les paris sont ouverts, les joueurs parient, puis l'admin les clôt et saisit les résultats.

```
FLOP_URL=http://127.0.0.1:8091 python3 tests/parcours_complet.py
```

Avec `FLOP_SANS_RAZ=1`, la remise à zéro finale est sautée : les données restent pour vérifier les écrans dans un navigateur.


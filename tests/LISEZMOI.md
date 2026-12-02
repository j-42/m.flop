# Tests

## scenario_api.py

Vérifie de bout en bout les routes principales : comptes et invitations, droits d'accès, création d'un pari, pari d'un joueur, clôture anticipée, résultat et points, nettoyage (effacement, remise à zéro, suppression), lecture, enregistrement et contrôles du tableau des candidats, liste des médias, préférence publicitaire, création et suppression de guildes.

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

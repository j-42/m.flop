# Notes techniques de Monsieur Flop

État au 13 décembre 2026. Ce document décrit l'architecture et les règles de fonctionnement du code. Le déploiement et la personnalisation sont dans le [README](README.md). Le fonctionnement vu de l'administrateur est dans le [guide d'administration](guide-admin.md).

## 1. Objet

Jeu de pronostics entre amis sur l'élection présidentielle française de 2027. Les joueurs, répartis en guildes, parient sur des événements de campagne, les parrainages et les deux tours. Les points dépendent de la probabilité de la réponse choisie. Un classement, des duels, des grades et des trophées complètent le jeu.

## 2. Pile technique

| Élément | Choix |
|---|---|
| Serveur, base de données, comptes | PocketBase 0.40.6 (binaire unique, SQLite) |
| Logique serveur | Hooks JavaScript de PocketBase (moteur JSVM, goja), dans `pb_hooks/` |
| Schéma | Migrations JavaScript de PocketBase, dans `pb_migrations/` |
| Interface | HTML, CSS et JavaScript sans framework ni compilation, dans `pb_public/` |
| Client HTTP | `pb_public/pocketbase.umd.js` (SDK officiel, fichier local) |
| Polices | Fichiers locaux dans `pb_public/fonts/` |
| Conteneur | Docker, image Alpine, utilisateur non root, système de fichiers en lecture seule sauf `pb_data` |

Aucune dépendance externe à l'exécution, sauf les imports de données ouvertes (section 8.7), déclenchés à la main par l'admin.

## 3. Arborescence

```
Dockerfile              Télécharge PocketBase, vérifie son empreinte SHA-256, copie le code
docker-compose.yml      Service, volume flop_data, durcissement (read_only, cap_drop, no-new-privileges)
pb_migrations/          Schéma et données de départ, dans l'ordre des numéros
pb_hooks/
  jeu_lib.js            Toute la logique : points, états, paris reliés, cotes, imports, trophées
  mails_lib.js          Emails aux joueurs : file d'attente, annonces, récapitulatif, envoi, désabonnement
  main.pb.js            Routes HTTP, tâches planifiées, en-têtes de sécurité
pb_public/
  index.html            Squelette de la page, conteneurs fixes (toast, promotion de grade)
  app.js                Toute l'interface (routeur, vues, administration)
  style.css             Styles, thème clair et sombre
  config.js             Réglages modifiables sans toucher au code (nom, sous-titre, grades, textes des étapes)
  guide-admin.md        Copie du guide d'administration, affichée dans l'onglet Guide
_custom_media/           Archive personnelle, non utilisée par l'application ni copiée dans l'image
tests/                  Scripts de test : routes (scenario_api.py) et partie complète (parcours_complet.py)
guide-admin.md          Guide d'administration (identique à pb_public/guide-admin.md)
```

Les deux copies de `guide-admin.md` doivent rester identiques. Tous les fichiers propres à l'instance (image d'accueil, musique, sons, pubs) sont gardés dans la base PocketBase et gérés depuis l'administration.

## 4. Lancer en local sans Docker

```
pocketbase serve --http 127.0.0.1:8090 \
  --dir ./pb_data --hooksDir ./pb_hooks --migrationsDir ./pb_migrations --publicDir ./pb_public
```

Le premier compte créé depuis l'application devient admin du jeu. Le tableau de bord PocketBase (`/_/`) demande un superutilisateur distinct : `pocketbase superuser upsert EMAIL MOTDEPASSE`.

## 5. Modèle de données

Toutes les règles d'accès des collections sont fermées (`null`) : rien n'est lisible ni modifiable par l'API REST générique de PocketBase. Tout passe par les routes de `main.pb.js`, qui vérifient l'identité, le rôle et les dates. Seule exception : un joueur peut lire et modifier son propre compte `users`, sans toucher à `role`, `guilde`, `pseudo`, `email` ni `verified`.

| Collection | Champs principaux | Notes |
|---|---|---|
| `users` (auth) | `pseudo` (unique, insensible à la casse), `guilde` (relation), `role` (`joueur` ou `admin`), `pubs_generales` (booléen), `sans_mail_recap`, `sans_mail_nouveaux` (booléens), `jeton_mails` (texte caché), `hors_guilde` (booléen) | Le premier inscrit devient `admin`. `pubs_generales` faux (défaut) : pubs de sa guilde ; vrai : pubs de toutes les guildes. `sans_mail_…` faux (défaut) : abonné. `jeton_mails` : jeton des liens de désabonnement, créé au premier email. `hors_guilde` vrai : points exclus du total et de la moyenne de sa guilde (`classementComplet`, champ `horsCalcul` des guildes) |
| `guildes` | `nom`, `couleur`, `ordre`, `pubs` (fichiers, 30 au plus, 5 Mo, PNG, JPEG, GIF, WebP), `pubs_infos` (JSON) | `pubs_infos` : réglages de chaque pub, par nom de fichier : `{ lien, adresse, bouton, texte }` ; adresse et bouton masqués par défaut (`infosPub`) |
| `candidats` | `nom`, `parti`, `statut`, `donnees` (JSON) | Statuts : `pressenti`, `declare`, `officiel`, `non_retenu`, `retire` |
| `paris` | `titre`, `description`, `type`, `phase`, `ouverture`, `cloture`, `coef`, `options` (JSON), `config` (JSON), `statut`, `resultat` (JSON), `resolu_le` | Statuts : `brouillon`, `publie`, `resolu` |
| `pronos` | `joueur`, `pari`, `reponse` (JSON), `points`, `modifs`, `parie_le` | Unique par (joueur, pari) |
| `historique` | `joueur`, `pari`, `reponse` (JSON), `le` | Chaque réponse donnée, pour le rembobinage (8.5) |
| `duels` | `lanceur`, `adversaire`, `pari` | Unique par (lanceur, adversaire, pari) |
| `invitations` | `code`, `utilisations_max`, `utilisations`, `note` | |
| `medias` | `cle` (unique), `fichiers` (fichiers, 50 au plus, 20 Mo, sons et images) | Un enregistrement par emplacement (5.3) |
| `emails` | `joueur`, `type` (`nouveaux`, `recap`), `paris` (JSON, identifiants), `statut` (`attente`, `envoye`, `echec`, `annule`), `essais`, `erreur`, `apres` (ISO : pas d'envoi avant), `envoye_le`, `created` | File d'attente des emails (8.8) |
| `reglages` | `cle` (unique), `valeur` (JSON) | Voir ci-dessous |

Les relations de `pronos`, `historique` et `duels` vers `paris` et `users` sont en suppression en cascade.

### 5.1 Champ `candidats.donnees`

| Clé | Contenu |
|---|---|
| `bord` | `extreme_gauche`, `gauche`, `ecolo`, `centre`, `droite`, `extreme_droite`, `autre`, ou vide |
| `date_declaration`, `date_retrait` | Jour au format `AAAA-MM-JJ`, heure de Paris |
| `rallie_a` | Identifiant du candidat soutenu après un retrait |
| `parrainages` | Nombre de parrainages validés |
| `cote_parrainages` | Probabilité d'avoir les 500 signatures, de 1 à 99 : seuil de `parrainages_nb` (`config.cote_min`) et cotes de l'ancien pari `parrainages` |
| `intention_t1`, `intention_t2` | Moyenne des sondages, en % |
| `score_t1`, `score_t2` | Résultat officiel, en % des exprimés |

### 5.2 Clés de `reglages`

| Clé | Contenu |
|---|---|
| `scrutin` | `liste_officielle`, `resultats_t1`, `resultats_t2` (booléens, les trois cases d'avancement) ; `t1` et `t2` : `{ abstention, blanc }` ; `sondage` : informations du dernier import des sondages |
| `duels` | `{ gain, perte }` : points du gagnant et du perdant d'un duel |
| `emails` | `{ dernier_recap }` : jour (Paris, `aaaa-mm-jj`) du dernier récapitulatif préparé |
| `calendrier` | `{ dates, estimees }` : sept dates ISO UTC (`debut_campagne`, `cloture_parrainages`, `decret`, `fin_parrainages`, `premier_tour`, `second_tour`, `trophees`) et un booléen « estimée » par date. Absente : `CALENDRIER_DEFAUT` de `jeu_lib.js` (présidentielle 2027). Lecture `lireCalendrier`, écriture contrôlée `ecrireCalendrier` (dates dans l'ordre), retour au défaut `calendrierParDefaut` (supprime la clé) |
| `cache_cotes` | Dernier résultat de la simulation des cotes du 1er tour, avec la signature des données d'entrée |
| `import_ignores` | Noms des candidats supprimés du tableau, que l'import des candidats ne rajoute pas |

### 5.3 Emplacements de `medias`

Clés et contenus, définis par `MEDIAS` dans `jeu_lib.js` :

| Clé | Contenu | Fichiers |
|---|---|---|
| `affiche` | Image d'accueil | Un seul : un ajout remplace l'existant |
| `musique` | Musique de fond | Plusieurs : liste de lecture |
| `valider` | Son du bouton « Valider mon pari » | Plusieurs, tirés au hasard |
| `extreme_gauche`, `gauche`, `ecolo`, `centre`, `droite`, `extreme_droite`, `autre` | Sons joués au choix d'un candidat de ce bord | Plusieurs, tirés au hasard |

L'enregistrement d'une clé est créé au premier ajout. Les fichiers des collections `medias` et `guildes` ne sont pas protégés : ils sont servis par `/api/files/<collection>/<id>/<fichier>`, sans authentification. Un fichier est accepté selon son extension (vérifiée par la route) et son type MIME (vérifié par PocketBase).

### 5.4 Types de paris et formats JSON

Une option : `{ id, label, pct, ajoute? }` (`ajoute` : date ISO d'un ajout après les premiers paris, 8.8). `pct` est la probabilité en %, ou `null` quand le type n'en a pas. Les identifiants d'options des paris reliés sont les identifiants des candidats. Options spéciales : `x_blanc`, `x_abstention`, `x_personne`.

| Type | Réponse d'un joueur | Résultat |
|---|---|---|
| `choix` | `{ option }`, ou `{ libre }` pour « Le prochain qui se présente » | `{ option, ex_aequo?, noms? }` |
| `oui_non` | `{ reponses: { id: "oui" ou "non" } }` | `{ oui: [ids], retires? }` |
| `classement` | `{ ordre: [ids] }` | `{ ordre: [ids] }` |
| `estimation` | `{ valeur }` | `{ valeur }` |
| `scores` | `{ valeurs: { id: % } }` | `{ valeurs: { id: % } }` |
| `vote` | `{ vais?, voudrais?, vais_libre?, voudrais_libre? }` | `{ pourcentages }` (affichage, sans points) |
| `nombres` | `{ valeurs: { id: nombre } }` | `{ valeurs: { id: nombre }, retires? }` |
| `ralliements` | `{ choix: { id: issue }, rallies: { id: id } }` | `{ issues, rallies }` |
| `top` | `{ ordre, valeurs }` | `{ ordre, valeurs }` |

`config` porte les barèmes (`pente`, `places`, `bonus_pile`, `pts_*`, `points_fixes`, `points_libre`, `pct_ajout`, `cote_min`…), les noms écrits validés par l'admin (`libres_valides`), la clôture à l'événement d'un pari non relié (`a_evenement`) et, pour un pari relié, `lien` (section 8.3). Une nouvelle manche porte aussi `manche` (2 et plus) et `suite_de` (identifiant du pari relancé), conservés par `normaliserPari` (8.5). La validation et les valeurs par défaut sont dans `normaliserPari`, `normaliserReponse` et `normaliserResultat` (`jeu_lib.js`).

## 6. Serveur : routes

Toutes les routes sont dans `main.pb.js`. Les routes joueur exigent un compte connecté. Les routes `admin/` appellent en plus `exigerAdmin`. Les corps sont en JSON.

| Route | Rôle |
|---|---|
| `GET /api/jeu/accueil` | Public : guildes, calendrier (pour les règles hors connexion), et s'il n'existe encore aucun compte |
| `POST /api/jeu/inscription` | Public : création de compte, avec code d'invitation sauf pour le premier |
| `GET /api/jeu/etat` | Tout l'état du jeu pour le joueur connecté : paris (brouillons pour l'admin seulement), son prono, les pronos des autres une fois dévoilés, candidats, guildes, joueurs, pubs de sa guilde, règles des duels, calendrier, heure du serveur |
| `POST /api/jeu/parier`, `POST /api/jeu/retirer` | Poser, modifier ou retirer son pari tant que le pari est ouvert |
| `POST /api/jeu/pseudo` | Changer de pseudo |
| `POST /api/jeu/preferences-pubs` | `{ generales }` : préférence publicitaire du joueur |
| `POST /api/jeu/preferences-mails` | `{ recap, nouveaux }` : abonnement aux deux sortes d'emails |
| `POST /api/jeu/desabonnement` | Public : `{ jeton, type, abonner }`, lien de désabonnement d'un email, sans connexion |
| `POST /api/jeu/duel` | Lancer un duel sur un pari |
| `GET /api/jeu/classement` | Classement, évolution, duels, trophées |
| `GET /api/jeu/medias` | Public : adresses de l'image d'accueil, des morceaux de musique (liste), des sons « Valider » et des sons par bord |
| `POST admin/pari` | Créer ou modifier un pari. `prevenir: true` à la première publication : annonce par email (`annoncerPari`), réponse `annonces` = nombre de joueurs prévenus |
| `POST admin/clore` | Clôture anticipée, à maintenant ou à une date passée |
| `POST admin/libres-valider` | Noms écrits par les joueurs reconnus comme le gagnant de « Le prochain qui se présente » (`config.libres_valides`), puis recalcul des points |
| `POST admin/regles-duels` | `{ gain, perte }` : points du gagnant et du perdant d'un duel (`reglages.duels`) |
| `GET admin/journal?pari=` | Journal des réponses d'un pari : `{ cloture, joueurs: [{ joueur, pseudo, reponses }] }`, chaque réponse avec `le`, `reponse`, `statut` (`journalReponses`, 8.5) |
| `POST admin/relancer` | `{ pari }` : crée la manche suivante en brouillon d'un pari résolu « à l'événement » (`relancerPari`, 8.5). Réponse `{ id, titre, ouverture, cloture, repris, aRefaire, evenement }` |
| `POST admin/calendrier` | `{ dates, estimees }` : enregistre le calendrier ; `{ defaut: true }` : revient aux dates par défaut. Ne modifie aucun pari |
| `POST admin/rouvrir` | `{ pari, cloture }` : rouvre un pari clos ou résolu jusqu'à une date future ; retire résultat et points, rétablit la dernière réponse de chaque joueur depuis `historique` (`rouvrir`) |
| `POST admin/resoudre`, `POST admin/annuler-resultat` | Résultat d'un pari non relié ou de l'entartage |
| `GET admin/apercu-resultat` | Résultat que le tableau donne pour un pari relié, sans rien enregistrer |
| `POST admin/supprimer-pari` | Suppression ; `forcer: true` exigé s'il existe des pronos |
| `POST admin/effacer-pronos` | Efface pronos, duels, historique et résultat d'un pari, qui repasse en brouillon |
| `POST admin/remise-a-zero` | `confirmation: "EFFACER"` : efface tous les pronos, duels, historiques et résultats, décoche les trois cases d'avancement |
| `GET admin/tableau`, `POST admin/tableau` | Lire et enregistrer le tableau des candidats et le scrutin (8.4) |
| `POST admin/candidat` | Ajout ou modification d'un candidat seul |
| `POST admin/synchroniser` | Lance la synchronisation des paris reliés |
| `POST admin/import-candidats`, `admin/import-sondages`, `admin/cotes-parrainages` | Imports et calcul des cotes des parrainages (8.7) |
| `POST admin/import-ignores-vider` | Vide la liste `import_ignores` |
| `GET admin/guildes`, `POST admin/guilde-maj`, `admin/guilde-pub`, `admin/guilde-pub-supprimer`, `admin/guilde-pub-infos` | Guildes (nom, couleur), fausses pubs et leurs réglages |
| `POST admin/guilde-ajouter`, `admin/guilde-supprimer` | Créer une guilde ; en supprimer une (`vers` : la guilde qui accueille ses joueurs, obligatoire s'il y en a) |
| `POST admin/guilde` | Changer la guilde d'un joueur |
| `GET admin/medias`, `POST admin/media-ajouter` (multipart : `cle`, `fichiers`), `admin/media-supprimer` | Médias, par emplacement |
| `GET admin/invitations`, `POST admin/invitation`, `admin/invitation-supprimer` | Codes d'invitation |
| `GET admin/joueurs`, `POST admin/role` | Liste des joueurs (avec nombre de paris, date du dernier pari, `horsGuilde`), rôle admin |
| `POST admin/hors-guilde` | `{ id, hors }` : joueur exclu, ou de nouveau compté, dans la moyenne de sa guilde |
| `GET admin/mails`, `POST admin/mails-recap`, `admin/mails-relancer` | File des emails : compteurs, derniers emails, prochain récapitulatif ; récapitulatif préparé tout de suite ; emails en échec remis en attente |

Les chemins `admin/…` sont sous `/api/jeu/admin/`.

Autres éléments de `main.pb.js` :

- `routerUse` ajoute aux pages du site une politique de sécurité du contenu stricte (aucun script externe, aucun appel réseau hors du site), `Referrer-Policy` et `Permissions-Policy` ;
- la tâche planifiée `flop-paris-relies` tourne toutes les 10 minutes et résout les paris reliés qui viennent de se clore (`synchroniserParis` en mode résolution seule) ;
- la tâche planifiée `flop-emails` tourne chaque minute : récapitulatif du dimanche, puis un paquet d'emails (`mails_lib.tache`).

## 7. Pièges de PocketBase (JSVM)

- Les fonctions et constantes définies au premier niveau d'un fichier `*.pb.js` ne sont pas visibles dans les handlers de route. Chaque handler commence par `` const lib = require(`${__hooks}/jeu_lib.js`) `` et n'utilise que ce que `jeu_lib.js` exporte dans `module.exports`.
- `onServe` n'existe pas. `onBootstrap` s'exécute avant les migrations : rien qui lise les collections ne doit y tourner. Le travail de fond passe par `cronAdd`.
- Les écritures liées se font dans `$app.runInTransaction((tx) => …)`, en utilisant `tx` et non `$app` à l'intérieur.
- Les fonctions de `jeu_lib.js` reçoivent `app` en paramètre, pour fonctionner aussi bien avec `$app` qu'avec `tx`.
- Les champs JSON se lisent avec `lireJSON(rec, champ, defaut)` : selon le cas, PocketBase renvoie un objet, une chaîne ou des octets.
- Réseau : `$http.send`. Fichiers : `$os.readDir`, `$os.stat`.

## 8. Logique du jeu (`jeu_lib.js`)

### 8.1 États d'un pari

`etatPari` calcule l'état à partir du statut et des dates : `brouillon`, `a_venir`, `ouvert`, `clos`, `resolu`. Les pronos des autres sont dévoilés à la clôture (`estDevoile`), sauf pour le type `vote`, dévoilé au résultat. Dès qu'un premier prono existe, `verifierModifPari` refuse de changer le type ou le lien, ou de retirer une réponse déjà choisie. Un changement du coefficient, du barème, des probabilités ou une nouvelle réponse sur un pari à choix est renvoyé dans `aConfirmer` ; la route `admin/pari` l'applique avec `forcer: true`, puis recalcule les points si le pari est résolu.

### 8.2 Points

- Bonne réponse à un pari à cote : `pointsProba(pct)` = `round(1000 / pct)`, plafonné à `PLAFOND_POINTS` (300). Une cote est bornée entre 1 et 99 %.
- Paris sans cote (candidature, entartage) : `config.points_fixes` (100 par défaut, posé par `normaliserPari`) ; nom écrit : `pointsLibre`.
- Ralliements (lien `cotesVivantes`, mêmes cotes `cotesDesistement`) : `pointsBruts` donne `pointsProba(pct)` pour un retrait ou un ralliement juste quand la réponse a une cote, sinon `pts_retrait` / `pts_ralliement` (ancien pari) ; « reste » : `pts_reste` ; bon rallié : `bonus_rallie`. `normaliserPari` garde `pct` pour le type `ralliements` relié.
- Désistement (lien `cotesVivantes`) : cotes `cotesDesistement` = `COTE_BASE_DESISTEMENT` (25) × 5^(−`intention_t1` ÷ `PAS_DESISTEMENT` (15)), bornées 1–99, au dixième, absent = 0 ; « Personne » à `PCT_PERSONNE_DESISTEMENT` (20). `optionsReliees` met à jour les cotes des réponses existantes tant que le pari est ouvert, même avec des pronos ; figées à la clôture. `verifierModifPari` ne demande pas de confirmation pour ces cotes ni pour la disparition de `points_fixes`. `normaliserPari` retire `points_fixes` dès que chaque réponse a sa cote ; `pointsBruts` ignore `points_fixes` quand la réponse a une cote, donc un ancien pari sans cotes garde ses points fixes.
- Estimations, scores, nombres, ralliements, top : barèmes de proximité décrits dans `pointsBruts`.
- Points finaux : `round(pointsBruts × coef)`. `recalculerPoints` recalcule tous les pronos d'un pari ; tout changement de résultat passe par lui.
- Paris des parrainages (liens marqués `sansRetires` : `parrainages`, `parrainages_nb`) : un candidat retiré au plus tard à la fin des parrainages du calendrier (`retireAvantFinParrainages` ; « Retiré » sans date : depuis toujours) ne compte pas. Retiré après, avec 500 parrainages ou plus : compté comme officiel (`officielsParrainages`, aussi pour `nb_officiels`). Le résultat porte `retires` (`idsRetires`), que `normaliserResultat` garde et que `pointsBruts` saute (oui/non, nombres). Au moment de parier, `sansReponsesRetires` enlève les réponses sur un retiré (oui/non, nombres) ou refuse le choix. Côté client : `retireIgnore`, champs désactivés et mention « Retiré, ne compte pas ». Réponses de `parrainages_nb` : `enLiceDepuisOuverture` (en lice à l'ouverture, plus les déclarés depuis, jusqu'à la clôture), filtrés par la cote des 500 signatures ≥ `config.cote_min` (`coteMinParrainages`, 10 % par défaut, 0 = pas de filtre), avec `ajoutsOuverts` pour qu'un nom s'ajoute après les premiers paris. Dans un pari à cotes saisies (`cotesManuelles`) déjà publié, un nom ajouté prend `config.pct_ajout` (5 % par défaut). Le lien `boulet_parrainages` est supprimé (migration `1700000600`).
- Duels, classement : `classementComplet` donne pour chaque joueur `gagnes`, `perdus`, `nuls`, `enCours` et `rival` (adversaire le plus affronté sur les duels terminés : `{ id, duels, gagnes, perdus, nuls }`). Interface : `bandeauDefis` (défis reçus non vus, `localStorage` clé `flop-duels-vus-<id>` via `memoire`), `blocDuels`, `etiquetteDuel`, `vueDuelsClassement` (onglet `#/classement/duels`).
- Duel : un par joueur et par pari, contre un adversaire qui a déjà un prono sur ce pari (route `duel` ; `etat` envoie `parieurs`, les identifiants des joueurs qui ont parié, sans leurs réponses). Le vainqueur, celui qui a le plus de points sur ce pari, gagne `gain` points ; le perdant perd `perte` points. Les deux valeurs viennent de `reglages`, clé `duels` (`lireReglesDuels`, 20 et 0 par défaut), réglées par la route `admin/regles-duels` et envoyées au client dans `etat.reglesDuels`. Elles s'appliquent à tous les duels, car le classement est recalculé à chaque appel. Un duel est annulé si l'un des deux n'a pas parié.
- Classement, grades et trophées : `classementComplet` et `calculerTrophees`. Les grades et leurs seuils sont dans `config.js`.
- Le texte des règles affiché aux joueurs (page Règles, `app.js`) doit décrire ces calculs.

### 8.3 Paris reliés au tableau des candidats

`config.lien` relie un pari au tableau. `LIENS` définit, pour chaque lien, le type de pari, la fonction `options(ctx, pari)` (réponses et cotes) et la fonction `resultat(ctx, pari)` (résultat ou `null` tant qu'il n'est pas connu). `ETAPE_DES_LIENS` associe chaque lien à la case d'avancement qui déclenche son résultat.

| Groupe | Liens | Résultat déclenché par |
|---|---|---|
| Parrainages | `parrainages`, `nb_officiels`, `parrainages_nb` | `liste_officielle` |
| 1er tour | `en_tete_t1`, `podium_t1`, `flop_t1`, `boulet_t1`, `scores_t1`, `abstention_t1`, `participation_t1`, `blanc_t1`, `vote_t1` | `resultats_t1` |
| 2nd tour | `elu`, `score_vainqueur_t2`, `scores_t2`, `abstention_t2`, `blanc_t2`, `vote_t2` | `resultats_t2` |
| Campagne | `desistement`, `candidature`, `ralliements` | Les dates de retrait, de déclaration et le ralliement saisis dans le tableau |
| Entartage | `entartage` | Saisie manuelle (`resultatManuel`) : seule la liste des noms vient du tableau |

Règles :

- Le résultat d'un pari relié ne se saisit jamais à la main. Les routes `admin/resoudre` et `admin/annuler-resultat` le refusent, sauf pour l'entartage.
- `synchroniserParis(app, resolutionSeule)` met à jour les options des paris reliés non résolus, puis résout ceux qui sont clos et dont le tableau donne un résultat. Un pari relié résolu dont le tableau ne donne plus de résultat (case décochée) repasse en `publie`, sans résultat, et ses points retombent à 0. Elle tourne après chaque enregistrement du tableau, chaque création ou modification de pari relié, chaque clôture, et toutes les 10 minutes.
- Figement (`optionsReliees`) : dès qu'un prono existe, les options et les cotes ne changent plus, sauf les cotes des liens `cotesVivantes` (désistement, ralliements), jusqu'à la clôture. Seuls les types `oui_non` et `vote`, et les liens `ajoutsOuverts`, acceptent de nouvelles réponses tant que le pari est ouvert.
- Candidats du 1er tour : les `officiel` ; tant qu'il n'y en a aucun et que la liste officielle n'est pas cochée, les `declare`. Finalistes : les deux meilleurs `score_t1` parmi eux.
- `desistement` et `candidature` se clôturent d'eux-mêmes au premier événement entre l'ouverture et la clôture (`premierEvenement`). Les dates sont des jours : un événement compte s'il tombe le jour de l'ouverture ou après (`t + 1 jour > ouverture`). Pour `desistement`, un candidat retiré le jour d'ouverture n'est déjà plus dans les options (`enLiceA`), sauf dans une nouvelle manche (8.5). Sans événement à la clôture, le résultat est `x_personne`. Pour `candidature` (`nomsLibres`), tout candidat du tableau compte, pas seulement les réponses du pari ; le résultat porte aussi `noms`, les noms des gagnants. Le joueur peut répondre `{ libre: "nom" }` : juste si son `slug` correspond à un nom de `resultat.noms` ou de `config.libres_valides` (validés par l'admin, route `admin/libres-valider`), pour `config.points_libre` points (le double des points fixes par défaut). L'enregistrement du tableau demande une confirmation (`impactsTableau`, réponse `aConfirmer`) quand une saisie va clore un pari ouvert.

### 8.4 Enregistrement du tableau et contrôles

`POST admin/tableau` reçoit `{ candidats, supprimes, scrutin, confirmer? }` et suit cet ordre :

1. `controlesTableau` : en cas d'erreur, réponse `{ ok: false, erreurs }`, rien n'est enregistré.
   - Case liste officielle : plus aucun `declare`, au moins un `officiel`, chaque officiel avec 500 parrainages ou plus.
   - Case 1er tour : liste cochée, un `score_t1` pour chaque officiel, total à 100 ± 1, blanc et abstention du 1er tour saisis.
   - Case 2nd tour : 1er tour coché, `score_t2` des deux finalistes, total à 100 ± 1, blanc et abstention du 2nd tour saisis.
2. Impacts sur les paris ouverts : réponse `{ ok: false, aConfirmer }` tant que `confirmer` n'est pas envoyé.
3. Enregistrement en transaction. Un candidat ne peut être supprimé s'il est une réponse d'un pari qui a des pronos. Un candidat supprimé est ajouté à `import_ignores`.
4. Synchronisation des paris reliés. La réponse contient le nouvel état du tableau et un bilan.

Les mêmes contrôles existent côté client pour l'affichage pendant la saisie (`controlesLigne`, `majControlesTableau`). Le serveur fait foi. Côté client, `corrigerStatuts` propose une correction des statuts d'après les parrainages (500 ou plus → `officiel`, sinon `non_retenu`, sauf `retire`), appliquée aux champs sans enregistrer ; `trierTableau` trie les lignes sur la valeur en cours de saisie d'une colonne.

### 8.5 Clôture anticipée et rembobinage

`clore(app, pari, date)` avance la clôture à maintenant ou à une date passée. `rembobiner` aligne alors les pronos du pari sur `historique`, dans les deux sens : pour chaque joueur, la dernière réponse au plus tard à la clôture (même règle que `journalReponses`) ; prono supprimé si cette réponse est un retrait ou s'il n'y en a pas, prono créé ou rétabli si une réponse écartée auparavant tombe désormais avant la clôture. Un prono sans aucune entrée d'historique n'est touché que s'il est postérieur à la clôture (supprimé). Le même alignement a lieu quand `admin/pari` déplace la clôture d'un pari déjà clos, plus tôt ou plus tard (puis `recalculerPoints` s'il est résolu), et quand un enregistrement du tableau confirmé clôt un pari à la date d'un retrait ou d'une déclaration.

Trophée `tricheur` (Le Malhonnête, `calculerTrophees`) : `GET /api/jeu/classement` passe `historique` à `classementComplet`. Compte, par joueur, les paris clos ou résolus (hors `vote`) ayant une entrée d'`historique` non vide postérieure à `cloture` ; départage par le nombre de ces paris où une réponse tardive aurait rapporté plus (`calculerPoints`) que le prono retenu.

`journalReponses(entrees, cloture)` classe les entrées de `historique` d'un joueur sur un pari : `compte` (dernière au plus tard à la clôture), `remplacee`, `apres` (après la clôture), `retire` (retrait du pari). `GET /api/jeu/etat` l'envoie pour le joueur connecté dans `monHistorique` ; `admin/journal` le donne pour tous les joueurs.

Paris « à l'événement » (`aLEvenement`, dans `jeu_lib.js` et `app.js`) : liens `desistement`, `candidature`, `entartage` (`LIENS_RELANCABLES`), ou pari non relié avec `config.a_evenement: true` (choix « Mode de clôture » de l'éditeur ; ignoré sur un pari relié par `normaliserPari`). Seuls les trois liens se relancent en nouvelle manche. La clôture reste une date ordinaire, date limite ; l'interface (`aLEvenement`, `clotureEvenement`) et les emails (`clotureTexte`) affichent « Clôture à l'événement, au plus tard le … », sans compte à rebours.

`relancerPari(app, pari)` : pari résolu seulement, une seule manche suivante par pari (refus si un pari a `config.suite_de` égal à son identifiant).

- Ouverture : début du jour suivant le jour de clôture (heure de Paris). Clôture : `fin_parrainages` (candidature), `premier_tour` (désistement) ou `second_tour` (entartage) du calendrier ; ouverture + 30 jours si cette date tombe moins d'une heure après `max(maintenant, ouverture)`.
- Options : `optionsReliees` calculé à ouverture − 1 ms, pour qu'un retrait ou une déclaration du jour d'ouverture soit encore dans la liste et puisse résoudre la manche.
- Événement déjà présent dans le tableau entre l'ouverture et maintenant : clôture à `max(date de l'événement, ouverture + 1 min)`.
- Réponses : la réponse en vigueur à la clôture de la manche source est copiée (`normaliserReponse`), avec `parie_le` et une entrée `historique` à la date d'ouverture. Les réponses sur le gagnant (`option`, `ex_aequo`, noms validés) ne sont pas reprises, sauf pour `entartage`. Création du pari, des pronos et de l'historique dans une transaction.

### 8.6 Cotes calculées

- 1er tour (`cotesPremierTour`) : 10 000 tirages du scrutin. Chaque candidat reçoit son intention de vote plus une erreur normale d'écart type `0,5 + 0,12 × intention` ; un candidat sans intention compte pour 0,5 %. On compte qui finit premier, qualifié, sur le podium, dans le flop 3, dernier, puis chaque série de cotes est ajustée à son total attendu (100 % pour le premier, 200 % pour les qualifiés, 300 % pour le podium et le flop). Le générateur pseudo-aléatoire est à graine fixe : le résultat est reproductible. Le résultat est mis en cache dans `reglages.cache_cotes`.
- 2nd tour (`cotesSecondTour`) : part du premier finaliste dans les intentions du 2nd tour, convertie en probabilité par une loi normale d'écart type 3,5 points.
- 500 signatures (`calculerCotesParrainages`) : paliers selon l'intention de vote, ajustés selon la dernière candidature présidentielle. Les règles exactes sont dans `PALIERS_PARRAINAGES`, `COTE_SANS_SONDAGE` et `coteParrainages`, et sont décrites dans le README.

### 8.7 Imports de données ouvertes

Source : dépôt public 2027etmoi, sous Licence ouverte, fichiers `data/sondages.json`, `data/candidats.json` et `data/candidatures.json` sur `raw.githubusercontent.com`.

- `importerCandidats` ajoute les déclarés et pressentis absents du tableau, sauf ceux de `import_ignores`. Il complète les dates de déclaration manquantes et passe en `retire` ceux qui ont renoncé. Il ne touche pas aux `officiel` ni aux `non_retenu`.
- `importerSondages` calcule la moyenne des sondages récents du 1er tour (moyenne des hypothèses de chaque sondage, puis moyenne des sondages) et renseigne `intention_t1`, ainsi que le bord manquant.

### 8.8 Emails (`mails_lib.js`)

- File d'attente : collection `emails`, un enregistrement par joueur et par email. Envoi par `$app.newMailClient().send(new MailerMessage(…))`, avec le serveur SMTP et l'expéditeur réglés dans PocketBase (`settings().smtp`, `settings().meta`). Liens : `settings().meta.appURL`.
- Annonce (`annoncerPari`) : à la première publication d'un pari avec `prevenir`, ajouté à l'email `nouveaux` en attente de chaque joueur abonné, ou nouvel email avec `apres` = maintenant + 10 minutes (`DELAI_REGROUPEMENT`) : les paris publiés entre-temps sont regroupés.
- Récapitulatif (`preparerRecap`) : le dimanche à partir de 18 h, heure de Paris, une fois par jour (`reglages.emails.dernier_recap`). Paris publiés, ouverts, hors « Mon vote », sans prono du joueur ou avec un nom ajouté depuis sa réponse (`parisEnAttente`, `nomsAjoutesDepuis`). Plus les nouvelles des duels des 7 derniers jours (`nouvellesDuels`) : défis reçus sur un pari non résolu, résultats des duels dont le pari a été résolu ; un joueur qui n'a que des nouvelles de duels reçoit aussi le récapitulatif. Les options ajoutées après les premiers paris portent `ajoute` (ISO) : posé par `optionsReliees` pour les paris reliés, par la route `admin/pari` pour un ajout à la main, gardé par `normaliserPari`.
- Envoi (`tache`, `envoyer`) : au plus `PAR_MINUTE` (10) emails par minute. Contenu calculé à l'envoi (`contenu`) : email annulé s'il n'y a plus rien à dire, ou si le joueur s'est désabonné. Erreur : nouvel essai à 15, 30, 45… minutes, `echec` après 5 essais.
- Désabonnement (`desabonner`) : `users.jeton_mails` (40 caractères, créé au premier email), lien `#/desabonnement/<jeton>/<type>` et en-tête `List-Unsubscribe`.

## 9. Interface (`app.js`)

Un seul fichier, découpé en sections commentées : outils, volumes et sons, navigation, connexion et inscription, accueil, page d'un pari, classement, calendrier, règles, profil, administration, actions, saisies, formulaires, écouteurs.

- Routeur sur le fragment d'URL (`#/paris`, `#/pari/<id>`, `#/classement`, `#/calendrier`, `#/regles`, `#/profil`, `#/admin/<onglet>/<id>`).
- État global dans l'objet `S` (état du jeu, édition en cours, tableau des candidats, filtres). `chargerEtat` met `GET /api/jeu/etat` en cache 15 secondes ; `invalider()` force le rechargement.
- Affichage par chaînes HTML passées à `rendre(html)`. Tout texte venant des données passe par `esc()`.
- Événements par délégation sur le document : `data-action` → objet `ACTIONS` (clics), `data-input` → objet `SAISIES` (saisies sans tout redessiner), `data-form` → formulaires. Les cellules du tableau des candidats portent `data-tab`.
- Dates saisies au format jj/mm/aaaa et hh:mm sur 24 heures, avec un calendrier maison. Le champ natif `datetime-local` n'est pas utilisé, car il suit la langue du navigateur. Les champs (`champDate`, `saisieDate`) écrivent dans `cibleDates()` : l'éditeur de pari (`S.edition`), ou le formulaire de l'onglet Calendrier (`S.cibleDates`).
- Calendrier : les textes des étapes viennent de `config.js` (`JEU.calendrier`), leurs dates du serveur (`etat.calendrier`, ou `accueil.calendrier` hors connexion, via `chargerCalendrier`). `etapesJeu()` donne les quatre étapes, `BORNES_ETAPES` dit quelles dates les bornent, `jalonsJeu()` les dates clés. Éditeur de pari : `etapeEnCours()` pour un nouveau pari, `datesEtape(phase)` pour remplir ouverture et clôture (étape Parrainages : clôture à `cloture_parrainages`) (au changement d'étape d'un nouveau pari, ou par l'action `dates-etape`).
- Accueil (`vueParis`) : grille `.accueil-grille` ; `.accueil-cote-haut` (`carteJoueur`, `bandeauDefis`), `.accueil-fil` (`.accueil-paris` : sections de paris ; `.accueil-carriere` : carrière et trophées), `.accueil-cote-bas` (`blocAJour` : à jour ou paris en attente, `blocDuels`, pub `cartePub(pub, true)`). À partir de 1 000 px de large : deux colonnes, `main.accueil` élargi à 76rem ; en dessous, une colonne, `.accueil-fil` en `display: contents` pour placer « à jour », duels et pub entre les paris et la carrière.
- Fausses pubs : `GET /api/jeu/etat` envoie les pubs que le joueur peut voir selon sa préférence. Une seule par page joueur, tirée au hasard, conservée tant que la route ne change pas (`pubDeLaPage`, `placerPub`), affichée par `cartePub` façon régie publicitaire. La raison « Pourquoi je vois cette pub ? » (`raisonPub`) est tirée des données du joueur, à partir de 3 pronostics. La bulle s'ouvre d'elle-même au plus une fois tous les 3,5 jours (date dans `localStorage`, clé `flop-pub-bulle-<id>`) et une page sur trois. Aucune pub dans l'administration.
- Messages : `notifier(message, erreur, { succes, duree })` affiche le bandeau en haut de l'écran ; `boiteDialogue({ titre, html, boutons, lire })` affiche une boîte de dialogue et renvoie le bouton choisi. `confirmer(message, { titre, ok, annuler, danger })` et `saisirTexte(message, opts)` remplacent `confirm()` et `prompt()` du navigateur, qui ne sont plus utilisés : le message se met en forme tout seul (paragraphes séparés par une ligne vide, lignes « - » en liste).
- Médias : au démarrage, `chargerSons` lit `GET /api/jeu/medias` et remplit l'objet `Banque` (image d'accueil, musique, sons « Valider », sons par bord). L'image d'accueil est ajoutée sur place dès réception (`majAffiche`). Après un changement dans l'onglet Médias, `Banque` est rechargé et la musique en cours est remplacée.
- Sons : bruitages générés par Web Audio quand aucun fichier n'est disponible ; fichier du bord du candidat au choix d'un candidat ; fichier « Valider » à la validation ; musique (`Musique`) : un seul morceau en boucle, plusieurs en lecture aléatoire, tirés dans un ordre mélangé, sans répéter le dernier au remélange ; le premier morceau évite celui qui a ouvert la visite précédente (`localStorage`, clé `flop-musique-debut`). Bouton « Morceau suivant » du panneau de son (`Musique.suivante`), titre en cours tiré du nom du fichier (`nomMorceau`). Les volumes de la musique et des bruitages sont réglés par chaque joueur et mémorisés dans le navigateur.

## 10. Valeurs à garder identiques des deux côtés

Ces valeurs sont définies à la fois dans `jeu_lib.js` et dans `app.js`. Toute modification se fait des deux côtés. Les commentaires « Doit rester égal à » les signalent dans `app.js`.

| Valeur | Rôle |
|---|---|
| `LIENS` (noms et types) | Liste des liens proposés dans le formulaire d'un pari |
| `ETAPE_DES_LIENS` | Case d'avancement de chaque lien |
| `BORDS` | Bords politiques et emplacements de sons |
| `PLAFOND_POINTS` | Aperçu des gains dans l'interface |
| `aLEvenement` | Paris dont la clôture s'affiche « à l'événement, au plus tard le … » |

Le texte de la page Règles (`app.js`), le guide d'administration et le README décrivent les mêmes règles que le code : à mettre à jour avec lui.

## 11. Migrations

- Un fichier par évolution, numéroté à la suite (`1700000400_…`). Ne jamais modifier une migration déjà déployée.
- Chaque migration est idempotente : elle vérifie l'existence d'un champ ou d'une collection avant de l'ajouter.
- Une migration qui crée ou modifie des paris de départ ne touche pas aux paris qui ont déjà des pronos, ni à ceux que l'admin a renommés.
- La fonction de retour arrière (second argument de `migrate`) annule l'évolution.
- Exception : `1700000600_sans_boulet_signatures` retire le pari « Le Boulet des signatures ». Sans pronos, il redevient le Boulet du 1er tour en brouillon ; avec pronos, il est supprimé avec ses pronos, duels et historique. Pas de retour arrière.

## 12. Tests

`tests/parcours_complet.py` joue tout le jeu dans le temps (campagne, parrainages, deux tours, duels, corrections de l'admin, pubs, médias, guildes, remise à zéro) et vérifie les points obtenus. `tests/scenario_api.py` vérifie de bout en bout les routes principales sur une instance locale vierge : comptes et invitations, droits, pari, clôture, résultat, points, nettoyage, contrôles du tableau, médias, calendrier, joueur hors calcul de sa guilde, journal des réponses, clôture repoussée (réponses rétablies), cotes vivantes du désistement et des ralliements, relance d'un pari en nouvelle manche, trophée du Malhonnête, file des emails (préférences, annonce, regroupement, récapitulatif, désabonnement ; l'envoi SMTP lui-même n'est pas testé). Mode d'emploi dans [tests/LISEZMOI.md](tests/LISEZMOI.md). Il n'y a pas de test automatisé de l'interface. Les vérifications visuelles se font dans un navigateur, sur ordinateur et sur téléphone.

## 13. Conventions

- Fichiers texte en UTF-8, fins de ligne LF.
- Tout en français : code, commentaires, messages, interface.
- Libellés d'interface explicites et factuels. Un message d'erreur dit ce qui bloque et comment débloquer.
- Une seule source pour chaque donnée, un seul endroit pour l'administrer. Les résultats des parrainages et des deux tours viennent uniquement du tableau des candidats.
- Dates : stockage en ISO 8601 UTC. Jours de calendrier et affichage à l'heure de Paris (`decalageParis`, `debutJourParis`).
- Pas de bibliothèque externe chargée depuis un CDN : la politique de sécurité du contenu l'interdit.
- Toute action destructive de l'admin passe par une confirmation, côté client et, pour les plus lourdes, côté serveur (`forcer`, `confirmation: "EFFACER"`).

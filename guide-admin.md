# Guide d'administration de Monsieur Flop

Ce guide décrit le fonctionnement du jeu de bout en bout, du point de vue de l'admin : comment un pari naît, s'ouvre, se ferme et se résout, d'où viennent ses réponses, ses cotes et son résultat, et ce que chaque action dans le tableau des candidats déclenche. Les règles vues par les joueurs sont dans la page **Règles** de l'application.

## Les deux niveaux d'administration

Il existe deux comptes d'administration, qui n'ont pas le même rôle.

| Compte | Où | À quoi il sert |
|---|---|---|
| Admin du jeu | Dans l'application : Profil, puis Administration | Paris, cotes, candidats, résultats, guildes et pubs, médias, invitations, joueurs |
| Superutilisateur PocketBase | Tableau de bord, adresse `/_/` | Mots de passe oubliés, suppression de comptes, sauvegardes, réglages techniques |

Le tableau de bord `/_/` montre tous les pronos, y compris ceux des paris encore ouverts. Le code du jeu ne peut pas l'empêcher. Si l'admin du jeu joue aussi, il vaut mieux qu'il n'ouvre pas les collections `pronos` et `historique` avant les clôtures.

## Les onglets de l'administration

| Onglet | Contenu |
|---|---|
| Paris | La liste de tous les paris, avec leur état, triable par colonne (un clic sur l'en-tête trie, un second inverse). Boutons Modifier, Clore et Résultat. Création d'un nouveau pari. Cartes **Duels** (points du gagnant et du perdant) et **Remise à zéro des tests** |
| Calendrier | Les dates de l'élection : début de la campagne, clôture des paris sur les parrainages, décret de convocation, fin des parrainages, 1er tour, 2nd tour, remise des trophées. Case « Date estimée » pour chacune. Bouton **Revenir aux dates 2027** |
| Candidats | Le tableau unique des candidats : statuts, dates de déclaration et de retrait, ralliements, parrainages, sondages et résultats des deux tours. Les cases d'avancement du scrutin. Les contrôles. Les imports |
| Guildes | Création et suppression des guildes, nom et couleur, fausses pubs et leurs réglages |
| Médias | Image d'accueil, musique de fond, son « Valider mon pari » et sons des bords politiques |
| Emails | La file des emails aux joueurs : en attente, envoyés, en échec, annulés ; le prochain récapitulatif ; les abonnés. Boutons **Préparer le récapitulatif maintenant** et **Relancer les emails en échec** |
| Invitations | Les codes d'invitation, à usage unique ou de groupe |
| Joueurs | La liste des joueurs, triable par colonne : guilde, email, nombre de paris, date du dernier pari, points, « Compte pour sa guilde », rôle |
| Guide | Ce guide |

## Où est administré quoi

Chaque donnée se saisit à un seul endroit. La page **Modifier** et la page **Résultat** de chaque pari ont un encadré **Où se règle ce pari** : d'où viennent ses réponses, d'où viennent ses cotes, et comment son résultat est calculé. La colonne **Résultat** de la liste des paris indique « Tableau » ou « À la main ».

Exemple, pour « Combien de candidats sur la liste officielle ? » : le résultat est le nombre de candidats au statut « Officiel ». Il n'est calculé que lorsque la case « La liste officielle est publiée » est cochée, et une fois le pari clos. Le tableau n'accepte cette case que s'il ne reste plus de « Déclaré » (chacun est passé en « Officiel », « Non retenu » ou « Retiré ») et que chaque « Officiel » a au moins 500 parrainages.

| Donnée | Où |
|---|---|
| Candidats, statuts, dates de déclaration et de retrait, ralliements | Onglet Candidats, tableau |
| Nombre de parrainages, cote 500 signatures | Onglet Candidats, tableau, groupe « Parrainages » |
| Sondages et résultats des deux tours, en % | Onglet Candidats, tableau, groupes « 1er tour » et « 2nd tour » |
| Vote blanc et abstention réels | Onglet Candidats, « Hors candidats » |
| Déclenchement des résultats des parrainages et des deux tours | Onglet Candidats, les trois cases d'avancement du scrutin |
| Cotes calculées (podium, flop, premier, dernier, élu) | Calculées depuis les sondages du tableau, jamais saisies |
| Dates des étapes et dates clés du calendrier | Onglet Calendrier |
| Titre, dates, coefficient, barème, statut d'un pari | Onglet Paris, page Modifier du pari |
| Annonce d'un pari par email | Onglet Paris, page Modifier du pari, case « Prévenir les joueurs par email », à la première publication |
| Serveur d'envoi des emails, adresse du site | Tableau de bord PocketBase `/_/`, Settings |
| Points fixes, seuil de cote du « Nombre de parrainages » | Onglet Paris, page Modifier du pari |
| Résultat d'un pari non relié (top d'un sondage, pari ponctuel) et de l'entartage | Onglet Paris, page Résultat du pari |

La page Résultat d'un pari relié au tableau n'a pas de formulaire : elle affiche le résultat que donne le tableau, ou la condition qui manque.

## La vie d'un pari

Un pari passe par cinq états. L'état se calcule à partir du statut enregistré et des dates d'ouverture et de clôture.

| État | Ce qui le définit | Ce que voient les joueurs |
|---|---|---|
| Brouillon | Statut « Brouillon » | Rien : seul l'admin le voit |
| Bientôt | Publié, date d'ouverture pas encore atteinte | Le pari, ses réponses et ses gains, sans pouvoir parier |
| Ouvert | Publié, entre l'ouverture et la clôture | Ils parient et changent d'avis autant qu'ils veulent. Les paris des autres restent secrets |
| Clos | Publié, date de clôture passée, pas de résultat | Les paris de tout le monde sont dévoilés, sauf pour « Mon vote » |
| Résolu | Résultat enregistré | Le résultat, les points de chacun, les duels |

Un pari clos par erreur peut être rouvert (voir [Rouvrir un pari clos par erreur](#rouvrir-un-pari-clos-par-erreur)), mais les pronos de tout le monde ont été dévoilés entre-temps : chacun a pu les voir avant de corriger le sien.

### Ce qui change après le premier pari

Dès qu'un premier joueur a parié :

- le type du pari et son lien avec le tableau des candidats ne peuvent plus changer ;
- une réponse choisie par au moins un joueur ne peut plus être retirée ;
- le coefficient, le barème (y compris les points fixes et les points d'un nom ajouté) et les probabilités restent modifiables pour corriger une erreur, mais l'enregistrement demande une confirmation qui liste les changements. Les joueurs ont parié sur les gains affichés : les nouveaux gains s'appliquent à tous, y compris à ceux qui ont déjà parié. Si le pari a son résultat, les points de tous sont recalculés.

Le titre, la description et les libellés restent modifiables sans confirmation. Une nouvelle réponse s'ajoute librement à un pari ouvert de type oui ou non, à « Mon vote », au nombre de parrainages, au prochain qui se présente et au prochain entarté ; sur les autres paris à choix, elle demande la même confirmation, et les probabilités doivent toujours faire environ 100 % ensemble.

Les cotes d'un pari relié au tableau sont figées au premier pari : elles ne suivent plus le tableau. Exceptions : « Le prochain qui se désiste » et « Les ralliements » (voir [Les cotes du prochain désistement](#les-cotes-du-prochain-désistement)).

## Créer et publier un pari

1. Onglet **Paris**, bouton **Nouveau pari**, ou **Modifier** sur un brouillon existant.
2. Choisis s'il est **relié au tableau des candidats**. Un pari relié prend sa liste de réponses dans le tableau, et souvent ses cotes et son résultat aussi. Un pari non relié se remplit à la main.
3. Renseigne le titre, la description, l'étape, les dates d'ouverture et de clôture, et le coefficient. Un nouveau pari est créé dans l'étape en cours. Choisir une étape remplit l'ouverture et la clôture : voir [Le calendrier de l'élection](#le-calendrier-de-lélection).
4. Remplis les cotes si le pari en demande. L'aperçu à côté de chaque cote montre le gain correspondant.
5. Coche **Publié** et enregistre. Laisse cochée « Prévenir les joueurs par email » pour annoncer le pari : voir [Emails aux joueurs](#emails-aux-joueurs).

Le type « Oui ou non, par candidat » sert à une liste de noms : pour chacun, le joueur répond oui ou non. Pour une seule question oui/non, choisis « Un seul choix » avec deux réponses, « Oui » et « Non », et leurs probabilités.

Le jeu refuse la publication si une cote manque, s'il n'y a pas assez de réponses, ou si les cotes d'un pari à choix ne font pas environ 100 %, à 5 points près. Pour un classement, c'est 100 % par place. Ce contrôle de somme ne s'applique pas aux paris reliés, dont les cotes calculées peuvent dépasser 100 % de quelques points.

Les dates se saisissent au format jj/mm/aaaa et hh:mm sur 24 heures, à l'heure de ton appareil. Pour un scrutin, la clôture est à 20:00 le jour du vote, à la fermeture des bureaux.

## Le tableau des candidats

L'onglet **Candidats** est la source unique d'information sur les candidats. Les paris reliés y prennent leurs réponses, leurs cotes et leur résultat.

| Colonne | Rôle |
|---|---|
| Statut | Pressenti, Déclaré, Officiel (sur la liste du Conseil constitutionnel), Non retenu, Retiré |
| Bord | Bord politique, utilisé pour les sons joués quand un joueur choisit ce candidat |
| Déclaré le | Date de déclaration de candidature |
| Retiré le | Date de retrait |
| Rallié à | Le candidat qu'il soutient en se retirant, s'il en soutient un |
| Parrainages « Nombre » | Nombre de parrainages validés par le Conseil constitutionnel |
| Parrainages « Cote 500 sig. % » | Probabilité d'obtenir les 500 signatures, de 1 à 99 % : sert au seuil du « Nombre de parrainages », et de cote à l'ancien pari oui ou non des 500 signatures |
| 1er tour « Sondage % » | Moyenne des sondages du 1er tour, d'où le jeu calcule les cotes du podium, du flop 3, du premier et du dernier |
| 1er tour « Résultat % » | Résultat officiel du 1er tour, en % des exprimés |
| 2nd tour « Sondage % » | Intentions de vote du 2nd tour des deux finalistes, d'où le jeu calcule la cote de l'élu |
| 2nd tour « Résultat % » | Résultat officiel du 2nd tour, en % des exprimés |

Le tableau défile dans un cadre à la hauteur de l'écran. L'en-tête, la ligne Total et les colonnes de contrôle et de nom restent visibles pendant le défilement. Pour défiler de côté : la barre en bas du cadre, Maj + molette, ou le pavé tactile.

Un clic sur l'en-tête d'une colonne trie le tableau sur cette colonne, un second clic inverse l'ordre. Le tri lit les valeurs en cours de saisie et ne change rien à l'enregistrement ; les cases vides vont toujours en bas.

Au-dessus du tableau, un champ cherche par nom et une liste filtre par statut. Le bouton **Supprimer les candidats affichés** marque pour suppression tous les candidats que le filtre affiche : par exemple, filtre « Retiré », puis ce bouton. Rien n'est supprimé avant **Enregistrer le tableau** ; le bouton **Annuler** d'une ligne la garde.

Un candidat supprimé n'est plus rajouté par l'import des candidats. La liste de ces candidats s'affiche dans la carte Imports, avec un bouton pour la vider.

La première colonne affiche une pastille sur les lignes à vérifier : rouge pour une erreur qui bloquera l'enregistrement, orange pour un point à vérifier. Le détail s'affiche au survol de la pastille et dans l'encadré au-dessus du tableau, mis à jour pendant la saisie.

### Les règles automatiques des statuts et des dates

À l'enregistrement du tableau, le jeu applique quatre règles :

- une date de retrait fait passer le candidat en « Retiré » ;
- un candidat passé en « Retiré » sans date prend la date du jour ;
- un pressenti passé en « Déclaré » ou « Officiel » sans date de déclaration est déclaré du jour ;
- un pressenti qui reçoit une date de déclaration passe en « Déclaré ».

Pour annuler un retrait saisi par erreur, efface la date de retrait et remets le bon statut. Les dates dans le futur sont refusées, ainsi qu'un retrait antérieur à la déclaration.

### Qui est « en lice » à une date donnée

Plusieurs paris prennent les candidats « en lice » à leur date d'ouverture. Un candidat est en lice ce jour-là s'il remplit trois conditions :

- il n'est pas pressenti ;
- il s'est déclaré au plus tard ce jour-là, ou sa date de déclaration est inconnue ;
- il ne s'est pas encore retiré.

Un candidat « Retiré » sans date de retrait compte comme retiré depuis toujours. Les dates sont comptées à minuit, heure de Paris : un retrait le 10 février compte à partir du 10 février à 0 h.

### Les contrôles à l'enregistrement

Le tableau est contrôlé à chaque enregistrement. S'il reste une erreur, rien n'est enregistré et la liste des erreurs s'affiche au-dessus du tableau.

**Correction automatique des statuts.** Dès que la case « La liste officielle est publiée » est cochée et qu'un statut ne suit pas les parrainages, un bouton **Corriger les statuts automatiquement** apparaît au-dessus du tableau. Il passe en « Officiel » les candidats qui ont 500 parrainages ou plus, et en « Non retenu » tous les autres (parrainages vides compris), sauf les « Retiré ». Il ne touche ni aux scores ni aux dates. Rien n'est enregistré : les lignes changées sont surlignées en vert et listées au-dessus du tableau. Vérifie-les, ajuste ce qui doit l'être (un candidat qui s'est retiré malgré ses 500 parrainages, par exemple), puis clique sur **Enregistrer le tableau**.

| Contrôle bloquant | Quand |
|---|---|
| Plus aucun candidat « Déclaré » : chacun est « Officiel », « Non retenu » ou « Retiré » | Case « liste officielle » cochée |
| Au moins un candidat « Officiel » | Case « liste officielle » cochée |
| Chaque « Officiel » a un nombre de parrainages, au moins 500 | Case « liste officielle » cochée |
| La case « liste officielle » est cochée | Case « 1er tour » cochée |
| Chaque « Officiel » a un résultat au 1er tour, et le total fait 100 %, à 1 point près | Case « 1er tour » cochée |
| Vote blanc et abstention du 1er tour saisis | Case « 1er tour » cochée |
| La case « 1er tour » est cochée | Case « 2nd tour » cochée |
| Les deux finalistes ont un résultat au 2nd tour, et le total fait 100 %, à 1 point près | Case « 2nd tour » cochée |
| Vote blanc et abstention du 2nd tour saisis | Case « 2nd tour » cochée |
| Pas de date dans le futur, pas de retrait avant la déclaration, des parrainages entiers | Toujours |

Les points à vérifier, signalés en orange, n'empêchent pas d'enregistrer : un « Déclaré » ou un « Officiel » sans date de déclaration, un « Retiré » sans date de retrait, une date de retrait sur un candidat qui n'est pas « Retiré » (il le deviendra), un pressenti avec une date de déclaration (il deviendra « Déclaré »), un ralliement sans date de retrait, un « Officiel » sous 500 parrainages avant que la liste soit cochée, 500 parrainages ou plus pour un candidat qui n'est pas « Officiel » (la règle des 30 départements peut l'expliquer), un résultat au 1er tour pour un candidat qui n'est pas « Officiel ».

### Les cases d'avancement du scrutin

Au-dessus du tableau, trois cases déclenchent la résolution des paris reliés. Ce sont les seuls déclencheurs des résultats des parrainages et des deux tours. Chaque case liste les données qu'elle utilise et les paris qu'elle résout, avec leur état.

| Case | Paris résolus |
|---|---|
| La liste officielle est publiée | Nombre de parrainages, nombre de candidats officiels, ancien pari oui ou non des 500 signatures |
| Les résultats du 1er tour sont définitifs | Podium, flop 3, premier du 1er tour, Boulet (pire score), scores, abstention, participation, vote blanc, Mon vote au 1er tour |
| Les résultats du 2nd tour sont définitifs | Élu, score de l'élu, scores, abstention, vote blanc, Mon vote au 2nd tour |

Un pari n'est résolu qu'après sa clôture. Si tu corriges une donnée du tableau ensuite, un parrainage ou un score par exemple, les résultats et les points sont recalculés.

À l'enregistrement, cocher une case demande une confirmation : la fenêtre liste les paris qui vont être résolus tout de suite (ceux déjà clos) ou à leur clôture, et rappelle ce qu'il faut avoir vérifié. Décocher une case demande aussi une confirmation : les paris résolus par cette case repassent en attente de résultat, et les points qu'ils avaient rapportés sont retirés. C'est la façon de revenir sur une case cochée trop tôt.

## Les événements de candidats et leurs effets

| Ce que tu saisis dans le tableau | Effet |
|---|---|
| Une date de retrait, pour un candidat du pari « Le prochain qui se désiste » encore ouvert | Une fenêtre demande confirmation. Si tu valides, le pari se clôt à la date du retrait et se résout avec ce candidat. Si tu annules, rien n'est enregistré |
| Une date de déclaration pour un candidat du tableau, pressenti ou nouveau, pendant que « Le prochain qui se présente » est ouvert | Même chose, à la date de déclaration |
| Un nouveau pressenti | Il entre dans le pari « Le prochain qui se présente » s'il est ouvert |
| Un nouveau nom, quel qu'il soit | Il entre dans « Le prochain entarté » et « Mon vote » s'ils sont ouverts |
| Une date de retrait et un ralliement | Servent au résultat du pari des ralliements, calculé à sa clôture |
| Des parrainages et la case « liste officielle » | Résolvent les paris des parrainages |
| Un retrait pour un candidat d'un pari déjà clos | Aucun effet sur la clôture. Le résultat est recalculé s'il en dépend : paris des parrainages, ralliements |
| Le statut « Retiré » pour un candidat des paris des parrainages | Il ne compte plus dans ces paris, s'il s'est retiré au plus tard à la fin des parrainages : voir [Les paris des parrainages : seuil, nouveaux déclarés, retraits](#les-paris-des-parrainages--seuil-nouveaux-déclarés-retraits) |

Les dates sont comptées au jour. Un retrait ou une déclaration datés d'un jour antérieur au jour d'ouverture d'un pari ne le clôturent pas. Une déclaration datée du jour d'ouverture clôt « Le prochain qui se présente ». Pour « Le prochain qui se désiste », un candidat retiré le jour d'ouverture n'est déjà plus en lice : il ne figure pas dans les réponses, sauf dans une nouvelle manche (voir [Relancer un pari en nouvelle manche](#relancer-un-pari-en-nouvelle-manche)).

Si deux candidats se retirent le même jour, saisis les deux dates avant d'enregistrer : les deux sont de bonnes réponses. Si tu enregistres le premier seul, le pari se clôt et se résout avec lui. Ajouter le second ensuite, à la même date, en fait aussi une bonne réponse au recalcul suivant.

## Clore un pari

Un pari se ferme de trois façons.

**À sa date de clôture**, sans rien faire.

**Maintenant**, avec le bouton **Clore** de la liste des paris. Une confirmation est demandée. Les paris de tout le monde sont dévoilés aussitôt.

**À une date passée**, depuis la page de modification du pari, rubrique **Clôture anticipée** : pour le jour d'un entartage, par exemple. On peut aussi avancer la date de clôture dans le formulaire du pari.

### Rouvrir un pari clos par erreur

Dans la page **Modifier** d'un pari clos ou résolu, le bloc **Rouvrir le pari** le rouvre jusqu'à une nouvelle date de clôture, dans le futur. Une confirmation est demandée.

- Le résultat et les points du pari sont retirés ; le classement, les duels et les trophées sont recalculés.
- Chaque joueur retrouve sa dernière réponse, même donnée après la clôture fautive : le retour arrière des réponses est annulé.
- Les cotes ne changent pas.
- Pendant la clôture, les paris de tout le monde étaient visibles : les joueurs ont pu les voir avant de modifier les leurs.
- Pour un pari relié au tableau (désistement, candidature, scrutin), le tableau décide toujours du résultat : si la donnée qui l'a clos ou résolu est toujours dans le tableau, corrige d'abord le tableau, sinon le pari sera résolu de nouveau à sa clôture avec ce même résultat.

### Le retour arrière des réponses

Chaque réponse d'un joueur est enregistrée avec sa date dans l'historique. Quand la clôture est fixée dans le passé, que ce soit par un retrait, une déclaration ou une clôture anticipée, le jeu applique deux règles :

- un joueur qui a changé d'avis après la date de clôture retrouve la dernière réponse qu'il avait donnée avant ;
- un joueur qui a parié pour la première fois après cette date voit son pari supprimé.

Ainsi, personne ne profite de la nouvelle. Une clôture ne peut pas être fixée dans le futur depuis ces boutons : pour repousser ou avancer une clôture future, modifie simplement la date du pari.

La règle vaut dans les deux sens. Si tu repousses ensuite la date de clôture d'un pari clos, dans le formulaire du pari, les réponses données avant la nouvelle date comptent de nouveau : chaque joueur retrouve sa dernière réponse donnée au plus tard à cette date, et les points sont recalculés. Une réponse donnée après un événement (une triche) ne doit donc pas tomber avant la nouvelle date : fixe la clôture à l'heure réelle de l'événement. Le journal des réponses montre l'effet de la date choisie.

### Le journal des réponses

La page **Résultat** d'un pari publié affiche, en bas, le **Journal des réponses** : pour chaque joueur, toutes ses réponses avec leur date et leur statut.

| Statut | Signification |
|---|---|
| Compte | La dernière réponse donnée au plus tard à la clôture : c'est elle qui est jouée |
| Remplacée | Une réponse antérieure, remplacée avant la clôture |
| Après la clôture : ne compte pas | Une réponse donnée après la date de clôture, par exemple entre un événement et sa saisie dans le tableau |
| Pari retiré | Le joueur avait retiré son pari |

Les joueurs ayant répondu après la clôture sont listés en tête du journal, et leur détail est déplié.

Côté joueur, la page du pari affiche le même historique, limité à ses propres réponses. Si sa dernière réponse a été donnée après la clôture, un message lui indique laquelle compte.

## Les paris « à l'événement »

« Le prochain qui se désiste », « Le prochain qui se présente » et « Le prochain entarté » se closent le jour de l'événement. Les joueurs voient « Clôture à l'événement, au plus tard le … » au lieu d'une simple date, sur la page du pari, dans la liste, le calendrier et les emails ; aucun compte à rebours n'est affiché.

La date de clôture reste une vraie date, modifiable dans le formulaire du pari : c'est la date limite. Sans événement d'ici là, le pari se clôt à cette date. Le bouton **Clore** et la **Clôture anticipée** fonctionnent comme pour les autres paris.

Un pari non relié peut aussi être « à l'événement » : dans la page **Modifier**, rubrique **Mode de clôture**, choisis **À l'événement** au lieu de **À la date de clôture**. Exemple : « Top 5 du prochain sondage », qui se clôt à la publication du sondage. L'affichage est le même que pour les trois paris ci-dessus, et la date de clôture devient la date limite. Le jeu ne connaît pas la date de l'événement : quand il arrive, clos le pari avec **Clore** ou une **Clôture anticipée** à l'heure de l'événement, puis saisis le résultat. Ces paris ne se relancent pas en nouvelle manche.

### Relancer un pari en nouvelle manche

Une fois le résultat connu, la page **Résultat** de ces trois paris propose **Relancer en nouvelle manche**. Une confirmation est demandée. Le jeu crée un brouillon :

- titre suivi de « (2e manche) », « (3e manche) », etc. ; mêmes points et mêmes réglages ;
- ouverture le lendemain du jour de clôture de la manche précédente ;
- clôture prévue : fin de la collecte des parrainages pour « Le prochain qui se présente », 1er tour pour « Le prochain qui se désiste », 2nd tour pour « Le prochain entarté », d'après l'onglet Calendrier. Si cette date est trop proche, clôture 30 jours après l'ouverture ;
- réponses : les candidats en lice à l'ouverture, comme pour un nouveau pari ;
- chaque joueur retrouve la réponse qui comptait à la clôture de la manche précédente, datée de l'ouverture de la nouvelle manche.

Exceptions :

- pour le désistement et la candidature, le gagnant n'est pas repris : il ne peut pas se désister ou se déclarer deux fois. Les joueurs qui l'avaient choisi n'ont pas de réponse dans la nouvelle manche et doivent parier de nouveau ;
- pour l'entartage, toutes les réponses sont reprises, gagnant compris : on peut être entarté deux fois.

Si un événement est déjà dans le tableau entre la clôture de la manche précédente et aujourd'hui (un second retrait le même jour, par exemple), la nouvelle manche se clôt à cette date et se résout à sa publication avec les réponses reprises.

Vérifie les dates du brouillon, puis publie-le, avec la case **Prévenir les joueurs par email** si besoin. Un pari ne se relance qu'une fois : la page Résultat donne ensuite le lien vers la manche suivante, qui se relancera à son tour une fois son résultat connu.

### Les cotes du prochain désistement

Plus un candidat est bas dans les sondages, plus il a de chances de se retirer : sa cote est l'inverse de son intention de vote au 1er tour (colonne 1er tour « Sondage % » du tableau).

- Cote d'un candidat : 25 % pour un absent des sondages (0 %), divisée par 5 tous les 15 points d'intention, soit 25 % × 5^(−intention ÷ 15), au dixième, entre 1 et 99 %.
- « Personne avant la clôture » : 20 %.
- Chaque cote est propre au candidat : elle ne dépend pas du nombre de candidats, et le total ne fait pas 100 %. Un seul candidat gagne, le total ne sert à rien.

| Intention | Cote | Points |
|---|---|---|
| Absent des sondages | 25 % | 40 |
| 1 % | 22,5 % | 44 |
| 2 % | 20,2 % | 50 |
| 3 % | 18,1 % | 55 |
| 5 % | 14,6 % | 68 |
| 8 % | 10,6 % | 94 |
| 10 % | 8,5 % | 118 |
| 12 % | 6,9 % | 145 |
| 15 % | 5 % | 200 |
| 18 % | 3,6 % | 278 |
| 20 % et plus | 2,9 % ou moins | 300 |
| Personne | 20 % | 50 |

Le pari « Les ralliements » utilise les mêmes cotes, comme probabilité qu'un candidat se retire : un retrait ou un ralliement juste rapporte les points de la cote ; « Ne se retire pas » juste rapporte 2 points ; le bon rallié ajoute 60 points. Ces deux derniers se règlent dans la page Modifier du pari.

Ces cotes suivent le tableau à chaque enregistrement, même après les premiers paris, sans confirmation, et jusqu'à la clôture ; elles sont figées à la clôture. Les points se calculent avec les cotes figées à la clôture : le gain affiché à un joueur peut donc changer après son pari. Un ancien pari sans cotes, déjà résolu avec des points fixes, garde ses points fixes.

## Saisir les résultats

### Les paris reliés au tableau

Leur résultat est calculé tout seul, dès que le pari est clos et que le tableau contient l'information : une case d'avancement cochée, des parrainages, une date de retrait. La résolution se fait à chaque enregistrement du tableau, et toutes les 10 minutes.

Leur résultat ne se saisit jamais à la main. Leur page **Résultat** n'a pas de formulaire : elle affiche le résultat appliqué, celui que le tableau donne, ou la condition qui manque, avec un bouton **Appliquer maintenant** quand le tableau donne un résultat pas encore appliqué. Pour corriger un résultat, corrige le tableau. Pour le retirer, décoche la case d'avancement correspondante. Si le tableau ne donne plus de résultat, le pari repasse en attente et ses points retombent à 0.

Une exception : « Le prochain entarté » est relié au tableau pour sa liste de noms seulement, et son résultat se saisit à la main.

### Les paris non reliés

Un bouton rouge **Résultat** apparaît dans la liste dès que le pari est clos, et un bandeau signale les paris en attente. Pour un pari relié au tableau, le bouton s'appelle **Voir le résultat** et un autre bandeau liste les paris qui attendent le tableau. Saisis le résultat, puis clique sur **Enregistrer le résultat et calculer les points**.

Une correction se fait de la même façon : saisis le bon résultat, tout est recalculé. **Annuler le résultat** remet le pari en attente et ses points à zéro.

## Le catalogue des paris

| Pari | Type | Réponses | Cotes | Clôture | Résultat |
|---|---|---|---|---|---|
| Combien de parrainages pour chaque candidat ? | Nombres | Candidats en lice à l'ouverture, plus ceux qui se déclarent tant que le pari est ouvert, dont la cote « 500 sig. » atteint le seuil du pari (10 % par défaut) | Aucune, barème fixe | Date prévue, à fixer avant les premières publications du Conseil constitutionnel | Parrainages du tableau, case liste officielle cochée. Un candidat sans nombre compte 0. Un candidat retiré ne compte pas |
| Combien de candidats sur la liste officielle ? | Estimation | Un nombre | Aucune | Date prévue | Nombre de candidats « Officiel », case liste officielle cochée |
| Le prochain qui se désiste | Un seul choix | Candidats en lice à l'ouverture, et « Personne avant la clôture » | À l'inverse des sondages, suivent le tableau jusqu'à la clôture | Le jour du premier retrait, ou la date prévue | Le premier retiré, ou « Personne » |
| Le prochain qui se présente | Un seul choix | Pressentis, « Personne avant la clôture », ou un nom écrit par le joueur | Aucune : points fixes ; un nom écrit rapporte les points d'un nom ajouté (le double par défaut) | Le jour de la première déclaration, ou la date prévue | Le premier candidat du tableau déclaré, pressenti ou non, ou « Personne » |
| Les ralliements | Ralliements | Candidats en lice à l'ouverture | Probabilité de se retirer, comme le désistement, qui suit le tableau jusqu'à la clôture | Date prévue, ou clôture anticipée | Dates de retrait et ralliements du tableau |
| Le prochain entarté | Un seul choix | Tous les noms | Aucune : points fixes | Clôture anticipée à la date de l'entartage | Saisi à la main |
| Top 5 du prochain sondage | Top | Saisies à la main dans le pari | Aucune, barème fixe | Avant la publication du sondage | Saisi à la main : le top et les scores |
| Podium, flop 3, premier du 1er tour, Boulet (pire score) | Classement ou choix | Candidats du 1er tour | Calculées depuis les intentions | 18 avril 2027, 20 h | Scores du 1er tour |
| Scores, abstention, participation, vote blanc | Scores ou estimation | Candidats du tour, ou un nombre | Aucune | Jour du scrutin, 20 h | Tableau, case du tour cochée |
| Qui sera élu ? Score de l'élu | Choix ou estimation | Les deux finalistes, ajoutés d'après les scores du 1er tour | Calculées depuis les intentions du 2nd tour | 2 mai 2027, 20 h | Scores du 2nd tour |
| Mon vote, aux deux tours | Mon vote | Tous les noms, Vote blanc, Abstention, plus un choix libre | Aucune, sans points | Jour du scrutin, 20 h | Pourcentages officiels, pour l'affichage et le Grand Déçu |

Les candidats du 1er tour sont ceux de la liste officielle dès qu'il y en a, sinon les déclarés.

### Les paris des parrainages : seuil, nouveaux déclarés, retraits

« Les 500 signatures » désigne l'ancien pari oui ou non « Qui aura ses 500 signatures ? ». À l'installation, il a été remplacé par « Combien de parrainages pour chaque candidat ? » s'il n'avait pas encore de pronos. Les règles ci-dessous s'appliquent aux deux.

**Seuil de cote du « Nombre de parrainages ».** Seuls les candidats dont la cote « 500 sig. » du tableau atteint le seuil du pari y sont proposés : 10 % par défaut, réglable sur la page Modifier du pari (« Cote 500 sig. minimale »), 0 pour tous les candidats en lice. Pourquoi : un candidat sans soutien finit à 0 parrainage ou presque. Comme chaque joueur choisit ses candidats et gagne la moyenne, répondre 0 pour lui rapporterait presque à coup sûr 100 points, plus le bonus du tout pile. Tant que personne n'a parié, la liste suit le seuil à chaque enregistrement ; ensuite, un candidat qui passe le seuil est ajouté, aucun n'est retiré.

**Nouveaux déclarés.** Un candidat qui se déclare pendant qu'un pari des parrainages est ouvert y entre : saisis sa date de déclaration dans le tableau, et sa cote « 500 sig. ». Pour les 500 signatures, il entre dès que sa cote est remplie ; pour le nombre de parrainages, dès qu'elle atteint le seuil du pari. Après la clôture, plus personne n'entre dans ces paris.

**Retraits.** Les 500 signatures et le nombre de parrainages : un candidat qui se retire au plus tard à la fin des parrainages (date de l'onglet Calendrier) ne compte pas, avant ou après la clôture du pari. Sans cette règle, parier après un retrait rapporterait des points sans risque (0 parrainage, « non » aux 500 signatures), et celui qui a parié avant serait pénalisé.

- Dès qu'il est « Retiré », on ne peut plus répondre pour lui : ses champs sont grisés, avec la mention « Retiré, ne compte pas ». Une réponse envoyée sur lui est enlevée ; si elle était la seule, le pari est refusé.
- Les 500 signatures : les oui ou non donnés pour lui ne rapportent rien.
- Le nombre de parrainages : les nombres donnés pour lui ne comptent ni dans la moyenne, ni pour le bonus du tout pile. Un joueur qui n'a répondu que pour des retirés a 0 point.

Un retrait après la fin des parrainages ne change plus ces paris : le résultat des parrainages est connu. Un candidat retiré après cette date avec 500 parrainages ou plus compte comme officiel, pour les 500 signatures comme pour « Combien de candidats sur la liste officielle ? ». Un « Retiré » sans date de retrait compte comme retiré depuis toujours.

Si le statut change après la résolution (retrait saisi en retard, ou statut corrigé), le résultat et les points sont recalculés.

### Les noms écrits par les joueurs (« Le prochain qui se présente »)

Sous la liste des pressentis, chaque joueur peut écrire un nom absent de la liste (« Quelqu'un d'autre ? »). Un nom qui correspond à un pressenti de la liste devient ce pressenti. Dans la page **Modifier** du pari, **Points d'un nom ajouté par le joueur** règle ce que rapporte un nom juste : le double d'une bonne réponse par défaut, figé au premier pari comme les autres points.

Le résultat est le premier candidat du tableau qui reçoit une date de déclaration entre l'ouverture et la clôture, qu'il ait été pressenti ou non. Pour un candidat surprise, ajoute-le au tableau avec sa date de déclaration : le pari se clôt et se résout comme d'habitude.

Un nom écrit est juste s'il correspond au nom du gagnant dans le tableau, sans tenir compte des accents, des majuscules ni de la ponctuation. Pour une autre écriture (faute de frappe, surnom), la page **Résultat** du pari liste les noms écrits : coche ceux qui désignent le gagnant, puis **Enregistrer les noms validés** ; les points sont recalculés. Si personne ne s'est présenté avant la clôture, aucun nom écrit n'est juste.

## Le calendrier de l'élection

Onglet **Calendrier**. Sept dates, dans l'ordre, à l'heure de ton appareil :

| Date | Rôle | Par défaut |
|---|---|---|
| Début de la campagne | Début de l'étape Campagne | 1er novembre 2026, 00:00 |
| Clôture des paris sur les parrainages | Clôture proposée pour les paris de l'étape Parrainages | 15 janvier 2027, 20:00 |
| Décret de convocation | Fin de la campagne, début des parrainages | 7 février 2027, 00:00, estimée |
| Fin des parrainages | Fin de la collecte, début de l'étape 1er tour | 12 mars 2027, 18:00, estimée |
| 1er tour | Fermeture des bureaux de vote, début de l'étape 2nd tour | 18 avril 2027, 20:00 |
| 2nd tour | Fermeture des bureaux de vote, fin de la dernière étape | 2 mai 2027, 20:00 |
| Remise des trophées | Date affichée dans le calendrier | 3 mai 2027, 00:00 |

Chaque étape commence à la fin de la précédente. L'enregistrement est refusé si une date ne vient pas après la précédente ; le décret peut tomber le jour de la clôture des paris sur les parrainages, et la remise des trophées le jour du 2nd tour. Une étape est marquée « dates estimées » si sa date de début ou de fin est cochée « Date estimée ».

Ces dates s'affichent dans la page Calendrier (frise, étapes, dates clés, étape en cours) et dans la section « Les étapes » des règles. **Revenir aux dates 2027** remet les dates par défaut. Les textes de présentation des étapes sont dans `pb_public/config.js`.

Les dates des paris existants ne changent jamais quand le calendrier change. Elles servent seulement à remplir les dates d'un pari :

- **Nouveau pari** : il est créé dans l'étape en cours. Choisir une autre étape remplit l'ouverture et la clôture. Ouverture : maintenant, ou le début de l'étape si elle n'a pas commencé. Clôture : la fin de l'étape. Si l'étape est terminée, les dates ne changent pas.
- **Étape Parrainages** : ouverture maintenant, clôture à la « Clôture des paris sur les parrainages ». La collecte commence à la publication du décret, et le Conseil constitutionnel publie les parrainages au moins deux fois par semaine dès les premiers jours : un pari encore ouvert pendant la collecte se jouerait en connaissant les compteurs. Le décret doit paraître au plus tard 10 semaines avant le 1er tour, sa date exacte n'est connue qu'à son adoption en Conseil des ministres : garde de la marge.
- **Pari existant** : le bouton **Prendre les dates de l'étape**, sous le choix de l'étape, applique la même règle. Les nouvelles dates sont gardées à l'enregistrement du pari.

## Processus pas à pas, période par période

### Maintenant, pendant la campagne

1. Tiens le tableau à jour : nouveaux déclarés, pressentis, retraits avec leur date. Les imports de l'onglet Candidats aident pour les candidats, leurs dates de déclaration et les intentions de vote.
2. Publie « Le prochain qui se désiste », « Le prochain qui se présente » et « Le prochain entarté ». Les deux derniers n'ont pas de cote : vérifie seulement le nombre de points d'une bonne réponse, 100 par défaut. Le désistement prend ses cotes dans le tableau : tiens à jour la colonne 1er tour « Sondage % ». Ce sont des paris « à l'événement » : leur date de clôture est une date limite. Ceux créés à l'installation ont pour date limite la fin de la collecte des parrainages ; un nouveau pari de l'étape Campagne prend la date du décret. Ajuste-la si besoin.
3. Publie « Les ralliements ».
4. Pour chaque retrait ou déclaration, saisis la date dans le tableau et confirme la clôture proposée.
5. Après un entartage, ouvre « Le prochain entarté », fais une clôture anticipée à la date de l'entartage, puis saisis le résultat.
6. Pour un sondage annoncé, crée ou mets à jour « Top 5 du prochain sondage » : ajoute les noms, précise l'institut dans la description, fixe la clôture avant la publication, ou choisis le mode de clôture « À l'événement » et clos le pari à la publication du sondage, puis saisis le résultat.
7. Après chaque résultat du désistement, de la candidature ou de l'entartage, relance le pari en nouvelle manche depuis sa page Résultat, vérifie le brouillon et publie-le.

### Avant le début de la collecte des parrainages

Publie « Combien de parrainages pour chaque candidat ? » et « Combien de candidats sur la liste officielle ? ». Ferme-les avant les premières publications du Conseil constitutionnel, qui rendent la réponse évidente : au plus tard la veille de la publication du décret de convocation. Dans l'étape Parrainages, leur clôture est préremplie avec la « Clôture des paris sur les parrainages » de l'onglet Calendrier.

Une candidature peut encore apparaître pendant la collecte : est candidat quiconque réunit 500 parrainages valides avant la fin de la collecte. Un candidat ajouté au tableau après la clôture d'un pari n'y est pas ajouté ; « Combien de candidats sur la liste officielle ? » compte tous les candidats au statut « Officiel ».

### À la publication de la liste officielle, mi-mars 2027

1. Passe les candidats retenus en « Officiel », les autres en « Non retenu » ou « Retiré » : plus aucun « Déclaré ».
2. Saisis les parrainages de chacun, au moins 500 pour chaque « Officiel ».
3. Coche « La liste officielle est publiée », enregistre et confirme : les paris des parrainages se résolvent. S'il reste une incohérence, rien n'est enregistré et la liste des erreurs s'affiche.
4. Ouvre les paris du 1er tour : leurs réponses sont désormais les candidats officiels.

### Le soir du 1er tour, et les jours suivants

1. Saisis le résultat du 1er tour de chaque candidat « Officiel » (total 100 %), le vote blanc et l'abstention.
2. Coche « Les résultats du 1er tour sont définitifs », enregistre et confirme.
3. Les finalistes sont ajoutés aux paris du 2nd tour : saisis les intentions du 2nd tour, vérifie les cotes de l'élu, puis publie les paris du 2nd tour.

### Le soir du 2nd tour

Saisis le résultat du 2nd tour des deux finalistes (total 100 %), le vote blanc et l'abstention, coche « Les résultats du 2nd tour sont définitifs », enregistre et confirme. Quand tous les paris publiés ont leur résultat, les trophées deviennent définitifs.

## Les barèmes

| Type | Calcul des points |
|---|---|
| Un seul choix | 10 ÷ probabilité de la réponse, au plus 300 points. Désistement : probabilité à l'inverse des sondages (voir plus haut). Sans cote (candidature, entartage) : un nombre de points fixe par bonne réponse, 100 par défaut ; un nom écrit par le joueur (candidature) : le double par défaut |
| Oui ou non, par candidat | Une liste de noms, le joueur répond oui ou non pour chacun. Pour chaque bonne réponse, 10 ÷ probabilité de cette réponse ; la probabilité du non est le reste jusqu'à 100 % |
| Classement | Bonne place : 10 ÷ probabilité ; présent mais mal placé : la moitié |
| Estimation | 100 moins les « points retirés par unité d'écart » fois l'écart, jamais sous 0 |
| Scores | Chaque candidat est noté sur 100 : 100 moins les « points retirés par point d'écart » fois l'écart en points de %, au dixième près, jamais sous 0. Le joueur gagne la moyenne des notes. Un score laissé vide compte 0. Exemple à 10 : écarts de 2, 0 et 4 points, notes 80, 100 et 60, moyenne 80 |
| Nombres | Pour chaque candidat donné, 100 moins 200 fois l'écart divisé par le vrai nombre, pris à au moins 100 ; le joueur gagne la moyenne, plus le bonus par nombre tout pile, 200 par défaut |
| Ralliements | Par candidat, bonne issue : retrait ou ralliement juste, les points de la cote du candidat (comme le désistement : 40 pour un absent des sondages, 200 à 15 %, 300 à partir de 20 %) ; « reste » 2 ; plus 60 pour le bon rallié. « Reste » et bonus réglables dans le pari. Un ancien pari sans cotes garde son barème (retrait 40, ralliement 40) |
| Top | Par nom : bonne place 30, mal placé 10, plus pour un score donné 20 moins 10 par point d'écart. Valeurs réglables dans le pari |
| Mon vote | Sans points |

Le coefficient du pari multiplie le total. Duels : on ne défie qu'un joueur qui a déjà parié sur ce pari. Côté joueurs, l'accueil (voir [L'accueil des joueurs](#laccueil-des-joueurs)) montre un bandeau « On t'a défié en duel » tant que le défi n'a pas été vu (il disparaît à l'ouverture du pari ou avec « C'est noté », mémorisé dans le navigateur), et un bloc « Tes duels » (en cours, trois derniers résultats, bilan) ; la liste des paris indique « ⚔️ N duels » ou « duel possible » ; le classement a un onglet **Duels** (gagnés, perdus, nuls, en cours, rivalité principale sur les duels terminés). Le vainqueur gagne des points de bonus et le perdant peut en perdre, selon la carte **Duels** de l'onglet **Paris** (20 et 0 par défaut). Ce réglage s'applique à tous les duels, y compris ceux déjà joués : le classement change tout de suite. Un duel à égalité ne rapporte rien ; un duel où l'un des deux n'a pas parié est annulé.

### Les grades de la carrière

Les points totaux font monter chaque joueur en grade : Militant de base (0), Colleur d'affiches (150), Conseiller municipal (400), Maire (800), Député (1 400), Ministre (2 200), Président (3 200). Ces seuils sont réglés pour le catalogue de départ et un pari ponctuel toutes les deux semaines : un joueur moyen finit vers 2 000 à 2 500 points, un très bon joueur vers 3 500. Ils se changent dans `pb_public/config.js` (reconstruction de l'image) ; la page Règles et l'échelle de carrière suivent.

## L'accueil des joueurs

Sur ordinateur, l'accueil a deux colonnes. Au centre, la liste des paris : Ouverts (le plus proche de la clôture en premier), Bientôt, En attente du résultat, Terminés, puis la carrière politique et les trophées. Sur le côté : « Ta progression » (grade, points, rang), le bandeau des défis reçus, « Tu es à jour » ou la liste des paris qui attendent une réponse, « Tes duels » et la pub.

Sur téléphone, tout est sur une colonne : progression et défis reçus, puis la liste des paris, puis « à jour », duels et pub, puis la carrière et les trophées.

## Guildes et fausses pubs

### Guildes

La carte **Nouvelle guilde**, en haut de l'onglet **Guildes**, crée une guilde avec un nom et une couleur. Le nom doit être unique. Chaque guilde a un bouton **Supprimer la guilde**, tant qu'il en reste au moins une autre. Si des joueurs en font partie, une fenêtre demande quelle guilde les accueille : leurs points, leurs paris et leurs duels sont gardés. Les pubs de la guilde supprimée sont supprimées avec elle. Le changement de guilde d'un seul joueur se fait dans l'onglet **Joueurs**.

Le classement des guildes se fait sur la moyenne des points de leurs membres. Un joueur inactif fait baisser cette moyenne : dans l'onglet **Joueurs**, décoche sa case « Compte pour sa guilde ». Ses points ne comptent plus dans le total ni dans la moyenne de sa guilde ; il reste dans le classement général et peut toujours jouer. Le classement des guildes affiche « (plus N hors calcul) » à côté du nombre de membres. Recoche la case pour le compter de nouveau : tout est recalculé à l'affichage. Les colonnes « Paris » et « Dernier pari » aident à repérer les inactifs.

### Pubs

Chaque guilde a jusqu'à 30 images : PNG, JPEG, WebP ou GIF animé, de 5 Mo au plus chacune. Chaque pub a ses réglages :

| Réglage | Effet |
|---|---|
| Lien (facultatif) | Adresse ouverte dans un nouvel onglet au clic sur l'image ou le bouton |
| Afficher l'adresse | Affiche le nom du site du lien. Sans lien : une adresse inventée à partir du nom de la guilde |
| Afficher le bouton | Affiche un bouton bleu. Sans lien, il affiche un message humoristique |
| Texte du bouton | « En savoir plus » par défaut |

Par défaut : pas de lien, ni adresse ni bouton.

Une pub s'affiche comme celle d'une régie publicitaire : mention « Sponsorisé », nom de la guilde suivi de « Partenaire officiel », un bouton **i** et une croix. La croix ne masque rien : elle affiche un message du type « Merci pour votre retour. Vous verrez davantage de publicités comme celle-ci. »

Le bouton **i** ouvre « Pourquoi je vois cette pub ? » : une fausse raison, tirée au hasard dans les vraies données du joueur (un candidat sur lequel il a parié, son nombre de pronostics, ses changements d'avis, son rang, le jour de sa connexion), plus une raison absurde. Il n'apparaît qu'à partir de 3 pronostics. La bulle s'ouvre parfois d'elle-même, au plus une page sur trois et une fois tous les trois jours et demi, soit une à deux fois par semaine au maximum.

Une seule pub s'affiche par page, sur toutes les pages des joueurs : accueil, page d'un pari, classement, calendrier, règles, profil. Pas sur l'administration. Sur l'accueil, elle se place dans la colonne de côté, sous les duels (sur téléphone, après la liste des paris) ; ailleurs, avant le premier intertitre, ou en bas de la page. Elle reste la même tant que le joueur ne change pas de page, et change à chaque nouvelle page quand il y en a plusieurs.

### Préférences publicitaires des joueurs

Dans son profil, chaque joueur a un bloc « Vos préférences publicitaires », façon bandeau de cookies. Le fonctionnement ne lui est pas expliqué.

- Par défaut, « Tout accepter » : il ne voit que les pubs de sa guilde.
- « Continuer sans personnalisation » ouvre une fenêtre « Êtes-vous sûr ? ». S'il confirme, il voit les pubs de toutes les guildes, et un message lui annonce que ses préférences « seront prises en compte sous 30 jours ouvrés » (en réalité, tout de suite).
- « Tout accepter » le ramène aux pubs de sa guilde.

## Emails aux joueurs

Deux sortes d'emails partent aux joueurs, depuis le serveur d'envoi réglé dans le tableau de bord PocketBase (`/_/`, Settings, Mail settings). L'adresse du site (Settings, Application URL) sert aux liens des emails.

| Email | Quand | Contenu |
|---|---|---|
| Annonce des nouveaux paris | À la première publication d'un pari, si la case « Prévenir les joueurs par email » est cochée (elle l'est par défaut) | Titre, description, date d'ouverture si elle est à venir, date de clôture (« Clôture à l'événement, au plus tard le … » pour les paris à l'événement), lien vers le pari. Les paris publiés dans les 10 minutes sont dans le même email |
| Récapitulatif | Chaque dimanche à 18 h, heure de Paris | Les paris ouverts où il manque une réponse au joueur : pas encore parié, ou un nom ajouté au pari depuis sa réponse. « Mon vote » n'y figure pas. Les nouvelles de ses duels des 7 derniers jours : défis reçus, résultats. Un joueur sans pari en attente ni nouvelle de duel ne reçoit rien |

- La case n'apparaît que sur un pari jamais publié. Republier ou corriger un pari publié n'envoie rien.
- Le contenu est calculé au moment de l'envoi : un pari clos, supprimé ou déjà joué entre-temps n'y figure plus, et un email qui n'a plus rien à dire est annulé.
- Les emails partent par paquets de 10 par minute. En cas d'erreur, ils repartent plus tard (15, 30, 45 minutes…), puis passent « En échec » après 5 essais.
- Chaque joueur est abonné aux deux par défaut. Il se désabonne de l'un ou de l'autre dans son profil (« Tes emails ») ou par le lien en bas de chaque email, sans se connecter.
- **Préparer le récapitulatif maintenant** l'envoie sans attendre dimanche ; celui de dimanche part quand même.
- Une fois un serveur d'envoi réglé, PocketBase envoie aussi ses propres emails, en anglais : en particulier « Login from a new location » quand un joueur se connecte depuis un nouvel appareil. Ils se règlent dans le tableau de bord, Collections, `users`, Options.

Volume : avec une adresse Gmail, la limite est d'environ 500 destinataires par jour. Un récapitulatif ou une annonce compte un email par joueur abonné.

## Médias

Dans l'onglet **Médias**, chaque emplacement a ses fichiers, avec un lecteur pour écouter chaque son et un bouton **Supprimer**.

| Emplacement | Fichiers | Usage |
|---|---|---|
| Image d'accueil | Une image, remplacée par la suivante | En haut de l'accueil et de la page de connexion |
| Musique de fond | Un ou plusieurs sons, qui s'ajoutent | Un seul : en boucle. Plusieurs : lecture aléatoire, jamais deux fois de suite le même, et pas le même morceau qu'à la visite précédente pour commencer. À faible volume par défaut, à partir du premier clic. Pour changer un morceau : le supprimer, puis ajouter le nouveau. Avec plusieurs morceaux, chaque joueur voit le titre en cours et peut passer au suivant depuis le bouton haut-parleur ; le titre affiché est le nom du fichier |
| Son « Valider mon pari » | Plusieurs, tirés au hasard | À chaque validation d'un pari. Sans fichier : le bruit de tampon |
| Un emplacement par bord politique | Plusieurs, tirés au hasard | Quand un joueur choisit un candidat de ce bord. Sans fichier, ou candidat sans bord : le petit « pop » |

Formats : MP3, OGG, WAV, M4A ou AAC pour les sons ; PNG, JPEG, WebP ou GIF pour l'image. 20 Mo au plus par fichier, 50 fichiers par emplacement. Les fichiers sont gardés dans la base du jeu, comme les pubs : ils sont pris en compte tout de suite, sans reconstruire l'image Docker, et font partie des sauvegardes. Un joueur déjà sur le site les reçoit en rechargeant la page.

## Les trophées

Ils sont recalculés en permanence et deviennent définitifs quand tous les paris publiés ont leur résultat. Les paris encore ouverts ne comptent pas, pour ne rien révéler.

| Trophée | Calcul |
|---|---|
| Le Champion | Le plus de points |
| Le Boulet d'or | Le moins de points, parmi les joueurs qui ont parié |
| Le Grand Déçu | Son candidat de cœur du 1er tour, dans « Mon vote », a fait le plus petit score. Un choix libre ne compte pas |
| Le Visionnaire | La bonne réponse la moins probable |
| Le Sniper | Le plus de points sur les paris d'estimation, de scores et de nombres |
| Le Pile-Poil | Le plus de nombres de parrainages exacts |
| Le Duelliste | Le plus de duels gagnés |
| Le Kamikaze | Le plus de réponses sur des probabilités de moins de 10 % |
| La Girouette | Le plus de changements d'avis avant la clôture, tous paris confondus |
| Le Mouton | Le plus souvent du même avis que la majorité, sur les paris à un seul choix |
| Le Retardataire | Le plus de paris dont la dernière réponse a été donnée dans l'heure avant la clôture |
| Le Malhonnête | Le plus de paris avec au moins une réponse enregistrée après la clôture effective (date de clôture actuelle du pari), hors « Mon vote ». En cas d'égalité, celui dont une réponse tardive aurait rapporté plus que la réponse qui compte passe devant. Un pari rouvert jusqu'à une date future ne compte plus |

## Cas particuliers

**Un retrait ou une déclaration saisis par erreur ont clos un pari.** Les paris de tout le monde ont été dévoilés dès la clôture : c'est pour cela qu'une confirmation est demandée avant. Corrige le tableau : le résultat est recalculé. Pour laisser les joueurs parier de nouveau, rouvre ensuite le pari (voir [Rouvrir un pari clos par erreur](#rouvrir-un-pari-clos-par-erreur)). Si plus aucun retrait, ou plus aucune déclaration, ne tombe entre l'ouverture et la clôture du pari, la bonne réponse devient « Personne avant la clôture ».

**Un candidat annonce son retrait puis se ravise.** Efface sa date de retrait et remets-le en « Déclaré ». Le pari « Le prochain qui se désiste » qu'il a clos le reste, avec le résultat calculé comme ci-dessus. Pour continuer à jouer, relance le pari en nouvelle manche depuis sa page Résultat : la nouvelle manche part des candidats en lice à sa date d'ouverture.

**Un candidat doit disparaître du tableau.** Il ne peut être supprimé que s'il ne figure dans aucun pari où des joueurs ont parié. Sinon, passe-le en « Retiré ». S'il s'agit de paris de test : efface les paris des joueurs sur ce pari, ou fais la remise à zéro des tests (voir ci-dessous), puis supprime le candidat.

**Nettoyer après des tests.** Trois moyens, du plus ciblé au plus large :

- page **Modifier** d'un pari, **Effacer les paris des joueurs** : les paris des joueurs, leurs duels et leurs points sur ce pari sont effacés, le résultat aussi, et le pari repasse en brouillon. Type, barème et cotes redeviennent modifiables ;
- page **Modifier** d'un pari, **Supprimer ce pari** : possible même si des joueurs ont parié, après une confirmation qui indique leur nombre. Leurs paris, duels et points sur ce pari partent avec lui ;
- onglet **Paris**, carte **Remise à zéro des tests**, **Tout remettre à zéro** : tous les paris des joueurs, tous les duels, tous les points et tous les résultats sont effacés, et les trois cases d'avancement du tableau sont décochées. Il faut taper EFFACER pour confirmer. Les paris, les candidats et les chiffres du tableau, les joueurs, les guildes et les invitations sont gardés. À faire avant d'ouvrir le jeu pour de vrai.

Ces effacements sont définitifs.

**Un pari n'apparaît pas aux joueurs.** Il est en brouillon, ou sa date d'ouverture n'est pas atteinte.

**Le résultat d'un pari relié n'arrive pas.** Ouvre sa page Résultat : elle indique la condition qui manque.

**Un joueur a oublié son mot de passe.** Dans le tableau de bord `/_/`, collection `users`, ouvre le joueur et saisis un nouveau mot de passe.

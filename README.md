# Monsieur Flop, politiques et manigances

Jeu de pronostics entre amis sur la présidentielle 2027. Les joueurs parient sur les étapes de l’élection : parrainages, podium, flop 3, scores, abstention, vote blanc, vainqueur. Ils gagnent des points selon la probabilité de leurs réponses et montent en grade. Ils sont regroupés en guildes, s’affrontent en duels et décrochent des trophées. Il n’y a ni argent ni mise.

L’application tient dans un seul conteneur : PocketBase, qui gère le serveur web, la base SQLite, les comptes et le tableau de bord d’administration, plus le code du jeu.

Ce dépôt est un fork de [j-42/m.flop](https://github.com/j-42/m.flop). Les bugs corrigés et les règles modifiées depuis sont listés dans [CORRECTIFS.md](CORRECTIFS.md).

## Déploiement

### Prérequis

Docker et Docker Compose v2. Plateformes prises en charge : `linux/amd64`, `linux/arm64` (Raspberry Pi 4 ou 5 en 64 bits), `linux/arm/v7`. La construction de l’image télécharge PocketBase 0.40.6 depuis GitHub et vérifie son empreinte SHA-256.

### Lancer

```bash
git clone <url-du-depot> monsieur-flop
cd monsieur-flop
docker compose up -d --build
```

Le jeu répond sur le port 8090. Pour changer le port côté hôte :

```bash
FLOP_PORT=8123 docker compose up -d --build
```

Vérifier l’état du conteneur, qui doit afficher `healthy` :

```bash
docker compose ps
```

### Mise en ligne

Le conteneur parle en HTTP. Il faut le placer derrière un reverse proxy ou un tunnel qui fournit le HTTPS, indispensable puisque des mots de passe circulent. Si le proxy tourne sur la même machine, publier le port uniquement en local en remplaçant la ligne `ports` du `docker-compose.yml` par :

```yaml
      - "127.0.0.1:${FLOP_PORT:-8090}:8090"
```

Le jeu limite les tentatives de connexion et d’inscription par adresse IP. Derrière un proxy, il faut donc indiquer à PocketBase l’en-tête qui porte la vraie adresse des visiteurs. Sans ce réglage, la limite s’applique à tous les joueurs à la fois. Pour le faire :

1. Ouvrir le tableau de bord sur `/_/`.
2. Aller dans **Settings**, puis **Application**.
3. Dans la rubrique **IP proxy headers**, remplir **Trusted IP proxy headers**. Mettre `X-Forwarded-For` pour la plupart des proxys, `CF-Connecting-IP` derrière Cloudflare.

Le tableau de bord propose l’en-tête qu’il détecte.

### Premier démarrage

Au premier lancement, la base est créée automatiquement. Elle contient 9 guildes, 38 candidats déclarés et 20 paris en brouillon, avec la limitation des tentatives et la sauvegarde quotidienne déjà activées.

**1. Créer le superutilisateur du tableau de bord `/_/`.** Il sert aux réglages techniques, aux mots de passe oubliés et aux sauvegardes :

```bash
docker compose exec monsieur-flop /pb/pocketbase superuser upsert admin@exemple.fr 'UnMotDePasseLongEtUnique'
```

Autre possibilité : ouvrir le lien d’installation affiché dans `docker compose logs monsieur-flop`.

**2. Créer le compte admin du jeu.** Le tout premier compte inscrit dans l’application devient automatiquement admin du jeu, sans code d’invitation. L’organisatrice doit le créer avant d’envoyer la moindre invitation.

### Emails

Le jeu envoie deux sortes d'emails aux joueurs : l'annonce des nouveaux paris et un récapitulatif chaque dimanche à 18 h. Il faut pour cela régler un serveur d'envoi dans le tableau de bord `/_/` :

1. **Settings, Application** : « Application URL » = l'adresse publique du jeu, par exemple `https://flop.exemple.fr`. Elle sert aux liens des emails.
2. **Settings, Mail settings** : nom et adresse d'expéditeur, case « Use SMTP mail server », serveur, port, identifiant et mot de passe. Le bouton « Send test email » vérifie le réglage.

Exemple avec une adresse Gmail dédiée au jeu : activer la validation en deux étapes du compte Google, créer un mot de passe d'application (`myaccount.google.com/apppasswords`), puis serveur `smtp.gmail.com`, port 465, TLS activé, identifiant = l'adresse Gmail, mot de passe = le mot de passe d'application. Gmail limite l'envoi à environ 500 destinataires par jour.

Ces réglages sont gardés dans la base (`pb_data`), pas dans le dépôt. Sans serveur d'envoi, les emails restent dans la file puis passent en échec ; l'onglet **Emails** de l'administration le signale.

### Données et sauvegardes

Tout l’état du jeu se trouve dans le volume `flop_data`, monté sur `/pb/pb_data` : la base, les comptes, les paris et les sauvegardes. Le reste du conteneur est en lecture seule.

Une sauvegarde complète est faite chaque nuit à 4 h, et les 14 dernières sont conservées dans le volume. Pour les copier hors de la machine :

```bash
docker compose cp monsieur-flop:/pb/pb_data/backups ./sauvegardes
```

La restauration se fait depuis le tableau de bord `/_/`, rubrique des sauvegardes dans les réglages.

Attention : `docker compose down -v` supprime le volume, donc toutes les données du jeu. `docker compose down` sans `-v` les conserve.

### Mettre à jour

```bash
git pull
docker compose up -d --build
```

Les données du volume sont conservées. Chaque migration de la base ne s’exécute qu’une fois : elle ne réinitialise rien lors des mises à jour.

### Sécurité

Le conteneur est durci de plusieurs façons :

- utilisateur non root, uid 10001 ;
- système de fichiers en lecture seule ;
- aucune capacité Linux ;
- `no-new-privileges` ;
- journaux Docker limités à 30 Mo.

Côté application :

- les collections ne sont pas accessibles directement, tout passe par les routes du jeu, qui vérifient les droits et les dates de clôture ;
- les paris des autres restent secrets jusqu’à la clôture ;
- l’inscription se fait uniquement par code d’invitation ;
- les mots de passe font 10 caractères minimum ;
- les pages sont servies avec une politique de sécurité du contenu stricte : aucune ressource externe n’est chargée, polices comprises.

## Personnalisation

| Quoi | Où | Prise en compte |
|---|---|---|
| Image d’accueil, musique de fond, sons par bord politique, son « Valider » | Dans le jeu, Administration, onglet **Médias**, voir [Sons et musique](#sons-et-musique) | Immédiate (les joueurs rechargent la page) |
| Guildes, fausses pubs et leurs réglages (lien, adresse, bouton) | Dans le jeu, Administration, onglet **Guildes** | Immédiate |
| Dates de l’élection (étapes, dates clés) | Dans le jeu, Administration, onglet **Calendrier** | Immédiate |
| Serveur d’envoi des emails, adresse du site | Tableau de bord `/_/`, Settings, voir [Emails](#emails) | Immédiate |
| Nom, sous-titre, grades, textes des étapes du calendrier | `pb_public/config.js` | Après reconstruction de l’image |
| Guildes, candidats, intentions de vote, paris, résultats | Dans le jeu, Profil puis Administration | Immédiate |

Les médias et les pubs sont gardés dans la base du jeu (volume Docker), comme les comptes et les paris : ils sont inclus dans les sauvegardes de `pb_data` et ne dépendent pas de l’image. Le dossier `_custom_media/` du dépôt n’est pas utilisé par l’application.

## Administrer le jeu

Le guide d'administration complet, de bout en bout, est dans [pb_public/guide-admin.md](pb_public/guide-admin.md). Il s'affiche aussi dans l'application, onglet **Guide** de l'administration. Les points ci-dessous en sont un résumé.

### Avant d’inviter

1. Dans **Profil**, puis **Administration**, onglet **Candidats** : c’est le tableau unique du scrutin. Cliquer sur **Importer les intentions de vote**, ajuster les valeurs si besoin, remplir la cote des 500 signatures de chaque candidat, puis **Enregistrer le tableau**.
2. Onglet **Paris**, ouvrir chaque brouillon. Les paris de départ sont reliés au tableau : leurs réponses et leurs cotes en viennent. Vérifier les dates, cocher **Publié** et enregistrer. Dès qu’un joueur a parié, les cotes et le coefficient sont figés : les vérifier avant d’ouvrir le pari.
3. Un pari non relié se remplit à la main : une probabilité par réponse. La publication est alors refusée tant qu’une probabilité manque, ou si les probabilités d’un pari à choix ne font pas environ 100 % (100 % par place pour un classement, à 5 points près).
4. Onglet **Invitations** : créer un code par personne, ou un code de groupe utilisable plusieurs fois. **Copier l’invitation** prépare un message avec le lien et le code.

Dates retenues dans le catalogue, à confirmer par le décret de convocation des électeurs :

| Étape | Date | Statut |
|---|---|---|
| Fin de la collecte des parrainages | 12 mars 2027, 18 h | Estimation |
| Ouverture des paris du 1er tour | 16 mars 2027 | Estimation |
| 1er tour | 18 avril 2027, clôture à 20 h | Date annoncée |
| 2nd tour | 2 mai 2027, clôture à 20 h | Date annoncée |

### Le tableau des candidats

Une ligne par candidat : statut (déclaré, pressenti, officiel, non retenu, retiré), bord politique, cote des 500 signatures, intentions de vote au 1er et au 2nd tour, scores réels des deux tours. Sous le tableau : vote blanc (en % des votants) et abstention (en % des inscrits) des deux tours.

Il n’existe pas de liste officielle des candidats avant celle du Conseil constitutionnel, attendue mi-mars 2027. Les trois imports du bas de l’onglet utilisent les données ouvertes du dépôt public [2027etmoi/2027etmoi](https://github.com/2027etmoi/2027etmoi) (Licence ouverte), où chaque statut et chaque sondage est sourcé. Le conteneur doit pouvoir joindre `raw.githubusercontent.com` en HTTPS. Enregistrer le tableau avant un import : un import recharge le tableau.

**Import des candidats.** Le serveur lit `data/candidats.json`. Il ajoute les candidats déclarés et pressentis absents du tableau, avec leur parti et leur bord, et passe en « Retiré » ceux qui ont renoncé. Il ne touche ni aux candidats « Officiel » ou « Non retenu », ni aux candidats absents de la source ; le compte rendu liste ces derniers. Un candidat « Pressenti » (cité dans les sondages, pas déclaré) n’entre dans aucun pari tant qu’il n’est pas passé en « Déclaré ».

**Import des intentions de vote.** Le serveur du jeu lit le fichier `data/sondages.json`, qui reprend les sondages du 1er tour déposés à la Commission des sondages sur environ sept semaines. Pour chaque candidat : moyenne des hypothèses de chaque sondage, puis moyenne des sondages. Les candidats sont rapprochés par leur nom ; le compte rendu liste ceux qui n’ont pas pu l’être. L’import renseigne aussi le bord politique des candidats qui n’en ont pas : celui de la source, les souverainistes en « autre », et l’extrême gauche repérée par le parti (Lutte ouvrière, NPA, Révolution permanente). Les intentions du 2nd tour se saisissent à la main.

**Cotes des 500 signatures.** Aucune source ne publie de pronostic des parrainages. Le bouton **Calculer les cotes des 500 signatures** applique aux candidats déclarés et pressentis une règle tirée des présidentielles 2017 et 2022, puis chaque cote s’ajuste à la main :

| Critère | Cote |
|---|---|
| Intention de vote de 5 % ou plus | 95 % |
| De 2 à 5 % | 80 % |
| De 1 à 2 % | 60 % |
| Moins de 1 % | 40 % |
| Absent des sondages | 10 % |
| Qualifié à sa dernière présidentielle | au moins 85 % |
| Non qualifié à sa dernière présidentielle, avec 200 parrainages ou plus | au plus 50 % |
| Non qualifié à sa dernière présidentielle, avec moins de 200 parrainages | au plus 20 % |

L’historique des candidatures vient de `data/candidatures.json`. La règle ne voit pas le réseau d’élus d’un parti pour un nouveau candidat (par exemple un candidat de parti installé absent des sondages) : à ajuster à la main. La cote des 500 signatures sert de seuil au pari « Combien de parrainages pour chaque candidat ? » : seuls les candidats au-dessus du seuil du pari (10 % par défaut) y sont proposés. Elle sert aussi de cote à l’ancien pari oui ou non « Qui aura ses 500 signatures ? », s’il existe encore ; ces cotes sont figées dès le premier pari d’un joueur. Pendant la collecte des parrainages, le Conseil constitutionnel publie les parrainages validés deux fois par semaine ; le résultat des paris des parrainages vient ensuite de la liste officielle, en passant les candidats retenus en « Officiel ».

**Ajouter ou supprimer un candidat.** Dans le tableau, **Ajouter un candidat** crée une ligne, **Supprimer** marque une ligne, **Supprimer les candidats affichés** marque toutes les lignes que le filtre (nom, statut) affiche : tout est appliqué à l’enregistrement. Un candidat supprimé n’est plus rajouté par l’import (liste visible et vidable dans la carte Imports). Un candidat qui figure dans un pari où des joueurs ont parié ne peut pas être supprimé : le passer en « Retiré », ou effacer d’abord ces paris de test (voir ci-dessous).

**Nettoyer après des tests.** Page Modifier d’un pari : **Effacer les paris des joueurs** (le pari repasse en brouillon, vierge) ou **Supprimer ce pari**, même si des joueurs ont parié. Onglet Paris : **Remise à zéro des tests** efface tous les paris des joueurs, duels, points et résultats et décoche les trois cases d’avancement, après avoir tapé EFFACER. Paris, candidats, joueurs et guildes sont gardés.

**Cotes calculées.** Pour les paris du 1er tour (en tête, podium, flop 3, pire score), le jeu simule 10 000 fois le scrutin à partir des intentions de vote, avec un écart type de 0,5 + 0,12 × l’intention (environ 4 points pour un candidat à 30 %). Un candidat sans intention compte pour 0,5 %. Les cotes sont bornées entre 1 et 99 %. Pour l’élu, la cote vient de la part du premier finaliste dans les intentions du 2nd tour, avec un écart type de 3,5 points. Les candidats du 1er tour sont ceux au statut « Officiel », ou à défaut les déclarés.

**Paris reliés.** Dans l’éditeur d’un pari, le champ **Relié au tableau des candidats** choisit d’où viennent ses réponses, ses cotes et son résultat. Tant que personne n’a parié, les réponses et les cotes suivent le tableau à chaque enregistrement. Ensuite elles sont figées, sauf les cotes de « Le prochain qui se désiste » et des ralliements, qui suivent le tableau jusqu’à la clôture (25 % pour un absent des sondages, divisé par 5 tous les 15 points d’intention de vote) ; seuls de nouveaux noms peuvent encore être ajoutés, tant que le pari est ouvert, à un oui/non, à « Mon vote », au nombre de parrainages, au prochain qui se présente et au prochain entarté. Les finalistes du 2nd tour sont les deux candidats du 1er tour qui ont les meilleurs résultats saisis dans la colonne « 1er tour : résultat % ». Le jeu ne gère pas le cas d’un candidat élu dès le 1er tour.

**Résultats.** Trois cases dans le tableau : liste officielle publiée, résultats du 1er tour définitifs, résultats du 2nd tour définitifs. Une fois la case cochée et le tableau enregistré, les paris reliés et clos sont résolus et les points calculés. Le serveur refait cette vérification toutes les 10 minutes, pour les paris qui ferment après la saisie. Corriger un score ensuite recalcule les points. Décocher une case remet en attente les paris qu’elle avait résolus et retire leurs points. Le résultat d’un pari relié ne se saisit jamais à la main : sa page Résultat l’affiche seulement. Avant d’enregistrer, le tableau est contrôlé (statuts, parrainages, totaux des résultats) et chaque case cochée ou décochée demande une confirmation. Le détail est dans le guide d’administration (`guide-admin.md`, onglet Guide).

### Pendant le jeu

**Résultats des paris non reliés** : un pari clos apparaît avec un bouton rouge **Résultat**. Saisir le résultat calcule les points de tout le monde. Une nouvelle saisie corrige et recalcule. **Annuler le résultat** remet les points de ce pari à zéro. La page Résultat de chaque pari affiche aussi le journal des réponses de tous les joueurs, avec celles données après la clôture.

**Paris à l’événement** (« Le prochain qui se désiste », « Le prochain qui se présente », « Le prochain entarté ») : leur date de clôture est une date limite, affichée comme telle aux joueurs. Une fois le résultat connu, **Relancer en nouvelle manche**, sur la page Résultat, crée la manche suivante en brouillon avec les réponses reprises.

**2nd tour** : saisir les scores du 1er tour et les intentions de vote du 2nd tour pour les deux finalistes, enregistrer le tableau, puis publier « Qui sera élu ? », « Mon vote au 2nd tour » et les paris du 2nd tour.

**Mot de passe oublié** : dans le tableau de bord `/_/`, collection `users`, ouvrir le joueur et saisir un nouveau mot de passe.

**Co-admin, changement de guilde** : onglet **Joueurs** de l’administration du jeu. Changer la guilde d’un joueur fait compter tous ses points pour sa nouvelle guilde.

**Duels** : un joueur lance un seul duel par pari, contre un joueur qui a déjà parié dessus, mais peut être défié par plusieurs joueurs. L'accueil signale les défis reçus et montre les duels en cours et les derniers résultats ; le classement a un onglet Duels ; le récapitulatif du dimanche donne les nouvelles des duels de la semaine. Les points gagnés par le gagnant (20 par défaut) et perdus par le perdant (0 par défaut) se règlent dans l’onglet **Paris**, carte **Duels** ; ils s’appliquent à tous les duels, y compris ceux déjà joués. À égalité, rien ne bouge ; si l’un des deux n’a pas parié, le duel est annulé.

Les règles complètes, côté joueur, sont dans la page **Règles** de l’application : calcul des points, types de paris, grades, duels, guildes, trophées.

### Sons et musique

Tout se gère dans l’administration, onglet **Médias**. Les fichiers ne sont pas fournis : utiliser des sons et des images libres de droits ou faits soi-même. Formats : MP3, OGG, WAV, M4A ou AAC pour les sons ; PNG, JPEG, WebP ou GIF pour l’image. 20 Mo au plus par fichier, 50 fichiers par emplacement.

**Image d’accueil.** Affichée en haut de l’accueil et de la page de connexion. Une seule : un nouveau fichier remplace l’ancien. Sans image, l’accueil s’affiche sans.

**Sons par bord.** Un emplacement par bord politique : extrême gauche, gauche, écologiste, centre, droite, extrême droite, autre. Quand un joueur choisit un candidat (bulletin, oui ou non, classement, menu de « Mon vote »), le jeu joue un fichier tiré au hasard parmi ceux du bord de ce candidat, réglé dans le tableau des candidats. Le tirage est refait à chaque clic ; un nouveau son coupe le précédent. Durée conseillée : une à deux secondes. Sans fichier, ou candidat sans bord : le petit « pop » habituel.

**Son « Valider mon pari ».** Un fichier tiré au hasard à chaque validation. Sans fichier : le bruit de tampon habituel.

**Musique de fond.** Un ou plusieurs morceaux, à faible volume par défaut. Un seul morceau est joué en boucle ; plusieurs forment une liste de lecture aléatoire, sans le même morceau deux fois de suite, et sans commencer par le même qu’à la visite précédente. Avec plusieurs morceaux, le panneau du haut-parleur affiche le morceau en cours et un bouton « Morceau suivant », pour chaque joueur. Les navigateurs n’autorisent le son qu’après une première action sur la page : la musique démarre au premier clic.

**Volumes.** Le bouton en forme de haut-parleur, en haut de l’écran, ouvre deux curseurs : volume de la musique (25 par défaut, discret) et volume des bruitages (70 par défaut), de 0 à 100. À 0, c’est coupé. Les bruitages regroupent les sons des bords, le son « Valider » et les sons fabriqués par le navigateur. Chaque joueur règle les siens ; ils sont gardés dans son navigateur. Sans fichier de musique, le curseur de la musique est grisé.

**Prise en compte.** Immédiate côté serveur, sans reconstruire l’image. Un joueur déjà sur le site reçoit les changements en rechargeant la page.

## Structure du dépôt

```
Dockerfile            Image : PocketBase vérifié + code du jeu
docker-compose.yml    Service, volume de données, durcissement
pb_migrations/        Création de la base, puis évolutions numérotées
pb_hooks/             Règles du jeu côté serveur (points, secret, duels, trophées, admin, emails)
pb_public/            Interface web (HTML, CSS, JavaScript sans compilation)
_custom_media/        Archive personnelle, non utilisée par l’application
tests/                Scripts de test : routes et partie complète (voir tests/LISEZMOI.md)
NOTES-TECHNIQUES.md   Architecture, modèle de données, routes, logique
AGENTS.md, CLAUDE.md  Consignes pour intervenir sur le dépôt
```

## Dépannage

| Symptôme | Piste |
|---|---|
| Le conteneur n’est pas `healthy` | `docker compose logs monsieur-flop` |
| « Trop de tentatives » pour tout le monde | En-tête de proxy de confiance non renseigné, voir Mise en ligne |
| Un pari n’apparaît pas aux joueurs | Brouillon, ou date d’ouverture pas encore passée |
| Publication refusée | Une probabilité manque, leur total s’écarte trop de 100 %, ou pas assez de réponses. Pour un pari relié : une cote manque dans le tableau |
| Import des sondages impossible | Le conteneur n’a pas accès à `raw.githubusercontent.com` |
| Pari relié sans réponses | Enregistrer le tableau ; pour le 2nd tour, saisir d’abord les scores du 1er tour |
| Modification refusée | Des joueurs ont déjà parié : le type et le lien ne changent plus, et une réponse choisie ne peut plus être retirée. Coefficient, barème et probabilités se corrigent après confirmation |
| Saisie du résultat refusée | Le pari n’est pas encore clos |
| Architecture non prise en charge au build | Construire pour `linux/amd64`, `linux/arm64` ou `linux/arm/v7` |

## Licences

PocketBase : licence MIT. Polices Shantell Sans et Caveat : SIL Open Font License, textes dans `pb_public/fonts/`.

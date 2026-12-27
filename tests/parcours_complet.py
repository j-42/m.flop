#!/usr/bin/env python3
"""Parcours complet du jeu, dans le temps, côté joueurs et côté admin.

À lancer UNIQUEMENT sur une instance locale vierge (base vide), comme scenario_api.py.
Le temps est simulé par l'ordre des actions : paris ouverts, joueurs qui parient, clôture anticipée
par l'admin, puis saisie dans le tableau des candidats ou résultat à la main.

Étapes : comptes et guildes ; tableau des candidats ; campagne (pari à la main, désistement,
candidature avec nom libre) ; parrainages (liste officielle, statuts) ; 1er tour ; 2nd tour ;
duels et classement ; corrections de l'admin (barème, réouverture) ; pubs, médias et guildes ;
remise à zéro.

Python 3, bibliothèque standard seulement. Voir tests/LISEZMOI.md.
"""
import json
import os
import sys
import time
import uuid
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

BASE = os.environ.get("FLOP_URL", "http://127.0.0.1:8090").rstrip("/")
MDP = os.environ.get("FLOP_MDP_TEST", "motdepasse-de-test")
OUVREUR = urllib.request.build_opener(urllib.request.ProxyHandler({}))
ECHECS = []
PNG_1PX = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010806000000"
                        "1f15c4890000000d49444154789c6360f8cf00000301010018dd8db00000000049454e44ae426082")


def appel(methode, chemin, corps=None, jeton=None):
    donnees = json.dumps(corps).encode() if corps is not None else None
    entetes = {"Content-Type": "application/json"}
    if jeton:
        entetes["Authorization"] = jeton
    req = urllib.request.Request(BASE + chemin, data=donnees, method=methode, headers=entetes)
    try:
        with OUVREUR.open(req, timeout=120) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read() or b"{}")


def envoi_fichier(chemin, champs, fichier, nom, type_mime, jeton):
    limite = uuid.uuid4().hex
    morceaux = []
    for k, v in champs.items():
        morceaux.append(("--%s\r\nContent-Disposition: form-data; name=\"%s\"\r\n\r\n%s\r\n" % (limite, k, v)).encode())
    morceaux.append(("--%s\r\nContent-Disposition: form-data; name=\"fichiers\"; filename=\"%s\"\r\nContent-Type: %s\r\n\r\n" % (limite, nom, type_mime)).encode())
    morceaux.append(fichier + b"\r\n")
    morceaux.append(("--%s--\r\n" % limite).encode())
    req = urllib.request.Request(BASE + chemin, data=b"".join(morceaux), method="POST",
                                 headers={"Content-Type": "multipart/form-data; boundary=" + limite, "Authorization": jeton})
    try:
        with OUVREUR.open(req, timeout=120) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read() or b"{}")


def verifier(nom, condition, detail=""):
    print(("OK    " if condition else "ECHEC ") + nom + ("" if condition else "  " + str(detail)[:400]))
    if not condition:
        ECHECS.append(nom)


def etape(titre):
    print("\n--- " + titre)


def iso(dt):
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


MAINTENANT = datetime.now(timezone.utc)
AUJOURDHUI = datetime.now().strftime("%Y-%m-%d")
HIER = (datetime.now() - timedelta(days=1)).strftime("%Y-%m-%d")


def connexion(email):
    code, r = appel("POST", "/api/collections/users/auth-with-password", {"identity": email, "password": MDP})
    if code != 200:
        sys.exit("Connexion impossible pour " + email + " : " + str(r))
    return r["token"]


def etat(jeton):
    return appel("GET", "/api/jeu/etat", jeton=jeton)[1]


def pari_de(jeton, pid):
    return next((p for p in etat(jeton)["paris"] if p["id"] == pid), None)


def creer_pari(ta, titre, type_, phase, config, options=None, jours=5):
    corps = {"titre": titre, "description": "", "type": type_, "phase": phase,
             "ouverture": iso(MAINTENANT - timedelta(days=2)), "cloture": iso(MAINTENANT + timedelta(days=jours)),
             "coef": 1, "statut": "publie", "config": config, "options": options or []}
    code, r = appel("POST", "/api/jeu/admin/pari", corps, ta)
    verifier("création « " + titre + " »", code == 200 and r.get("id"), r)
    return r.get("id")


def parier(jeton, pid, reponse, nom):
    code, r = appel("POST", "/api/jeu/parier", {"pari": pid, "reponse": reponse}, jeton)
    verifier(nom, code == 200, r)


def tableau(ta):
    return appel("GET", "/api/jeu/admin/tableau", jeton=ta)[1]


def enregistrer_tableau(ta, candidats, scrutin, nom, confirmer=False):
    corps = {"candidats": candidats, "supprimes": [], "scrutin": scrutin}
    code, r = appel("POST", "/api/jeu/admin/tableau", corps, ta)
    if r.get("aConfirmer") and confirmer:
        corps["confirmer"] = True
        code, r = appel("POST", "/api/jeu/admin/tableau", corps, ta)
    verifier(nom, code == 200 and r.get("ok") is not False and not r.get("erreurs"), r.get("erreurs") or r.get("aConfirmer") or r)
    return r


def clore(ta, pid, nom):
    code, r = appel("POST", "/api/jeu/admin/clore", {"pari": pid}, ta)
    verifier(nom, code == 200, r)
    time.sleep(1.1)


def main():
    code, acc = appel("GET", "/api/jeu/accueil")
    if code != 200:
        sys.exit("Serveur injoignable sur " + BASE)
    if not acc.get("premierCompte"):
        sys.exit("La base contient déjà des comptes : ce script ne tourne que sur une instance vierge.")
    g = [x["id"] for x in acc["guildes"]]

    # ------------------------------------------------------------------
    etape("1. Comptes, invitations, guildes")
    appel("POST", "/api/jeu/inscription", {"email": "admin@test.local", "pseudo": "Admin", "motDePasse": MDP, "guilde": g[0]})
    ta = connexion("admin@test.local")
    code, r = appel("POST", "/api/jeu/admin/invitation", {"utilisations_max": 5, "note": "groupe"}, ta)
    invit = r.get("code")
    verifier("code d'invitation de groupe", code == 200 and invit, r)
    code, r = appel("POST", "/api/jeu/inscription", {"email": "x@test.local", "pseudo": "Xavier", "motDePasse": MDP, "guilde": g[1], "code": "FAUX"})
    verifier("code inconnu refusé avec un message clair", code == 400 and "inconnu" in r.get("message", ""), r)
    joueurs = {}
    for pseudo, gi in (("Alice", 1), ("Bob", 2), ("Chloé", 1)):
        email = pseudo.lower().replace("é", "e") + "@test.local"
        code, r = appel("POST", "/api/jeu/inscription", {"email": email, "pseudo": pseudo, "motDePasse": MDP, "guilde": g[gi], "code": invit})
        verifier("inscription de " + pseudo, code == 200, r)
        joueurs[pseudo] = connexion(email)
    code, r = appel("POST", "/api/jeu/inscription", {"email": "alice2@test.local", "pseudo": "alice", "motDePasse": MDP, "guilde": g[1], "code": invit})
    verifier("pseudo déjà pris (casse ignorée) refusé", code == 400, r)
    ja, jb, jc = joueurs["Alice"], joueurs["Bob"], joueurs["Chloé"]
    ids = {j["pseudo"]: j["id"] for j in etat(ta)["joueurs"]}

    # ------------------------------------------------------------------
    etape("2. Tableau des candidats")
    t = tableau(ta)
    # Les candidats de départ (migrations) sortent du jeu : le parcours utilise ses propres candidats.
    for c in t["candidats"]:
        c["statut"] = "retire"
        c["date_retrait"] = "2026-01-01"
    noms = [("Ana Durand", 28, 95, "gauche"), ("Bruno Martin", 24, 95, "droite"), ("Céline Petit", 15, 90, "centre"),
            ("David Roux", 10, 85, "ecolo"), ("Emma Blanc", 8, 80, "extreme_droite"), ("Farid Noir", 6, 60, "extreme_gauche"),
            ("Gaël Vert", 5, 40, "autre"), ("Hugo Gris", 4, 20, "autre")]
    cands = t["candidats"] + [{"id": "", "nom": n, "parti": "Parti " + n.split()[1], "statut": "declare", "bord": b,
                                "date_declaration": "2026-06-01", "intention_t1": it, "cote_parrainages": cp} for n, it, cp, b in noms]
    cands += [{"id": "", "nom": "Paul Pressenti", "parti": "", "statut": "pressenti", "bord": "centre"},
              {"id": "", "nom": "Rita Rumeur", "parti": "", "statut": "pressenti", "bord": "gauche"}]
    t = enregistrer_tableau(ta, cands, t["scrutin"], "candidats ajoutés au tableau")
    cid = {c["nom"]: c["id"] for c in t["candidats"]}
    verifier("10 candidats en lice dans le tableau", len([c for c in t["candidats"] if c["statut"] in ("declare", "pressenti")]) == 10, len(t["candidats"]))

    # ------------------------------------------------------------------
    etape("3. Campagne : pari à la main, désistement, candidature avec nom libre")
    p_main = creer_pari(ta, "Qui fera la une ?", "choix", "campagne", {},
                        [{"id": "x_a", "label": "Ana", "pct": 50}, {"id": "x_b", "label": "Bruno", "pct": 30}, {"id": "x_c", "label": "Céline", "pct": 20}])
    p_des = creer_pari(ta, "Le prochain qui se désiste", "choix", "campagne", {"lien": "desistement", "points_fixes": 100})
    p_cand = creer_pari(ta, "Le prochain qui se présente", "choix", "campagne", {"lien": "candidature", "points_fixes": 100, "points_libre": 250})
    e = pari_de(ja, p_cand)
    verifier("candidature : pressentis + « Personne » proposés", len(e["options"]) == 3, [o["label"] for o in e["options"]])
    vue_b = pari_de(jb, p_main)
    verifier("pari ouvert : pas de paris des autres visibles", not vue_b.get("pronos") and not vue_b.get("devoile"), vue_b.get("pronos"))
    parier(ja, p_main, {"option": "x_c"}, "Alice parie sur Céline (20 %)")
    parier(jb, p_main, {"option": "x_a"}, "Bob parie sur Ana")
    parier(jc, p_main, {"option": "x_c"}, "Chloé parie sur Céline")
    code, r = appel("POST", "/api/jeu/duel", {"pari": p_main, "adversaire": ids["Bob"]}, ja)
    verifier("Alice défie Bob", code == 200, r)
    code, r = appel("POST", "/api/jeu/duel", {"pari": p_main, "adversaire": ids["Chloé"]}, ja)
    verifier("deuxième duel lancé refusé", code == 400 and "déjà lancé" in r.get("message", ""), r)
    parier(ja, p_des, {"option": cid["Hugo Gris"]}, "Alice : Hugo se désiste")
    parier(jb, p_des, {"option": cid["Ana Durand"]}, "Bob : Ana se désiste")
    parier(ja, p_cand, {"libre": "jean-pierre SURPRISE"}, "Alice écrit un nom libre")
    parier(jb, p_cand, {"libre": "JP Surprise"}, "Bob écrit un surnom")
    parier(jc, p_cand, {"option": cid["Paul Pressenti"]}, "Chloé choisit un pressenti")

    clore(ta, p_main, "admin clôt le pari à la main")
    vue_b = pari_de(jb, p_main)
    verifier("pari clos : paris de tous dévoilés", vue_b.get("devoile") and vue_b.get("stats", {}).get("participants") == 3, vue_b.get("stats"))
    code, r = appel("POST", "/api/jeu/parier", {"pari": p_main, "reponse": {"option": "x_a"}}, ja)
    verifier("pari clos : plus de modification", code == 400, r)
    code, r = appel("POST", "/api/jeu/admin/resoudre", {"pari": p_main, "resultat": {"option": "x_c"}}, ta)
    verifier("résultat saisi à la main", code == 200, r)
    vue_a = pari_de(ja, p_main)
    verifier("Céline à 20 % rapporte 50 points", vue_a["monProno"]["points"] == 50, vue_a["monProno"])

    # Désistement : Hugo se retire hier -> le pari se clôt et se résout.
    t = tableau(ta)
    for c in t["candidats"]:
        if c["nom"] == "Hugo Gris":
            c["date_retrait"] = AUJOURDHUI
    r = enregistrer_tableau(ta, t["candidats"], t["scrutin"], "retrait de Hugo (avec confirmation de clôture)", confirmer=True)
    vue_a = pari_de(ja, p_des)
    verifier("désistement clos et résolu sur Hugo", vue_a["etat"] == "resolu" and (vue_a.get("resultat") or {}).get("option") == cid["Hugo Gris"], (vue_a["etat"], vue_a.get("resultat")))
    # Règle : les réponses données le jour de l'événement ou après ne comptent pas (ici, tout a été parié aujourd'hui).
    verifier("réponses du jour du retrait ramenées en arrière", vue_a["monProno"] is None, vue_a["monProno"])

    # Candidature : un candidat surprise se déclare.
    t = tableau(ta)
    t["candidats"].append({"id": "", "nom": "Jean-Pierre Surprise", "statut": "declare", "date_declaration": AUJOURDHUI, "cote_parrainages": 30})
    enregistrer_tableau(ta, t["candidats"], t["scrutin"], "candidat surprise déclaré (avec confirmation)", confirmer=True)
    vue_a = pari_de(ja, p_cand)
    verifier("candidature résolue sur le candidat surprise", vue_a["etat"] == "resolu" and (vue_a.get("resultat") or {}).get("noms") == ["Jean-Pierre Surprise"], vue_a.get("resultat"))
    # Les paris donnés le jour de la déclaration ne comptent pas : ils ont été ramenés en arrière.
    verifier("réponses du jour de l'événement ramenées en arrière", vue_a["monProno"] is None, vue_a["monProno"])

    # ------------------------------------------------------------------
    etape("4. Parrainages")
    p_500 = creer_pari(ta, "Qui aura ses 500 signatures ?", "oui_non", "parrainages", {"lien": "parrainages"})
    p_nb = creer_pari(ta, "Combien de candidats officiels ?", "estimation", "parrainages", {"lien": "nb_officiels", "pente": 10})
    e5 = pari_de(ja, p_500)
    verifier("500 signatures : cotes venues du tableau", all(o["pct"] is not None for o in e5["options"]), e5["options"])
    parier(ja, p_500, {"reponses": {cid["Gaël Vert"]: "non", cid["Ana Durand"]: "oui"}}, "Alice : oui Ana, non Gaël")
    parier(jb, p_500, {"reponses": {cid["Gaël Vert"]: "oui"}}, "Bob : oui Gaël")
    parier(ja, p_nb, {"valeur": 6}, "Alice : 6 officiels")
    parier(jb, p_nb, {"valeur": 9}, "Bob : 9 officiels")
    p_nbp = creer_pari(ta, "Le nombre de parrainages", "nombres", "parrainages", {"lien": "parrainages_nb"})
    parier(ja, p_nbp, {"valeurs": {cid["Ana Durand"]: 720, cid["Gaël Vert"]: 300}}, "Alice : Ana 720, Gaël 300")
    parier(jb, p_nbp, {"valeurs": {cid["Gaël Vert"]: 310}}, "Bob : Gaël 310 seulement")
    # Inès se déclare pendant que les paris sont ouverts : elle y entre.
    t = tableau(ta)
    t["candidats"].append({"id": "", "nom": "Inès Nouvelle", "statut": "declare", "bord": "autre", "date_declaration": AUJOURDHUI, "cote_parrainages": 30})
    t["candidats"].append({"id": "", "nom": "Kévin Faible", "statut": "declare", "bord": "autre", "date_declaration": AUJOURDHUI, "cote_parrainages": 5})
    t = enregistrer_tableau(ta, t["candidats"], t["scrutin"], "Inès et Kévin se déclarent", confirmer=True)
    cid = {c["nom"]: c["id"] for c in t["candidats"]}
    ids_nbp = [o["id"] for o in pari_de(ja, p_nbp)["options"]]
    verifier("nouvelle déclarée ajoutée au nombre de parrainages", cid["Inès Nouvelle"] in ids_nbp, "")
    verifier("nombre de parrainages : cote sous le seuil de 10 % écartée", cid["Kévin Faible"] not in ids_nbp, "")
    verifier("nouvelle déclarée ajoutée aux 500 signatures", cid["Inès Nouvelle"] in [o["id"] for o in pari_de(ja, p_500)["options"]], "")
    # Gaël se retire pendant que les paris sont ouverts : il ne compte plus, quelle que soit la date du retrait.
    t = tableau(ta)
    for c in t["candidats"]:
        if c["nom"] == "Gaël Vert":
            c["statut"] = "retire"
            # Daté d'avant la fin des parrainages fictive utilisée plus bas.
            c["date_retrait"] = (MAINTENANT - timedelta(days=12)).strftime("%Y-%m-%d")
    enregistrer_tableau(ta, t["candidats"], t["scrutin"], "Gaël se retire", confirmer=True)
    code, r = appel("POST", "/api/jeu/parier", {"pari": p_500, "reponse": {"reponses": {cid["Gaël Vert"]: "non"}}}, jc)
    verifier("retiré : plus de réponse possible sur lui", code == 400 and "retiré" in r.get("message", ""), r)
    code, r = appel("POST", "/api/jeu/parier", {"pari": p_500, "reponse": {"reponses": {cid["Gaël Vert"]: "non", cid["Bruno Martin"]: "oui"}}}, jc)
    gardees = (pari_de(jc, p_500).get("monProno") or {}).get("reponse", {}).get("reponses", {})
    verifier("retiré : sa réponse est enlevée, les autres gardées", code == 200 and list(gardees) == [cid["Bruno Martin"]], gardees)
    clore(ta, p_500, "clôture des 500 signatures")
    clore(ta, p_nb, "clôture du nombre d'officiels")
    clore(ta, p_nbp, "clôture du nombre de parrainages")
    t = tableau(ta)
    s = t["scrutin"]
    s["liste_officielle"] = True
    code, r = appel("POST", "/api/jeu/admin/tableau", {"candidats": t["candidats"], "supprimes": [], "scrutin": s}, ta)
    verifier("liste cochée avec des « Déclaré » : refusée", r.get("ok") is False and r.get("erreurs"), r)
    parr = {"Ana Durand": 720, "Bruno Martin": 690, "Céline Petit": 610, "David Roux": 560, "Emma Blanc": 530, "Farid Noir": 505, "Gaël Vert": 310}
    for c in t["candidats"]:
        if c["nom"] in parr:
            c["parrainages"] = parr[c["nom"]]
            if c["statut"] != "retire":
                c["statut"] = "officiel" if parr[c["nom"]] >= 500 else "non_retenu"
        elif c["statut"] in ("declare", "pressenti"):
            c["statut"] = "non_retenu"
    enregistrer_tableau(ta, t["candidats"], s, "liste officielle publiée (6 officiels)")
    vue_a = pari_de(ja, p_500)
    verifier("500 signatures résolu, points d'Alice > 0", vue_a["etat"] == "resolu" and vue_a["monProno"]["points"] > 0, vue_a["monProno"])
    verifier("500 signatures : le retiré ne compte pas (Alice : oui Ana seul, 11 points)", vue_a["monProno"]["points"] == 11 and cid["Gaël Vert"] in vue_a["resultat"].get("retires", []), (vue_a["monProno"], vue_a.get("resultat")))
    vue_a = pari_de(ja, p_nbp)
    verifier("nombre de parrainages : Ana pile, Gaël ignoré = 100 + 200", vue_a["etat"] == "resolu" and vue_a["monProno"]["points"] == 300, vue_a["monProno"])
    vue_b = pari_de(jb, p_nbp)
    verifier("nombre de parrainages : seulement un retiré = 0 point", vue_b["monProno"]["points"] == 0, vue_b["monProno"])
    # Retrait après la fin des parrainages : le résultat des parrainages ne bouge plus.
    cal = etat(ta)["calendrier"]["dates"]
    tot = dict(cal, cloture_parrainages=iso(MAINTENANT - timedelta(days=20)), decret=iso(MAINTENANT - timedelta(days=15)), fin_parrainages=iso(MAINTENANT - timedelta(days=10)))
    code, r = appel("POST", "/api/jeu/admin/calendrier", {"dates": tot, "estimees": {}}, ta)
    verifier("calendrier : fin des parrainages passée", code == 200, r)
    t = tableau(ta)
    for c in t["candidats"]:
        if c["nom"] == "Farid Noir":
            c["statut"] = "retire"
            c["date_retrait"] = AUJOURDHUI
    enregistrer_tableau(ta, t["candidats"], t["scrutin"], "Farid, officiel, se retire après la fin des parrainages", confirmer=True)
    vue_a = pari_de(ja, p_500)
    verifier("retrait après la fin des parrainages : toujours officiel aux 500 signatures", cid["Farid Noir"] in vue_a["resultat"]["oui"] and vue_a["monProno"]["points"] == 11, vue_a.get("resultat"))
    verifier("retrait après la fin des parrainages : toujours 6 officiels", pari_de(ja, p_nb)["monProno"]["points"] == 100, "")
    t = tableau(ta)
    for c in t["candidats"]:
        if c["nom"] == "Farid Noir":
            c["statut"] = "officiel"
            c["date_retrait"] = None
    enregistrer_tableau(ta, t["candidats"], t["scrutin"], "Farid redevient officiel", confirmer=True)
    code, r = appel("POST", "/api/jeu/admin/calendrier", {"defaut": True}, ta)
    verifier("calendrier : retour aux dates par défaut", code == 200, r)

    vue_a = pari_de(ja, p_nb)
    verifier("nombre d'officiels : 6 juste = 100 points", vue_a["monProno"]["points"] == 100, vue_a["monProno"])
    vue_b = pari_de(jb, p_nb)
    verifier("nombre d'officiels : 9 (écart 3) = 70 points", vue_b["monProno"]["points"] == 70, vue_b["monProno"])

    # ------------------------------------------------------------------
    etape("5. 1er tour")
    p_pod = creer_pari(ta, "Podium du 1er tour", "classement", "premier_tour", {"lien": "podium_t1", "places": 3})
    p_sc1 = creer_pari(ta, "Scores du 1er tour", "scores", "premier_tour", {"lien": "scores_t1", "pente": 10})
    p_abs = creer_pari(ta, "Abstention au 1er tour", "estimation", "premier_tour", {"lien": "abstention_t1", "pente": 10})
    p_vote = creer_pari(ta, "Mon vote au 1er tour", "vote", "premier_tour", {"lien": "vote_t1"})
    pod = pari_de(ja, p_pod)
    verifier("podium : 6 officiels avec cotes", len(pod["options"]) == 6 and all(o["pct"] for o in pod["options"]), [(o["label"], o["pct"]) for o in pod["options"]])
    parier(ja, p_pod, {"ordre": [cid["Ana Durand"], cid["Bruno Martin"], cid["Céline Petit"]]}, "Alice : podium dans l'ordre")
    parier(jb, p_pod, {"ordre": [cid["Bruno Martin"], cid["Ana Durand"], cid["David Roux"]]}, "Bob : autre podium")
    sc_opts = pari_de(ja, p_sc1)["options"]
    vrais = {"Ana Durand": 29, "Bruno Martin": 25, "Céline Petit": 16, "David Roux": 12, "Emma Blanc": 10, "Farid Noir": 8}
    parier(ja, p_sc1, {"valeurs": {o["id"]: vrais.get(o["label"], 0) + 1 for o in sc_opts}}, "Alice : scores à 1 point près")
    parier(ja, p_abs, {"valeur": 25}, "Alice : abstention 25 %")
    parier(jb, p_vote, {"vais": cid["Ana Durand"]}, "Bob : mon vote")
    code, r = appel("POST", "/api/jeu/duel", {"pari": p_vote, "adversaire": ids["Alice"]}, jb)
    verifier("pas de duel sur « Mon vote »", code == 400, r)
    for p in (p_pod, p_sc1, p_abs, p_vote):
        clore(ta, p, "clôture d'un pari du 1er tour")
    vue_a = pari_de(ja, p_vote)
    verifier("« Mon vote » clos mais pas encore dévoilé", not vue_a.get("devoile"), vue_a.get("devoile"))
    t = tableau(ta)
    s = t["scrutin"]
    s["resultats_t1"] = True
    s["t1"] = {"abstention": 26, "blanc": 1.5}
    for c in t["candidats"]:
        if c["nom"] in vrais:
            c["score_t1"] = vrais[c["nom"]]
    enregistrer_tableau(ta, t["candidats"], s, "résultats du 1er tour saisis et cochés")
    vue_a = pari_de(ja, p_pod)
    verifier("podium résolu, Alice marque des points", vue_a["etat"] == "resolu" and vue_a["monProno"]["points"] > 0, vue_a["monProno"])
    vue_a = pari_de(ja, p_sc1)
    verifier("scores à 1 point près = 90 points", vue_a["monProno"]["points"] == 90, vue_a["monProno"])
    vue_a = pari_de(ja, p_abs)
    verifier("abstention 25 pour 26 = 90 points", vue_a["monProno"]["points"] == 90, vue_a["monProno"])
    verifier("« Mon vote » dévoilé au résultat", pari_de(ja, p_vote).get("devoile"), "")

    # ------------------------------------------------------------------
    etape("6. 2nd tour")
    corps = {"titre": "Qui sera élu ?", "description": "", "type": "choix", "phase": "second_tour", "ouverture": iso(MAINTENANT - timedelta(days=2)),
             "cloture": iso(MAINTENANT + timedelta(days=5)), "coef": 1, "statut": "publie", "config": {"lien": "elu"}, "options": []}
    code, r = appel("POST", "/api/jeu/admin/pari", corps, ta)
    verifier("élu non publiable sans sondages du 2nd tour (message clair)", code == 400 and "pas de cote" in r.get("message", ""), r)
    t = tableau(ta)
    for c in t["candidats"]:
        if c["nom"] == "Ana Durand":
            c["intention_t2"] = 52
        if c["nom"] == "Bruno Martin":
            c["intention_t2"] = 48
    enregistrer_tableau(ta, t["candidats"], t["scrutin"], "sondages du 2nd tour saisis")
    p_elu = creer_pari(ta, "Qui sera élu ?", "choix", "second_tour", {"lien": "elu"})
    elu_opts = pari_de(ja, p_elu)["options"]
    verifier("finalistes : Ana et Bruno, avec cotes", sorted(o["label"] for o in elu_opts) == ["Ana Durand", "Bruno Martin"] and all(o["pct"] for o in elu_opts),
             [(o["label"], o["pct"]) for o in elu_opts])
    parier(ja, p_elu, {"option": cid["Bruno Martin"]}, "Alice : Bruno élu")
    parier(jb, p_elu, {"option": cid["Ana Durand"]}, "Bob : Ana élue")
    code, r = appel("POST", "/api/jeu/duel", {"pari": p_elu, "adversaire": ids["Alice"]}, jb)
    verifier("Bob défie Alice sur l'élu", code == 200, r)
    clore(ta, p_elu, "clôture de l'élu")
    t = tableau(ta)
    s = t["scrutin"]
    s["resultats_t2"] = True
    s["t2"] = {"abstention": 28, "blanc": 4}
    for c in t["candidats"]:
        if c["nom"] == "Ana Durand":
            c["score_t2"] = 53
        if c["nom"] == "Bruno Martin":
            c["score_t2"] = 47
    enregistrer_tableau(ta, t["candidats"], s, "résultats du 2nd tour")
    vue_b = pari_de(jb, p_elu)
    verifier("élu résolu : Bob gagne", vue_b["etat"] == "resolu" and vue_b["monProno"]["points"] > 0, vue_b["monProno"])

    # ------------------------------------------------------------------
    etape("7. Duels et classement")
    code, r = appel("POST", "/api/jeu/admin/regles-duels", {"gain": 25, "perte": 10}, ta)
    verifier("règles des duels : +25 / −10", code == 200, r)
    code, cl = appel("GET", "/api/jeu/classement", jeton=ja)
    pts = {j["pseudo"]: j["points"] for j in cl["joueurs"]}
    somme = {}
    for pseudo, jeton in (("Alice", ja), ("Bob", jb), ("Chloé", jc)):
        somme[pseudo] = sum((p["monProno"] or {}).get("points", 0) for p in etat(jeton)["paris"] if p["statut"] == "resolu")
    # Duel 1 (une) : Alice 50 contre Bob 0 -> Alice +25, Bob -10. Duel 2 (élu) : Bob gagne -> Bob +25, Alice -10.
    verifier("classement = points des paris + duels", pts["Alice"] == somme["Alice"] + 25 - 10 and pts["Bob"] == somme["Bob"] - 10 + 25,
             (pts, somme))
    verifier("bilan des duels d'Alice : 1 gagné, 1 perdu", cl["duels"][ids["Alice"]]["gagnes"] == 1 and cl["duels"][ids["Alice"]]["perdus"] == 1, cl["duels"][ids["Alice"]])
    verifier("trophées calculés", len(cl.get("trophees", [])) > 5, len(cl.get("trophees", [])))
    riv = cl["duels"][ids["Alice"]].get("rival") or {}
    verifier("rivalité d'Alice : Bob, 2 duels, 1–1", riv.get("id") == ids["Bob"] and riv.get("duels") == 2 and riv.get("gagnes") == 1 and riv.get("perdus") == 1, riv)
    code, r = appel("POST", "/api/jeu/admin/mails-recap", {}, ta)
    verifier("récapitulatif préparé pour les joueurs qui ont des nouvelles de leurs duels", code == 200 and r.get("prepares", 0) >= 2, r.get("prepares"))

    # ------------------------------------------------------------------
    etape("8. Corrections de l'admin")
    p = pari_de(ta, p_main)
    corps = {k: p[k] for k in ("id", "titre", "description", "type", "phase", "ouverture", "cloture", "coef", "statut", "config")}
    corps["options"] = [dict(o) for o in p["options"]]
    corps["coef"] = 2
    code, r = appel("POST", "/api/jeu/admin/pari", corps, ta)
    verifier("barème modifié : confirmation demandée", r.get("ok") is False and r.get("aConfirmer"), r)
    code, r = appel("POST", "/api/jeu/admin/pari", dict(corps, forcer=True), ta)
    verifier("barème modifié après confirmation", code == 200 and r.get("ok"), r)
    verifier("points recalculés (×2 = 100)", pari_de(ja, p_main)["monProno"]["points"] == 100, pari_de(ja, p_main)["monProno"])
    code, r = appel("POST", "/api/jeu/admin/rouvrir", {"pari": p_main, "cloture": iso(MAINTENANT + timedelta(days=3))}, ta)
    verifier("pari rouvert", code == 200, r)
    vue_a = pari_de(ja, p_main)
    verifier("rouvert : ouvert, sans résultat, points à 0", vue_a["etat"] == "ouvert" and not vue_a.get("resultat") and vue_a["monProno"]["points"] == 0, vue_a)
    parier(ja, p_main, {"option": "x_a"}, "Alice change d'avis après réouverture")

    # ------------------------------------------------------------------
    etape("9. Pubs, médias, guildes")
    code, r = envoi_fichier("/api/jeu/admin/guilde-pub", {"id": g[1]}, PNG_1PX, "pub.png", "image/png", ta)
    verifier("pub envoyée pour la guilde d'Alice", code == 200, r)
    vue = etat(ja)
    verifier("Alice voit la pub de sa guilde (pubs ciblées par défaut)", len(vue["pubs"]) == 1 and not vue["moi"]["pubsGenerales"], vue["pubs"])
    verifier("Bob (autre guilde) ne la voit pas", len(etat(jb)["pubs"]) == 0, etat(jb)["pubs"])
    appel("POST", "/api/jeu/preferences-pubs", {"generales": True}, jb)
    verifier("Bob, pubs non ciblées : il voit toutes les pubs", len(etat(jb)["pubs"]) == 1, etat(jb)["pubs"])
    fichier = vue["pubs"][0]["fichier"]
    code, r = appel("POST", "/api/jeu/admin/guilde-pub-infos", {"id": g[1], "fichier": fichier, "lien": "pas-un-lien", "adresse": True, "bouton": True}, ta)
    verifier("lien de pub invalide refusé", code == 400, r)
    code, r = appel("POST", "/api/jeu/admin/guilde-pub-infos", {"id": g[1], "fichier": fichier, "lien": "https://example.org", "adresse": True, "bouton": True, "texte": "Je fonce"}, ta)
    pub = etat(ja)["pubs"][0]
    verifier("réglages de la pub enregistrés", code == 200 and pub["lien"] == "https://example.org" and pub["bouton"] and pub["texte"] == "Je fonce", pub)
    code, r = envoi_fichier("/api/jeu/admin/media-ajouter", {"cle": "affiche"}, PNG_1PX, "affiche.png", "image/png", ta)
    verifier("image d'accueil envoyée", code == 200, r)
    code, r = envoi_fichier("/api/jeu/admin/media-ajouter", {"cle": "gauche"}, PNG_1PX, "pas-un-son.png", "image/png", ta)
    verifier("image refusée comme son", code == 400, r)
    code, m = appel("GET", "/api/jeu/medias")
    verifier("image d'accueil publique", m.get("affiche"), m)
    code, r = appel("POST", "/api/jeu/admin/guilde-ajouter", {"nom": "Guilde nouvelle", "couleur": "#112233"}, ta)
    nouvelle = r.get("id")
    verifier("guilde créée", code == 200 and nouvelle, r)
    code, r = appel("POST", "/api/jeu/admin/guilde-supprimer", {"id": g[1], "vers": nouvelle}, ta)
    verifier("guilde d'Alice supprimée, joueurs transférés", code == 200 and r.get("transferes") == 2, r)
    verifier("Alice est dans la nouvelle guilde", etat(ja)["moi"]["guilde"] == nouvelle, etat(ja)["moi"])

    # ------------------------------------------------------------------
    if os.environ.get("FLOP_SANS_RAZ"):
        print("\nRemise à zéro sautée (FLOP_SANS_RAZ) : les données restent pour une vérification à l'écran.")
        print("%d échec(s)" % len(ECHECS) if ECHECS else "Tout est OK.")
        sys.exit(1 if ECHECS else 0)

    etape("10. Remise à zéro")
    code, r = appel("POST", "/api/jeu/admin/remise-a-zero", {"confirmation": "EFFACER"}, ta)
    verifier("remise à zéro", code == 200 and r.get("pronos", 0) > 0, r)
    code, cl = appel("GET", "/api/jeu/classement", jeton=ja)
    verifier("après remise à zéro : tout le monde à 0", all(j["points"] == 0 for j in cl["joueurs"]), [(j["pseudo"], j["points"]) for j in cl["joueurs"]])
    verifier("cases d'avancement décochées", not any(tableau(ta)["scrutin"].get(k) for k in ("liste_officielle", "resultats_t1", "resultats_t2")), "")

    print()
    print("%d échec(s)" % len(ECHECS) if ECHECS else "Tout est OK.")
    sys.exit(1 if ECHECS else 0)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Scénario de test de bout en bout des routes du jeu.

À lancer UNIQUEMENT sur une instance locale vierge (base vide) : le script crée des comptes,
un pari, des paris de joueurs, puis fait une remise à zéro. Il refuse de tourner si un compte existe déjà.

Python 3, bibliothèque standard seulement. Voir tests/LISEZMOI.md.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

BASE = os.environ.get("FLOP_URL", "http://127.0.0.1:8090").rstrip("/")
MDP = os.environ.get("FLOP_MDP_TEST", "motdepasse-de-test")
OUVREUR = urllib.request.build_opener(urllib.request.ProxyHandler({}))
ECHECS = []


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


def verifier(nom, condition, detail=""):
    print(("OK    " if condition else "ECHEC ") + nom + ("" if condition else "  " + str(detail)[:300]))
    if not condition:
        ECHECS.append(nom)


def connexion(email):
    code, r = appel("POST", "/api/collections/users/auth-with-password", {"identity": email, "password": MDP})
    if code != 200:
        sys.exit("Connexion impossible pour " + email + " : " + str(r))
    return r["token"]


def iso(dt):
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def acc_admin_id(jeton):
    code, e = appel("GET", "/api/jeu/etat", jeton=jeton)
    return e["moi"]["id"]


def main():
    code, acc = appel("GET", "/api/jeu/accueil")
    if code != 200:
        sys.exit("Serveur injoignable sur " + BASE)
    if not acc.get("premierCompte"):
        sys.exit("La base contient déjà des comptes : ce script ne tourne que sur une instance vierge.")
    guilde = acc["guildes"][0]["id"]

    # Comptes : le premier inscrit devient admin, les suivants ont besoin d'un code d'invitation.
    code, r = appel("POST", "/api/jeu/inscription", {"email": "admin@test.local", "pseudo": "Admin test", "motDePasse": MDP, "guilde": guilde})
    verifier("premier compte = admin", code == 200 and r.get("admin") is True, r)
    ta = connexion("admin@test.local")
    code, r = appel("POST", "/api/jeu/admin/invitation", {"utilisations_max": 1, "note": "test"}, ta)
    verifier("création d'invitation", code == 200 and r.get("code"), r)
    invitation = r.get("code")
    code, r = appel("POST", "/api/jeu/inscription", {"email": "joueur@test.local", "pseudo": "Joueur test", "motDePasse": MDP, "guilde": guilde, "code": invitation})
    verifier("inscription avec invitation", code == 200 and r.get("admin") is False, r)
    code, r = appel("POST", "/api/jeu/inscription", {"email": "autre@test.local", "pseudo": "Autre test", "motDePasse": MDP, "guilde": guilde, "code": invitation})
    verifier("invitation épuisée refusée", code == 400, r)
    tj = connexion("joueur@test.local")

    # Un joueur n'a pas accès à l'admin.
    code, r = appel("GET", "/api/jeu/admin/tableau", jeton=tj)
    verifier("admin interdit aux joueurs", code in (401, 403), r)

    # Pari non relié, ouvert maintenant.
    maintenant = datetime.now(timezone.utc)
    pari = {
        "titre": "Pari de test", "description": "", "type": "choix", "phase": "campagne",
        "ouverture": iso(maintenant - timedelta(minutes=5)), "cloture": iso(maintenant + timedelta(hours=1)),
        "coef": 1, "statut": "publie", "config": {},
        "options": [{"id": "x_a", "label": "A", "pct": 40}, {"id": "x_b", "label": "B", "pct": 60}],
    }
    code, r = appel("POST", "/api/jeu/admin/pari", pari, ta)
    verifier("création d'un pari", code == 200 and r.get("id"), r)
    pid = r.get("id")

    code, r = appel("POST", "/api/jeu/parier", {"pari": pid, "reponse": {"option": "x_b"}}, tj)
    verifier("pari d'un joueur", code == 200, r)
    code, r = appel("POST", "/api/jeu/parier", {"pari": pid, "reponse": {"option": "x_a"}}, tj)
    verifier("changement d'avis", code == 200, r)
    code, r = appel("POST", "/api/jeu/duel", {"pari": pid, "adversaire": acc_admin_id(ta)}, tj)
    verifier("duel refusé contre un joueur qui n'a pas parié", code == 400 and "pas encore parié" in r.get("message", ""), r)
    code, r = appel("POST", "/api/jeu/parier", {"pari": pid, "reponse": {"option": "x_inconnu"}}, tj)
    verifier("réponse hors liste refusée", code == 400, r)

    code, r = appel("POST", "/api/jeu/admin/resoudre", {"pari": pid, "resultat": {"option": "x_a"}}, ta)
    verifier("résultat refusé avant la clôture", code == 400, r)
    code, r = appel("POST", "/api/jeu/admin/clore", {"pari": pid}, ta)
    verifier("clôture anticipée", code == 200, r)
    time.sleep(1)
    code, r = appel("POST", "/api/jeu/parier", {"pari": pid, "reponse": {"option": "x_b"}}, tj)
    verifier("pari refusé après clôture", code == 400, r)
    code, r = appel("POST", "/api/jeu/admin/resoudre", {"pari": pid, "resultat": {"option": "x_a"}}, ta)
    verifier("saisie du résultat", code == 200, r)

    code, e = appel("GET", "/api/jeu/etat", jeton=tj)
    p = next((x for x in e.get("paris", []) if x["id"] == pid), None)
    pts = p and p.get("monProno") and p["monProno"]["points"]
    verifier("points : 1000 / 40 % = 25", pts == 25, pts)

    # Nettoyage des tests.
    code, r = appel("POST", "/api/jeu/admin/supprimer-pari", {"pari": pid}, ta)
    verifier("suppression refusée sans confirmation", code == 400, r)
    code, r = appel("POST", "/api/jeu/admin/effacer-pronos", {"pari": pid}, ta)
    verifier("effacer les paris des joueurs", code == 200 and r.get("pronos") == 1, r)
    code, e = appel("GET", "/api/jeu/etat", jeton=ta)
    p = next((x for x in e.get("paris", []) if x["id"] == pid), None)
    verifier("pari revenu en brouillon, vierge", p and p["statut"] == "brouillon" and p["nbParieurs"] == 0 and not p.get("resultat"), p)
    code, r = appel("POST", "/api/jeu/admin/remise-a-zero", {"confirmation": "non"}, ta)
    verifier("remise à zéro refusée sans EFFACER", code == 400, r)
    code, r = appel("POST", "/api/jeu/admin/remise-a-zero", {"confirmation": "EFFACER"}, ta)
    verifier("remise à zéro", code == 200, r)
    code, r = appel("POST", "/api/jeu/admin/supprimer-pari", {"pari": pid, "forcer": True}, ta)
    verifier("suppression du pari", code == 200, r)

    # Tableau des candidats : lecture et enregistrement sans changement.
    code, t = appel("GET", "/api/jeu/admin/tableau", jeton=ta)
    verifier("lecture du tableau", code == 200 and "candidats" in t, t)
    code, r = appel("POST", "/api/jeu/admin/tableau", {"candidats": t.get("candidats", []), "supprimes": [], "scrutin": t.get("scrutin", {})}, ta)
    verifier("enregistrement du tableau", code == 200 and r.get("ok") is not False, r)
    s = dict(t.get("scrutin", {}))
    s["resultats_t2"] = True
    code, r = appel("POST", "/api/jeu/admin/tableau", {"candidats": t.get("candidats", []), "supprimes": [], "scrutin": s}, ta)
    verifier("contrôle : 2nd tour coché sans 1er tour refusé", r.get("ok") is False and r.get("erreurs"), r)

    # Médias : liste publique, emplacement inconnu refusé.
    code, r = appel("GET", "/api/jeu/medias")
    verifier("liste publique des médias", code == 200 and "bords" in r and "musique" in r and "affiche" in r, r)
    code, r = appel("POST", "/api/jeu/admin/media-supprimer", {"cle": "inconnu", "fichier": "x"}, ta)
    verifier("emplacement de média inconnu refusé", code == 400, r)

    # Préférence publicitaire et guildes.
    code, r = appel("POST", "/api/jeu/preferences-pubs", {"generales": True}, tj)
    code, e = appel("GET", "/api/jeu/etat", jeton=tj)
    verifier("préférence pubs enregistrée", e.get("moi", {}).get("pubsGenerales") is True, e.get("moi"))
    code, r = appel("POST", "/api/jeu/admin/guilde-ajouter", {"nom": "Guilde de test", "couleur": "#123456"}, ta)
    verifier("création de guilde", code == 200 and r.get("id"), r)
    nouvelle = r.get("id")
    code, r = appel("POST", "/api/jeu/admin/guilde-supprimer", {"id": guilde}, ta)
    verifier("suppression refusée sans guilde d'accueil", code == 400, r)
    code, r = appel("POST", "/api/jeu/admin/guilde-supprimer", {"id": guilde, "vers": nouvelle}, ta)
    verifier("suppression avec transfert des joueurs", code == 200 and r.get("transferes") == 2, r)

    # Calendrier de l'élection : public, dates dans l'ordre, retour aux dates par défaut.
    code, r = appel("GET", "/api/jeu/accueil")
    cal = r.get("calendrier") or {}
    verifier("calendrier public", code == 200 and len(cal.get("dates", {})) == 7, r)
    dates = dict(cal.get("dates", {}))
    desordre = dict(dates, decret=dates.get("debut_campagne"))
    code, r = appel("POST", "/api/jeu/admin/calendrier", {"dates": desordre, "estimees": {}}, ta)
    verifier("calendrier : dates dans le désordre refusées", code == 400, r)
    code, r = appel("POST", "/api/jeu/admin/calendrier", {"dates": dates, "estimees": {}}, tj)
    verifier("calendrier : réservé à l'admin", code in (401, 403), r)
    nouvelles = dict(dates, decret="2027-01-31T23:00:00.000Z")
    code, r = appel("POST", "/api/jeu/admin/calendrier", {"dates": nouvelles, "estimees": {"decret": True}}, ta)
    code, e = appel("GET", "/api/jeu/etat", jeton=tj)
    verifier("calendrier enregistré", e.get("calendrier", {}).get("dates", {}).get("decret") == "2027-01-31T23:00:00.000Z", e.get("calendrier"))
    code, r = appel("POST", "/api/jeu/admin/calendrier", {"defaut": True}, ta)
    verifier("calendrier : retour aux dates par défaut", code == 200 and r["calendrier"]["parDefaut"] and r["calendrier"]["dates"] == dates, r)

    # Joueur mis hors calcul de sa guilde : il ne compte plus dans la moyenne, il reste au classement général.
    code, cl = appel("GET", "/api/jeu/classement", jeton=ta)
    jt = next(j for j in cl["joueurs"] if j["pseudo"] == "Joueur test")
    id_joueur, sa_guilde = jt["id"], jt["guilde"]
    g0 = next(g for g in cl["guildes"] if g["id"] == sa_guilde)
    code, r = appel("POST", "/api/jeu/admin/hors-guilde", {"id": id_joueur, "hors": True}, ta)
    verifier("joueur mis hors calcul de sa guilde", code == 200 and r.get("horsGuilde") is True, r)
    code, cl = appel("GET", "/api/jeu/classement", jeton=ta)
    g1 = next(g for g in cl["guildes"] if g["id"] == sa_guilde)
    verifier("hors calcul : un membre de moins, compté à part", g1["membres"] == g0["membres"] - 1 and g1["horsCalcul"] == 1, (g0, g1))
    verifier("hors calcul : toujours au classement général", any(j["id"] == id_joueur for j in cl["joueurs"]), "")
    code, r = appel("POST", "/api/jeu/admin/hors-guilde", {"id": id_joueur, "hors": False}, ta)
    code, r = appel("POST", "/api/jeu/admin/hors-guilde", {"id": id_joueur, "hors": True}, tj)
    verifier("hors calcul : réservé à l'admin", code in (401, 403), r)

    # Pari non relié « à l'événement » : réglage gardé ; ignoré sur un pari relié, qui a sa propre règle.
    code, r = appel("POST", "/api/jeu/admin/pari", dict(pari, titre="Pari à l'événement", config={"a_evenement": "1"}), ta)
    p_evt = r.get("id")
    code, e = appel("GET", "/api/jeu/etat", jeton=ta)
    pp = next((x for x in e.get("paris", []) if x["id"] == p_evt), {})
    verifier("pari non relié à l'événement : réglage enregistré", pp.get("config", {}).get("a_evenement") is True, pp.get("config"))
    code, r = appel("POST", "/api/jeu/admin/relancer", {"pari": p_evt}, ta)
    verifier("pari non relié à l'événement : pas de nouvelle manche", code == 400, r)
    appel("POST", "/api/jeu/admin/supprimer-pari", {"pari": p_evt, "forcer": True}, ta)

    # « Le prochain qui se désiste » : cotes à l'inverse des sondages, qui suivent le tableau même après un pari.
    maintenant = datetime.now(timezone.utc)
    desist = {"titre": "Désistement de test", "description": "", "type": "choix", "phase": "campagne",
              "ouverture": iso(maintenant - timedelta(days=2)), "cloture": iso(maintenant + timedelta(days=5)),
              "coef": 1, "statut": "publie", "config": {"lien": "desistement"}, "options": []}
    code, r = appel("POST", "/api/jeu/admin/pari", desist, ta)
    pd = r.get("id")
    code, e = appel("GET", "/api/jeu/etat", jeton=tj)
    pp = next((x for x in e.get("paris", []) if x["id"] == pd), {})
    t = appel("GET", "/api/jeu/admin/tableau", jeton=ta)[1]
    intention = {c["id"]: c.get("intention_t1") for c in t["candidats"]}
    attendu = lambda x: min(99, max(1, round(25 * 5 ** (-(x or 0) / 15), 1)))
    cotes_ok = all(abs(o["pct"] - (20 if o["id"] == "x_personne" else attendu(intention.get(o["id"])))) < 0.051 for o in pp.get("options", []))
    verifier("désistement : cotes 25 % × 5^(−intention ÷ 15), Personne à 20 %", code == 200 and pp.get("options") and cotes_ok and "points_fixes" not in pp.get("config", {}), pp.get("config"))
    choix_d = next(o for o in pp["options"] if o["id"] != "x_personne")
    appel("POST", "/api/jeu/parier", {"pari": pd, "reponse": {"option": choix_d["id"]}}, tj)
    for c in t["candidats"]:
        if c["id"] == choix_d["id"]: c["intention_t1"] = 15
    code, r = appel("POST", "/api/jeu/admin/tableau", {"candidats": t["candidats"], "supprimes": [], "scrutin": t.get("scrutin", {})}, ta)
    code, e = appel("GET", "/api/jeu/etat", jeton=tj)
    pp = next((x for x in e.get("paris", []) if x["id"] == pd), {})
    verifier("désistement : la cote suit le tableau après un pari (15 % → 5 %)", next(o["pct"] for o in pp["options"] if o["id"] == choix_d["id"]) == 5, [o for o in pp["options"] if o["id"] == choix_d["id"]])
    for c in t["candidats"]:
        if c["id"] == choix_d["id"]: c["intention_t1"] = intention.get(c["id"])
    appel("POST", "/api/jeu/admin/tableau", {"candidats": t["candidats"], "supprimes": [], "scrutin": t.get("scrutin", {})}, ta)
    appel("POST", "/api/jeu/admin/supprimer-pari", {"pari": pd, "forcer": True}, ta)

    # « Les ralliements » : retrait juste = points de la cote du candidat (même cote que le désistement).
    maintenant = datetime.now(timezone.utc)
    ral = {"titre": "Ralliements de test", "description": "", "type": "ralliements", "phase": "campagne",
           "ouverture": iso(maintenant - timedelta(days=2)), "cloture": iso(maintenant + timedelta(days=5)),
           "coef": 1, "statut": "publie", "config": {"lien": "ralliements", "pts_reste": 2, "pts_retrait": 40, "pts_ralliement": 40, "bonus_rallie": 60}, "options": []}
    code, r = appel("POST", "/api/jeu/admin/pari", ral, ta)
    pr_id = r.get("id")
    t = appel("GET", "/api/jeu/admin/tableau", jeton=ta)[1]
    origine = [dict(c) for c in t["candidats"]]
    code, e = appel("GET", "/api/jeu/etat", jeton=tj)
    pp = next((x for x in e.get("paris", []) if x["id"] == pr_id), {})
    cible_r = pp["options"][0]["id"]
    for c in t["candidats"]:
        if c["id"] == cible_r: c["intention_t1"] = 15
    appel("POST", "/api/jeu/admin/tableau", {"candidats": t["candidats"], "supprimes": [], "scrutin": t.get("scrutin", {})}, ta)
    code, e = appel("GET", "/api/jeu/etat", jeton=tj)
    pp = next((x for x in e.get("paris", []) if x["id"] == pr_id), {})
    verifier("ralliements : cote du candidat à 15 % = 5 %", next(o["pct"] for o in pp["options"] if o["id"] == cible_r) == 5, pp["options"][:2])
    code, r = appel("POST", "/api/jeu/parier", {"pari": pr_id, "reponse": {"choix": {cible_r: "retrait"}}}, tj)
    verifier("ralliements : pari du joueur", code == 200, r)
    for c in t["candidats"]:
        if c["id"] == cible_r: c["date_retrait"] = datetime.now(timezone(timedelta(hours=1))).strftime("%Y-%m-%d")
    appel("POST", "/api/jeu/admin/tableau", {"candidats": t["candidats"], "supprimes": [], "scrutin": t.get("scrutin", {}), "confirmer": True}, ta)
    time.sleep(1)
    appel("POST", "/api/jeu/admin/clore", {"pari": pr_id}, ta)
    code, e = appel("GET", "/api/jeu/etat", jeton=tj)
    pp = next((x for x in e.get("paris", []) if x["id"] == pr_id), {})
    verifier("ralliements : retrait juste = points de la cote (200)", pp.get("etat") == "resolu" and (pp.get("monProno") or {}).get("points") == 200, (pp.get("etat"), pp.get("monProno")))
    appel("POST", "/api/jeu/admin/supprimer-pari", {"pari": pr_id, "forcer": True}, ta)
    appel("POST", "/api/jeu/admin/tableau", {"candidats": origine, "supprimes": [], "scrutin": t.get("scrutin", {})}, ta)

    # Journal des réponses et nouvelle manche, sur « Le prochain entarté » (résultat saisi à la main).
    maintenant = datetime.now(timezone.utc)
    entarte = {"titre": "Entartage de test", "description": "", "type": "choix", "phase": "campagne",
               "ouverture": iso(maintenant - timedelta(days=2)), "cloture": iso(maintenant + timedelta(days=5)),
               "coef": 1, "statut": "publie", "config": {"lien": "entartage", "points_fixes": 100}, "options": []}
    code, r = appel("POST", "/api/jeu/admin/pari", entarte, ta)
    verifier("entartage : création", code == 200 and r.get("id"), r)
    pe = r.get("id")
    code, e = appel("GET", "/api/jeu/etat", jeton=ta)
    pp = next((x for x in e.get("paris", []) if x["id"] == pe), {})
    o1, o2, o3 = [o["id"] for o in pp.get("options", [])[:3]]
    verifier("entartage : noms venus du tableau", len(pp.get("options", [])) >= 3, pp.get("options"))
    appel("POST", "/api/jeu/parier", {"pari": pe, "reponse": {"option": o1}}, ta)
    time.sleep(1.5)
    date_clo = iso(datetime.now(timezone.utc))
    time.sleep(1.5)
    appel("POST", "/api/jeu/parier", {"pari": pe, "reponse": {"option": o2}}, tj)
    appel("POST", "/api/jeu/parier", {"pari": pe, "reponse": {"option": o3}}, ta)
    code, r = appel("POST", "/api/jeu/admin/clore", {"pari": pe, "date": date_clo}, ta)
    verifier("entartage : clôture anticipée dans le passé, deux réponses tardives rembobinées", code == 200 and r.get("rembobines") == 2, r)
    code, j = appel("GET", "/api/jeu/admin/journal?pari=" + pe, jeton=ta)
    statuts = {x["pseudo"]: [y["statut"] for y in x["reponses"]] for x in j.get("joueurs", [])}
    verifier("journal : admin = compte puis après la clôture", statuts.get("Admin test") == ["compte", "apres"], statuts)
    verifier("journal : joueur = après la clôture seulement", statuts.get("Joueur test") == ["apres"], statuts)
    code, r = appel("GET", "/api/jeu/admin/journal?pari=" + pe, jeton=tj)
    verifier("journal interdit aux joueurs", code in (401, 403), r)
    code, e = appel("GET", "/api/jeu/etat", jeton=tj)
    pp = next((x for x in e.get("paris", []) if x["id"] == pe), {})
    verifier("historique du joueur dans l'état, sans prono retenu", [y["statut"] for y in pp.get("monHistorique", [])] == ["apres"] and not pp.get("monProno"), pp.get("monHistorique"))
    # Clôture repoussée après les réponses tardives : elles comptent de nouveau, comme l'indique le journal ;
    # puis ramenée à sa date : elles sont de nouveau écartées.
    time.sleep(3)
    corps = dict(entarte, id=pe, forcer=True, options=pp.get("options") or [], cloture=iso(datetime.now(timezone.utc) - timedelta(seconds=1)))
    code, r = appel("POST", "/api/jeu/admin/pari", corps, ta)
    code, e = appel("GET", "/api/jeu/etat", jeton=tj)
    pp2 = next((x for x in e.get("paris", []) if x["id"] == pe), {})
    verifier("clôture repoussée : réponse tardive rétablie", code == 200 and (pp2.get("monProno") or {}).get("reponse", {}).get("option") == o2 and [y["statut"] for y in pp2.get("monHistorique", [])] == ["compte"], (code, r.get("message"), pp2.get("monProno"), pp2.get("monHistorique")))
    code, r = appel("POST", "/api/jeu/admin/pari", dict(corps, cloture=date_clo), ta)
    code, e = appel("GET", "/api/jeu/etat", jeton=tj)
    pp2 = next((x for x in e.get("paris", []) if x["id"] == pe), {})
    verifier("clôture ramenée : réponse tardive de nouveau écartée", code == 200 and not pp2.get("monProno") and [y["statut"] for y in pp2.get("monHistorique", [])] == ["apres"], (code, r.get("message"), pp2.get("monProno")))
    code, r = appel("POST", "/api/jeu/admin/relancer", {"pari": pe}, ta)
    verifier("relance refusée avant le résultat", code == 400, r)
    code, r = appel("POST", "/api/jeu/admin/resoudre", {"pari": pe, "resultat": {"option": o2}}, ta)
    verifier("entartage : saisie du résultat", code == 200, r)
    # Le Malhonnête : un pari tardif chacun ; le joueur passe devant, sa réponse tardive était la bonne.
    code, cl = appel("GET", "/api/jeu/classement", jeton=tj)
    tr = next((x for x in cl.get("trophees", []) if x["cle"] == "tricheur"), {})
    verifier("trophée du Malhonnête : départage par la réponse tardive juste", [g["pseudo"] for g in tr.get("gagnants", [])] == ["Joueur test"] and tr.get("valeur") == 1, tr)
    code, r = appel("POST", "/api/jeu/admin/relancer", {"pari": pe}, tj)
    verifier("relance interdite aux joueurs", code in (401, 403), r)
    code, r = appel("POST", "/api/jeu/admin/relancer", {"pari": pe}, ta)
    verifier("relance : brouillon créé, réponse gagnante reprise (entartage)", code == 200 and r.get("repris") == 1 and r.get("aRefaire") == 0, r)
    p2 = r.get("id")
    code, e = appel("GET", "/api/jeu/etat", jeton=ta)
    pp = next((x for x in e.get("paris", []) if x["id"] == p2), {})
    verifier("relance : 2e manche en brouillon, suite du pari source", pp.get("statut") == "brouillon" and pp.get("config", {}).get("manche") == 2 and pp.get("config", {}).get("suite_de") == pe and "(2e manche)" in pp.get("titre", ""), pp.get("config"))
    code, r = appel("POST", "/api/jeu/admin/relancer", {"pari": pe}, ta)
    verifier("relance : une seule manche suivante par pari", code == 400, r)
    for x in (p2, pe):
        appel("POST", "/api/jeu/admin/supprimer-pari", {"pari": x, "forcer": True}, ta)

    # Emails : préférences, annonce à la publication, récapitulatif, désabonnement.
    # L'envoi lui-même dépend du serveur SMTP réglé dans PocketBase : il n'est pas testé ici.
    code, e = appel("GET", "/api/jeu/etat", jeton=tj)
    verifier("emails : abonné par défaut", e["moi"].get("mailsRecap") is True and e["moi"].get("mailsNouveaux") is True, e["moi"])
    code, m0 = appel("GET", "/api/jeu/admin/mails", jeton=ta)
    verifier("emails : état de la file pour l'admin", code == 200 and "compte" in m0 and m0.get("prochainRecap"), m0)
    code, r = appel("GET", "/api/jeu/admin/mails", jeton=tj)
    verifier("emails : état de la file interdit aux joueurs", code in (401, 403), r)
    annonce = dict(pari, titre="Pari annoncé", statut="publie", prevenir=True, ouverture=iso(datetime.now(timezone.utc) - timedelta(minutes=1)),
                   cloture=iso(datetime.now(timezone.utc) + timedelta(days=2)))
    code, r = appel("POST", "/api/jeu/admin/pari", annonce, ta)
    verifier("emails : publication avec annonce", code == 200 and r.get("annonces", 0) >= 2, r)
    p_annonce = r.get("id")
    code, r = appel("POST", "/api/jeu/admin/pari", dict(annonce, titre="Second pari annoncé"), ta)
    code, m1 = appel("GET", "/api/jeu/admin/mails", jeton=ta)
    verifier("emails : deux annonces regroupées (un email par joueur)", m1["compte"]["attente"] == m0["compte"]["attente"] + r.get("annonces", -1), m1["compte"])
    code, r = appel("POST", "/api/jeu/admin/pari", dict(annonce, id=p_annonce, titre="Pari annoncé, corrigé"), ta)
    verifier("emails : pas de nouvelle annonce pour un pari déjà publié", code == 200 and r.get("annonces") == 0, r)
    code, r = appel("POST", "/api/jeu/preferences-mails", {"recap": False}, tj)
    verifier("emails : désabonnement du récapitulatif dans le profil", code == 200 and r.get("mailsRecap") is False and r.get("mailsNouveaux") is True, r)
    code, r = appel("POST", "/api/jeu/admin/mails-recap", {}, ta)
    verifier("emails : récapitulatif préparé pour l'admin seul (le joueur est désabonné)", code == 200 and r.get("prepares") == 1, r)
    code, r = appel("POST", "/api/jeu/preferences-mails", {"recap": True}, tj)
    code, r = appel("POST", "/api/jeu/desabonnement", {"jeton": "x" * 40, "type": "recap"})
    verifier("emails : lien de désabonnement inconnu refusé", code == 404, r)

    print()
    print("%d échec(s)" % len(ECHECS) if ECHECS else "Tout est OK.")
    sys.exit(1 if ECHECS else 0)


if __name__ == "__main__":
    main()

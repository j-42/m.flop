// Monsieur Flop : logique du jeu, partagée par toutes les routes de main.pb.js.
// Toutes les règles de calcul des points sont ici, et sont décrites dans la page « Règles » de l'application.

const TYPES = ["choix", "oui_non", "classement", "estimation", "vote", "scores", "nombres", "ralliements", "top"];
const PHASES = ["campagne", "parrainages", "premier_tour", "second_tour"];
const STATUTS_CANDIDAT = ["declare", "pressenti", "officiel", "non_retenu", "retire"];

// Duels, valeurs par défaut : points gagnés par le vainqueur, points perdus par le perdant.
// Réglables par l'admin (reglages, clé « duels »). Un joueur lance un seul duel par pari.
const BONUS_DUEL = 20;
const PERTE_DUEL = 0;
// Une réponse rapporte au plus ce nombre de points (avant coefficient) : au-delà, le classement
// se jouerait à la loterie sur les outsiders à 1 ou 2 %. Le plafond s'applique sous 3,4 % environ.
const PLAFOND_POINTS = 300;
// Écart toléré, en points de pourcentage, entre la somme des probabilités et 100 % (par place pour un classement).
const TOLERANCE_SOMME = 5;

// ---------- Outils ----------

function lireJSON(rec, champ, defaut) {
  const brut = rec.get(champ);
  if (brut === null || brut === undefined) return defaut;
  let texte = "";
  try {
    texte = toString(brut);
  } catch (err) {
    texte = "" + brut;
  }
  if (!texte || texte === "null") return defaut;
  try {
    return JSON.parse(texte);
  } catch (err) {
    return defaut;
  }
}

function dateMs(texte) {
  if (!texte) return 0;
  const ms = Date.parse(String(texte).replace(" ", "T"));
  return isNaN(ms) ? 0 : ms;
}

function versISO(texte) {
  const ms = dateMs(texte);
  return ms ? new Date(ms).toISOString() : "";
}

// Décalage de l'heure de Paris par rapport à UTC, en heures, à un instant donné (heure d'été européenne).
function decalageParis(ms) {
  const d = new Date(ms);
  const an = d.getUTCFullYear();
  const dernierDimanche = (mois) => {
    const fin = new Date(Date.UTC(an, mois + 1, 0, 1, 0, 0));
    return fin.getTime() - fin.getUTCDay() * 86400000;
  };
  return ms >= dernierDimanche(2) && ms < dernierDimanche(9) ? 2 : 1;
}

// « 2027-01-31 » : début de cette journée à Paris, en millisecondes.
function debutJourParis(jour) {
  if (!jour || !/^\d{4}-\d{2}-\d{2}$/.test(String(jour))) return 0;
  const k = String(jour).split("-").map(Number);
  const midiUTC = Date.UTC(k[0], k[1] - 1, k[2], 12, 0, 0);
  return Date.UTC(k[0], k[1] - 1, k[2], 0, 0, 0) - decalageParis(midiUTC) * 3600000;
}

// La date du jour à Paris, au format « 2027-01-31 ».
function aujourdhuiParis(ms) {
  const t = ms || Date.now();
  const d = new Date(t + decalageParis(t) * 3600000);
  return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
}

// Lit une date saisie en « jj/mm/aaaa » ou « aaaa-mm-jj ». Renvoie « aaaa-mm-jj », ou null si vide.
function lireJour(v, quoi) {
  const t = String(v === null || v === undefined ? "" : v).trim();
  if (!t) return null;
  let a, m, j;
  let x = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (x) { j = +x[1]; m = +x[2]; a = +x[3]; }
  else if ((x = t.match(/^(\d{4})-(\d{2})-(\d{2})/))) { a = +x[1]; m = +x[2]; j = +x[3]; }
  else throw erreur((quoi || "La date") + " doit être au format jj/mm/aaaa.");
  const d = new Date(Date.UTC(a, m - 1, j));
  if (d.getUTCFullYear() !== a || d.getUTCMonth() !== m - 1 || d.getUTCDate() !== j) throw erreur((quoi || "La date") + " n'existe pas : " + t + ".");
  return a + "-" + String(m).padStart(2, "0") + "-" + String(j).padStart(2, "0");
}

function arrondir(valeur, decimales) {
  const f = Math.pow(10, decimales || 0);
  return Math.round(valeur * f) / f;
}

function erreur(message) {
  return new BadRequestError(message);
}

// ---------- Lecture des enregistrements ----------

function pariDepuisRecord(rec) {
  return {
    id: rec.id,
    titre: rec.getString("titre"),
    description: rec.getString("description"),
    type: rec.getString("type"),
    phase: rec.getString("phase"),
    ouverture: versISO(rec.getString("ouverture")),
    cloture: versISO(rec.getString("cloture")),
    coef: rec.getFloat("coef") || 1,
    options: lireJSON(rec, "options", []) || [],
    config: lireJSON(rec, "config", {}) || {},
    statut: rec.getString("statut"),
    resultat: lireJSON(rec, "resultat", null),
    resolu_le: versISO(rec.getString("resolu_le")),
  };
}

function pronoDepuisRecord(rec) {
  return {
    id: rec.id,
    joueur: rec.getString("joueur"),
    pari: rec.getString("pari"),
    reponse: lireJSON(rec, "reponse", null),
    points: rec.getFloat("points") || 0,
    modifs: rec.getInt("modifs") || 0,
    maj: versISO(rec.getString("parie_le")),
  };
}

function joueurDepuisRecord(rec) {
  return {
    id: rec.id,
    pseudo: rec.getString("pseudo"),
    guilde: rec.getString("guilde"),
    role: rec.getString("role") || "joueur",
    // Mis hors calcul par l'admin : ses points ne comptent pas dans la moyenne de sa guilde.
    horsGuilde: rec.getBool("hors_guilde"),
  };
}

// ---------- État d'un pari ----------

function etatPari(pari, maintenant) {
  if (pari.statut === "resolu") return "resolu";
  if (pari.statut === "brouillon") return "brouillon";
  if (maintenant < dateMs(pari.ouverture)) return "a_venir";
  if (maintenant < dateMs(pari.cloture)) return "ouvert";
  return "clos";
}

// Les pronos des autres sont visibles à la clôture.
// Exception : « Mon vote » n'est dévoilé qu'une fois le résultat saisi.
function estDevoile(pari, etat) {
  if (pari.type === "vote") return etat === "resolu";
  return etat === "clos" || etat === "resolu";
}

// ---------- Calcul des points ----------

// 10 ÷ probabilité, plafonné : 50 % → 20 points, 10 % → 100 points, 1 % → 300 points (au lieu de 1000).
function pointsProba(pct) {
  const p = Math.min(99, Math.max(1, Number(pct) || 50));
  return Math.min(PLAFOND_POINTS, Math.round(1000 / p));
}

function trouverOption(options, id) {
  for (let i = 0; i < options.length; i++) {
    if (options[i].id === id) return options[i];
  }
  return null;
}

function pointsBruts(pari, reponse, resultat) {
  if (!reponse || !resultat) return 0;
  const options = pari.options || [];
  let brut = 0;
  if (pari.type === "choix" && reponse.libre) {
    // Nom écrit par le joueur : juste s'il correspond au nom d'un gagnant (accents, majuscules et
    // ponctuation ignorés) ou si l'admin l'a validé. Il rapporte les points d'un nom ajouté.
    // Sans déclaration (« Personne avant la clôture »), aucun nom écrit n'est juste.
    const noms = resultat.noms || [];
    const justes = noms.length ? noms.concat((pari.config || {}).libres_valides || []).map(slug) : [];
    brut = justes.indexOf(slug(reponse.libre)) >= 0 ? pointsLibre(pari) : 0;
  } else if (pari.type === "choix") {
    // Plusieurs bonnes réponses possibles : deux candidats qui se retirent le même jour, par exemple.
    const justes = [resultat.option].concat(resultat.ex_aequo || []);
    if (reponse.option && justes.indexOf(reponse.option) >= 0) {
      const o = trouverOption(options, reponse.option);
      // Sans sondage possible (désistement, candidature, entartage) : un nombre de points fixe.
      // Cotes vivantes (désistement) : la cote de la réponse l'emporte sur d'anciens points fixes.
      const lienP = LIENS[(pari.config || {}).lien];
      const fixes = lienP && lienP.cotesVivantes && o && o.pct !== null && o.pct !== undefined ? null : pointsFixes(pari);
      brut = !o ? 0 : fixes !== null ? fixes : pointsProba(o.pct);
    }
  } else if (pari.type === "nombres") {
    // Pour chaque candidat donné : 100 points moins l'écart relatif, puis la moyenne.
    // Plus un bonus pour chaque nombre tout pile.
    // Un candidat retiré (resultat.retires) ne compte ni dans la moyenne, ni pour le bonus.
    const reels = resultat.valeurs || {};
    const donnes = reponse.valeurs || {};
    const retires = resultat.retires || [];
    let total = 0;
    let n = 0;
    let piles = 0;
    Object.keys(donnes).forEach((id) => {
      if (retires.indexOf(id) >= 0) return;
      const reel = Number(reels[id]);
      const v = Number(donnes[id]);
      if (reels[id] === undefined || reels[id] === null || !isFinite(reel) || !isFinite(v)) return;
      n++;
      total += pointsProximite(v, reel);
      if (v === reel) piles++;
    });
    brut = (n ? Math.round(total / n) : 0) + piles * bonusPile(pari);
  } else if (pari.type === "ralliements") {
    const cfg = baremeRalliements(pari);
    const issues = resultat.issues || {};
    const rallies = resultat.rallies || {};
    const choix = reponse.choix || {};
    const vers = reponse.rallies || {};
    // Retrait ou ralliement juste : les points de la cote du candidat (cotesDesistement, cotes vivantes), sinon le barème
    // (ancien pari sans cotes). « Reste » : barème. Bon rallié : bonus du barème en plus.
    Object.keys(choix).forEach((id) => {
      if (!issues[id] || choix[id] !== issues[id]) return;
      const o = trouverOption(options, id);
      brut += issues[id] !== "reste" && o && o.pct !== null && o.pct !== undefined ? pointsProba(o.pct) : cfg[issues[id]];
      if (issues[id] === "ralliement" && vers[id] && vers[id] === rallies[id]) brut += cfg.bonus_rallie;
    });
  } else if (pari.type === "top") {
    const cfg = baremeTop(pari);
    const ordre = resultat.ordre || [];
    const reels = resultat.valeurs || {};
    const donnes = reponse.valeurs || {};
    (reponse.ordre || []).forEach((id, i) => {
      const pos = ordre.indexOf(id);
      if (pos === i) brut += cfg.pts_place;
      else if (pos >= 0) brut += cfg.pts_present;
      const v = Number(donnes[id]);
      const r = Number(reels[id]);
      if (donnes[id] !== undefined && donnes[id] !== null && donnes[id] !== "" && isFinite(v) &&
          reels[id] !== undefined && reels[id] !== null && isFinite(r)) {
        brut += Math.max(0, Math.round(cfg.pts_pct - cfg.pente_pct * Math.abs(v - r)));
      }
    });
  } else if (pari.type === "oui_non") {
    const oui = resultat.oui || [];
    const retires = resultat.retires || [];
    const reps = reponse.reponses || {};
    Object.keys(reps).forEach((id) => {
      const o = trouverOption(options, id);
      if (!o || retires.indexOf(id) >= 0) return;
      const estOui = oui.indexOf(id) >= 0;
      if (reps[id] === "oui" && estOui) brut += pointsProba(o.pct);
      if (reps[id] === "non" && !estOui) brut += pointsProba(100 - Number(o.pct));
    });
  } else if (pari.type === "classement") {
    const ordre = resultat.ordre || [];
    (reponse.ordre || []).forEach((id, i) => {
      const o = trouverOption(options, id);
      if (!o) return;
      const pos = ordre.indexOf(id);
      if (pos === i) brut += pointsProba(o.pct);
      else if (pos >= 0) brut += Math.round(pointsProba(o.pct) / 2);
    });
  } else if (pari.type === "estimation") {
    const pente = Number(pari.config.pente) || 10;
    const ecart = Math.abs(Number(reponse.valeur) - Number(resultat.valeur));
    if (isFinite(ecart)) brut = Math.max(0, Math.round(100 - pente * ecart));
  } else if (pari.type === "scores") {
    // Moyenne, candidat par candidat, de « 100 moins la pente par point d'écart » : au plus 100 points.
    const pente = Number(pari.config.pente) || 10;
    const reels = resultat.valeurs || {};
    const donnes = reponse.valeurs || {};
    let total = 0;
    let n = 0;
    options.forEach((o) => {
      const reel = Number(reels[o.id]);
      if (reels[o.id] === undefined || reels[o.id] === null || !isFinite(reel)) return;
      n++;
      const v = Number(donnes[o.id]);
      if (donnes[o.id] === undefined || donnes[o.id] === null || !isFinite(v)) return;
      total += Math.max(0, 100 - pente * Math.abs(v - reel));
    });
    brut = n ? Math.round(total / n) : 0;
  }
  return brut;
}

// Nombre de parrainages : 100 points si c'est pile, 0 dès que l'écart atteint la moitié du vrai nombre
// (au moins 50 d'écart pour les tout petits nombres).
function pointsProximite(v, reel) {
  const base = Math.max(Math.abs(reel), 100);
  return Math.max(0, 100 - (200 * Math.abs(v - reel)) / base);
}
// Pari qui accepte un nom écrit par le joueur : « Le prochain qui se présente ».
function accepteNomLibre(pari) {
  const lien = LIENS[(pari.config || {}).lien];
  return !!(lien && lien.nomsLibres);
}

// Points d'un nom ajouté par le joueur : réglés dans le pari, sinon le double des points fixes.
function pointsLibre(pari) {
  const c = pari.config || {};
  const v = Number(c.points_libre);
  if (c.points_libre !== undefined && c.points_libre !== null && c.points_libre !== "" && isFinite(v) && v >= 0) return v;
  const f = pointsFixes(pari);
  return f === null ? 200 : 2 * f;
}

function pointsFixes(pari) {
  const c = pari.config || {};
  if (c.points_fixes === undefined || c.points_fixes === null || c.points_fixes === "") return null;
  const v = Number(c.points_fixes);
  return isFinite(v) && v >= 0 ? v : null;
}
function bonusPile(pari) {
  const b = Number((pari.config || {}).bonus_pile);
  return isFinite(b) && b >= 0 ? b : 200;
}
function baremeRalliements(pari) {
  const c = pari.config || {};
  const n = (k, d) => { const v = Number(c[k]); return isFinite(v) && v >= 0 ? v : d; };
  return { reste: n("pts_reste", 2), retrait: n("pts_retrait", 40), ralliement: n("pts_ralliement", 40), bonus_rallie: n("bonus_rallie", 60) };
}
function baremeTop(pari) {
  const c = pari.config || {};
  const n = (k, d) => { const v = Number(c[k]); return isFinite(v) && v >= 0 ? v : d; };
  return { places: Number(c.places) || 5, pts_place: n("pts_place", 30), pts_present: n("pts_present", 10), pts_pct: n("pts_pct", 20), pente_pct: n("pente_pct", 10) };
}

function calculerPoints(pari, reponse, resultat) {
  return Math.round(pointsBruts(pari, reponse, resultat) * (Number(pari.coef) || 1));
}

// ---------- Validation des réponses des joueurs ----------

function normaliserReponse(pari, r) {
  r = r || {};
  const ids = (pari.options || []).map((o) => o.id);
  if (pari.type === "choix") {
    // « Le prochain qui se présente » : le joueur peut écrire un nom absent de la liste.
    // Un nom qui correspond à une réponse de la liste devient cette réponse.
    if (!r.option && r.libre !== undefined && accepteNomLibre(pari)) {
      const libre = String(r.libre || "").trim().replace(/\s+/g, " ").slice(0, 60);
      if (libre.length < 2) throw erreur("Écris le nom de la personne : 2 caractères au moins.");
      const deja = (pari.options || []).find((o) => slug(o.label) === slug(libre));
      return deja ? { option: deja.id } : { libre: libre };
    }
    if (ids.indexOf(r.option) < 0) throw erreur("Choisis une réponse dans la liste.");
    return { option: r.option };
  }
  if (pari.type === "oui_non") {
    const sortie = {};
    let n = 0;
    const reps = r.reponses || {};
    Object.keys(reps).forEach((id) => {
      if (ids.indexOf(id) < 0) return;
      if (reps[id] === "oui" || reps[id] === "non") {
        sortie[id] = reps[id];
        n++;
      }
    });
    if (!n) throw erreur("Réponds oui ou non pour au moins un nom.");
    return { reponses: sortie };
  }
  if (pari.type === "classement") {
    const places = Number(pari.config.places) || 3;
    const ordre = (r.ordre || []).slice(0, places);
    if (ordre.length !== places) throw erreur("Remplis les " + places + " places.");
    const vus = {};
    ordre.forEach((id) => {
      if (ids.indexOf(id) < 0) throw erreur("Un des noms choisis n'est pas dans la liste.");
      if (vus[id]) throw erreur("Le même nom ne peut pas occuper deux places.");
      vus[id] = true;
    });
    return { ordre: ordre };
  }
  if (pari.type === "estimation") {
    const cfg = pari.config || {};
    const v = Number(String(r.valeur).replace(",", "."));
    if (r.valeur === "" || r.valeur === null || r.valeur === undefined || !isFinite(v)) throw erreur("Indique un nombre.");
    if (cfg.min !== undefined && cfg.min !== null && v < Number(cfg.min)) throw erreur("Le nombre doit être au moins " + cfg.min + ".");
    if (cfg.max !== undefined && cfg.max !== null && v > Number(cfg.max)) throw erreur("Le nombre doit être au plus " + cfg.max + ".");
    return { valeur: arrondir(v, Number(cfg.decimales) || 0) };
  }
  if (pari.type === "scores") {
    const valeurs = {};
    const src = r.valeurs || {};
    (pari.options || []).forEach((o) => {
      const brut = src[o.id];
      const v = Number(String(brut).replace(",", "."));
      if (brut === "" || brut === null || brut === undefined || !isFinite(v)) throw erreur("Donne un score pour « " + o.label + " ».");
      if (v < 0 || v > 100) throw erreur("Le score de « " + o.label + " » doit être entre 0 et 100 %.");
      valeurs[o.id] = arrondir(v, 1);
    });
    if (!Object.keys(valeurs).length) throw erreur("Il n'y a aucun nom dans ce pari.");
    return { valeurs: valeurs };
  }
  if (pari.type === "vote") {
    // Une réponse de la liste, ou un choix libre écrit par le joueur.
    const sortie = {};
    ["vais", "voudrais"].forEach((k) => {
      if (r[k] && ids.indexOf(r[k]) >= 0) { sortie[k] = r[k]; return; }
      const libre = String(r[k + "_libre"] || "").trim().replace(/\s+/g, " ").slice(0, 60);
      if (libre) sortie[k + "_libre"] = libre;
    });
    if (!Object.keys(sortie).length) throw erreur("Choisis au moins une des deux réponses.");
    return sortie;
  }
  if (pari.type === "nombres") {
    const valeurs = {};
    const src = r.valeurs || {};
    Object.keys(src).forEach((id) => {
      if (ids.indexOf(id) < 0) return;
      const brut = src[id];
      if (brut === "" || brut === null || brut === undefined) return;
      const v = Number(String(brut).replace(",", "."));
      const o = trouverOption(pari.options, id);
      if (!isFinite(v) || v < 0 || v > 5000 || Math.round(v) !== v) throw erreur("Pour « " + (o ? o.label : id) + " », indique un nombre entier entre 0 et 5 000.");
      valeurs[id] = v;
    });
    if (!Object.keys(valeurs).length) throw erreur("Donne un nombre pour au moins un candidat.");
    return { valeurs: valeurs };
  }
  if (pari.type === "ralliements") {
    const choix = {};
    const rallies = {};
    const src = r.choix || {};
    const vers = r.rallies || {};
    Object.keys(src).forEach((id) => {
      if (ids.indexOf(id) < 0) return;
      if (["reste", "retrait", "ralliement"].indexOf(src[id]) < 0) return;
      const o = trouverOption(pari.options, id);
      if (src[id] === "ralliement") {
        if (!vers[id]) throw erreur("Choisis à qui « " + (o ? o.label : id) + " » se rallie.");
        if (vers[id] === id) throw erreur("« " + (o ? o.label : id) + " » ne peut pas se rallier à lui-même.");
        rallies[id] = String(vers[id]);
      }
      choix[id] = src[id];
    });
    if (!Object.keys(choix).length) throw erreur("Réponds pour au moins un candidat.");
    return { choix: choix, rallies: rallies };
  }
  if (pari.type === "top") {
    const places = baremeTop(pari).places;
    const ordre = (r.ordre || []).slice(0, places);
    if (ordre.length !== places) throw erreur("Remplis les " + places + " places.");
    const vus = {};
    const valeurs = {};
    const src = r.valeurs || {};
    ordre.forEach((id) => {
      if (ids.indexOf(id) < 0) throw erreur("Un des noms choisis n'est pas dans la liste.");
      if (vus[id]) throw erreur("Le même nom ne peut pas occuper deux places.");
      vus[id] = true;
      const brut = src[id];
      if (brut === "" || brut === null || brut === undefined) return;
      const v = Number(String(brut).replace(",", "."));
      if (!isFinite(v) || v < 0 || v > 100) throw erreur("Les scores doivent être entre 0 et 100 %.");
      valeurs[id] = arrondir(v, 1);
    });
    return { ordre: ordre, valeurs: valeurs };
  }
  throw erreur("Type de pari inconnu.");
}

// ---------- Validation des résultats saisis par l'admin ----------

function normaliserResultat(pari, r) {
  r = r || {};
  const ids = (pari.options || []).map((o) => o.id);
  // Paris sur les parrainages : candidats retirés, qui ne comptent pas (voir idsRetires).
  const retires = Array.isArray(r.retires) ? r.retires.map(String).filter((id) => ids.indexOf(id) >= 0) : [];
  const avecRetires = (sortie) => { if (retires.length) sortie.retires = retires; return sortie; };
  if (pari.type === "choix") {
    // « Le prochain qui se présente » : le gagnant peut être absent des réponses du pari ; ses noms
    // servent à reconnaître les noms écrits par les joueurs.
    const avecNoms = accepteNomLibre(pari) && Array.isArray(r.noms) && r.noms.length > 0;
    if (ids.indexOf(r.option) < 0 && !avecNoms) throw erreur("Choisis la bonne réponse dans la liste.");
    const sortie = { option: String(r.option) };
    const autres = (r.ex_aequo || []).filter((id) => (avecNoms || ids.indexOf(id) >= 0) && id !== r.option);
    if (autres.length) sortie.ex_aequo = autres;
    if (avecNoms) sortie.noms = r.noms.map((x) => String(x).slice(0, 80));
    return avecRetires(sortie);
  }
  if (pari.type === "oui_non") {
    return avecRetires({ oui: (r.oui || []).filter((id) => ids.indexOf(id) >= 0) });
  }
  if (pari.type === "nombres") {
    const valeurs = {};
    const src = r.valeurs || {};
    (pari.options || []).forEach((o) => {
      if (retires.indexOf(o.id) >= 0) return;
      const brut = src[o.id];
      if (brut === "" || brut === null || brut === undefined) throw erreur("Indique le nombre réel de « " + o.label + " » (0 s'il n'en a aucun).");
      const v = Number(String(brut).replace(",", "."));
      if (!isFinite(v) || v < 0 || Math.round(v) !== v) throw erreur("Le nombre de « " + o.label + " » doit être un entier positif.");
      valeurs[o.id] = v;
    });
    return avecRetires({ valeurs: valeurs });
  }
  if (pari.type === "ralliements") {
    const issues = {};
    const rallies = {};
    const src = r.issues || {};
    const vers = r.rallies || {};
    (pari.options || []).forEach((o) => {
      const v = src[o.id] || "reste";
      if (["reste", "retrait", "ralliement"].indexOf(v) < 0) throw erreur("Issue inconnue pour « " + o.label + " ».");
      issues[o.id] = v;
      if (v === "ralliement") {
        if (!vers[o.id]) throw erreur("Indique à qui « " + o.label + " » s'est rallié.");
        rallies[o.id] = String(vers[o.id]);
      }
    });
    return { issues: issues, rallies: rallies };
  }
  if (pari.type === "top") {
    const places = baremeTop(pari).places;
    const ordre = (r.ordre || []).slice(0, places);
    if (ordre.length !== places || ordre.some((id) => !id)) throw erreur("Remplis les " + places + " places du résultat.");
    const vus = {};
    const valeurs = {};
    const src = r.valeurs || {};
    ordre.forEach((id) => {
      if (ids.indexOf(id) < 0) throw erreur("Un des noms n'est pas dans la liste.");
      if (vus[id]) throw erreur("Le même nom ne peut pas occuper deux places.");
      vus[id] = true;
      const brut = src[id];
      if (brut === "" || brut === null || brut === undefined) return;
      const v = Number(String(brut).replace(",", "."));
      if (!isFinite(v) || v < 0 || v > 100) throw erreur("Les scores doivent être entre 0 et 100 %.");
      valeurs[id] = v;
    });
    return { ordre: ordre, valeurs: valeurs };
  }
  if (pari.type === "classement") {
    const places = Number(pari.config.places) || 3;
    const ordre = (r.ordre || []).slice(0, places);
    if (ordre.length !== places) throw erreur("Remplis les " + places + " places du résultat.");
    const vus = {};
    ordre.forEach((id) => {
      if (ids.indexOf(id) < 0) throw erreur("Un des noms n'est pas dans la liste.");
      if (vus[id]) throw erreur("Le même nom ne peut pas occuper deux places.");
      vus[id] = true;
    });
    return { ordre: ordre };
  }
  if (pari.type === "estimation") {
    const v = Number(String(r.valeur).replace(",", "."));
    if (r.valeur === "" || r.valeur === null || r.valeur === undefined || !isFinite(v)) throw erreur("Indique la valeur réelle.");
    return { valeur: v };
  }
  if (pari.type === "scores") {
    const valeurs = {};
    const src = r.valeurs || {};
    (pari.options || []).forEach((o) => {
      const v = Number(String(src[o.id]).replace(",", "."));
      if (src[o.id] === "" || src[o.id] === null || src[o.id] === undefined || !isFinite(v)) throw erreur("Indique le score réel de « " + o.label + " ».");
      valeurs[o.id] = v;
    });
    return { valeurs: valeurs };
  }
  if (pari.type === "vote") {
    const pourcentages = {};
    const src = r.pourcentages || {};
    Object.keys(src).forEach((id) => {
      const v = Number(String(src[id]).replace(",", "."));
      if (ids.indexOf(id) >= 0 && src[id] !== "" && src[id] !== null && isFinite(v)) pourcentages[id] = v;
    });
    return { pourcentages: pourcentages };
  }
  throw erreur("Type de pari inconnu.");
}

// ---------- Validation d'un pari créé ou modifié par l'admin ----------

function normaliserPari(b) {
  b = b || {};
  const titre = String(b.titre || "").trim();
  if (!titre) throw erreur("Le titre est obligatoire.");
  if (TYPES.indexOf(b.type) < 0) throw erreur("Type de pari inconnu.");
  if (PHASES.indexOf(b.phase) < 0) throw erreur("Phase inconnue.");
  const ouverture = dateMs(b.ouverture);
  const cloture = dateMs(b.cloture);
  if (!ouverture || !cloture) throw erreur("Les dates d'ouverture et de clôture sont obligatoires.");
  if (cloture <= ouverture) throw erreur("La clôture doit être après l'ouverture.");
  let coef = Number(String(b.coef === undefined ? 1 : b.coef).replace(",", "."));
  if (!isFinite(coef) || coef <= 0 || coef > 10) throw erreur("Le coefficient doit être entre 0,1 et 10.");
  const statut = b.statut === "publie" ? "publie" : "brouillon";

  const options = [];
  const vus = {};
  if (b.type !== "estimation") {
    (b.options || []).forEach((o) => {
      const label = String(o.label || "").trim();
      if (!label) throw erreur("Chaque réponse possible doit avoir un nom.");
      let id = String(o.id || "").trim();
      if (!id) id = "x_" + $security.randomStringWithAlphabet(8, "abcdefghijkmnpqrstuvwxyz23456789");
      if (vus[id]) throw erreur("La réponse « " + label + " » apparaît deux fois.");
      vus[id] = true;
      let pct = null;
      if (o.pct !== null && o.pct !== undefined && o.pct !== "") {
        pct = Number(String(o.pct).replace(",", "."));
        if (!isFinite(pct) || pct < 1 || pct > 99) throw erreur("La probabilité de « " + label + " » doit être entre 1 et 99 %.");
      }
      // Ralliements : une cote seulement pour le pari relié (probabilité de se retirer, cotesDesistement).
      const sansPct = ["scores", "vote", "nombres", "top"].indexOf(b.type) >= 0 || (b.type === "ralliements" && !((b.config || {}).lien === "ralliements"));
      const opt = { id: id, label: label, pct: sansPct ? null : pct };
      if (o.ajoute && dateMs(o.ajoute)) opt.ajoute = versISO(o.ajoute);
      options.push(opt);
    });
  }

  const config = {};
  const cfg = b.config || {};
  if (b.type === "estimation") {
    config.unite = String(cfg.unite || "").trim().slice(0, 20);
    config.pente = Number(String(cfg.pente || 10).replace(",", "."));
    if (!isFinite(config.pente) || config.pente <= 0) throw erreur("Les points perdus par unité d'écart doivent être positifs.");
    config.decimales = Math.max(0, Math.min(2, parseInt(cfg.decimales || 0, 10) || 0));
    if (cfg.min !== "" && cfg.min !== null && cfg.min !== undefined) config.min = Number(cfg.min);
    if (cfg.max !== "" && cfg.max !== null && cfg.max !== undefined) config.max = Number(cfg.max);
  }
  if (b.type === "classement") {
    config.places = Math.max(1, Math.min(5, parseInt(cfg.places || 3, 10) || 3));
    config.sens = cfg.sens === "bas" ? "bas" : "haut";
  }
  const nombreCfg = (k, defaut, min, max, quoi) => {
    const brut = cfg[k];
    const v = brut === "" || brut === null || brut === undefined ? defaut : Number(String(brut).replace(",", "."));
    if (!isFinite(v) || v < min || v > max) throw erreur(quoi + " : entre " + min + " et " + max + ".");
    return v;
  };
  if (b.type === "nombres") {
    config.bonus_pile = nombreCfg("bonus_pile", 200, 0, 2000, "Le bonus du nombre tout pile");
  }
  if (b.type === "ralliements") {
    config.pts_reste = nombreCfg("pts_reste", 2, 0, 300, "Les points de « ne se retire pas »");
    config.pts_retrait = nombreCfg("pts_retrait", 40, 0, 300, "Les points de « se retire sans se rallier »");
    config.pts_ralliement = nombreCfg("pts_ralliement", 40, 0, 300, "Les points de « se retire et se rallie »");
    config.bonus_rallie = nombreCfg("bonus_rallie", 60, 0, 300, "Le bonus du bon rallié");
  }
  if (b.type === "top") {
    config.places = Math.round(nombreCfg("places", 5, 1, 10, "Le nombre de places"));
    config.pts_place = nombreCfg("pts_place", 30, 0, 300, "Les points d'un nom à la bonne place");
    config.pts_present = nombreCfg("pts_present", 10, 0, 300, "Les points d'un nom mal placé");
    config.pts_pct = nombreCfg("pts_pct", 20, 0, 300, "Les points d'un score exact");
    config.pente_pct = nombreCfg("pente_pct", 10, 0, 300, "Les points perdus par point d'écart");
  }
  if (b.type === "choix" && cfg.pct_ajout !== undefined && cfg.pct_ajout !== "" && cfg.pct_ajout !== null) {
    config.pct_ajout = nombreCfg("pct_ajout", 5, 1, 99, "La cote des réponses ajoutées en cours de pari");
  }
  if (b.type === "choix" && cfg.points_fixes !== undefined && cfg.points_fixes !== "" && cfg.points_fixes !== null) {
    config.points_fixes = nombreCfg("points_fixes", 100, 1, 300, "Les points d'une bonne réponse");
  }
  if (b.type === "choix" && cfg.lien && LIENS[cfg.lien] && LIENS[cfg.lien].nomsLibres) {
    // Sans réglage : le double des points fixes (pointsLibre). Pas de valeur par défaut enregistrée, pour qu'un pari
    // déjà parié reste modifiable (le barème figé est comparé tel qu'il a été enregistré).
    if (cfg.points_libre !== undefined && cfg.points_libre !== "" && cfg.points_libre !== null) {
      config.points_libre = nombreCfg("points_libre", 200, 1, 600, "Les points d'un nom ajouté par le joueur");
    }
    // Noms écrits par les joueurs que l'admin a reconnus comme le bon candidat.
    config.libres_valides = (Array.isArray(cfg.libres_valides) ? cfg.libres_valides : []).map((x) => String(x).trim().slice(0, 60)).filter(Boolean);
  }
  if (b.type === "scores") {
    config.unite = "%";
    config.pente = Number(String(cfg.pente || 10).replace(",", "."));
    if (!isFinite(config.pente) || config.pente <= 0) throw erreur("Les points perdus par point d'écart doivent être positifs.");
  }
  // Nouvelle manche d'un pari « Le prochain qui… » (relancerPari) : numéro et pari d'origine, gardés.
  if (cfg.manche !== undefined && isFinite(Number(cfg.manche)) && Number(cfg.manche) >= 2) config.manche = Math.round(Number(cfg.manche));
  if (cfg.suite_de) config.suite_de = String(cfg.suite_de).slice(0, 30);
  // Pari non relié « à l'événement » (choix de l'admin) : sa date de clôture est une date limite, affichée comme telle.
  if (!cfg.lien && (cfg.a_evenement === true || cfg.a_evenement === "1")) config.a_evenement = true;
  // Pari relié au tableau des candidats : ses réponses, ses cotes et son résultat en viennent.
  if (cfg.lien) {
    const lien = LIENS[cfg.lien];
    if (!lien) throw erreur("Lien inconnu avec le tableau des candidats.");
    if (lien.type !== b.type) throw erreur("« " + lien.nom + " » demande un pari de type " + NOMS_TYPES[lien.type] + ".");
    config.lien = cfg.lien;
    // Seuil de cote des 500 signatures : enregistré seulement s'il est saisi (10 % sinon, voir coteMinParrainages).
    if (cfg.lien === "parrainages_nb" && cfg.cote_min !== undefined && cfg.cote_min !== "" && cfg.cote_min !== null) {
      config.cote_min = nombreCfg("cote_min", 10, 0, 99, "La cote minimale des 500 signatures");
    }
    // Cotes vivantes (désistement) : les cotes remplacent les points fixes dès que chaque réponse a sa cote.
    // Un ancien pari sans cotes (points fixes) garde ses points fixes.
    if (lien.cotesVivantes && b.type === "choix") {
      if (options.length && options.every((o) => o.pct !== null)) delete config.points_fixes;
      else if (config.points_fixes === undefined) config.points_fixes = 100;
      delete config.pct_ajout;
    }
    if (lien.sansCotes) {
      if (config.points_fixes === undefined) config.points_fixes = 100;
      delete config.pct_ajout;
      options.forEach((o) => { o.pct = null; });
    }
  }

  if (statut === "publie") {
    if (b.type === "choix" && options.length < 2) throw erreur("Un pari à choix doit proposer au moins deux réponses.");
    if (b.type === "oui_non" && options.length < 1) throw erreur("Ajoute au moins un nom.");
    if (b.type === "classement" && options.length < config.places) throw erreur("Il faut au moins " + config.places + " noms pour ce classement.");
    if (b.type === "vote" && options.length < 1) throw erreur("Ajoute au moins une réponse possible.");
    if (b.type === "scores" && options.length < 1) throw erreur("Ajoute au moins un nom.");
    if ((b.type === "nombres" || b.type === "ralliements") && options.length < 1) throw erreur("Ajoute au moins un nom.");
    if (b.type === "top" && options.length < config.places) throw erreur("Il faut au moins " + config.places + " noms pour ce top.");
    if ((b.type === "choix" && config.points_fixes === undefined) || b.type === "oui_non" || b.type === "classement") {
      options.forEach((o) => {
        if (o.pct === null) {
          throw erreur(config.lien && !(LIENS[config.lien] && LIENS[config.lien].cotesManuelles)
            ? "« " + o.label + " » n'a pas de cote : complète le tableau des candidats avant de publier."
            : "Indique la probabilité de « " + o.label + " » avant de publier.");
        }
      });
    }
    // Une seule réponse est juste : les probabilités doivent faire 100 %. Pour un classement, chaque place
    // est occupée par un nom : elles font 100 % par place. Sinon les gains affichés seraient faux.
    // Les cotes d'un pari relié sont calculées par le jeu : leur somme peut dépasser 100 % de quelques points,
    // parce qu'aucune cote ne descend sous 1 %.
    if ((b.type === "choix" || b.type === "classement") && !config.lien && config.points_fixes === undefined) {
      const attendu = b.type === "choix" ? 100 : 100 * config.places;
      const tolerance = b.type === "choix" ? TOLERANCE_SOMME : TOLERANCE_SOMME * config.places;
      const somme = Math.round(options.reduce((s, o) => s + Number(o.pct), 0) * 10) / 10;
      if (Math.abs(somme - attendu) > tolerance) {
        throw erreur("Les probabilités font " + String(somme).replace(".", ",") + " % au total : il faut environ " + attendu + " %" +
          (b.type === "classement" ? " (100 % par place)" : "") + ", à " + tolerance + " points près.");
      }
    }
  }

  return {
    titre: titre.slice(0, 150),
    description: String(b.description || "").trim().slice(0, 2000),
    type: b.type,
    phase: b.phase,
    ouverture: new Date(ouverture).toISOString(),
    cloture: new Date(cloture).toISOString(),
    coef: Math.round(coef * 100) / 100,
    options: options,
    config: config,
    statut: statut,
  };
}

// ---------- Modification d'un pari sur lequel des joueurs ont déjà parié ----------

// Les identifiants de réponses utilisés par un prono.
function idsDeReponse(pari, r) {
  if (!r) return [];
  if (pari.type === "choix") return r.option ? [r.option] : [];
  if (pari.type === "oui_non") return Object.keys(r.reponses || {});
  if (pari.type === "classement") return (r.ordre || []).slice();
  if (pari.type === "vote") return [r.vais, r.voudrais].filter(Boolean);
  if (pari.type === "scores" || pari.type === "nombres") return Object.keys(r.valeurs || {});
  if (pari.type === "ralliements") return Object.keys(r.choix || {});
  if (pari.type === "top") return (r.ordre || []).slice();
  return [];
}

function memePct(a, b) {
  const x = a === null || a === undefined ? null : Number(a);
  const y = b === null || b === undefined ? null : Number(b);
  return x === y;
}

// actuel : le pari enregistré ; nouveau : la version normalisée envoyée par l'admin ; pronos : ceux de ce pari.
// Renvoie la liste des changements qui touchent aux points déjà en jeu (coefficient, barème, probabilités,
// nouvelle réponse) : l'admin doit les confirmer. Lève une erreur pour ce qui casserait les paris des joueurs.
function verifierModifPari(actuel, nouveau, pronos, maintenant) {
  const avertissements = [];
  if (!pronos.length) return avertissements;
  const avant = {};
  (actuel.options || []).forEach((o) => { avant[o.id] = o; });
  const apres = {};
  (nouveau.options || []).forEach((o) => { apres[o.id] = o; });

  // Une réponse choisie par un joueur ne peut pas disparaître : son pari rapporterait 0 point sans prévenir.
  pronos.forEach((pr) => {
    idsDeReponse(actuel, pr.reponse).forEach((id) => {
      if (!apres[id]) {
        const label = avant[id] ? avant[id].label : id;
        throw erreur("« " + label + " » a été choisi par au moins un joueur : cette réponse ne peut plus être retirée.");
      }
    });
  });

  // Dès le premier pari posé, ce qui compte pour les points ne change qu'avec la confirmation de l'admin,
  // pour corriger une erreur : les joueurs ont parié sur les gains affichés.
  if (Math.abs(Number(nouveau.coef) - Number(actuel.coef)) > 1e-9) avertissements.push("le coefficient passe de " + actuel.coef + " à " + nouveau.coef);
  const cfgA = actuel.config || {};
  const cfgN = nouveau.config || {};
  if ((cfgA.lien || "") !== (cfgN.lien || "")) throw erreur("Des joueurs ont déjà parié : le lien avec le tableau des candidats ne peut plus changer.");
  const NOMS_BAREME = { pente: "les points perdus par écart", places: "le nombre de places", sens: "le sens du classement", points_fixes: "les points d'une bonne réponse", points_libre: "les points d'un nom ajouté",
    bonus_pile: "le bonus du nombre tout pile", pts_reste: "les points de « reste »", pts_retrait: "les points d'un retrait", pts_ralliement: "les points d'un ralliement", bonus_rallie: "le bonus du bon rallié",
    pts_place: "les points d'un nom bien placé", pts_present: "les points d'un nom mal placé", pts_pct: "les points d'un score exact", pente_pct: "les points perdus par point d'écart" };
  // Cotes vivantes (désistement) : les cotes suivent le tableau sans confirmation, et remplacent les points fixes.
  const vivantes = !!(LIENS[cfgA.lien] && LIENS[cfgA.lien].cotesVivantes);
  Object.keys(NOMS_BAREME).forEach((k) => {
    if (vivantes && k === "points_fixes") return;
    if (cfgA[k] === undefined && cfgN[k] === undefined) return;
    if (String(cfgA[k]) !== String(cfgN[k])) avertissements.push(NOMS_BAREME[k] + " : " + (cfgA[k] === undefined ? "par défaut" : cfgA[k]) + " → " + (cfgN[k] === undefined ? "par défaut" : cfgN[k]));
  });
  (nouveau.options || []).forEach((o) => {
    const a = avant[o.id];
    if (a && !vivantes && !memePct(a.pct, o.pct)) avertissements.push("la probabilité de « " + o.label + " » passe de " + a.pct + " % à " + o.pct + " %");
  });

  const clos = maintenant >= dateMs(actuel.cloture);
  // Sur un pari à choix ou un classement, les probabilités font 100 % ensemble : une nouvelle réponse
  // obligerait à baisser les autres, qui sont figées. Sur un oui ou non, chaque nom est indépendant.
  const lienActuel = LIENS[(actuel.config || {}).lien];
  const ajoutPossible = !clos && (actuel.type === "oui_non" || actuel.type === "vote" || !!(lienActuel && lienActuel.ajoutsOuverts));
  (nouveau.options || []).forEach((o) => {
    if (avant[o.id]) return;
    if (!ajoutPossible) avertissements.push("nouvelle réponse « " + o.label + " »");
  });

  if (!clos) return avertissements;
  // Après la clôture, les pronos sont dévoilés : la date ne se repousse que par « Rouvrir le pari ».
  if (dateMs(nouveau.cloture) > maintenant) throw erreur("Ce pari est clos : pour le rouvrir, utilise le bloc « Rouvrir le pari » plus bas.");
  (actuel.options || []).forEach((o) => {
    if (!apres[o.id]) throw erreur("Ce pari est clos : la réponse « " + o.label + " » ne peut plus être retirée.");
  });
  return avertissements;
}

// ---------- Statistiques dévoilées à la clôture ----------

function statistiques(pari, pronos) {
  const stats = { participants: pronos.length };
  if (pari.type === "choix") {
    stats.compte = {};
    // Noms écrits par les joueurs, regroupés malgré les différences d'accents et de majuscules.
    stats.libres = {};
    pronos.forEach((p) => {
      const id = p.reponse && p.reponse.option;
      if (id) stats.compte[id] = (stats.compte[id] || 0) + 1;
      const libre = p.reponse && p.reponse.libre;
      if (libre) {
        const k = slug(libre);
        if (!stats.libres[k]) stats.libres[k] = { nom: libre, n: 0 };
        stats.libres[k].n++;
      }
    });
  } else if (pari.type === "oui_non") {
    stats.oui = {};
    stats.non = {};
    pronos.forEach((p) => {
      const reps = (p.reponse && p.reponse.reponses) || {};
      Object.keys(reps).forEach((id) => {
        if (reps[id] === "oui") stats.oui[id] = (stats.oui[id] || 0) + 1;
        if (reps[id] === "non") stats.non[id] = (stats.non[id] || 0) + 1;
      });
    });
  } else if (pari.type === "classement") {
    stats.compte = {};
    stats.parPlace = {};
    pronos.forEach((p) => {
      ((p.reponse && p.reponse.ordre) || []).forEach((id, i) => {
        stats.compte[id] = (stats.compte[id] || 0) + 1;
        if (!stats.parPlace[id]) stats.parPlace[id] = [];
        stats.parPlace[id][i] = (stats.parPlace[id][i] || 0) + 1;
      });
    });
  } else if (pari.type === "estimation") {
    const valeurs = pronos
      .map((p) => Number(p.reponse && p.reponse.valeur))
      .filter((v) => isFinite(v))
      .sort((a, b) => a - b);
    stats.valeurs = valeurs;
    if (valeurs.length) {
      const somme = valeurs.reduce((a, b) => a + b, 0);
      stats.moyenne = arrondir(somme / valeurs.length, 2);
      const m = Math.floor(valeurs.length / 2);
      stats.mediane = valeurs.length % 2 ? valeurs[m] : arrondir((valeurs[m - 1] + valeurs[m]) / 2, 2);
    }
  } else if (pari.type === "scores") {
    const sommes = {};
    const nbs = {};
    pronos.forEach((p) => {
      const v = (p.reponse && p.reponse.valeurs) || {};
      Object.keys(v).forEach((id) => {
        sommes[id] = (sommes[id] || 0) + Number(v[id]);
        nbs[id] = (nbs[id] || 0) + 1;
      });
    });
    stats.moyennes = {};
    Object.keys(sommes).forEach((id) => { stats.moyennes[id] = arrondir(sommes[id] / nbs[id], 1); });
  } else if (pari.type === "vote") {
    stats.vais = {};
    stats.voudrais = {};
    stats.libres = { vais: {}, voudrais: {} };
    pronos.forEach((p) => {
      const r = p.reponse || {};
      if (r.vais) stats.vais[r.vais] = (stats.vais[r.vais] || 0) + 1;
      if (r.voudrais) stats.voudrais[r.voudrais] = (stats.voudrais[r.voudrais] || 0) + 1;
      if (r.vais_libre) stats.libres.vais[r.vais_libre] = (stats.libres.vais[r.vais_libre] || 0) + 1;
      if (r.voudrais_libre) stats.libres.voudrais[r.voudrais_libre] = (stats.libres.voudrais[r.voudrais_libre] || 0) + 1;
    });
  } else if (pari.type === "nombres") {
    const sommes = {};
    const nbs = {};
    pronos.forEach((p) => {
      const v = (p.reponse && p.reponse.valeurs) || {};
      Object.keys(v).forEach((id) => { sommes[id] = (sommes[id] || 0) + Number(v[id]); nbs[id] = (nbs[id] || 0) + 1; });
    });
    stats.moyennes = {};
    stats.nbs = nbs;
    Object.keys(sommes).forEach((id) => { stats.moyennes[id] = Math.round(sommes[id] / nbs[id]); });
  } else if (pari.type === "ralliements") {
    stats.issues = {};
    pronos.forEach((p) => {
      const c = (p.reponse && p.reponse.choix) || {};
      Object.keys(c).forEach((id) => {
        if (!stats.issues[id]) stats.issues[id] = { reste: 0, retrait: 0, ralliement: 0 };
        stats.issues[id][c[id]] = (stats.issues[id][c[id]] || 0) + 1;
      });
    });
  } else if (pari.type === "top") {
    stats.compte = {};
    pronos.forEach((p) => {
      ((p.reponse && p.reponse.ordre) || []).forEach((id) => { stats.compte[id] = (stats.compte[id] || 0) + 1; });
    });
  }
  return stats;
}

// ---------- Duels ----------

// aParie(id) : ce joueur a-t-il un prono sur le pari du duel ?
// Un duel où l'un des deux n'a pas parié est annulé : sinon, défier tous les joueurs inactifs
// donnerait des victoires sans risque. Tant que le pari n'est pas résolu, le duel reste « en cours »
// pour tout le monde, afin de ne pas révéler qui a parié.
function issueDuel(duel, pariEtat, pointsDe, aParie) {
  if (pariEtat !== "resolu") return { statut: "en_cours" };
  if (!aParie(duel.lanceur) || !aParie(duel.adversaire)) return { statut: "annule" };
  const a = pointsDe(duel.lanceur);
  const b = pointsDe(duel.adversaire);
  if (a === b) return { statut: "nul", pointsLanceur: a, pointsAdversaire: b };
  return { statut: "termine", gagnant: a > b ? duel.lanceur : duel.adversaire, pointsLanceur: a, pointsAdversaire: b };
}

// ---------- Classement, évolution et trophées ----------

// Règles des duels : { gain, perte }, réglées par l'admin.
function lireReglesDuels(app) {
  let rec = null;
  try { rec = app.findFirstRecordByFilter("reglages", "cle = 'duels'"); } catch (err) { rec = null; }
  const v = rec ? lireJSON(rec, "valeur", {}) || {} : {};
  const n = (x, d) => (x === undefined || x === null || x === "" || !isFinite(Number(x)) ? d : Math.max(0, Math.round(Number(x))));
  return { gain: n(v.gain, BONUS_DUEL), perte: n(v.perte, PERTE_DUEL) };
}

function ecrireReglesDuels(app, regles) {
  let rec = null;
  try { rec = app.findFirstRecordByFilter("reglages", "cle = 'duels'"); } catch (err) { rec = null; }
  if (!rec) {
    rec = new Record(app.findCollectionByNameOrId("reglages"));
    rec.set("cle", "duels");
  }
  rec.set("valeur", regles);
  app.save(rec);
}

// ---------- Calendrier de l'élection ----------
// Sept dates, dans l'ordre, en ISO UTC. Les quatre étapes s'enchaînent : chacune commence à la fin de la précédente.
// « cloture_parrainages » : clôture proposée pour les paris de l'étape Parrainages, avant le décret, car le Conseil
// constitutionnel publie les parrainages dès le début de la collecte.
// Réglables par l'admin (reglages, clé « calendrier »). Par défaut : la présidentielle 2027, heure de Paris.
const DATES_CALENDRIER = ["debut_campagne", "cloture_parrainages", "decret", "fin_parrainages", "premier_tour", "second_tour", "trophees"];
const CALENDRIER_DEFAUT = {
  dates: {
    debut_campagne: "2026-10-31T23:00:00.000Z", // 1er novembre 2026, 0 h
    cloture_parrainages: "2027-01-15T19:00:00.000Z", // 15 janvier 2027, 20 h : marge avant le décret
    decret: "2027-02-06T23:00:00.000Z", // 7 février 2027, 0 h : décret de convocation, au plus tard (estimation)
    fin_parrainages: "2027-03-12T17:00:00.000Z", // 12 mars 2027, 18 h (estimation)
    premier_tour: "2027-04-18T18:00:00.000Z", // 18 avril 2027, 20 h
    second_tour: "2027-05-02T18:00:00.000Z", // 2 mai 2027, 20 h
    trophees: "2027-05-02T22:00:00.000Z", // 3 mai 2027, 0 h
  },
  estimees: { decret: true, fin_parrainages: true },
};

function lireCalendrier(app) {
  let rec = null;
  try { rec = app.findFirstRecordByFilter("reglages", "cle = 'calendrier'"); } catch (err) { rec = null; }
  const v = rec ? lireJSON(rec, "valeur", {}) || {} : {};
  const dates = {};
  const estimees = {};
  DATES_CALENDRIER.forEach((k) => {
    const ms = dateMs((v.dates || {})[k]);
    dates[k] = ms ? new Date(ms).toISOString() : CALENDRIER_DEFAUT.dates[k];
    estimees[k] = v.estimees ? !!v.estimees[k] : !!CALENDRIER_DEFAUT.estimees[k];
  });
  return { dates: dates, estimees: estimees, parDefaut: !rec };
}

// Contrôle et enregistre le calendrier saisi par l'admin. Renvoie le calendrier enregistré.
function ecrireCalendrier(app, saisie) {
  const libelles = {
    debut_campagne: "Début de la campagne", cloture_parrainages: "Clôture des paris sur les parrainages", decret: "Décret de convocation", fin_parrainages: "Fin des parrainages",
    premier_tour: "1er tour", second_tour: "2nd tour", trophees: "Remise des trophées",
  };
  const dates = {};
  const estimees = {};
  DATES_CALENDRIER.forEach((k, i) => {
    const ms = dateMs(((saisie || {}).dates || {})[k]);
    if (!ms) throw new BadRequestError(libelles[k] + " : date manquante ou non valide.");
    if (i > 0) {
      const avant = DATES_CALENDRIER[i - 1];
      // La remise des trophées peut tomber le jour du 2nd tour, et le décret le jour de la clôture des paris.
      const ok = k === "trophees" || k === "decret" ? ms >= dateMs(dates[avant]) : ms > dateMs(dates[avant]);
      if (!ok) throw new BadRequestError(libelles[k] + " doit venir après « " + libelles[avant] + " ».");
    }
    dates[k] = new Date(ms).toISOString();
    estimees[k] = !!(((saisie || {}).estimees || {})[k]);
  });
  let rec = null;
  try { rec = app.findFirstRecordByFilter("reglages", "cle = 'calendrier'"); } catch (err) { rec = null; }
  if (!rec) {
    rec = new Record(app.findCollectionByNameOrId("reglages"));
    rec.set("cle", "calendrier");
  }
  rec.set("valeur", { dates: dates, estimees: estimees });
  app.save(rec);
  return lireCalendrier(app);
}

// Retour aux dates par défaut : le réglage est supprimé.
function calendrierParDefaut(app) {
  let rec = null;
  try { rec = app.findFirstRecordByFilter("reglages", "cle = 'calendrier'"); } catch (err) { rec = null; }
  if (rec) app.delete(rec);
  return lireCalendrier(app);
}

function classementComplet(joueurs, guildes, paris, pronos, duels, regles, historique) {
  const gain = regles ? regles.gain : BONUS_DUEL;
  const perte = regles ? regles.perte : PERTE_DUEL;
  const maintenant = Date.now();
  const parisParId = {};
  paris.forEach((p) => { parisParId[p.id] = p; });
  const resolus = paris
    .filter((p) => p.statut === "resolu")
    .sort((a, b) => dateMs(a.resolu_le) - dateMs(b.resolu_le) || dateMs(a.cloture) - dateMs(b.cloture));

  const totaux = {};
  const parPhase = {};
  const nbParis = {};
  const pointsParPari = {};
  joueurs.forEach((j) => {
    totaux[j.id] = 0;
    parPhase[j.id] = { campagne: 0, parrainages: 0, premier_tour: 0, second_tour: 0 };
    nbParis[j.id] = 0;
  });
  pronos.forEach((pr) => {
    const pari = parisParId[pr.pari];
    if (!pari || totaux[pr.joueur] === undefined) return;
    nbParis[pr.joueur]++;
    if (pari.statut !== "resolu") return;
    totaux[pr.joueur] += pr.points;
    parPhase[pr.joueur][pari.phase] = (parPhase[pr.joueur][pari.phase] || 0) + pr.points;
    if (!pointsParPari[pr.pari]) pointsParPari[pr.pari] = {};
    pointsParPari[pr.pari][pr.joueur] = pr.points;
  });

  // Duels : le gagnant gagne des points, le perdant peut en perdre ; comptés avec le pari du duel.
  const bonusParPari = {};
  const ajouter = (id, pari, v) => {
    if (!v || totaux[id] === undefined) return;
    totaux[id] += v;
    parPhase[id][pari.phase] = (parPhase[id][pari.phase] || 0) + v;
    if (!bonusParPari[pari.id]) bonusParPari[pari.id] = {};
    bonusParPari[pari.id][id] = (bonusParPari[pari.id][id] || 0) + v;
  };
  duels.forEach((d) => {
    const pari = parisParId[d.pari];
    if (!pari || pari.statut !== "resolu") return;
    const pts = pointsParPari[d.pari] || {};
    const issue = issueDuel(d, "resolu", (id) => pts[id] || 0, (id) => pts[id] !== undefined);
    if (issue.statut !== "termine") return;
    ajouter(issue.gagnant, pari, gain);
    ajouter(issue.gagnant === d.lanceur ? d.adversaire : d.lanceur, pari, -perte);
  });

  const listeJoueurs = joueurs
    .map((j) => ({ id: j.id, pseudo: j.pseudo, guilde: j.guilde, points: totaux[j.id], parPhase: parPhase[j.id], nbParis: nbParis[j.id] }))
    .sort((a, b) => b.points - a.points || a.pseudo.localeCompare(b.pseudo));
  listeJoueurs.forEach((j, i) => {
    j.rang = i > 0 && listeJoueurs[i - 1].points === j.points ? listeJoueurs[i - 1].rang : i + 1;
  });

  const listeGuildes = guildes
    .map((g) => {
      // Les joueurs mis hors calcul par l'admin ne comptent ni dans le total ni dans la moyenne.
      const tous = joueurs.filter((j) => j.guilde === g.id);
      const membres = tous.filter((j) => !j.horsGuilde);
      const total = membres.reduce((s, j) => s + totaux[j.id], 0);
      return {
        id: g.id, nom: g.nom, couleur: g.couleur, membres: membres.length, horsCalcul: tous.length - membres.length,
        total: total, moyenne: membres.length ? Math.round(total / membres.length) : 0,
      };
    })
    .sort((a, b) => b.moyenne - a.moyenne || b.membres - a.membres);
  listeGuildes.forEach((g, i) => {
    g.rang = i > 0 && listeGuildes[i - 1].moyenne === g.moyenne ? listeGuildes[i - 1].rang : i + 1;
  });

  // Évolution : points cumulés après chaque pari résolu.
  const cumul = {};
  joueurs.forEach((j) => { cumul[j.id] = 0; });
  const series = {};
  joueurs.forEach((j) => { series[j.id] = []; });
  resolus.forEach((p) => {
    const pts = pointsParPari[p.id] || {};
    const bonus = bonusParPari[p.id] || {};
    joueurs.forEach((j) => {
      cumul[j.id] += (pts[j.id] || 0) + (bonus[j.id] || 0);
      series[j.id].push(cumul[j.id]);
    });
  });
  const evolution = {
    etapes: resolus.map((p) => ({ id: p.id, titre: p.titre, date: p.resolu_le || p.cloture })),
    series: series,
  };

  // Duels : bilan par joueur.
  const bilanDuels = {};
  joueurs.forEach((j) => { bilanDuels[j.id] = { gagnes: 0, perdus: 0, nuls: 0, enCours: 0 }; });
  const faceAFace = {};
  duels.forEach((d) => {
    const pari = parisParId[d.pari];
    if (!pari) return;
    const pts = pointsParPari[d.pari] || {};
    // pointsParPari ne contient que les joueurs qui ont un prono sur ce pari résolu.
    const issue = issueDuel(d, pari.statut === "resolu" ? "resolu" : "autre", (id) => pts[id] || 0, (id) => pts[id] !== undefined);
    if (issue.statut === "annule") return;
    [d.lanceur, d.adversaire].forEach((id) => {
      if (!bilanDuels[id]) return;
      if (issue.statut === "en_cours") bilanDuels[id].enCours++;
      else if (issue.statut === "nul") bilanDuels[id].nuls++;
      else if (issue.gagnant === id) bilanDuels[id].gagnes++;
      else bilanDuels[id].perdus++;
    });
    // Face-à-face, sur les duels terminés seulement (un duel en cours n'est connu que de ses deux joueurs).
    if (issue.statut === "en_cours") return;
    [[d.lanceur, d.adversaire], [d.adversaire, d.lanceur]].forEach((x) => {
      const moi = x[0];
      const lui = x[1];
      if (!bilanDuels[moi] || !bilanDuels[lui]) return;
      const f = (faceAFace[moi] = faceAFace[moi] || {});
      const c = (f[lui] = f[lui] || { duels: 0, gagnes: 0, perdus: 0, nuls: 0 });
      c.duels++;
      if (issue.statut === "nul") c.nuls++;
      else if (issue.gagnant === moi) c.gagnes++;
      else c.perdus++;
    });
  });
  // Rivalité principale : l'adversaire le plus affronté (duels terminés), puis celui contre qui le bilan est le plus serré.
  Object.keys(faceAFace).forEach((moi) => {
    let rival = null;
    Object.keys(faceAFace[moi]).forEach((lui) => {
      const c = faceAFace[moi][lui];
      const ecart = Math.abs(c.gagnes - c.perdus);
      if (!rival || c.duels > rival.duels || (c.duels === rival.duels && ecart < Math.abs(rival.gagnes - rival.perdus))) rival = Object.assign({ id: lui }, c);
    });
    if (rival) bilanDuels[moi].rival = rival;
  });

  const trophees = calculerTrophees(joueurs, listeJoueurs, paris, parisParId, pronos, bilanDuels, maintenant, historique || []);
  // Le bonus des duels a déjà été ajouté aux totaux, plus haut.
  const termine = paris.length > 0 && paris.every((p) => p.statut === "resolu" || p.statut === "brouillon") &&
    paris.some((p) => p.phase === "second_tour" && p.statut === "resolu");

  return { joueurs: listeJoueurs, guildes: listeGuildes, evolution: evolution, duels: bilanDuels, trophees: trophees, termine: termine };
}

function meilleurs(valeurs, joueursParId, sens, minimum) {
  // valeurs : { idJoueur: nombre }. sens "max" ou "min". On ignore les valeurs nulles ou sous le minimum.
  let meilleur = null;
  Object.keys(valeurs).forEach((id) => {
    const v = valeurs[id];
    if (v === null || v === undefined || !isFinite(v)) return;
    if (minimum !== undefined && v < minimum) return;
    if (meilleur === null || (sens === "max" ? v > meilleur : v < meilleur)) meilleur = v;
  });
  if (meilleur === null) return { gagnants: [], valeur: null };
  const gagnants = Object.keys(valeurs)
    .filter((id) => valeurs[id] === meilleur && joueursParId[id])
    .map((id) => ({ id: id, pseudo: joueursParId[id].pseudo }));
  return { gagnants: gagnants, valeur: meilleur };
}

function calculerTrophees(joueurs, listeJoueurs, paris, parisParId, pronos, bilanDuels, maintenant, historique) {
  const joueursParId = {};
  joueurs.forEach((j) => { joueursParId[j.id] = j; });
  const actifs = {};
  pronos.forEach((p) => { actifs[p.joueur] = true; });

  const champion = {};
  const boulet = {};
  listeJoueurs.forEach((j) => {
    if (!actifs[j.id]) return;
    champion[j.id] = j.points;
    boulet[j.id] = j.points;
  });
  const auMoinsUnResolu = paris.some((p) => p.statut === "resolu");

  const visionnaire = {};
  const sniper = {};
  const girouette = {};
  const kamikaze = {};
  const retardataire = {};
  const mouton = {};
  const decu = {};
  const pilePoil = {};

  // Majorité par pari à choix clos.
  const majorite = {};
  paris.forEach((p) => {
    if (p.type !== "choix") return;
    const etat = etatPari(p, maintenant);
    if (etat !== "clos" && etat !== "resolu") return;
    const compte = {};
    pronos.forEach((pr) => {
      if (pr.pari === p.id && pr.reponse && pr.reponse.option) compte[pr.reponse.option] = (compte[pr.reponse.option] || 0) + 1;
    });
    let max = 0;
    Object.keys(compte).forEach((id) => { if (compte[id] > max) max = compte[id]; });
    majorite[p.id] = Object.keys(compte).filter((id) => compte[id] === max && max > 1);
  });

  pronos.forEach((pr) => {
    const p = parisParId[pr.pari];
    if (!p || !pr.reponse) return;
    const j = pr.joueur;
    const etat = etatPari(p, maintenant);
    // Tant qu'un pari est ouvert, les trophées n'en tiennent pas compte : un compteur qui bouge
    // (Kamikaze, Girouette) trahirait ce qu'un joueur vient de parier avant la clôture.
    if (etat !== "clos" && etat !== "resolu") return;
    girouette[j] = (girouette[j] || 0) + pr.modifs;

    const cloture = dateMs(p.cloture);
    const maj = dateMs(pr.maj);
    if (maj && cloture - maj <= 3600 * 1000 && cloture - maj >= 0) retardataire[j] = (retardataire[j] || 0) + 1;

    // Kamikaze : réponses sur des probabilités inférieures à 10 %.
    const options = p.options || [];
    const pctDe = (id) => { const o = trouverOption(options, id); return o && o.pct !== null ? Number(o.pct) : null; };
    if (p.type === "choix") {
      const pct = pctDe(pr.reponse.option);
      if (pct !== null && pct < 10) kamikaze[j] = (kamikaze[j] || 0) + 1;
    } else if (p.type === "classement") {
      (pr.reponse.ordre || []).forEach((id) => { const pct = pctDe(id); if (pct !== null && pct < 10) kamikaze[j] = (kamikaze[j] || 0) + 1; });
    } else if (p.type === "oui_non") {
      const reps = pr.reponse.reponses || {};
      Object.keys(reps).forEach((id) => {
        const pct = pctDe(id);
        if (pct === null) return;
        if ((reps[id] === "oui" && pct < 10) || (reps[id] === "non" && pct > 90)) kamikaze[j] = (kamikaze[j] || 0) + 1;
      });
    }

    if (p.type === "choix" && majorite[p.id] && majorite[p.id].indexOf(pr.reponse.option) >= 0) mouton[j] = (mouton[j] || 0) + 1;

    if (p.statut !== "resolu" || !p.resultat) return;

    // Visionnaire : la bonne réponse avec la plus faible probabilité.
    let plusRare = null;
    const garder = (pct) => { if (pct !== null && (plusRare === null || pct < plusRare)) plusRare = pct; };
    if (p.type === "choix" && pr.reponse.option === p.resultat.option) garder(pctDe(pr.reponse.option));
    if (p.type === "classement") {
      (pr.reponse.ordre || []).forEach((id, i) => { if ((p.resultat.ordre || [])[i] === id) garder(pctDe(id)); });
    }
    if (p.type === "oui_non") {
      const reps = pr.reponse.reponses || {};
      const oui = p.resultat.oui || [];
      Object.keys(reps).forEach((id) => {
        const pct = pctDe(id);
        if (pct === null) return;
        if (reps[id] === "oui" && oui.indexOf(id) >= 0) garder(pct);
        if (reps[id] === "non" && oui.indexOf(id) < 0) garder(100 - pct);
      });
    }
    if (plusRare !== null && (visionnaire[j] === undefined || plusRare < visionnaire[j])) visionnaire[j] = plusRare;

    if (p.type === "estimation" || p.type === "scores" || p.type === "nombres") sniper[j] = (sniper[j] || 0) + pr.points;
    if (p.type === "nombres") {
      const reels = p.resultat.valeurs || {};
      const donnes = pr.reponse.valeurs || {};
      Object.keys(donnes).forEach((id) => {
        if (reels[id] !== undefined && reels[id] !== null && Number(donnes[id]) === Number(reels[id])) pilePoil[j] = (pilePoil[j] || 0) + 1;
      });
    }

    // Grand Déçu : le candidat souhaité au 1er tour qui a fait le plus petit score.
    if (p.type === "vote" && p.phase === "premier_tour" && pr.reponse.voudrais) {
      const pcts = p.resultat.pourcentages || {};
      const v = pcts[pr.reponse.voudrais];
      if (v !== undefined && isFinite(Number(v))) decu[j] = Number(v);
    }
  });

  // Le Malhonnête : paris clos où le joueur a enregistré au moins une réponse après la clôture
  // effective (date de clôture actuelle du pari), hors « Mon vote ». Départage : nombre de ces paris où
  // une réponse tardive aurait rapporté plus que la réponse qui compte.
  const tricheur = {};
  const tricheurJuste = {};
  const pronoDe = {};
  pronos.forEach((pr) => { pronoDe[pr.joueur + "|" + pr.pari] = pr; });
  const tardives = {};
  historique.forEach((h) => {
    const p = parisParId[h.pari];
    if (!p || p.type === "vote" || !h.reponse) return;
    const etat = etatPari(p, maintenant);
    if (etat !== "clos" && etat !== "resolu") return;
    if (dateMs(h.le) <= dateMs(p.cloture)) return;
    const k = h.joueur + "|" + h.pari;
    (tardives[k] = tardives[k] || { joueur: h.joueur, pari: p, reponses: [] }).reponses.push(h.reponse);
  });
  Object.keys(tardives).forEach((k) => {
    const x = tardives[k];
    tricheur[x.joueur] = (tricheur[x.joueur] || 0) + 1;
    if (x.pari.statut !== "resolu" || !x.pari.resultat) return;
    const retenue = pronoDe[k] ? calculerPoints(x.pari, pronoDe[k].reponse, x.pari.resultat) : 0;
    if (x.reponses.some((r) => calculerPoints(x.pari, r, x.pari.resultat) > retenue)) tricheurJuste[x.joueur] = (tricheurJuste[x.joueur] || 0) + 1;
  });

  const t = [];
  const ajouter = (cle, nom, description, res, detail) => {
    t.push({ cle: cle, nom: nom, description: description, gagnants: res.gagnants, valeur: res.valeur, detail: res.valeur === null ? "" : detail(res.valeur) });
  };
  const pluriel = (n, mot) => n + " " + mot + (n > 1 ? "s" : "");

  ajouter("champion", "Le Champion", "Le plus de points au classement général.",
    auMoinsUnResolu ? meilleurs(champion, joueursParId, "max") : { gagnants: [], valeur: null }, (v) => pluriel(v, "point"));
  ajouter("boulet", "Le Boulet d’or", "Le moins de points au classement général, parmi les joueurs qui ont parié.",
    auMoinsUnResolu ? meilleurs(boulet, joueursParId, "min") : { gagnants: [], valeur: null }, (v) => pluriel(v, "point"));
  ajouter("decu", "Le Grand Déçu", "Son candidat de cœur du 1er tour a fait le plus petit score.",
    meilleurs(decu, joueursParId, "min"), (v) => String(v).replace(".", ",") + " % pour son candidat de cœur");
  ajouter("visionnaire", "Le Visionnaire", "A trouvé la bonne réponse la moins probable.",
    meilleurs(visionnaire, joueursParId, "min"), (v) => "bonne réponse donnée à " + v + " %");
  ajouter("sniper", "Le Sniper", "Le plus de points sur les paris d’estimation, de scores et de nombres de parrainages.",
    meilleurs(sniper, joueursParId, "max", 1), (v) => pluriel(v, "point"));
  ajouter("duelliste", "Le Duelliste", "Le plus de duels gagnés.",
    meilleurs(Object.keys(bilanDuels).reduce((o, id) => { o[id] = bilanDuels[id].gagnes; return o; }, {}), joueursParId, "max", 1),
    (v) => pluriel(v, "duel") + " " + (v > 1 ? "gagnés" : "gagné"));
  ajouter("kamikaze", "Le Kamikaze", "Le plus de réponses sur des probabilités de moins de 10 %.",
    meilleurs(kamikaze, joueursParId, "max", 1), (v) => pluriel(v, "réponse"));
  ajouter("girouette", "La Girouette", "Le plus de changements d’avis avant la clôture, tous paris confondus.",
    meilleurs(girouette, joueursParId, "max", 1), (v) => pluriel(v, "modification"));
  ajouter("mouton", "Le Mouton", "Le plus souvent du même avis que la majorité du groupe.",
    meilleurs(mouton, joueursParId, "max", 1), (v) => v + " fois");
  ajouter("pile_poil", "Le Pile-Poil", "Le plus de nombres de parrainages trouvés tout pile.",
    meilleurs(pilePoil, joueursParId, "max", 1), (v) => pluriel(v, "nombre") + " tout pile");
  ajouter("retardataire", "Le Retardataire", "Le plus de paris dont la dernière réponse a été donnée dans l’heure avant la clôture.",
    meilleurs(retardataire, joueursParId, "max", 1), (v) => pluriel(v, "pari"));

  const triche = meilleurs(tricheur, joueursParId, "max", 1);
  let justes = 0;
  if (triche.gagnants.length) {
    justes = Math.max.apply(null, triche.gagnants.map((g) => tricheurJuste[g.id] || 0));
    triche.gagnants = triche.gagnants.filter((g) => (tricheurJuste[g.id] || 0) === justes);
  }
  ajouter("tricheur", "Le Malhonnête", "Le plus de paris avec une réponse enregistrée après la clôture, hors « Mon vote ».",
    triche, (v) => pluriel(v, "pari") + (justes ? ", dont " + justes + " où la réponse tardive était meilleure" : ""));
  return t;
}

// ---------- Tableau des candidats : cotes calculées, paris reliés, résultats déduits ----------
//
// L'admin tient un seul tableau : pour chaque candidat, son statut, sa cote pour les 500 signatures,
// ses intentions de vote aux deux tours, puis ses scores réels. Plus le vote blanc et l'abstention réels.
// Les paris « reliés » (config.lien) en tirent leurs réponses, leurs cotes et leur résultat.

// Bords politiques, pour les sons. « autre » regroupe aussi les souverainistes.
const BORDS = ["extreme_gauche", "gauche", "ecolo", "centre", "droite", "extreme_droite", "autre"];
const BORD_SOURCE = { gauche: "gauche", ecolo: "ecolo", centre: "centre", droite: "droite", extdroite: "extreme_droite", souverainiste: "autre", autre: "autre" };
// La source classe l'extrême gauche avec la gauche : on la repère par le parti.
const PARTIS_EXTREME_GAUCHE = /lutte ouvri|npa|r[ée]volution permanente|parti ouvrier ind[ée]pendant/i;

const NOMS_TYPES = { choix: "Un seul choix", oui_non: "Oui ou non, par candidat", classement: "Classement", estimation: "Estimation", vote: "Mon vote", scores: "Scores", nombres: "Nombres", ralliements: "Ralliements", top: "Top" };
const BLANC = { id: "x_blanc", label: "Vote blanc" };
const ABSTENTION = { id: "x_abstention", label: "Abstention" };
const PERSONNE = { id: "x_personne", label: "Personne avant la clôture" };

// Écart type de l'erreur des sondages, en points, selon l'intention de vote : environ 4 points
// pour un candidat à 30 %, 1 point pour un candidat à 4 %.
function ecartTypeSondage(intention) {
  return 0.5 + 0.12 * intention;
}
const TIRAGES = 10000;
// Écart type, en points, de la part du premier finaliste au 2nd tour.
const ECART_TYPE_T2 = 3.5;

function nombreOuNull(v) {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(String(v).replace(",", "."));
  return isFinite(n) ? n : null;
}

// Générateur pseudo-aléatoire à graine fixe : les mêmes intentions donnent toujours les mêmes cotes.
function generateur(graine) {
  let a = graine >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Ramène des probabilités entre 1 et 99 % en gardant leur somme égale à la cible (100, ou 300 pour 3 places).
function ajusterSomme(valeurs, cible) {
  const ids = Object.keys(valeurs);
  const v = {};
  ids.forEach((id) => { v[id] = Math.max(0, Number(valeurs[id]) || 0); });
  const fixe = {};
  for (let tour = 0; tour < 30; tour++) {
    let sommeFixe = 0;
    let sommeLibre = 0;
    const libres = ids.filter((id) => !fixe[id]);
    ids.forEach((id) => { if (fixe[id]) sommeFixe += v[id]; else sommeLibre += v[id]; });
    if (!libres.length) break;
    const reste = cible - sommeFixe;
    libres.forEach((id) => { v[id] = sommeLibre > 0 ? (v[id] * reste) / sommeLibre : reste / libres.length; });
    let change = false;
    libres.forEach((id) => {
      if (v[id] < 1) { v[id] = 1; fixe[id] = true; change = true; }
      else if (v[id] > 99) { v[id] = 99; fixe[id] = true; change = true; }
    });
    if (!change) break;
  }
  const sortie = {};
  ids.forEach((id) => { sortie[id] = arrondir(Math.min(99, Math.max(1, v[id])), 1); });
  return sortie;
}

// Simulation du 1er tour à partir des intentions de vote. Renvoie, pour chaque candidat, ses chances
// d'arriver en tête, d'être qualifié, d'être sur le podium, dans le flop 3, et d'être dernier.
function cotesPremierTour(liste) {
  const n = liste.length;
  const vide = { premier: {}, qualifie: {}, podium: {}, flop: {}, dernier: {} };
  if (!n) return vide;
  const mu = liste.map((c) => { const x = nombreOuNull(c.intention); return x === null ? 0.5 : Math.max(0, x); });
  const sigma = mu.map(ecartTypeSondage);
  const compte = { premier: new Array(n).fill(0), qualifie: new Array(n).fill(0), podium: new Array(n).fill(0), flop: new Array(n).fill(0), dernier: new Array(n).fill(0) };
  const alea = generateur(2027);
  const scores = new Array(n);
  const ordre = new Array(n);
  for (let t = 0; t < TIRAGES; t++) {
    for (let i = 0; i < n; i++) {
      // Loi normale par la méthode de Box-Muller.
      const u = 1 - alea();
      const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * alea());
      scores[i] = Math.max(0, mu[i] + sigma[i] * z) + alea() * 1e-6;
      ordre[i] = i;
    }
    ordre.sort((a, b) => scores[b] - scores[a]);
    compte.premier[ordre[0]]++;
    for (let k = 0; k < Math.min(2, n); k++) compte.qualifie[ordre[k]]++;
    for (let k = 0; k < Math.min(3, n); k++) compte.podium[ordre[k]]++;
    for (let k = Math.max(0, n - 3); k < n; k++) compte.flop[ordre[k]]++;
    compte.dernier[ordre[n - 1]]++;
  }
  const cibles = { premier: 100, qualifie: 100 * Math.min(2, n), podium: 100 * Math.min(3, n), flop: 100 * Math.min(3, n), dernier: 100 };
  const sortie = {};
  Object.keys(compte).forEach((k) => {
    const brut = {};
    liste.forEach((c, i) => { brut[c.id] = (100 * compte[k][i]) / TIRAGES; });
    sortie[k] = ajusterSomme(brut, cibles[k]);
  });
  return sortie;
}

// Fonction de répartition de la loi normale (approximation d'Abramowitz et Stegun).
function repartitionNormale(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

// Chances de gagner le 2nd tour, d'après les intentions de vote des deux finalistes.
function cotesSecondTour(a, b) {
  const ia = nombreOuNull(a.intention_t2);
  const ib = nombreOuNull(b.intention_t2);
  if (ia === null || ib === null || ia + ib <= 0) return null;
  const part = (100 * ia) / (ia + ib);
  const pa = arrondir(Math.min(99, Math.max(1, 100 * repartitionNormale((part - 50) / ECART_TYPE_T2))), 1);
  const sortie = {};
  sortie[a.id] = pa;
  sortie[b.id] = arrondir(100 - pa, 1);
  return sortie;
}

function scrutinParDefaut() {
  return {
    liste_officielle: false, resultats_t1: false, resultats_t2: false,
    t1: { abstention: null, blanc: null }, t2: { abstention: null, blanc: null },
    sondage: null,
  };
}

function lireScrutin(app) {
  let rec = null;
  try { rec = app.findFirstRecordByFilter("reglages", "cle = 'scrutin'"); } catch (err) { rec = null; }
  const s = Object.assign(scrutinParDefaut(), rec ? lireJSON(rec, "valeur", {}) || {} : {});
  s.t1 = Object.assign({ abstention: null, blanc: null }, s.t1 || {});
  s.t2 = Object.assign({ abstention: null, blanc: null }, s.t2 || {});
  return s;
}

function ecrireScrutin(app, s) {
  let rec = null;
  try { rec = app.findFirstRecordByFilter("reglages", "cle = 'scrutin'"); } catch (err) { rec = null; }
  if (!rec) {
    rec = new Record(app.findCollectionByNameOrId("reglages"));
    rec.set("cle", "scrutin");
  }
  rec.set("valeur", s);
  app.save(rec);
}

function donneesCandidat(rec) {
  const d = lireJSON(rec, "donnees", {}) || {};
  return {
    cote_parrainages: nombreOuNull(d.cote_parrainages),
    intention_t1: nombreOuNull(d.intention_t1),
    intention_t2: nombreOuNull(d.intention_t2),
    score_t1: nombreOuNull(d.score_t1),
    score_t2: nombreOuNull(d.score_t2),
    bord: BORDS.indexOf(d.bord) >= 0 ? d.bord : "",
    date_declaration: d.date_declaration || null,
    date_retrait: d.date_retrait || null,
    rallie_a: d.rallie_a || null,
    parrainages: nombreOuNull(d.parrainages),
  };
}

// Un candidat est « en lice » à l'instant t : déclaré au plus tard ce jour-là et pas encore retiré.
// Un pressenti n'est jamais en lice. Sans date de déclaration connue, il compte comme déclaré depuis toujours.
// Un « Retiré » sans date de retrait compte comme retiré depuis toujours.
function enLiceA(c, t) {
  if (c.statut === "pressenti") return false;
  if (c.date_declaration && debutJourParis(c.date_declaration) > t) return false;
  if (c.date_retrait) return debutJourParis(c.date_retrait) > t;
  return c.statut !== "retire";
}

// Un pressenti à l'instant t : encore pressenti, ou déclaré après t.
function pressentiA(c, t) {
  if (c.statut === "pressenti") return true;
  return !!(c.date_declaration && debutJourParis(c.date_declaration) > t);
}

function enLiceAOuverture(ctx, p) {
  const t = dateMs(p.ouverture) || Date.now();
  return ctx.candidats.filter((c) => enLiceA(c, t));
}

// En lice à l'ouverture, plus les candidats déclarés depuis et encore en lice, jusqu'à la clôture.
// Paris des parrainages : un candidat qui se déclare pendant que le pari est ouvert y entre.
function enLiceDepuisOuverture(ctx, p) {
  const ouverture = dateMs(p.ouverture) || Date.now();
  const t = Math.min(Date.now(), dateMs(p.cloture) || Date.now());
  return ctx.candidats.filter((c) => enLiceA(c, ouverture) || enLiceA(c, t));
}

// Le premier événement (retrait ou déclaration) parmi les réponses d'un pari, entre son ouverture et sa clôture.
// Sans événement une fois le pari clos : « Personne avant la clôture ».
// tous : tout candidat du tableau compte, pas seulement les réponses du pari (« Le prochain qui se présente »).
// Le résultat donne aussi les noms des gagnants, pour reconnaître les noms écrits par les joueurs.
function premierEvenement(ctx, p, champ, tous) {
  const ids = (p.options || []).map((o) => o.id);
  const ouverture = dateMs(p.ouverture);
  const cloture = dateMs(p.cloture);
  let premier = null;
  let qui = [];
  ctx.candidats.forEach((c) => {
    if ((!tous && ids.indexOf(c.id) < 0) || !c[champ]) return;
    const t = debutJourParis(c[champ]);
    if (t + 86400000 <= ouverture || t > cloture) return;
    if (premier === null || t < premier) { premier = t; qui = [c.id]; }
    else if (t === premier) qui.push(c.id);
  });
  if (qui.length) {
    const sortie = { option: qui[0] };
    if (qui.length > 1) sortie.ex_aequo = qui.slice(1);
    if (tous) sortie.noms = qui.map((id) => (ctx.candidats.find((c) => c.id === id) || {}).nom).filter(Boolean);
    return sortie;
  }
  if (Date.now() >= cloture && ids.indexOf(PERSONNE.id) >= 0) return { option: PERSONNE.id };
  return null;
}

function tousCandidats(ctx) {
  return ctx.candidats.slice().sort((a, b) => a.nom.localeCompare(b.nom));
}

// Tout ce qu'il faut pour relier les paris au tableau. Les cotes sont calculées à la demande.
function contexteTableau(app) {
  const candidats = app.findRecordsByFilter("candidats", "id != ''", "nom", 0, 0).map((r) =>
    Object.assign({ id: r.id, nom: r.getString("nom"), parti: r.getString("parti"), statut: r.getString("statut") }, donneesCandidat(r)));
  const scrutin = lireScrutin(app);
  const ctx = { app: app, candidats: candidats, scrutin: scrutin, _cache: {} };
  return ctx;
}

// Les candidats du 1er tour : ceux de la liste officielle dès qu'il y en a, sinon les déclarés.
function candidatsPremierTour(ctx) {
  const officiels = ctx.candidats.filter((c) => c.statut === "officiel");
  if (officiels.length || ctx.scrutin.liste_officielle) return officiels;
  return ctx.candidats.filter((c) => c.statut === "declare");
}

// Classement réel du 1er tour : les candidats qui ont un score, du plus haut au plus bas.
function classementReel(liste, champ) {
  return liste.filter((c) => c[champ] !== null).slice().sort((a, b) => b[champ] - a[champ]);
}

function finalistes(ctx) {
  const ordre = classementReel(candidatsPremierTour(ctx), "score_t1");
  return ordre.length >= 2 ? ordre.slice(0, 2) : [];
}

// La simulation prend une seconde ou plus sur un petit serveur : son résultat est gardé dans « reglages »
// et réutilisé tant que la liste des candidats du 1er tour et leurs intentions ne changent pas.
function cotesT1(ctx) {
  if (ctx._cache.t1) return ctx._cache.t1;
  const liste = candidatsPremierTour(ctx).map((c) => ({ id: c.id, intention: c.intention_t1 }));
  const cle = "v1|" + TIRAGES + "|" + liste.map((c) => c.id + ":" + (c.intention === null ? "" : c.intention)).join(",");
  let rec = null;
  if (ctx.app) {
    try { rec = ctx.app.findFirstRecordByFilter("reglages", "cle = 'cache_cotes'"); } catch (err) { rec = null; }
    const v = rec ? lireJSON(rec, "valeur", null) : null;
    if (v && v.cle === cle && v.cotes) { ctx._cache.t1 = v.cotes; return v.cotes; }
  }
  const cotes = cotesPremierTour(liste);
  ctx._cache.t1 = cotes;
  if (ctx.app) {
    try {
      if (!rec) {
        rec = new Record(ctx.app.findCollectionByNameOrId("reglages"));
        rec.set("cle", "cache_cotes");
      }
      rec.set("valeur", { cle: cle, cotes: cotes });
      ctx.app.save(rec);
    } catch (err) { /* le cache est facultatif */ }
  }
  return cotes;
}

// « Le prochain qui se désiste » : plus un candidat est bas dans les sondages, plus il a de chances de se retirer.
// Cote propre à chaque candidat, indépendante du nombre de candidats : COTE_BASE_DESISTEMENT % pour un absent des
// sondages (0 %), divisée par 5 tous les PAS_DESISTEMENT points d'intention de vote au 1er tour :
// 25 % × 5^(−intention ÷ 15). Soit 40 points pour un absent, 200 à 15 %, 300 (plafond) à partir de 20 % environ.
// Bornée entre 1 et 99 %, au dixième. Les cotes ne font pas 100 % au total. « Personne » : PCT_PERSONNE_DESISTEMENT %.
const PCT_PERSONNE_DESISTEMENT = 20;
const COTE_BASE_DESISTEMENT = 25;
const PAS_DESISTEMENT = 15;
function cotesDesistement(liste) {
  const cotes = {};
  liste.forEach((c) => {
    const x = c.intention_t1 === null || c.intention_t1 === undefined || !isFinite(Number(c.intention_t1)) ? 0 : Math.max(0, Number(c.intention_t1));
    cotes[c.id] = Math.min(99, Math.max(1, Math.round(COTE_BASE_DESISTEMENT * Math.pow(5, -x / PAS_DESISTEMENT) * 10) / 10));
  });
  return cotes;
}

function optionsCandidats(liste, cotes) {
  return liste.map((c) => ({ id: c.id, label: c.nom, pct: cotes ? (cotes[c.id] === undefined ? null : cotes[c.id]) : null }));
}

function valeursScores(liste, champ) {
  const v = {};
  for (let i = 0; i < liste.length; i++) {
    if (liste[i][champ] === null) return null;
    v[liste[i].id] = liste[i][champ];
  }
  return liste.length ? v : null;
}

function pourcentagesVote(liste, champ, tour) {
  const p = {};
  liste.forEach((c) => { if (c[champ] !== null) p[c.id] = c[champ]; });
  if (tour.blanc !== null && tour.blanc !== undefined) p[BLANC.id] = tour.blanc;
  if (tour.abstention !== null && tour.abstention !== undefined) p[ABSTENTION.id] = tour.abstention;
  return p;
}

function valeurTour(ctx, tour, champ, drapeau) {
  if (!ctx.scrutin[drapeau]) return null;
  const v = nombreOuNull(ctx.scrutin[tour][champ]);
  return v === null ? null : { valeur: v };
}

// options(ctx) : les réponses possibles, avec leur cote (null si le lien ne fixe pas les réponses).
// resultat(ctx, pari) : le résultat officiel, ou null tant qu'il n'est pas connu.
const LIENS = {
  parrainages: {
    nom: "Les 500 signatures", type: "oui_non", sansRetires: true,
    options: (ctx) => ctx.candidats.filter((c) => c.statut === "declare" || c.statut === "officiel" || c.statut === "non_retenu")
      .map((c) => ({ id: c.id, label: c.nom, pct: c.cote_parrainages })),
    resultat: (ctx, p) => ctx.scrutin.liste_officielle ? { oui: officielsParrainages(ctx).map((c) => c.id), retires: idsRetires(ctx, p) } : null,
  },
  nb_officiels: {
    nom: "Le nombre de candidats officiels", type: "estimation", options: null,
    resultat: (ctx) => ctx.scrutin.liste_officielle ? { valeur: officielsParrainages(ctx).length } : null,
  },
  podium_t1: {
    nom: "Le podium du 1er tour", type: "classement",
    options: (ctx) => optionsCandidats(candidatsPremierTour(ctx), cotesT1(ctx).podium),
    resultat: (ctx, p) => {
      if (!ctx.scrutin.resultats_t1) return null;
      const ids = (p.options || []).map((o) => o.id);
      const ordre = classementReel(ctx.candidats.filter((c) => ids.indexOf(c.id) >= 0), "score_t1");
      const places = Number(p.config.places) || 3;
      return ordre.length >= places ? { ordre: ordre.slice(0, places).map((c) => c.id) } : null;
    },
  },
  flop_t1: {
    nom: "Le flop 3 du 1er tour", type: "classement",
    options: (ctx) => optionsCandidats(candidatsPremierTour(ctx), cotesT1(ctx).flop),
    resultat: (ctx, p) => {
      if (!ctx.scrutin.resultats_t1) return null;
      const ids = (p.options || []).map((o) => o.id);
      const ordre = classementReel(ctx.candidats.filter((c) => ids.indexOf(c.id) >= 0), "score_t1").reverse();
      const places = Number(p.config.places) || 3;
      return ordre.length >= places ? { ordre: ordre.slice(0, places).map((c) => c.id) } : null;
    },
  },
  boulet_t1: {
    nom: "Le pire score du 1er tour", type: "choix",
    options: (ctx) => optionsCandidats(candidatsPremierTour(ctx), cotesT1(ctx).dernier),
    resultat: (ctx, p) => {
      if (!ctx.scrutin.resultats_t1) return null;
      const ids = (p.options || []).map((o) => o.id);
      const ordre = classementReel(ctx.candidats.filter((c) => ids.indexOf(c.id) >= 0), "score_t1");
      return ordre.length ? { option: ordre[ordre.length - 1].id } : null;
    },
  },
  en_tete_t1: {
    nom: "Le premier du 1er tour", type: "choix",
    options: (ctx) => optionsCandidats(candidatsPremierTour(ctx), cotesT1(ctx).premier),
    resultat: (ctx, p) => {
      if (!ctx.scrutin.resultats_t1) return null;
      const ids = (p.options || []).map((o) => o.id);
      const ordre = classementReel(ctx.candidats.filter((c) => ids.indexOf(c.id) >= 0), "score_t1");
      return ordre.length ? { option: ordre[0].id } : null;
    },
  },
  scores_t1: {
    nom: "Les scores du 1er tour", type: "scores",
    options: (ctx) => optionsCandidats(candidatsPremierTour(ctx), null),
    resultat: (ctx, p) => {
      if (!ctx.scrutin.resultats_t1) return null;
      const ids = (p.options || []).map((o) => o.id);
      const v = valeursScores(ctx.candidats.filter((c) => ids.indexOf(c.id) >= 0), "score_t1");
      return v ? { valeurs: v } : null;
    },
  },
  abstention_t1: { nom: "L’abstention au 1er tour", type: "estimation", options: null, resultat: (ctx) => valeurTour(ctx, "t1", "abstention", "resultats_t1") },
  participation_t1: {
    nom: "La participation au 1er tour", type: "estimation", options: null,
    resultat: (ctx) => { const v = valeurTour(ctx, "t1", "abstention", "resultats_t1"); return v ? { valeur: arrondir(100 - v.valeur, 2) } : null; },
  },
  blanc_t1: { nom: "Le vote blanc au 1er tour", type: "estimation", options: null, resultat: (ctx) => valeurTour(ctx, "t1", "blanc", "resultats_t1") },
  vote_t1: {
    nom: "Mon vote au 1er tour", type: "vote",
    // Tous les candidats, même retirés ou pressentis : chacun répond ce qu'il veut, ou écrit un choix libre.
    options: (ctx) => optionsCandidats(tousCandidats(ctx), null).concat([{ id: BLANC.id, label: BLANC.label, pct: null }, { id: ABSTENTION.id, label: ABSTENTION.label, pct: null }]),
    resultat: (ctx) => ctx.scrutin.resultats_t1 ? { pourcentages: pourcentagesVote(candidatsPremierTour(ctx), "score_t1", ctx.scrutin.t1) } : null,
  },
  elu: {
    nom: "L’élu au 2nd tour", type: "choix",
    options: (ctx) => {
      const f = finalistes(ctx);
      return optionsCandidats(f, f.length === 2 ? cotesSecondTour(f[0], f[1]) : null);
    },
    resultat: (ctx, p) => {
      if (!ctx.scrutin.resultats_t2) return null;
      const ids = (p.options || []).map((o) => o.id);
      const ordre = classementReel(ctx.candidats.filter((c) => ids.indexOf(c.id) >= 0), "score_t2");
      return ordre.length ? { option: ordre[0].id } : null;
    },
  },
  score_vainqueur_t2: {
    nom: "Le score de l’élu", type: "estimation", options: null,
    resultat: (ctx) => {
      if (!ctx.scrutin.resultats_t2) return null;
      const ordre = classementReel(finalistes(ctx), "score_t2");
      return ordre.length ? { valeur: ordre[0].score_t2 } : null;
    },
  },
  scores_t2: {
    nom: "Les scores du 2nd tour", type: "scores",
    options: (ctx) => optionsCandidats(finalistes(ctx), null),
    resultat: (ctx, p) => {
      if (!ctx.scrutin.resultats_t2) return null;
      const ids = (p.options || []).map((o) => o.id);
      const v = valeursScores(ctx.candidats.filter((c) => ids.indexOf(c.id) >= 0), "score_t2");
      return v ? { valeurs: v } : null;
    },
  },
  abstention_t2: { nom: "L’abstention au 2nd tour", type: "estimation", options: null, resultat: (ctx) => valeurTour(ctx, "t2", "abstention", "resultats_t2") },
  blanc_t2: { nom: "Le vote blanc au 2nd tour", type: "estimation", options: null, resultat: (ctx) => valeurTour(ctx, "t2", "blanc", "resultats_t2") },
  vote_t2: {
    nom: "Mon vote au 2nd tour", type: "vote",
    // Les finalistes d'abord, puis tous les autres candidats.
    options: (ctx) => {
      const f = finalistes(ctx);
      const ids = f.map((c) => c.id);
      return optionsCandidats(f.concat(tousCandidats(ctx).filter((c) => ids.indexOf(c.id) < 0)), null)
        .concat([{ id: BLANC.id, label: BLANC.label, pct: null }, { id: ABSTENTION.id, label: ABSTENTION.label, pct: null }]);
    },
    resultat: (ctx) => ctx.scrutin.resultats_t2 ? { pourcentages: pourcentagesVote(finalistes(ctx), "score_t2", ctx.scrutin.t2) } : null,
  },

  // ---------- Parrainages ----------
  parrainages_nb: {
    nom: "Le nombre de parrainages", type: "nombres", sansRetires: true, ajoutsOuverts: true,
    // Seuls les candidats dont la cote des 500 signatures atteint le seuil du pari (coteMinParrainages) :
    // sans ce seuil, répondre 0 pour les candidats sans soutien rapporterait des points presque à coup sûr.
    options: (ctx, p) => optionsCandidats(enLiceDepuisOuverture(ctx, p).filter((c) => atteintSeuil(c, coteMinParrainages(p))), null),
    // Un candidat absent de la publication du Conseil constitutionnel a 0 parrainage.
    resultat: (ctx, p) => {
      if (!ctx.scrutin.liste_officielle) return null;
      const parId = {};
      ctx.candidats.forEach((c) => { parId[c.id] = c; });
      const valeurs = {};
      const retires = idsRetires(ctx, p);
      (p.options || []).forEach((o) => {
        if (retires.indexOf(o.id) >= 0) return;
        const c = parId[o.id];
        valeurs[o.id] = c && c.parrainages !== null ? c.parrainages : 0;
      });
      return { valeurs: valeurs, retires: retires };
    },
  },

  // ---------- Événements de campagne : la clôture se fait d'elle-même ----------
  desistement: {
    // Cotes à l'inverse des sondages (cotesDesistement), qui suivent le tableau jusqu'à la clôture (cotesVivantes),
    // même après les premiers paris. « Personne avant la clôture » : PCT_PERSONNE_DESISTEMENT %.
    nom: "Le prochain qui se désiste", type: "choix", avecPersonne: true, auto: "date_retrait", cotesVivantes: true, pctPersonne: PCT_PERSONNE_DESISTEMENT,
    options: (ctx, p) => { const l = enLiceAOuverture(ctx, p); return optionsCandidats(l, cotesDesistement(l)); },
    resultat: (ctx, p) => premierEvenement(ctx, p, "date_retrait"),
  },
  candidature: {
    nom: "Le prochain qui se présente", type: "choix", sansCotes: true, avecPersonne: true, ajoutsOuverts: true, auto: "date_declaration", nomsLibres: true,
    options: (ctx, p) => optionsCandidats(ctx.candidats.filter((c) => pressentiA(c, dateMs(p.ouverture) || Date.now())), null),
    // Tout candidat du tableau qui se déclare entre l'ouverture et la clôture, pressenti ou non.
    resultat: (ctx, p) => premierEvenement(ctx, p, "date_declaration", true),
  },
  ralliements: {
    // Cotes : probabilité de se retirer, la même que pour le prochain désistement, vivantes jusqu'à la clôture.
    nom: "Les ralliements", type: "ralliements", cotesVivantes: true,
    options: (ctx, p) => { const l = enLiceAOuverture(ctx, p); return optionsCandidats(l, cotesDesistement(l)); },
    // Une fois le pari clos : retiré avant la clôture, avec ou sans ralliement, sinon « ne se retire pas ».
    resultat: (ctx, p) => {
      const cloture = dateMs(p.cloture);
      if (Date.now() < cloture) return null;
      const parId = {};
      ctx.candidats.forEach((c) => { parId[c.id] = c; });
      const issues = {};
      const rallies = {};
      (p.options || []).forEach((o) => {
        const c = parId[o.id];
        const retire = c && c.date_retrait && debutJourParis(c.date_retrait) <= cloture;
        if (!retire) { issues[o.id] = "reste"; return; }
        if (c.rallie_a) { issues[o.id] = "ralliement"; rallies[o.id] = c.rallie_a; }
        else issues[o.id] = "retrait";
      });
      return { issues: issues, rallies: rallies };
    },
  },
  entartage: {
    nom: "Le prochain entarté", type: "choix", sansCotes: true, ajoutsOuverts: true, resultatManuel: true,
    options: (ctx) => optionsCandidats(tousCandidats(ctx), null),
    resultat: () => null,
  },
};

// La case d'avancement du scrutin qui déclenche le résultat de chaque pari relié.
const ETAPE_DES_LIENS = {
  parrainages: "liste_officielle", nb_officiels: "liste_officielle", parrainages_nb: "liste_officielle",
  podium_t1: "resultats_t1", flop_t1: "resultats_t1", boulet_t1: "resultats_t1", en_tete_t1: "resultats_t1", scores_t1: "resultats_t1",
  abstention_t1: "resultats_t1", participation_t1: "resultats_t1", blanc_t1: "resultats_t1", vote_t1: "resultats_t1",
  elu: "resultats_t2", score_vainqueur_t2: "resultats_t2", scores_t2: "resultats_t2", abstention_t2: "resultats_t2", blanc_t2: "resultats_t2", vote_t2: "resultats_t2",
};

// Paris sur les parrainages (liens « sansRetires ») : un candidat au statut « Retiré » ne compte pas, quelle que soit
// la date de son retrait. Sinon, parier après un retrait rapporterait des points sans risque (0 parrainage, « non »
// aux 500 signatures), et celui qui a parié avant serait pénalisé.
// Un retrait compte seulement s'il a lieu au plus tard à la fin des parrainages (calendrier) : après, le résultat
// des parrainages est connu et ne doit plus changer. Un « Retiré » sans date compte comme retiré depuis toujours.
function finParrainages(ctx) {
  if (ctx._cache.finParrainages === undefined) ctx._cache.finParrainages = dateMs(lireCalendrier(ctx.app).dates.fin_parrainages);
  return ctx._cache.finParrainages;
}
function retireAvantFinParrainages(ctx, c) {
  if (c.statut !== "retire") return false;
  return !c.date_retrait || debutJourParis(c.date_retrait) <= finParrainages(ctx);
}
function idsRetires(ctx, p) {
  const ids = (p.options || []).map((o) => o.id);
  return ctx.candidats.filter((c) => ids.indexOf(c.id) >= 0 && retireAvantFinParrainages(ctx, c)).map((c) => c.id);
}
// Les candidats officiels pour les paris des parrainages : statut « Officiel », plus ceux retirés après la fin
// des parrainages avec 500 parrainages ou plus (ils avaient leurs signatures).
function officielsParrainages(ctx) {
  return ctx.candidats.filter((c) => c.statut === "officiel" ||
    (c.statut === "retire" && !retireAvantFinParrainages(ctx, c) && c.parrainages !== null && c.parrainages >= 500));
}
// Seuil de cote des 500 signatures pour « Le nombre de parrainages » : 10 % par défaut, réglable dans le pari.
// 0 : tous les candidats en lice.
function coteMinParrainages(p) {
  const v = Number((p.config || {}).cote_min);
  const brut = (p.config || {}).cote_min;
  return brut === undefined || brut === null || brut === "" || !isFinite(v) ? 10 : v;
}
function atteintSeuil(c, seuil) {
  if (!seuil) return true;
  return c.cote_parrainages !== null && c.cote_parrainages !== undefined && c.cote_parrainages >= seuil;
}

// Au moment de parier : les réponses sur un candidat retiré sont enlevées (oui/non, nombres) ou refusées (choix).
function sansReponsesRetires(app, pari, reponse) {
  const lien = LIENS[(pari.config || {}).lien];
  if (!lien || !lien.sansRetires) return reponse;
  const retires = {};
  const ctx = contexteTableau(app);
  ctx.candidats.forEach((c) => { if (retireAvantFinParrainages(ctx, c)) retires[c.id] = true; });
  if (pari.type === "choix") {
    if (retires[reponse.option]) throw erreur("Ce candidat s’est retiré : il ne compte plus dans ce pari. Choisis-en un autre.");
    return reponse;
  }
  const champ = pari.type === "oui_non" ? "reponses" : pari.type === "nombres" ? "valeurs" : "";
  if (!champ) return reponse;
  const garde = {};
  Object.keys(reponse[champ] || {}).forEach((id) => { if (!retires[id]) garde[id] = reponse[champ][id]; });
  if (!Object.keys(garde).length) throw erreur("Ces candidats se sont retirés : ils ne comptent plus dans ce pari. Réponds pour au moins un candidat encore en lice.");
  const sortie = Object.assign({}, reponse);
  sortie[champ] = garde;
  return sortie;
}

// Contrôles de cohérence du tableau avant enregistrement. Renvoie la liste des erreurs bloquantes.
// lignes : candidats tels qu'ils vont être enregistrés ; scrutin : cases et chiffres hors candidats.
function controlesTableau(lignes, scrutin) {
  const erreurs = [];
  const nom = (l) => "« " + l.nom + " »";
  const nb = (v) => (v === null || v === undefined ? null : Number(v));
  const officiels = lignes.filter((l) => l.statut === "officiel");
  if (scrutin.liste_officielle) {
    lignes.filter((l) => l.statut === "declare").forEach((l) => {
      erreurs.push(nom(l) + " est encore « Déclaré » : avec la liste officielle publiée, passe-le en « Officiel », « Non retenu » ou « Retiré ».");
    });
    if (!officiels.length) erreurs.push("Aucun candidat n'est « Officiel » : passe en « Officiel » les candidats de la liste du Conseil constitutionnel.");
    officiels.forEach((l) => {
      const n = nb(l.donnees.parrainages);
      if (n === null) erreurs.push(nom(l) + " est « Officiel » sans nombre de parrainages : saisis-le.");
      else if (n < 500) erreurs.push(nom(l) + " est « Officiel » avec " + n + " parrainage" + (n > 1 ? "s" : "") + " : il en faut au moins 500.");
    });
  }
  const sommeScores = (liste, champ) => Math.round(liste.reduce((t, l) => t + (nb(l.donnees[champ]) || 0), 0) * 100) / 100;
  const tour = (t) => (t === "t1" ? "1er tour" : "2nd tour");
  const horsCandidats = (t) => {
    const src = scrutin[t] || {};
    if (src.blanc === null || src.blanc === undefined) erreurs.push("Le vote blanc du " + tour(t) + " n'est pas saisi.");
    if (src.abstention === null || src.abstention === undefined) erreurs.push("L'abstention du " + tour(t) + " n'est pas saisie.");
  };
  if (scrutin.resultats_t1) {
    if (!scrutin.liste_officielle) erreurs.push("Les résultats du 1er tour demandent que la liste officielle soit publiée : coche aussi cette case.");
    officiels.forEach((l) => { if (nb(l.donnees.score_t1) === null) erreurs.push(nom(l) + " n'a pas de résultat au 1er tour."); });
    const total = sommeScores(officiels, "score_t1");
    if (officiels.length && Math.abs(total - 100) > 1) erreurs.push("Les résultats du 1er tour des candidats officiels font " + String(total).replace(".", ",") + " % au total : il faut 100 %, à 1 point près.");
    horsCandidats("t1");
  }
  if (scrutin.resultats_t2) {
    if (!scrutin.resultats_t1) erreurs.push("Les résultats du 2nd tour demandent que ceux du 1er tour soient définitifs : coche aussi cette case.");
    const finalistes = officiels.filter((l) => nb(l.donnees.score_t1) !== null).sort((a, b) => nb(b.donnees.score_t1) - nb(a.donnees.score_t1)).slice(0, 2);
    finalistes.forEach((l) => { if (nb(l.donnees.score_t2) === null) erreurs.push(nom(l) + " est au 2nd tour mais n'a pas de résultat au 2nd tour."); });
    const total = sommeScores(finalistes, "score_t2");
    if (finalistes.length === 2 && Math.abs(total - 100) > 1) erreurs.push("Les résultats du 2nd tour font " + String(total).replace(".", ",") + " % au total : il faut 100 %, à 1 point près.");
    horsCandidats("t2");
  }
  return erreurs;
}

// Les réponses d'un pari relié, d'après le tableau. Sans pronos, la liste et les cotes suivent le tableau.
// Avec des pronos, rien ne change, sauf sur un oui/non ou « Mon vote » encore ouvert : on peut y ajouter des noms.
// Cotes manuelles (liens « cotesManuelles ») : la liste vient du tableau,
// la cote de chaque réponse est saisie dans le pari. Une réponse ajoutée après le premier pari reçoit
// la cote prévue pour les ajouts (5 % par défaut).
function optionsReliees(pari, ctx, nbPronos, maintenant) {
  const lien = LIENS[(pari.config || {}).lien];
  if (!lien || !lien.options) return null;
  let cible = lien.options(ctx, pari);
  if (lien.avecPersonne) cible = cible.concat([{ id: PERSONNE.id, label: PERSONNE.label, pct: lien.pctPersonne === undefined ? null : lien.pctPersonne }]);
  if (lien.cotesManuelles) {
    const avant = {};
    (pari.options || []).forEach((o) => { avant[o.id] = o; });
    const ajout = nombreOuNull((pari.config || {}).pct_ajout);
    // Un nom ajouté à un pari déjà publié prend la « cote d'un nom ajouté » ; dans un brouillon, l'admin la saisit.
    const publie = nbPronos || pari.statut !== "brouillon";
    cible = cible.map((o) => ({ id: o.id, label: o.label, pct: avant[o.id] ? avant[o.id].pct : publie ? (ajout === null ? 5 : ajout) : null }));
  }
  if (!nbPronos) return cible;
  const clos = maintenant >= dateMs(pari.cloture);
  // Cotes vivantes : tant que le pari est ouvert, les cotes des réponses existantes suivent le tableau, même après
  // les premiers paris ; la liste des réponses ne change pas. À la clôture, elles sont figées.
  if (lien.cotesVivantes && !clos) {
    const nouvelles = {};
    cible.forEach((o) => { nouvelles[o.id] = o.pct; });
    return (pari.options || []).map((o) => Object.assign({}, o, { pct: nouvelles[o.id] !== undefined && nouvelles[o.id] !== null ? nouvelles[o.id] : o.pct }));
  }
  const ajoutsPossibles = pari.type === "oui_non" || pari.type === "vote" || lien.ajoutsOuverts;
  if (clos || !ajoutsPossibles) return pari.options;
  const deja = {};
  (pari.options || []).forEach((o) => { deja[o.id] = true; });
  // Un nom ajouté en cours de pari doit avoir sa cote, sauf dans les paris sans cote.
  const ajouts = cible.filter((o) => !deja[o.id] && (pari.type === "vote" || pari.type === "nombres" || lien.sansCotes || o.pct !== null));
  // « ajoute » : date d'ajout, pour signaler aux joueurs qui avaient déjà parié un nom arrivé depuis (récapitulatif).
  const quand = new Date(maintenant || Date.now()).toISOString();
  return (pari.options || []).concat(ajouts.map((o) => Object.assign({}, o, { ajoute: quand })));
}

// Met à jour les réponses de tous les paris reliés, puis résout ceux dont le résultat est connu.
// resolutionSeule : sans recalcul des réponses ni des cotes (tâche planifiée, plus légère).
function synchroniserParis(app, resolutionSeule) {
  const ctx = contexteTableau(app);
  const maintenant = Date.now();
  const bilan = { majs: 0, resolus: 0, corriges: 0, annules: 0 };
  app.findRecordsByFilter("paris", "id != ''", "", 0, 0).forEach((rec) => {
    const p = pariDepuisRecord(rec);
    const lien = LIENS[(p.config || {}).lien];
    if (!lien || lien.type !== p.type) return;
    const nbPronos = app.countRecords("pronos", $dbx.exp("pari = {:p}", { p: p.id }));
    let change = false;
    if (p.statut !== "resolu" && !resolutionSeule) {
      const options = optionsReliees(p, ctx, nbPronos, maintenant);
      if (options && stable(options) !== stable(p.options)) {
        rec.set("options", options);
        p.options = options;
        change = true;
        bilan.majs++;
      }
    }
    // Résolution : seulement pour un pari publié et clos.
    let res = null;
    if (p.statut !== "brouillon" && maintenant >= dateMs(p.cloture)) {
      try {
        const brut = lien.resultat(ctx, p);
        res = brut ? normaliserResultat(p, brut) : null;
      } catch (err) {
        res = null;
      }
    }
    if (res && (p.statut !== "resolu" || stable(res) !== stable(p.resultat))) {
      if (p.statut === "resolu") bilan.corriges++;
      else bilan.resolus++;
      rec.set("resultat", res);
      rec.set("statut", "resolu");
      if (!rec.getString("resolu_le")) rec.set("resolu_le", new Date().toISOString());
      app.runInTransaction((tx) => {
        tx.save(rec);
        recalculerPoints(tx, rec);
      });
      return;
    }
    // Source unique : un pari relié dont le tableau ne donne plus de résultat (case décochée, donnée effacée)
    // repasse en attente, et ses points retombent à 0. Sauf les paris dont le résultat se saisit à la main.
    if (!res && p.statut === "resolu" && !lien.resultatManuel && maintenant >= dateMs(p.cloture)) {
      bilan.annules++;
      rec.set("resultat", null);
      rec.set("statut", "publie");
      rec.set("resolu_le", "");
      app.runInTransaction((tx) => {
        tx.save(rec);
        recalculerPoints(tx, rec);
      });
      return;
    }
    if (change) app.save(rec);
  });
  return bilan;
}

// Cotes calculées, pour l'affichage dans l'administration.
function cotesAffichees(ctx) {
  const t1 = cotesT1(ctx);
  const f = finalistes(ctx);
  return {
    premier: t1.premier, podium: t1.podium, flop: t1.flop, dernier: t1.dernier, qualifie: t1.qualifie,
    elu: f.length === 2 ? cotesSecondTour(f[0], f[1]) || {} : {},
    candidatsT1: candidatsPremierTour(ctx).map((c) => c.id),
    finalistes: f.map((c) => c.id),
  };
}

// Le nouveau nom d'un candidat est reporté dans les paris où il figure, y compris ceux qui ont des pronos.
function renommerDansParis(tx, id, nom) {
  tx.findRecordsByFilter("paris", "id != ''", "", 0, 0).forEach((pr) => {
    const options = lireJSON(pr, "options", []) || [];
    let change = false;
    options.forEach((o) => {
      if (o.id === id && o.label !== nom) {
        o.label = nom;
        change = true;
      }
    });
    if (change) {
      pr.set("options", options);
      tx.save(pr);
    }
  });
}

function etatTableau(app) {
  const ctx = contexteTableau(app);
  const paris = app.findRecordsByFilter("paris", "id != ''", "cloture", 0, 0).map(pariDepuisRecord)
    .filter((p) => p.config && p.config.lien)
    .map((p) => ({ id: p.id, titre: p.titre, lien: p.config.lien, statut: p.statut, cloture: p.cloture, nbOptions: (p.options || []).length,
      nbPronos: app.countRecords("pronos", $dbx.exp("pari = {:p}", { p: p.id })) }));
  const liens = {};
  Object.keys(LIENS).forEach((k) => { liens[k] = { nom: LIENS[k].nom, type: LIENS[k].type, manuel: !!LIENS[k].cotesManuelles, sansCotes: !!LIENS[k].sansCotes, auto: LIENS[k].auto || "", resultatManuel: !!LIENS[k].resultatManuel, etape: ETAPE_DES_LIENS[k] || "" }; });
  return {
    candidats: ctx.candidats,
    scrutin: ctx.scrutin,
    ignores: lireIgnores(app),
    cotes: cotesAffichees(ctx),
    paris: paris,
    liens: liens,
  };
}

// ---------- Import des intentions de vote ----------

// Source : le jeu de données ouvert de « 2027 et moi » (Licence ouverte), qui reprend les notices
// déposées à la Commission des sondages. Un fichier par sondage et par hypothèse, sur environ sept semaines.
const SOURCE_SONDAGES = "https://raw.githubusercontent.com/2027etmoi/2027etmoi/main/data/sondages.json";
const SOURCE_NOMS = "https://raw.githubusercontent.com/2027etmoi/2027etmoi/main/data/candidats.json";

function slug(s) {
  return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// Moyenne par candidat : d'abord la moyenne des hypothèses de chaque sondage où il figure,
// puis la moyenne de ces sondages.
function moyennesSondages(donnees) {
  const parSondage = {};
  const sondages = (donnees && donnees.sondages) || [];
  sondages.forEach((s, i) => {
    const somme = {};
    const nb = {};
    (s.hypotheses || []).forEach((h) => {
      const sc = h.scores || {};
      Object.keys(sc).forEach((id) => {
        const v = Number(sc[id]);
        if (!isFinite(v)) return;
        somme[id] = (somme[id] || 0) + v;
        nb[id] = (nb[id] || 0) + 1;
      });
    });
    Object.keys(somme).forEach((id) => {
      if (!parSondage[id]) parSondage[id] = [];
      parSondage[id].push(somme[id] / nb[id]);
    });
  });
  const moyennes = {};
  Object.keys(parSondage).forEach((id) => {
    const l = parSondage[id];
    moyennes[id] = { valeur: arrondir(l.reduce((a, b) => a + b, 0) / l.length, 1), sondages: l.length };
  });
  const dates = sondages.map((s) => s.terrain_fin).filter(Boolean).sort();
  return { moyennes: moyennes, nb: sondages.length, du: dates[0] || "", au: dates[dates.length - 1] || "", mise_a_jour: (donnees && donnees.mise_a_jour) || "" };
}

// Rapproche un identifiant de la source (« le-pen ») d'un candidat du jeu (« Marine Le Pen »).
function rapprocher(idSource, nomSource, candidats) {
  const cibleNom = slug(nomSource);
  let trouve = candidats.find((c) => cibleNom && slug(c.nom) === cibleNom);
  if (!trouve) trouve = candidats.find((c) => slug(c.nom) === idSource || slug(c.nom).endsWith("-" + idSource));
  return trouve || null;
}

function lireReponseHttp(res) {
  if (res.statusCode !== 200) throw erreur("La source des sondages ne répond pas (code " + res.statusCode + ").");
  if (res.json) return res.json;
  return JSON.parse(toString(res.body));
}

function importerSondages(app) {
  let donnees;
  let noms = {};
  const blocsSource = {};
  try {
    donnees = lireReponseHttp($http.send({ url: SOURCE_SONDAGES, method: "GET", timeout: 30 }));
    try {
      const c = lireReponseHttp($http.send({ url: SOURCE_NOMS, method: "GET", timeout: 30 }));
      (c.candidats || []).forEach((x) => { noms[x.id] = x.nom; if (x.bloc) blocsSource[x.id] = x.bloc; });
    } catch (err) { noms = {}; }
  } catch (err) {
    throw erreur("Import impossible : le serveur du jeu n'arrive pas à joindre la source des sondages. " + (err && err.message ? err.message : ""));
  }
  Object.keys((donnees && donnees.noms_hors_liste) || {}).forEach((id) => { if (!noms[id]) noms[id] = donnees.noms_hors_liste[id]; });
  const m = moyennesSondages(donnees);
  const recs = app.findRecordsByFilter("candidats", "id != ''", "nom", 0, 0);
  const candidats = recs.map((r) => ({ id: r.id, nom: r.getString("nom"), rec: r }));
  const trouves = [];
  const horsTableau = [];
  const vus = {};
  Object.keys(m.moyennes).forEach((idSource) => {
    const c = rapprocher(idSource, noms[idSource] || "", candidats);
    if (!c) { horsTableau.push((noms[idSource] || idSource) + " (" + String(m.moyennes[idSource].valeur).replace(".", ",") + " %)"); return; }
    vus[c.id] = true;
    const d = lireJSON(c.rec, "donnees", {}) || {};
    d.intention_t1 = m.moyennes[idSource].valeur;
    c.rec.set("donnees", d);
    app.save(c.rec);
    trouves.push({ id: c.id, nom: c.nom, valeur: m.moyennes[idSource].valeur, sondages: m.moyennes[idSource].sondages });
  });
  const s = lireScrutin(app);
  s.sondage = { source: "2027 et moi, d'après les notices de la Commission des sondages", url: "https://github.com/2027etmoi/2027etmoi", mise_a_jour: m.mise_a_jour, importe_le: new Date().toISOString(), nb: m.nb, du: m.du, au: m.au };
  ecrireScrutin(app, s);
  // Bords politiques : seulement pour les candidats qui n'en ont pas encore.
  const blocs = {};
  Object.keys(noms).forEach((id) => { if (noms[id] && blocsSource[id]) blocs[id] = blocsSource[id]; });
  let bordsAjoutes = 0;
  candidats.forEach((c) => {
    const d = lireJSON(c.rec, "donnees", {}) || {};
    if (BORDS.indexOf(d.bord) >= 0) return;
    let bord = "";
    if (PARTIS_EXTREME_GAUCHE.test(c.rec.getString("parti"))) bord = "extreme_gauche";
    else {
      const idSource = Object.keys(blocs).find((id) => rapprocher(id, noms[id], [c]));
      if (idSource) bord = BORD_SOURCE[blocs[idSource]] || "";
    }
    if (!bord) return;
    d.bord = bord;
    c.rec.set("donnees", d);
    app.save(c.rec);
    bordsAjoutes++;
  });
  const sansSondage = recs.filter((r) => !vus[r.id] && (r.getString("statut") === "declare" || r.getString("statut") === "officiel")).map((r) => r.getString("nom"));
  return { trouves: trouves, horsTableau: horsTableau, sansSondage: sansSondage, bordsAjoutes: bordsAjoutes, sondage: s.sondage };
}

// ---------- Import des candidats et cotes des 500 signatures ----------

// Même source que les sondages : 2027 et moi (Licence ouverte). Chaque statut y est sourcé.
// statut : declare, pressenti ou renonce. precedentes : candidatures aux présidentielles passées.
const SOURCE_CANDIDATURES = "https://raw.githubusercontent.com/2027etmoi/2027etmoi/main/data/candidatures.json";
const STATUT_SOURCE = { declare: "declare", pressenti: "pressenti", renonce: "retire" };

function telechargerJSON(url) {
  return lireReponseHttp($http.send({ url: url, method: "GET", timeout: 30 }));
}

// Ajoute les candidats déclarés et pressentis absents du tableau, passe en « Retiré » ceux qui ont renoncé.
// Ne touche jamais à un candidat « Officiel » ou « Non retenu » : c'est la liste du Conseil constitutionnel qui décide.
function importerCandidats(app) {
  let source;
  try {
    source = telechargerJSON(SOURCE_NOMS);
  } catch (err) {
    throw erreur("Import impossible : le serveur du jeu n'arrive pas à joindre la source des candidats. " + (err && err.message ? err.message : ""));
  }
  // Dates de déclaration, quand la source les donne.
  let declarations = {};
  try {
    const cand = telechargerJSON(SOURCE_CANDIDATURES).candidatures || {};
    Object.keys(cand).forEach((id) => {
      const d = cand[id] && cand[id].declaration && cand[id].declaration.date;
      if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) declarations[id] = d;
    });
  } catch (err) { declarations = {}; }
  const coll = app.findCollectionByNameOrId("candidats");
  const recs = app.findRecordsByFilter("candidats", "id != ''", "nom", 0, 0);
  const candidats = recs.map((r) => ({ id: r.id, nom: r.getString("nom"), rec: r }));
  const rapport = { ajoutes: [], retires: [], statuts: [], absents: [], ignores: 0, nonRajoutes: [], mise_a_jour: source.mise_a_jour || "" };
  const ignores = lireIgnores(app);
  const vus = {};
  (source.candidats || []).forEach((s) => {
    const statut = STATUT_SOURCE[s.statut];
    if (!statut) return;
    const c = rapprocher(s.id, s.nom, candidats);
    if (!c) {
      if (statut === "retire") { rapport.ignores++; return; }
      if (ignores.length && rapprocher(s.id, s.nom, ignores.map((n) => ({ nom: n })))) { rapport.nonRajoutes.push(s.nom); return; }
      const r = new Record(coll);
      r.set("nom", String(s.nom || "").slice(0, 80));
      r.set("parti", String(s.parti || "").slice(0, 120));
      r.set("statut", statut);
      let bord = BORD_SOURCE[s.bloc] || "";
      if (PARTIS_EXTREME_GAUCHE.test(s.parti || "")) bord = "extreme_gauche";
      r.set("donnees", statut === "declare" && declarations[s.id] ? { bord: bord, date_declaration: declarations[s.id] } : { bord: bord });
      app.save(r);
      rapport.ajoutes.push(s.nom + (statut === "pressenti" ? " (pressenti)" : ""));
      return;
    }
    vus[c.id] = true;
    const rec = c.rec;
    const actuel = rec.getString("statut");
    let change = false;
    if (actuel !== "officiel" && actuel !== "non_retenu" && actuel !== statut) {
      rec.set("statut", statut);
      change = true;
      if (statut === "retire") rapport.retires.push(c.nom);
      else rapport.statuts.push(c.nom + " : " + ({ declare: "déclaré", pressenti: "pressenti" }[statut]));
    }
    if (!rec.getString("parti") && s.parti) { rec.set("parti", String(s.parti).slice(0, 120)); change = true; }
    const d = lireJSON(rec, "donnees", {}) || {};
    if (BORDS.indexOf(d.bord) < 0) {
      const bord = PARTIS_EXTREME_GAUCHE.test(rec.getString("parti")) ? "extreme_gauche" : BORD_SOURCE[s.bloc] || "";
      if (bord) { d.bord = bord; rec.set("donnees", d); change = true; }
    }
    const st = rec.getString("statut");
    if (!d.date_declaration && declarations[s.id] && (st === "declare" || st === "officiel" || st === "non_retenu" || st === "retire")) {
      d.date_declaration = declarations[s.id];
      rec.set("donnees", d);
      change = true;
      rapport.dates = (rapport.dates || 0) + 1;
    }
    if (change) app.save(rec);
  });
  recs.forEach((r) => {
    if (!vus[r.id] && (r.getString("statut") === "declare" || r.getString("statut") === "pressenti")) rapport.absents.push(r.getString("nom"));
  });
  return rapport;
}

// Cote des 500 signatures, par une règle simple tirée des présidentielles passées :
// les candidats à 2 % ou plus dans les sondages ont tous eu leurs signatures en 2017 et 2022 ;
// les petits candidats les ont s'ils ont un réseau d'élus, ce que montre surtout leur dernière candidature.
const PALIERS_PARRAINAGES = [[5, 95], [2, 80], [1, 60], [0, 40]];
const COTE_SANS_SONDAGE = 10;

// Dernière candidature passée : qualifié, ou non qualifié avec son nombre de parrainages.
function derniereCandidature(precedentes) {
  const l = (precedentes || []).slice().sort((a, b) => (b.annee || 0) - (a.annee || 0));
  if (!l.length) return null;
  const texte = String(l[0].resultat || "");
  if (/au 1er tour/i.test(texte)) return { annee: l[0].annee, qualifie: true };
  if (/non qualifi/i.test(texte)) {
    const m = texte.match(/\((\d[\d\s]*) parrainage/);
    const n = m ? Number(m[1].replace(/\s/g, "")) : /aucun/i.test(texte) ? 0 : null;
    return { annee: l[0].annee, qualifie: false, parrainages: n };
  }
  return null;
}

function coteParrainages(intention, derniere) {
  let cote = COTE_SANS_SONDAGE;
  let raison = "absent des sondages";
  if (intention !== null && intention !== undefined) {
    for (let i = 0; i < PALIERS_PARRAINAGES.length; i++) {
      if (intention >= PALIERS_PARRAINAGES[i][0]) {
        cote = PALIERS_PARRAINAGES[i][1];
        raison = String(intention).replace(".", ",") + " % dans les sondages";
        break;
      }
    }
  }
  if (derniere && derniere.qualifie && cote < 85) {
    cote = 85;
    raison += ", qualifié en " + derniere.annee;
  } else if (derniere && !derniere.qualifie) {
    const n = derniere.parrainages;
    const plafond = n !== null && n !== undefined && n >= 200 ? 50 : 20;
    if (cote > plafond) cote = plafond;
    raison += ", non qualifié en " + derniere.annee + (n !== null && n !== undefined ? " (" + n + " parrainage" + (n > 1 ? "s" : "") + ")" : "");
  }
  return { cote: cote, raison: raison };
}

// Remplit la cote des 500 signatures des candidats déclarés et pressentis. Les autres ne sont pas touchés.
function calculerCotesParrainages(app) {
  let historique = {};
  let noms = {};
  let sansHistorique = false;
  try {
    historique = (telechargerJSON(SOURCE_CANDIDATURES).candidatures) || {};
    (telechargerJSON(SOURCE_NOMS).candidats || []).forEach((x) => { noms[x.id] = x.nom; });
  } catch (err) {
    sansHistorique = true;
  }
  const recs = app.findRecordsByFilter("candidats", "statut = 'declare' || statut = 'pressenti'", "nom", 0, 0);
  const lignes = [];
  recs.forEach((r) => {
    const c = [{ id: r.id, nom: r.getString("nom") }];
    const idSource = Object.keys(historique).find((id) => rapprocher(id, noms[id] || "", c));
    const derniere = idSource ? derniereCandidature(historique[idSource].precedentes) : null;
    const d = lireJSON(r, "donnees", {}) || {};
    const res = coteParrainages(nombreOuNull(d.intention_t1), derniere);
    d.cote_parrainages = res.cote;
    r.set("donnees", d);
    app.save(r);
    lignes.push({ nom: r.getString("nom"), cote: res.cote, raison: res.raison });
  });
  lignes.sort((a, b) => b.cote - a.cote || a.nom.localeCompare(b.nom));
  return { lignes: lignes, sansHistorique: sansHistorique };
}

// ---------- Clôtures automatiques et historique des réponses ----------

// Enregistre une réponse dans l'historique (null quand le joueur retire son pari).
function ajouterHistorique(app, joueur, pari, reponse, le) {
  const h = new Record(app.findCollectionByNameOrId("historique"));
  h.set("joueur", joueur);
  h.set("pari", pari);
  h.set("reponse", reponse);
  h.set("le", le || new Date().toISOString());
  app.save(h);
}

// Après une clôture fixée dans le passé : chaque joueur retrouve la dernière réponse qu'il avait donnée
// avant la clôture. Un pari posé pour la première fois après la clôture est supprimé.
// Aligne les pronos d'un pari sur l'historique, au regard de sa clôture actuelle : pour chaque joueur, la
// dernière réponse donnée au plus tard à la clôture (règle du journal des réponses, journalReponses).
// - clôture avancée : une réponse donnée après est remplacée par la précédente, ou le prono est supprimé ;
// - clôture repoussée : une réponse écartée auparavant, désormais antérieure à la clôture, est rétablie.
// Un prono sans aucune entrée d'historique n'est pas touché, sauf s'il est postérieur à la clôture (supprimé).
// Renvoie le nombre de pronos changés. Les points sont recalculés ensuite par l'appelant (recalculerPoints, synchroniserParis).
function rembobiner(app, pariRec) {
  const cloture = dateMs(pariRec.getString("cloture"));
  const pronos = {};
  app.findRecordsByFilter("pronos", "pari = {:p}", "", 0, 0, { p: pariRec.id }).forEach((r) => { pronos[r.getString("joueur")] = r; });
  const histo = {};
  app.findRecordsByFilter("historique", "pari = {:p}", "le", 0, 0, { p: pariRec.id }).forEach((h) => {
    const j = h.getString("joueur");
    (histo[j] = histo[j] || []).push(h);
  });
  let n = 0;
  const joueurs = {};
  Object.keys(pronos).forEach((j) => { joueurs[j] = true; });
  Object.keys(histo).forEach((j) => { joueurs[j] = true; });
  Object.keys(joueurs).forEach((j) => {
    const r = pronos[j] || null;
    const avant = (histo[j] || []).filter((h) => dateMs(h.getString("le")) <= cloture);
    if (!histo[j]) {
      // Pas d'historique : seul un prono postérieur à la clôture est retiré.
      if (r && dateMs(r.getString("parie_le")) > cloture) { app.delete(r); n++; }
      return;
    }
    const dernier = avant.length ? avant[avant.length - 1] : null;
    const rep = dernier ? lireJSON(dernier, "reponse", null) : null;
    if (!rep) {
      if (r) { app.delete(r); n++; }
      return;
    }
    const modifs = Math.max(0, avant.filter((h) => lireJSON(h, "reponse", null)).length - 1);
    if (r && stable(lireJSON(r, "reponse", null)) === stable(rep) && dateMs(r.getString("parie_le")) === dateMs(dernier.getString("le"))) return;
    const rec = r || new Record(app.findCollectionByNameOrId("pronos"));
    if (!r) {
      rec.set("joueur", j);
      rec.set("pari", pariRec.id);
      rec.set("points", 0);
    }
    rec.set("reponse", rep);
    rec.set("parie_le", dernier.getString("le"));
    rec.set("modifs", modifs);
    app.save(rec);
    n++;
  });
  return n;
}

// Historique des réponses d'un joueur sur un pari, rangé par date, avec ce qui compte au regard de la clôture :
// « compte » : la dernière réponse donnée au plus tard à la clôture (la réponse actuelle si le pari est ouvert) ;
// « remplacee » : une réponse antérieure, remplacée ensuite ; « apres » : donnée après la clôture, ne compte pas ;
// « retire » : le joueur a retiré son pari. Un retrait qui est la dernière action avant la clôture vaut « compte ».
function journalReponses(entrees, cloture) {
  const clo = dateMs(cloture);
  const liste = entrees.slice().sort((a, b) => dateMs(a.le) - dateMs(b.le));
  let derniere = -1;
  liste.forEach((h, i) => { if (dateMs(h.le) <= clo) derniere = i; });
  return liste.map((h, i) => ({
    le: h.le,
    reponse: h.reponse,
    statut: dateMs(h.le) > clo ? "apres" : i === derniere ? (h.reponse ? "compte" : "retire") : h.reponse ? "remplacee" : "retire",
  }));
}

// ---------- Paris « Le prochain qui… » : relance en nouvelle manche ----------
// Désistement, candidature, entartage. Le pari doit avoir son résultat. La nouvelle manche, en brouillon :
// - ouvre le lendemain du jour de clôture de la manche précédente (un événement du même jour était un ex æquo) ;
// - se clôt par défaut à la fin des parrainages (candidature), au 1er tour (désistement) ou au 2nd tour (entartage) ;
//   si le tableau contient déjà un événement entre son ouverture et maintenant, elle se clôt à cet événement ;
// - reprend la réponse de chaque joueur à la clôture, si elle est encore proposée et n'était pas gagnante
//   (sauf l'entartage : on peut être entarté deux fois). Réponses reprises datées de l'ouverture, dans l'historique.
const LIENS_RELANCABLES = ["desistement", "candidature", "entartage"];
// Pari « à l'événement » : les trois paris ci-dessus, ou un pari non relié réglé ainsi par l'admin (config.a_evenement).
// Sa date de clôture est une date limite : « Clôture à l'événement, au plus tard le … ».
function aLEvenement(p) {
  const c = (p && p.config) || {};
  return LIENS_RELANCABLES.indexOf(c.lien) >= 0 || (!c.lien && c.a_evenement === true);
}
function relancerPari(app, pariRec) {
  const p = pariDepuisRecord(pariRec);
  const lien = LIENS[(p.config || {}).lien];
  if (!lien || LIENS_RELANCABLES.indexOf(p.config.lien) < 0) throw erreur("Seuls les paris « Le prochain qui se désiste », « Le prochain qui se présente » et « Le prochain entarté » se relancent.");
  if (p.statut !== "resolu") throw erreur("Ce pari n’a pas encore son résultat : il faut connaître le gagnant pour savoir quelles réponses reprendre.");
  const suite = app.findRecordsByFilter("paris", "id != ''", "", 0, 0).map(pariDepuisRecord)
    .find((x) => x.config && x.config.suite_de === p.id);
  if (suite) throw erreur("Ce pari a déjà une manche suivante : « " + suite.titre + " ». Relance plutôt celle-là une fois son résultat connu.");
  const maintenant = Date.now();
  const res = p.resultat || {};
  const gagnants = res.option ? [res.option].concat(res.ex_aequo || []) : [];
  const nomsGagnants = (res.noms || []).concat((p.config || {}).libres_valides || []).map(slug);
  const garderGagnants = p.config.lien === "entartage";

  // Dates.
  const cloSource = dateMs(p.cloture);
  const ouverture = debutJourParis(aujourdhuiParis(cloSource)) + 86400000;
  const cal = lireCalendrier(app).dates;
  const defaut = { candidature: cal.fin_parrainages, desistement: cal.premier_tour, entartage: cal.second_tour }[p.config.lien];
  let cloture = dateMs(defaut);
  if (!cloture || cloture <= Math.max(maintenant, ouverture) + 3600000) cloture = Math.max(maintenant, ouverture) + 30 * 86400000;

  // Manche et titre.
  const manche = (Number(p.config.manche) || 1) + 1;
  const base = String(p.titre).replace(/\s*\(\d+(e|re) manche\)\s*$/, "");
  const config = {};
  ["lien", "points_fixes", "points_libre", "pct_ajout"].forEach((k) => { if (p.config[k] !== undefined) config[k] = p.config[k]; });
  config.manche = manche;
  config.suite_de = p.id;

  const ctx = contexteTableau(app);
  // Réponses calculées juste avant l'ouverture : un candidat qui se déclare ou se désiste le jour même de l'ouverture
  // reste proposé, et son événement clôt la nouvelle manche.
  const brouillon = { type: p.type, config: config, ouverture: new Date(ouverture - 1).toISOString(), cloture: new Date(cloture).toISOString(), options: [], statut: "brouillon" };
  const options = optionsReliees(brouillon, ctx, 0, maintenant) || [];

  // Événement déjà saisi dans le tableau après l'ouverture de la nouvelle manche : elle se clôt à cet événement.
  let evenement = null;
  if (lien.auto) {
    const ids = options.map((o) => o.id);
    ctx.candidats.forEach((c) => {
      if ((!lien.nomsLibres && ids.indexOf(c.id) < 0) || !c[lien.auto]) return;
      const t = debutJourParis(c[lien.auto]);
      if (t + 86400000 <= ouverture || t > maintenant) return;
      if (!evenement || t < evenement.t) evenement = { t: t, noms: [c.nom] };
      else if (t === evenement.t) evenement.noms.push(c.nom);
    });
    // Événement le jour même de l'ouverture : clôture une minute après (la clôture doit suivre l'ouverture).
    if (evenement) cloture = Math.max(evenement.t, ouverture + 60000);
  }

  const d = normaliserPari({
    titre: base + " (" + manche + "e manche)", description: p.description, type: p.type, phase: p.phase,
    ouverture: new Date(ouverture).toISOString(), cloture: new Date(cloture).toISOString(), coef: p.coef,
    statut: "brouillon", config: config, options: options,
  });
  d.config.manche = manche;
  d.config.suite_de = p.id;

  const bilan = { repris: 0, aRefaire: 0 };
  let nouveau = null;
  app.runInTransaction((tx) => {
    nouveau = new Record(tx.findCollectionByNameOrId("paris"));
    ["titre", "description", "type", "phase", "ouverture", "cloture", "coef", "options", "config", "statut"].forEach((k) => nouveau.set(k, d[k]));
    tx.save(nouveau);
    const pariNouveau = pariDepuisRecord(nouveau);
    const le = new Date(ouverture).toISOString();
    tx.findRecordsByFilter("pronos", "pari = {:p}", "", 0, 0, { p: p.id }).forEach((r) => {
      const rep = lireJSON(r, "reponse", null);
      if (!rep) return;
      const gagnant = (rep.option && gagnants.indexOf(rep.option) >= 0) || (rep.libre && nomsGagnants.indexOf(slug(rep.libre)) >= 0);
      let reprise = null;
      if (!gagnant || garderGagnants) {
        try { reprise = normaliserReponse(pariNouveau, rep); } catch (err) { reprise = null; }
      }
      if (!reprise) { bilan.aRefaire++; return; }
      const pr = new Record(tx.findCollectionByNameOrId("pronos"));
      pr.set("joueur", r.getString("joueur"));
      pr.set("pari", nouveau.id);
      pr.set("reponse", reprise);
      pr.set("points", 0);
      pr.set("modifs", 0);
      pr.set("parie_le", le);
      tx.save(pr);
      ajouterHistorique(tx, r.getString("joueur"), nouveau.id, reprise, le);
      bilan.repris++;
    });
  });
  return { id: nouveau.id, titre: d.titre, ouverture: d.ouverture, cloture: d.cloture, repris: bilan.repris, aRefaire: bilan.aRefaire,
    evenement: evenement ? { jour: aujourdhuiParis(evenement.t + 12 * 3600000), noms: evenement.noms } : null };
}

// Rouvre un pari clos par erreur, jusqu'à une nouvelle date de clôture (dans le futur).
// Le résultat est retiré et les points retombent à 0. Chaque joueur retrouve sa dernière réponse,
// même donnée après la clôture fautive (le rembobinage est annulé grâce à l'historique).
// Renvoie le nombre de paris de joueurs rétablis.
function rouvrir(app, pariRec, quand) {
  const p = pariDepuisRecord(pariRec);
  const maintenant = Date.now();
  const t = dateMs(quand);
  if (!t) throw erreur("Indique une nouvelle date de clôture valide.");
  if (t <= maintenant + 60000) throw erreur("La nouvelle clôture doit être dans le futur.");
  if (t <= dateMs(p.ouverture)) throw erreur("La nouvelle clôture doit être après l'ouverture du pari.");
  if (p.statut === "brouillon") throw erreur("Ce pari est en brouillon : modifie simplement sa date de clôture.");
  if (p.statut !== "resolu" && maintenant < dateMs(p.cloture)) throw erreur("Ce pari est encore ouvert : modifie simplement sa date de clôture.");
  pariRec.set("cloture", new Date(t).toISOString());
  pariRec.set("statut", "publie");
  pariRec.set("resultat", null);
  pariRec.set("resolu_le", "");
  app.save(pariRec);
  // Dernière réponse de chaque joueur d'après l'historique (null : pari retiré).
  const parJoueur = {};
  app.findRecordsByFilter("historique", "pari = {:p}", "le", 0, 0, { p: pariRec.id }).forEach((h) => {
    const j = h.getString("joueur");
    if (!parJoueur[j]) parJoueur[j] = { derniere: null, le: "", n: 0 };
    const rep = lireJSON(h, "reponse", null);
    parJoueur[j].derniere = rep;
    parJoueur[j].le = h.getString("le");
    if (rep) parJoueur[j].n++;
  });
  let n = 0;
  Object.keys(parJoueur).forEach((j) => {
    const d = parJoueur[j];
    let prono = null;
    try { prono = app.findFirstRecordByFilter("pronos", "pari = {:p} && joueur = {:j}", { p: pariRec.id, j: j }); } catch (err) { prono = null; }
    if (!d.derniere) {
      if (prono) { app.delete(prono); n++; }
      return;
    }
    if (prono && stable(lireJSON(prono, "reponse", null)) === stable(d.derniere)) return;
    if (!prono) {
      prono = new Record(app.findCollectionByNameOrId("pronos"));
      prono.set("joueur", j);
      prono.set("pari", pariRec.id);
    }
    prono.set("reponse", d.derniere);
    prono.set("parie_le", d.le);
    prono.set("modifs", Math.max(0, d.n - 1));
    prono.set("points", 0);
    app.save(prono);
    n++;
  });
  recalculerPoints(app, pariRec);
  return n;
}

// Clôt un pari à une date donnée (maintenant par défaut), puis le résout s'il est relié au tableau.
function clore(app, pariRec, quand) {
  const p = pariDepuisRecord(pariRec);
  const maintenant = Date.now();
  const t = quand ? dateMs(quand) : maintenant;
  if (!t) throw erreur("Date de clôture invalide.");
  if (p.statut === "brouillon") throw erreur("Ce pari est en brouillon : publie-le ou supprime-le.");
  if (p.statut === "resolu") throw erreur("Ce pari a déjà son résultat.");
  if (t > maintenant + 60000) throw erreur("La clôture anticipée ne peut pas être dans le futur : modifie plutôt la date de clôture du pari.");
  if (t < dateMs(p.ouverture)) throw erreur("La clôture ne peut pas être avant l'ouverture du pari.");
  if (t >= dateMs(p.cloture)) throw erreur("Ce pari est déjà clos.");
  pariRec.set("cloture", new Date(t).toISOString());
  app.save(pariRec);
  return rembobiner(app, pariRec);
}

// Paris ouverts qui vont se clore si le tableau est enregistré : un candidat d'un pari « désistement »
// reçoit une date de retrait, ou un pressenti d'un pari « candidature » reçoit une date de déclaration.
// lignes : les candidats tels qu'ils vont être enregistrés ({ id, nom, donnees }).
function impactsTableau(app, lignes) {
  const maintenant = Date.now();
  const actuels = {};
  app.findRecordsByFilter("candidats", "id != ''", "", 0, 0).forEach((r) => { actuels[r.id] = donneesCandidat(r); });
  const impacts = [];
  app.findRecordsByFilter("paris", "statut = 'publie'", "cloture", 0, 0).forEach((rec) => {
    const p = pariDepuisRecord(rec);
    const lien = LIENS[(p.config || {}).lien];
    if (!lien || !lien.auto) return;
    const ouverture = dateMs(p.ouverture);
    if (maintenant < ouverture || maintenant >= dateMs(p.cloture)) return;
    const ids = (p.options || []).map((o) => o.id);
    let premier = null;
    let noms = [];
    lignes.forEach((l) => {
      if (!lien.nomsLibres && (!l.id || ids.indexOf(l.id) < 0)) return;
      const nouveau = l.donnees[lien.auto];
      if (!nouveau) return;
      if (l.id && actuels[l.id] && actuels[l.id][lien.auto] === nouveau) return;
      const t = debutJourParis(nouveau);
      if (t + 86400000 <= ouverture || t > maintenant) return;
      if (premier === null || t < premier) { premier = t; noms = [l.nom]; }
      else if (t === premier) noms.push(l.nom);
    });
    if (premier === null) return;
    impacts.push({
      pari: p.id, titre: p.titre, cloture: new Date(Math.max(premier, ouverture)).toISOString(),
      jour: aujourdhuiParis(premier + 12 * 3600000), candidats: noms, quoi: lien.auto === "date_retrait" ? "retrait" : "declaration",
    });
  });
  return impacts;
}

// ---------- Remise à zéro et candidats ignorés par l'import ----------

// Supprime pronos, duels et historique d'un pari. Renvoie le nombre de pronos supprimés.
function effacerPronosDuPari(app, pariId) {
  let n = 0;
  ["pronos", "duels", "historique"].forEach((c) => {
    app.findRecordsByFilter(c, "pari = {:p}", "", 0, 0, { p: pariId }).forEach((r) => {
      if (c === "pronos") n++;
      app.delete(r);
    });
  });
  return n;
}

function lireIgnores(app) {
  let rec = null;
  try { rec = app.findFirstRecordByFilter("reglages", "cle = 'import_ignores'"); } catch (err) { rec = null; }
  const l = rec ? lireJSON(rec, "valeur", []) : [];
  return Array.isArray(l) ? l : [];
}

function ecrireIgnores(app, liste) {
  let rec = null;
  try { rec = app.findFirstRecordByFilter("reglages", "cle = 'import_ignores'"); } catch (err) { rec = null; }
  if (!rec) {
    rec = new Record(app.findCollectionByNameOrId("reglages"));
    rec.set("cle", "import_ignores");
  }
  rec.set("valeur", liste);
  app.save(rec);
}

// Un candidat supprimé du tableau n'est plus rajouté par l'import des candidats.
function ajouterIgnore(app, nom) {
  const l = lireIgnores(app);
  if (l.indexOf(nom) < 0) l.push(nom);
  ecrireIgnores(app, l);
}

// ---------- Accès aux données ----------

function trouver(collection, filtre, params) {
  try {
    return $app.findFirstRecordByFilter(collection, filtre, params || {});
  } catch (err) {
    return null;
  }
}

function tous(collection, filtre, tri, params) {
  return $app.findRecordsByFilter(collection, filtre || "id != ''", tri || "", 0, 0, params || {});
}

function exigerAdmin(e) {
  if (!e.auth || e.auth.getString("role") !== "admin") throw new ForbiddenError("Réservé à l’administration du jeu.");
}

// JSON avec les clés triées, pour comparer deux réponses sans tenir compte de l'ordre des clés.
function stable(valeur) {
  if (Array.isArray(valeur)) return "[" + valeur.map(stable).join(",") + "]";
  if (valeur && typeof valeur === "object") {
    return "{" + Object.keys(valeur).sort().map((k) => JSON.stringify(k) + ":" + stable(valeur[k])).join(",") + "}";
  }
  return JSON.stringify(valeur === undefined ? null : valeur);
}

function recalculerPoints(app, pariRec) {
  const p = pariDepuisRecord(pariRec);
  const recs = app.findRecordsByFilter("pronos", "pari = {:p}", "", 0, 0, { p: p.id });
  recs.forEach((r) => {
    const pts = p.statut === "resolu" && p.resultat ? calculerPoints(p, lireJSON(r, "reponse", null), p.resultat) : 0;
    if (r.getFloat("points") !== pts) {
      r.set("points", pts);
      app.save(r);
    }
  });
  return recs.length;
}

function guildeDepuisRecord(g) {
  return { id: g.id, nom: g.getString("nom"), couleur: g.getString("couleur") };
}

function candidatDepuisRecord(c) {
  const d = donneesCandidat(c);
  return { id: c.id, nom: c.getString("nom"), parti: c.getString("parti"), statut: c.getString("statut"), bord: d.bord,
    date_declaration: d.date_declaration, date_retrait: d.date_retrait, rallie_a: d.rallie_a };
}

// Les pubs des guildes : une liste d'images, chacune avec l'adresse publique de son fichier.
// guilde : ne garder que les pubs de cette guilde (celle du joueur).
// Réglages d'une pub : lien facultatif, adresse et bouton affichés ou non (non par défaut), texte du bouton.
function infosPub(brut) {
  const i = brut || {};
  return {
    lien: typeof i.lien === "string" ? i.lien : "",
    adresse: i.adresse === true,
    bouton: i.bouton === true,
    texte: typeof i.texte === "string" && i.texte.trim() ? i.texte.trim() : "En savoir plus",
  };
}

function pubsDesGuildes(app, guilde) {
  const pubs = [];
  app.findRecordsByFilter("guildes", "id != ''", "ordre", 0, 0).forEach((g) => {
    if (guilde && g.id !== guilde) return;
    const infos = lireJSON(g, "pubs_infos", {}) || {};
    (g.get("pubs") || []).forEach((f) => {
      const nom = String(f);
      if (nom) pubs.push(Object.assign({ guilde: g.id, nom: g.getString("nom"), fichier: nom, url: "/api/files/guildes/" + g.id + "/" + encodeURIComponent(nom) }, infosPub(infos[nom])));
    });
  });
  return pubs;
}

// ---------- Médias : image d'accueil, musique et sons, gérés dans l'administration ----------

// Emplacements possibles et ce qu'ils acceptent. « unique » : un nouveau fichier remplace l'ancien.
const MEDIAS = {
  affiche: { nom: "Image d’accueil", genre: "image", unique: true },
  musique: { nom: "Musique de fond", genre: "son", unique: false }, // plusieurs fichiers : liste de lecture aléatoire
  valider: { nom: "Son « Valider mon pari »", genre: "son", unique: false },
};
BORDS.forEach((b) => { MEDIAS[b] = { nom: "Sons du bord " + b, genre: "son", unique: false }; });
const EXTENSIONS_MEDIAS = { image: /\.(png|jpe?g|webp|gif)$/i, son: /\.(mp3|ogg|wav|m4a|aac)$/i };

function urlMedia(rec, fichier) {
  return "/api/files/medias/" + rec.id + "/" + encodeURIComponent(fichier);
}

// { cle: [{ fichier, url }] } pour tous les emplacements, vides compris.
function lireMedias(app) {
  const sortie = {};
  Object.keys(MEDIAS).forEach((k) => { sortie[k] = []; });
  app.findRecordsByFilter("medias", "id != ''", "", 0, 0).forEach((r) => {
    const k = r.getString("cle");
    if (!sortie[k]) return;
    (r.get("fichiers") || []).forEach((f) => {
      const nom = String(f);
      if (nom) sortie[k].push({ fichier: nom, url: urlMedia(r, nom) });
    });
  });
  return sortie;
}

function recordMedia(app, cle) {
  try { return app.findFirstRecordByFilter("medias", "cle = {:c}", { c: cle }); } catch (err) { /* absent */ }
  const rec = new Record(app.findCollectionByNameOrId("medias"));
  rec.set("cle", cle);
  return rec;
}

function duelDepuisRecord(d) {
  return { id: d.id, lanceur: d.getString("lanceur"), adversaire: d.getString("adversaire"), pari: d.getString("pari"), cree: versISO(d.getString("created")) };
}

module.exports = {
  TYPES, PHASES, STATUTS_CANDIDAT, PLAFOND_POINTS, BONUS_DUEL, PERTE_DUEL, lireReglesDuels, ecrireReglesDuels, BORDS,
  lireJSON, dateMs, versISO, erreur,
  pariDepuisRecord, pronoDepuisRecord, joueurDepuisRecord,
  etatPari, estDevoile, pointsProba, calculerPoints,
  normaliserReponse, normaliserResultat, normaliserPari, verifierModifPari,
  statistiques, issueDuel, classementComplet,
  trouver, tous, exigerAdmin, stable, recalculerPoints,
  guildeDepuisRecord, candidatDepuisRecord, duelDepuisRecord,
  NOMS_TYPES, LIENS, nombreOuNull, ajusterSomme, cotesPremierTour, cotesSecondTour, moyennesSondages, rapprocher, slug,
  lireCalendrier, ecrireCalendrier, calendrierParDefaut, sansReponsesRetires,
  ETAPE_DES_LIENS, controlesTableau, MEDIAS, EXTENSIONS_MEDIAS, lireMedias, recordMedia, infosPub, accepteNomLibre, pointsLibre, rouvrir, effacerPronosDuPari, lireIgnores, ecrireIgnores, ajouterIgnore,
  importerCandidats, calculerCotesParrainages, derniereCandidature, coteParrainages,
  renommerDansParis, etatTableau, lireScrutin, ecrireScrutin, donneesCandidat, contexteTableau, optionsReliees, synchroniserParis, cotesAffichees, importerSondages,
  debutJourParis, aujourdhuiParis, decalageParis, lireJour, enLiceA, pressentiA, premierEvenement, pointsProximite,
  ajouterHistorique, rembobiner, clore, journalReponses, relancerPari, LIENS_RELANCABLES, aLEvenement, impactsTableau, PERSONNE, pubsDesGuildes,
};

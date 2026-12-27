// Monsieur Flop : emails aux joueurs.
// - Annonce des nouveaux paris : à la publication, si l'admin coche « Prévenir les joueurs par email ».
//   Les paris publiés dans les 10 minutes sont regroupés dans un seul email par joueur.
// - Récapitulatif hebdomadaire, le dimanche à 18 h (heure de Paris) : les paris ouverts pour lesquels le joueur
//   n'a pas parié, ou dont un nom a été ajouté depuis sa réponse. Pas d'email s'il ne lui manque rien.
// File d'attente : collection « emails ». La tâche planifiée « flop-emails » (main.pb.js) tourne chaque minute :
// elle prépare le récapitulatif à l'heure dite, puis envoie au plus PAR_MINUTE emails.
// L'envoi passe par le serveur SMTP réglé dans PocketBase (Settings, Mail settings).

const NOM_JEU = "Monsieur Flop";
const DELAI_REGROUPEMENT = 10 * 60000;
const PAR_MINUTE = 10;
const ESSAIS_MAX = 5;
const RECAP_JOUR = 0; // dimanche
const RECAP_HEURE = 18;
const TYPES_MAILS = { recap: "le récapitulatif du dimanche", nouveaux: "l’annonce des nouveaux paris" };
const CHAMP_DESABO = { recap: "sans_mail_recap", nouveaux: "sans_mail_nouveaux" };

function jeu() {
  return require(`${__hooks}/jeu_lib.js`);
}

function esc(s) {
  return String(s === null || s === undefined ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// ---------- Dates à l'heure de Paris ----------
const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

function heureParis(ms) {
  return new Date(ms + jeu().decalageParis(ms) * 3600000);
}
// « dimanche 7 février à 18 h 00 »
function quand(ms) {
  const d = heureParis(ms);
  return JOURS[d.getUTCDay()] + " " + d.getUTCDate() + " " + MOIS[d.getUTCMonth()] + " à " + d.getUTCHours() + " h " + String(d.getUTCMinutes()).padStart(2, "0");
}

// Le prochain récapitulatif : le prochain dimanche à 18 h, heure de Paris (aujourd'hui si c'est dimanche avant 18 h).
function prochainRecap(maintenant) {
  const lib = jeu();
  for (let i = 0; i <= 7; i++) {
    const jourMs = maintenant + i * 86400000;
    const d = heureParis(jourMs);
    if (d.getUTCDay() !== RECAP_JOUR) continue;
    const t = lib.debutJourParis(lib.aujourdhuiParis(jourMs)) + RECAP_HEURE * 3600000;
    if (t > maintenant) return t;
  }
  return 0;
}

// ---------- Réglages du site ----------
function adresseSite(app) {
  const url = String((app.settings().meta || {}).appURL || "").trim().replace(/\/+$/, "");
  return url;
}

function lireEtatMails(app) {
  let rec = null;
  try { rec = app.findFirstRecordByFilter("reglages", "cle = 'emails'"); } catch (err) { rec = null; }
  return rec ? jeu().lireJSON(rec, "valeur", {}) || {} : {};
}
function ecrireEtatMails(app, v) {
  let rec = null;
  try { rec = app.findFirstRecordByFilter("reglages", "cle = 'emails'"); } catch (err) { rec = null; }
  if (!rec) {
    rec = new Record(app.findCollectionByNameOrId("reglages"));
    rec.set("cle", "emails");
  }
  rec.set("valeur", v);
  app.save(rec);
}

// ---------- Joueurs ----------
function joueursAbonnes(app, type) {
  return app.findRecordsByFilter("users", "email != ''", "", 0, 0).filter((u) => !u.getBool(CHAMP_DESABO[type]));
}

function jetonMails(app, user) {
  let j = user.getString("jeton_mails");
  if (!j) {
    j = $security.randomString(40);
    user.set("jeton_mails", j);
    app.saveNoValidate(user);
  }
  return j;
}

// ---------- Ce qui manque à un joueur ----------
// Les noms ajoutés au pari après la dernière réponse du joueur, et pour lesquels il n'a pas répondu.
function nomsAjoutesDepuis(pari, prono) {
  const lib = jeu();
  const r = prono.reponse || {};
  const champ = pari.type === "oui_non" ? "reponses" : pari.type === "nombres" ? "valeurs" : pari.type === "ralliements" ? "choix" : "";
  if (!champ) return [];
  const repondu = r[champ] || {};
  const maj = lib.dateMs(prono.maj);
  return (pari.options || []).filter((o) => o.ajoute && lib.dateMs(o.ajoute) > maj && repondu[o.id] === undefined).map((o) => o.label);
}

// Les paris ouverts qui attendent ce joueur : [{ pari, nouveaux: [noms] }]. « Mon vote » n'y est pas : il est facultatif.
function parisEnAttente(app, joueurId, maintenant) {
  const lib = jeu();
  const ouverts = lib.tous("paris", "statut = 'publie'", "cloture").map(lib.pariDepuisRecord)
    .filter((p) => p.type !== "vote" && lib.etatPari(p, maintenant) === "ouvert");
  if (!ouverts.length) return [];
  const pronos = {};
  lib.tous("pronos", "joueur = {:j}", "", { j: joueurId }).map(lib.pronoDepuisRecord).forEach((pr) => { pronos[pr.pari] = pr; });
  const liste = [];
  ouverts.forEach((p) => {
    const pr = pronos[p.id];
    if (!pr || !pr.reponse) { liste.push({ pari: p, nouveaux: [] }); return; }
    const noms = nomsAjoutesDepuis(p, pr);
    if (noms.length) liste.push({ pari: p, nouveaux: noms });
  });
  return liste;
}

// Les nouvelles des duels d'un joueur sur les 7 derniers jours, pour le récapitulatif : des lignes de texte.
// Défis reçus sur un pari pas encore résolu, et résultats des duels dont le pari a été résolu.
const JOURS_DUELS = 7;
function nouvellesDuels(app, joueurId, maintenant) {
  const lib = jeu();
  const depuis = maintenant - JOURS_DUELS * 86400000;
  const duels = lib.tous("duels", "lanceur = {:j} || adversaire = {:j}", "created", { j: joueurId }).map(lib.duelDepuisRecord);
  if (!duels.length) return [];
  const regles = lib.lireReglesDuels(app);
  const pseudo = (id) => { const u = lib.trouver("users", "id = {:id}", { id: id }); return u ? u.getString("pseudo") : "un joueur"; };
  const lignes = [];
  duels.forEach((d) => {
    const r = lib.trouver("paris", "id = {:id}", { id: d.pari });
    if (!r) return;
    const p = lib.pariDepuisRecord(r);
    const etat = lib.etatPari(p, maintenant);
    const autre = d.lanceur === joueurId ? d.adversaire : d.lanceur;
    if (etat !== "resolu") {
      if (d.adversaire === joueurId && lib.dateMs(d.cree) >= depuis) lignes.push(pseudo(d.lanceur) + " t’a défié sur « " + p.titre + " ».");
      return;
    }
    if (lib.dateMs(p.resolu_le) < depuis) return;
    const pts = {};
    lib.tous("pronos", "pari = {:p}", "", { p: p.id }).map(lib.pronoDepuisRecord).forEach((pr) => { pts[pr.joueur] = pr.points; });
    const issue = lib.issueDuel(d, etat, (id) => pts[id] || 0, (id) => pts[id] !== undefined);
    if (issue.statut === "annule") return;
    const mes = d.lanceur === joueurId ? issue.pointsLanceur : issue.pointsAdversaire;
    const ses = d.lanceur === joueurId ? issue.pointsAdversaire : issue.pointsLanceur;
    if (issue.statut === "nul") lignes.push("Égalité avec " + pseudo(autre) + " sur « " + p.titre + " », " + mes + " partout.");
    else if (issue.gagnant === joueurId) lignes.push("Gagné contre " + pseudo(autre) + " sur « " + p.titre + " », " + mes + " à " + ses + " : +" + regles.gain + " points.");
    else lignes.push("Perdu contre " + pseudo(autre) + " sur « " + p.titre + " », " + mes + " à " + ses + (regles.perte ? " : −" + regles.perte + " points." : "."));
  });
  return lignes;
}

// ---------- File d'attente ----------
// Annonce d'un pari publié : ajouté à l'email « nouveaux » en attente de chaque joueur abonné, ou nouvel email.
function annoncerPari(app, pariId) {
  const maintenant = Date.now();
  let n = 0;
  joueursAbonnes(app, "nouveaux").forEach((u) => {
    let rec = null;
    try {
      rec = app.findFirstRecordByFilter("emails", "joueur = {:j} && type = 'nouveaux' && statut = 'attente' && essais = 0", { j: u.id });
    } catch (err) { rec = null; }
    if (rec) {
      const paris = jeu().lireJSON(rec, "paris", []) || [];
      if (paris.indexOf(pariId) < 0) paris.push(pariId);
      rec.set("paris", paris);
    } else {
      rec = new Record(app.findCollectionByNameOrId("emails"));
      rec.set("joueur", u.id);
      rec.set("type", "nouveaux");
      rec.set("paris", [pariId]);
      rec.set("statut", "attente");
      rec.set("essais", 0);
      rec.set("apres", new Date(maintenant + DELAI_REGROUPEMENT).toISOString());
    }
    app.save(rec);
    n++;
  });
  return n;
}

// Récapitulatif : un email pour chaque joueur abonné à qui il manque au moins un pari ouvert, ou qui a des
// nouvelles de ses duels (défis reçus, résultats) depuis 7 jours.
function preparerRecap(app) {
  const maintenant = Date.now();
  let n = 0;
  joueursAbonnes(app, "recap").forEach((u) => {
    const liste = parisEnAttente(app, u.id, maintenant);
    if (!liste.length && !nouvellesDuels(app, u.id, maintenant).length) return;
    let rec = null;
    try {
      rec = app.findFirstRecordByFilter("emails", "joueur = {:j} && type = 'recap' && statut = 'attente'", { j: u.id });
    } catch (err) { rec = null; }
    if (!rec) {
      rec = new Record(app.findCollectionByNameOrId("emails"));
      rec.set("joueur", u.id);
      rec.set("type", "recap");
      rec.set("statut", "attente");
      rec.set("essais", 0);
    }
    rec.set("paris", liste.map((x) => x.pari.id));
    rec.set("apres", new Date(maintenant).toISOString());
    app.save(rec);
    n++;
  });
  return n;
}

// ---------- Contenu ----------
// Paris « à l'événement » (« Le prochain qui… », ou non relié réglé ainsi) : leur date est une date limite.
function clotureTexte(p) {
  const t = quand(jeu().dateMs(p.cloture));
  return jeu().aLEvenement(p) ? "Clôture à l’événement, au plus tard le " + t + "." : "Clôture le " + t + ".";
}
function gabarit(titre, intro, blocs, piedHtml, piedTexte) {
  const html = '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>' +
    '<body style="margin:0;padding:0;background:#f4f1ea;font-family:Arial,Helvetica,sans-serif;color:#1f2340">' +
    '<div style="max-width:560px;margin:0 auto;padding:24px 16px">' +
    '<p style="margin:0 0 16px;font-size:14px;font-weight:bold;letter-spacing:.02em">' + esc(NOM_JEU) + "</p>" +
    '<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3">' + esc(titre) + "</h1>" +
    '<p style="margin:0 0 20px;font-size:15px;line-height:1.5">' + esc(intro) + "</p>" +
    blocs.map((b) => '<div style="background:#ffffff;border:2px solid #1f2340;border-radius:12px;padding:14px 16px;margin:0 0 12px">' +
      '<p style="margin:0 0 6px;font-size:16px;font-weight:bold">' + esc(b.titre) + "</p>" +
      b.lignes.map((l) => '<p style="margin:0 0 4px;font-size:14px;line-height:1.45;color:#4a4f6a">' + esc(l) + "</p>").join("") +
      (b.lien ? '<p style="margin:10px 0 0"><a href="' + esc(b.lien) + '" style="display:inline-block;background:#1f2340;color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px;padding:8px 14px;border-radius:999px">' + esc(b.bouton || "Voir le pari") + "</a></p>" : "") +
      "</div>").join("") +
    '<p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#6b6f86">' + piedHtml + "</p>" +
    "</div></body></html>";
  const texte = NOM_JEU + "\n\n" + titre + "\n\n" + intro + "\n\n" +
    blocs.map((b) => "- " + b.titre + "\n" + b.lignes.map((l) => "  " + l).join("\n") + (b.lien ? "\n  " + b.lien : "")).join("\n\n") +
    "\n\n" + piedTexte + "\n";
  return { html: html, texte: texte };
}

// Le contenu d'un email de la file, calculé au moment de l'envoi : null s'il n'y a plus rien à dire
// (paris clos, supprimés, ou déjà joués entre-temps).
function contenu(app, rec, user, maintenant) {
  const lib = jeu();
  const type = rec.getString("type");
  const site = adresseSite(app);
  const lienPari = (id) => (site ? site + "/#/pari/" + id : "");
  let blocs = [];
  let sujet = "";
  let titre = "";
  let intro = "";
  const ids = lib.lireJSON(rec, "paris", []) || [];
  if (type === "nouveaux") {
    const paris = ids.map((id) => {
      const r = lib.trouver("paris", "id = {:id}", { id: id });
      return r ? lib.pariDepuisRecord(r) : null;
    }).filter((p) => p && p.statut === "publie" && lib.dateMs(p.cloture) > maintenant);
    if (!paris.length) return null;
    blocs = paris.map((p) => {
      const lignes = [];
      if (p.description) lignes.push(p.description.length > 280 ? p.description.slice(0, 277) + "…" : p.description);
      if (lib.dateMs(p.ouverture) > maintenant) lignes.push("Ouvre le " + quand(lib.dateMs(p.ouverture)) + ".");
      lignes.push(clotureTexte(p));
      return { titre: p.titre, lignes: lignes, lien: lienPari(p.id) };
    });
    sujet = paris.length === 1 ? "Nouveau pari : " + paris[0].titre : paris.length + " nouveaux paris sur " + NOM_JEU;
    titre = paris.length === 1 ? "Un nouveau pari est publié" : paris.length + " nouveaux paris sont publiés";
    intro = "Bonjour " + user.getString("pseudo") + ", " + (paris.length === 1 ? "un nouveau pari t’attend." : "de nouveaux paris t’attendent.");
  } else {
    const attente = parisEnAttente(app, user.id, maintenant).filter((x) => ids.indexOf(x.pari.id) >= 0);
    const duels = nouvellesDuels(app, user.id, maintenant);
    if (!attente.length && !duels.length) return null;
    blocs = attente.map((x) => {
      const lignes = [x.nouveaux.length
        ? "Ajouté depuis ta réponse : " + x.nouveaux.join(", ") + "."
        : "Tu n’as pas encore parié."];
      lignes.push(clotureTexte(x.pari));
      return { titre: x.pari.titre, lignes: lignes, lien: lienPari(x.pari.id) };
    });
    if (duels.length) blocs.push({ titre: "Tes duels de la semaine", lignes: duels, lien: site ? site + "/#/paris" : "", bouton: "Voir mes duels" });
    if (attente.length) {
      sujet = NOM_JEU + " : " + (attente.length === 1 ? "1 pari t’attend" : attente.length + " paris t’attendent");
      titre = attente.length === 1 ? "Un pari t’attend" : attente.length + " paris t’attendent";
      intro = "Bonjour " + user.getString("pseudo") + ", voici les paris ouverts où il te manque une réponse" + (duels.length ? ", et les nouvelles de tes duels." : ".");
    } else {
      sujet = NOM_JEU + " : tes duels de la semaine";
      titre = "Tes duels de la semaine";
      intro = "Bonjour " + user.getString("pseudo") + ", tu as répondu à tous les paris ouverts. Voici les nouvelles de tes duels.";
    }
  }
  const jeton = jetonMails(app, user);
  const desabo = site ? site + "/#/desabonnement/" + jeton + "/" + type : "";
  const profil = site ? site + "/#/profil" : "";
  const raison = "Tu reçois cet email parce que tu joues à " + NOM_JEU + ".";
  const piedHtml = esc(raison) + (desabo ? ' <a href="' + esc(desabo) + '" style="color:#6b6f86">Ne plus recevoir ' + esc(TYPES_MAILS[type]) + "</a>." : "") +
    (profil ? ' Tous tes réglages d’emails sont dans <a href="' + esc(profil) + '" style="color:#6b6f86">ton profil</a>.' : "");
  const piedTexte = raison + (desabo ? "\nNe plus recevoir " + TYPES_MAILS[type] + " : " + desabo : "") + (profil ? "\nTes réglages d’emails : " + profil : "");
  const corps = gabarit(titre, intro, blocs, piedHtml, piedTexte);
  return { sujet: sujet, html: corps.html, texte: corps.texte, desabo: desabo };
}

// ---------- Envoi ----------
function envoyer(app, rec, maintenant) {
  let user = null;
  try { user = app.findRecordById("users", rec.getString("joueur")); } catch (err) { user = null; }
  const type = rec.getString("type");
  if (!user || !user.getString("email") || user.getBool(CHAMP_DESABO[type])) {
    rec.set("statut", "annule");
    rec.set("erreur", !user ? "Joueur supprimé." : "Joueur désabonné.");
    app.save(rec);
    return "annule";
  }
  const c = contenu(app, rec, user, maintenant);
  if (!c) {
    rec.set("statut", "annule");
    rec.set("erreur", "Plus rien à annoncer : paris clos ou déjà joués.");
    app.save(rec);
    return "annule";
  }
  const meta = app.settings().meta || {};
  try {
    const message = new MailerMessage({
      from: { address: meta.senderAddress, name: meta.senderName || NOM_JEU },
      to: [{ address: user.getString("email"), name: user.getString("pseudo") }],
      subject: c.sujet,
      html: c.html,
      text: c.texte,
      headers: c.desabo ? { "List-Unsubscribe": "<" + c.desabo + ">" } : {},
    });
    app.newMailClient().send(message);
    rec.set("statut", "envoye");
    rec.set("envoye_le", new Date(maintenant).toISOString());
    rec.set("erreur", "");
    app.save(rec);
    return "envoye";
  } catch (err) {
    const essais = rec.getInt("essais") + 1;
    rec.set("essais", essais);
    rec.set("erreur", String(err).slice(0, 480));
    // Nouvel essai de plus en plus tard : 15 min, 30 min, 45 min…
    if (essais >= ESSAIS_MAX) rec.set("statut", "echec");
    else rec.set("apres", new Date(maintenant + essais * 15 * 60000).toISOString());
    app.save(rec);
    return "erreur";
  }
}

// Tâche de chaque minute : récapitulatif du dimanche, puis un paquet d'emails.
function tache(app) {
  const lib = jeu();
  const maintenant = Date.now();
  const d = heureParis(maintenant);
  const aujourdhui = lib.aujourdhuiParis(maintenant);
  if (d.getUTCDay() === RECAP_JOUR && d.getUTCHours() >= RECAP_HEURE) {
    const etat = lireEtatMails(app);
    if (etat.dernier_recap !== aujourdhui) {
      etat.dernier_recap = aujourdhui;
      ecrireEtatMails(app, etat);
      preparerRecap(app);
    }
  }
  const dus = app.findRecordsByFilter("emails", "statut = 'attente' && apres <= {:t}", "apres", PAR_MINUTE, 0, { t: new Date(maintenant).toISOString() });
  const bilan = { envoye: 0, annule: 0, erreur: 0 };
  dus.forEach((rec) => { bilan[envoyer(app, rec, maintenant)]++; });
  return bilan;
}

// ---------- Administration ----------
function etatAdmin(app) {
  const lib = jeu();
  const compte = {};
  ["attente", "envoye", "echec", "annule"].forEach((s) => { compte[s] = app.countRecords("emails", $dbx.exp("statut = {:s}", { s: s })); });
  const pseudos = {};
  app.findRecordsByFilter("users", "id != ''", "", 0, 0).forEach((u) => { pseudos[u.id] = u.getString("pseudo"); });
  const derniers = app.findRecordsByFilter("emails", "id != ''", "-created", 15, 0).map((r) => ({
    joueur: pseudos[r.getString("joueur")] || "?",
    type: r.getString("type"),
    statut: r.getString("statut"),
    paris: (lib.lireJSON(r, "paris", []) || []).length,
    erreur: r.getString("erreur"),
    quand: r.getString("envoye_le") || r.getString("apres"),
  }));
  const abonnes = { recap: joueursAbonnes(app, "recap").length, nouveaux: joueursAbonnes(app, "nouveaux").length };
  const smtp = app.settings().smtp || {};
  return {
    compte: compte, derniers: derniers, abonnes: abonnes, joueurs: Object.keys(pseudos).length,
    prochainRecap: new Date(prochainRecap(Date.now())).toISOString(),
    smtp: !!smtp.enabled, expediteur: (app.settings().meta || {}).senderAddress || "", site: adresseSite(app),
  };
}

function relancerEchecs(app) {
  let n = 0;
  app.findRecordsByFilter("emails", "statut = 'echec'", "", 0, 0).forEach((r) => {
    r.set("statut", "attente");
    r.set("essais", 0);
    r.set("apres", new Date().toISOString());
    app.save(r);
    n++;
  });
  return n;
}

// Lien de désabonnement : le jeton suffit, sans connexion. abonner : true pour revenir sur un désabonnement.
function desabonner(app, jeton, type, abonner) {
  if (!CHAMP_DESABO[type]) throw new BadRequestError("Type d’email inconnu.");
  const j = String(jeton || "");
  if (j.length < 20) throw new NotFoundError("Lien de désabonnement inconnu.");
  let user = null;
  try { user = app.findFirstRecordByFilter("users", "jeton_mails = {:j}", { j: j }); } catch (err) { user = null; }
  if (!user) throw new NotFoundError("Lien de désabonnement inconnu.");
  user.set(CHAMP_DESABO[type], !abonner);
  app.saveNoValidate(user);
  return { pseudo: user.getString("pseudo"), type: type, abonne: !!abonner, quoi: TYPES_MAILS[type] };
}

module.exports = {
  NOM_JEU, DELAI_REGROUPEMENT, PAR_MINUTE, RECAP_JOUR, RECAP_HEURE, TYPES_MAILS, CHAMP_DESABO,
  annoncerPari, preparerRecap, parisEnAttente, nomsAjoutesDepuis, tache, envoyer, contenu, etatAdmin, relancerEchecs,
  desabonner, prochainRecap, quand, nouvellesDuels,
};

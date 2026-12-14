/// <reference path="../pb_data/types.d.ts" />

// Routes du jeu. Toute la logique de calcul est dans jeu_lib.js.
// Les collections ne sont pas accessibles directement depuis l'extérieur :
// tout passe par ces routes, qui vérifient qui demande quoi et à quel moment.

// ---------- En-têtes de sécurité pour les pages du site ----------
routerUse((e) => {
  const chemin = e.request.url.path;
  if (chemin.indexOf("/api/") !== 0 && chemin.indexOf("/_/") !== 0) {
    const h = e.response.header();
    h.set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
    h.set("Referrer-Policy", "same-origin");
    h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  }
  return e.next();
});

// ---------- Public : guildes et premier compte ----------
routerAdd("GET", "/api/jeu/accueil", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  const guildes = lib.tous("guildes", "", "ordre").map(lib.guildeDepuisRecord);
  return e.json(200, { guildes: guildes, premierCompte: $app.countRecords("users") === 0, calendrier: lib.lireCalendrier($app) });
});

// ---------- Public : inscription avec un code d'invitation ----------
routerAdd("POST", "/api/jeu/inscription", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  const b = e.requestInfo().body || {};
  const email = String(b.email || "").trim().toLowerCase();
  const pseudo = String(b.pseudo || "").trim().replace(/\s+/g, " ");
  const mdp = String(b.motDePasse || "");
  const code = String(b.code || "").trim().toUpperCase();
  const guildeId = String(b.guilde || "");

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestError("L’adresse email n’est pas valide.");
  if (pseudo.length < 2 || pseudo.length > 30) throw new BadRequestError("Le pseudo doit faire entre 2 et 30 caractères.");
  if (mdp.length < 10) throw new BadRequestError("Le mot de passe doit faire au moins 10 caractères.");
  if (!lib.trouver("guildes", "id = {:g}", { g: guildeId })) throw new BadRequestError("Choisis ta guilde.");

  const MSG_CODE_INCONNU = "Ce code d’invitation est inconnu.";
  const MSG_CODE_EPUISE = "Ce code d’invitation a déjà servi le nombre de fois prévu.";
  // Contrôles rapides, pour des messages d'erreur précis. Ils sont refaits dans la transaction plus bas.
  if ($app.countRecords("users") > 0) {
    const invitation = lib.trouver("invitations", "code = {:c}", { c: code });
    if (!invitation) throw new BadRequestError(MSG_CODE_INCONNU);
    if (invitation.getInt("utilisations") >= invitation.getInt("utilisations_max")) throw new BadRequestError(MSG_CODE_EPUISE);
  }
  if (lib.trouver("users", "email = {:e}", { e: email })) throw new BadRequestError("Un compte existe déjà avec cet email.");
  if (lib.trouver("users", "pseudo = {:p}", { p: pseudo })) throw new BadRequestError("Ce pseudo est déjà pris.");

  const u = new Record($app.findCollectionByNameOrId("users"));
  u.set("email", email);
  u.setPassword(mdp);
  u.set("pseudo", pseudo);
  u.set("guilde", guildeId);
  u.set("verified", true);

  // Les écritures de PocketBase passent une par une : refaire ici les vérifications empêche deux inscriptions
  // simultanées de créer deux admins, ou de dépasser le nombre d'utilisations d'un code.
  let premier = false;
  let refus = "";
  try {
    $app.runInTransaction((tx) => {
      premier = tx.countRecords("users") === 0;
      if (!premier) {
        let inv = null;
        try {
          inv = tx.findFirstRecordByFilter("invitations", "code = {:c}", { c: code });
        } catch (err) {
          refus = MSG_CODE_INCONNU;
          throw err;
        }
        if (inv.getInt("utilisations") >= inv.getInt("utilisations_max")) {
          refus = MSG_CODE_EPUISE;
          throw new Error(refus);
        }
        inv.set("utilisations", inv.getInt("utilisations") + 1);
        tx.save(inv);
      }
      u.set("role", premier ? "admin" : "joueur");
      tx.save(u);
    });
  } catch (err) {
    throw new BadRequestError(refus || "Inscription impossible : ce pseudo ou cet email est peut-être déjà utilisé.");
  }
  return e.json(200, { ok: true, admin: premier });
});

// ---------- Joueur connecté : tout l'état du jeu en une fois ----------
routerAdd("GET", "/api/jeu/etat", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  const moi = lib.joueurDepuisRecord(e.auth);
  const estAdmin = moi.role === "admin";
  const maintenant = Date.now();

  const guildes = lib.tous("guildes", "", "ordre").map(lib.guildeDepuisRecord);
  const joueurs = lib.tous("users", "", "pseudo").map(lib.joueurDepuisRecord);
  const candidats = lib.tous("candidats", "", "nom").map(lib.candidatDepuisRecord);
  const pronos = lib.tous("pronos").map(lib.pronoDepuisRecord);
  const duels = lib.tous("duels", "", "created").map(lib.duelDepuisRecord);
  const parisRecs = lib.tous("paris", estAdmin ? "" : "statut != 'brouillon'", "cloture");
  // Historique des réponses du joueur, pari par pari, pour lui montrer ce qui compte au regard de la clôture.
  const monHisto = {};
  lib.tous("historique", "joueur = {:j}", "le", { j: moi.id }).forEach((h) => {
    const k = h.getString("pari");
    (monHisto[k] = monHisto[k] || []).push({ le: lib.versISO(h.getString("le")), reponse: lib.lireJSON(h, "reponse", null) });
  });

  const paris = parisRecs.map((rec) => {
    const p = lib.pariDepuisRecord(rec);
    const etat = lib.etatPari(p, maintenant);
    const pronosPari = pronos.filter((pr) => pr.pari === p.id);
    const mien = pronosPari.filter((pr) => pr.joueur === moi.id)[0];
    const devoile = lib.estDevoile(p, etat);
    const pointsDe = (id) => {
      const pr = pronosPari.filter((x) => x.joueur === id)[0];
      return pr ? pr.points : 0;
    };
    const aParie = (id) => pronosPari.some((x) => x.joueur === id);
    const sortie = Object.assign({}, p, {
      etat: etat,
      devoile: devoile,
      nbParieurs: pronosPari.length,
      // Qui a parié (pas ce qu'il a parié) : seuls ces joueurs peuvent être défiés en duel.
      parieurs: pronosPari.map((pr) => pr.joueur),
      monProno: mien ? { reponse: mien.reponse, points: mien.points, modifs: mien.modifs, maj: mien.maj } : null,
      monHistorique: monHisto[p.id] ? lib.journalReponses(monHisto[p.id], p.cloture) : [],
      duels: duels
        .filter((d) => d.pari === p.id && (d.lanceur === moi.id || d.adversaire === moi.id))
        .map((d) => Object.assign({}, d, lib.issueDuel(d, etat, pointsDe, aParie))),
    });
    if (p.statut !== "resolu") sortie.resultat = null;
    if (devoile) {
      sortie.stats = lib.statistiques(p, pronosPari);
      sortie.pronos = pronosPari.map((pr) => ({ joueur: pr.joueur, reponse: pr.reponse, points: pr.points }));
    }
    return sortie;
  });

  const monEmail = e.auth.getString("email");
  return e.json(200, {
    moi: Object.assign({}, moi, { email: monEmail, pubsGenerales: e.auth.getBool("pubs_generales"),
      mailsRecap: !e.auth.getBool("sans_mail_recap"), mailsNouveaux: !e.auth.getBool("sans_mail_nouveaux") }),
    guildes: guildes,
    joueurs: joueurs.map((j) => ({ id: j.id, pseudo: j.pseudo, guilde: j.guilde })),
    candidats: candidats,
    paris: paris,
    // Chaque joueur ne voit que les pubs de sa propre guilde.
    // Préférence « pubs personnalisées » (par défaut) : les pubs de sa guilde ; sinon celles de toutes les guildes.
    pubs: e.auth.getBool("pubs_generales") ? lib.pubsDesGuildes($app) : lib.pubsDesGuildes($app, moi.guilde),
    reglesDuels: lib.lireReglesDuels($app),
    calendrier: lib.lireCalendrier($app),
    serveur: new Date().toISOString(),
  });
}, $apis.requireAuth("users"));

// ---------- Joueur connecté : poser ou modifier un pari ----------
routerAdd("POST", "/api/jeu/parier", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  const b = e.requestInfo().body || {};
  const rec = lib.trouver("paris", "id = {:id}", { id: String(b.pari || "") });
  if (!rec) throw new NotFoundError("Ce pari n’existe pas.");
  const p = lib.pariDepuisRecord(rec);
  const etat = lib.etatPari(p, Date.now());
  if (etat === "a_venir") throw new BadRequestError("Ce pari n’est pas encore ouvert.");
  if (etat !== "ouvert") throw new BadRequestError("Ce pari est clos : il n’est plus possible de parier.");
  const reponse = lib.sansReponsesRetires($app, p, lib.normaliserReponse(p, b.reponse));

  let prono = lib.trouver("pronos", "joueur = {:j} && pari = {:p}", { j: e.auth.id, p: p.id });
  if (prono) {
    if (lib.stable(lib.lireJSON(prono, "reponse", null)) === lib.stable(reponse)) {
      return e.json(200, { ok: true, inchange: true });
    }
    prono.set("modifs", prono.getInt("modifs") + 1);
  } else {
    prono = new Record($app.findCollectionByNameOrId("pronos"));
    prono.set("joueur", e.auth.id);
    prono.set("pari", p.id);
    prono.set("points", 0);
    prono.set("modifs", 0);
  }
  const le = new Date().toISOString();
  prono.set("reponse", reponse);
  prono.set("parie_le", le);
  $app.runInTransaction((tx) => {
    tx.save(prono);
    lib.ajouterHistorique(tx, e.auth.id, p.id, reponse, le);
  });
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

// ---------- Joueur connecté : retirer son pari tant que c'est ouvert ----------
routerAdd("POST", "/api/jeu/retirer", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  const b = e.requestInfo().body || {};
  const rec = lib.trouver("paris", "id = {:id}", { id: String(b.pari || "") });
  if (!rec) throw new NotFoundError("Ce pari n’existe pas.");
  if (lib.etatPari(lib.pariDepuisRecord(rec), Date.now()) !== "ouvert") throw new BadRequestError("Ce pari est clos.");
  const prono = lib.trouver("pronos", "joueur = {:j} && pari = {:p}", { j: e.auth.id, p: rec.id });
  if (prono) {
    $app.runInTransaction((tx) => {
      tx.delete(prono);
      lib.ajouterHistorique(tx, e.auth.id, rec.id, null);
    });
  }
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

// ---------- Joueur connecté : changer de pseudo ----------
// Les pronos, duels et classements désignent les joueurs par leur identifiant : changer de pseudo ne casse rien.
// La collection users interdit toujours de modifier le pseudo directement : tout passe par cette route.
routerAdd("POST", "/api/jeu/pseudo", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  const b = e.requestInfo().body || {};
  const pseudo = String(b.pseudo || "").trim().replace(/\s+/g, " ");
  if (pseudo.length < 2 || pseudo.length > 30) throw new BadRequestError("Le pseudo doit faire entre 2 et 30 caractères.");
  const u = $app.findRecordById("users", e.auth.id);
  if (u.getString("pseudo") === pseudo) return e.json(200, { ok: true, pseudo: pseudo, inchange: true });
  const DEJA_PRIS = "Ce pseudo est déjà pris.";
  if (lib.trouver("users", "pseudo = {:p} && id != {:id}", { p: pseudo, id: u.id })) throw new BadRequestError(DEJA_PRIS);
  u.set("pseudo", pseudo);
  try {
    $app.save(u);
  } catch (err) {
    // L'index unique ignore la casse : « Paul » et « paul » ne peuvent pas coexister.
    throw new BadRequestError(DEJA_PRIS);
  }
  return e.json(200, { ok: true, pseudo: pseudo });
}, $apis.requireAuth("users"));

// ---------- Joueur connecté : préférences publicitaires ----------
routerAdd("POST", "/api/jeu/preferences-pubs", (e) => {
  const b = e.requestInfo().body || {};
  const u = $app.findRecordById("users", e.auth.id);
  u.set("pubs_generales", b.generales === true);
  $app.save(u);
  return e.json(200, { ok: true, pubsGenerales: b.generales === true });
}, $apis.requireAuth("users"));

// Emails : { recap, nouveaux } à vrai pour rester abonné.
routerAdd("POST", "/api/jeu/preferences-mails", (e) => {
  const b = e.requestInfo().body || {};
  const u = $app.findRecordById("users", e.auth.id);
  if (b.recap !== undefined) u.set("sans_mail_recap", b.recap !== true);
  if (b.nouveaux !== undefined) u.set("sans_mail_nouveaux", b.nouveaux !== true);
  $app.save(u);
  return e.json(200, { ok: true, mailsRecap: !u.getBool("sans_mail_recap"), mailsNouveaux: !u.getBool("sans_mail_nouveaux") });
}, $apis.requireAuth("users"));

// Public : lien de désabonnement d'un email, sans connexion. { jeton, type, abonner }.
routerAdd("POST", "/api/jeu/desabonnement", (e) => {
  const mails = require(`${__hooks}/mails_lib.js`);
  const b = e.requestInfo().body || {};
  return e.json(200, Object.assign({ ok: true }, mails.desabonner($app, b.jeton, String(b.type || ""), b.abonner === true)));
});

// ---------- Joueur connecté : lancer un duel ----------
routerAdd("POST", "/api/jeu/duel", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  const b = e.requestInfo().body || {};
  const rec = lib.trouver("paris", "id = {:id}", { id: String(b.pari || "") });
  if (!rec) throw new NotFoundError("Ce pari n’existe pas.");
  const p = lib.pariDepuisRecord(rec);
  if (p.type === "vote") throw new BadRequestError("Pas de duel sur « Mon vote » : ce pari ne rapporte pas de points.");
  if (lib.etatPari(p, Date.now()) !== "ouvert") throw new BadRequestError("Les duels se lancent tant que le pari est ouvert.");
  const adversaire = String(b.adversaire || "");
  if (adversaire === e.auth.id) throw new BadRequestError("Tu ne peux pas te défier toi-même.");
  if (!lib.trouver("users", "id = {:id}", { id: adversaire })) throw new BadRequestError("Ce joueur n’existe pas.");
  // On ne défie qu'un joueur qui a déjà parié sur ce pari.
  if (!lib.trouver("pronos", "pari = {:p} && joueur = {:j}", { p: p.id, j: adversaire })) throw new BadRequestError("Ce joueur n’a pas encore parié sur ce pari : tu ne peux défier que quelqu’un qui a déjà parié.");
  const existe = lib.trouver("duels", "pari = {:p} && ((lanceur = {:a} && adversaire = {:b}) || (lanceur = {:b} && adversaire = {:a}))",
    { p: p.id, a: e.auth.id, b: adversaire });
  if (existe) throw new BadRequestError("Un duel existe déjà entre vous deux sur ce pari.");
  // Un seul duel lancé par joueur et par pari : défier tout le monde ne rapporterait que des bonus sans risque.
  if (lib.trouver("duels", "pari = {:p} && lanceur = {:a}", { p: p.id, a: e.auth.id })) throw new BadRequestError("Tu as déjà lancé ton duel sur ce pari.");
  const d = new Record($app.findCollectionByNameOrId("duels"));
  d.set("lanceur", e.auth.id);
  d.set("adversaire", adversaire);
  d.set("pari", p.id);
  $app.save(d);
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

// ---------- Joueur connecté : classements, évolution et trophées ----------
routerAdd("GET", "/api/jeu/classement", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  const guildes = lib.tous("guildes", "", "ordre").map(lib.guildeDepuisRecord);
  const joueurs = lib.tous("users", "", "pseudo").map(lib.joueurDepuisRecord);
  const paris = lib.tous("paris", "statut != 'brouillon'", "cloture").map(lib.pariDepuisRecord);
  const pronos = lib.tous("pronos").map(lib.pronoDepuisRecord);
  const duels = lib.tous("duels").map(lib.duelDepuisRecord);
  // Historique : pour le trophée du Malhonnête (réponses enregistrées après la clôture).
  const historique = lib.tous("historique").map((h) => ({ joueur: h.getString("joueur"), pari: h.getString("pari"), le: lib.versISO(h.getString("le")), reponse: lib.lireJSON(h, "reponse", null) }));
  return e.json(200, lib.classementComplet(joueurs, guildes, paris, pronos, duels, lib.lireReglesDuels($app), historique));
}, $apis.requireAuth("users"));

// =====================================================================
// Administration du jeu (joueurs avec le rôle « admin »)
// =====================================================================

routerAdd("POST", "/api/jeu/admin/pari", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  // Pari relié au tableau des candidats : ses réponses et ses cotes viennent du tableau, pas du formulaire.
  if (b.config && b.config.lien && lib.LIENS[b.config.lien] && lib.LIENS[b.config.lien].options) {
    const existant = b.id ? lib.trouver("paris", "id = {:id}", { id: String(b.id) }) : null;
    const avant = existant ? lib.pariDepuisRecord(existant) : null;
    const nb = existant ? $app.countRecords("pronos", $dbx.exp("pari = {:p}", { p: existant.id })) : 0;
    const manuel = !!lib.LIENS[b.config.lien].cotesManuelles;
    const base = { type: b.type, config: b.config, ouverture: lib.versISO(b.ouverture), cloture: avant ? avant.cloture : lib.versISO(b.cloture),
      options: manuel ? (b.options || []) : avant ? avant.options : [] };
    const options = lib.optionsReliees(base, lib.contexteTableau($app), nb, Date.now());
    if (options) b.options = options;
  }
  const d = lib.normaliserPari(b);
  let rec;
  if (b.id) {
    rec = lib.trouver("paris", "id = {:id}", { id: String(b.id) });
    if (!rec) throw new NotFoundError("Ce pari n’existe pas.");
    const actuel = lib.pariDepuisRecord(rec);
    const pronosPari = lib.tous("pronos", "pari = {:p}", "", { p: rec.id }).map(lib.pronoDepuisRecord);
    if (pronosPari.length > 0 && actuel.type !== d.type) throw new BadRequestError("Impossible de changer le type : des joueurs ont déjà parié.");
    const avertissements = lib.verifierModifPari(actuel, d, pronosPari, Date.now());
    // Changement qui touche aux points déjà en jeu : l'admin confirme, puis les points sont recalculés.
    if (avertissements.length && !b.forcer) return e.json(200, { ok: false, aConfirmer: avertissements, nbParieurs: pronosPari.length, resolu: actuel.statut === "resolu" });
    if (actuel.statut === "resolu") d.statut = "resolu";
    // Noms ajoutés à la main après les premiers paris : datés, pour les signaler dans le récapitulatif des emails.
    if (pronosPari.length) {
      const avantIds = (actuel.options || []).map((o) => o.id);
      const quand = new Date().toISOString();
      (d.options || []).forEach((o) => { if (avantIds.indexOf(o.id) < 0 && !o.ajoute) o.ajoute = quand; });
    }
  } else {
    rec = new Record($app.findCollectionByNameOrId("paris"));
  }
  const dejaPublie = b.id && (rec.getString("statut") === "publie" || rec.getString("statut") === "resolu");
  const ancienneCloture = b.id ? lib.dateMs(rec.getString("cloture")) : 0;
  ["titre", "description", "type", "phase", "ouverture", "cloture", "coef", "options", "config", "statut"].forEach((k) => rec.set(k, d[k]));
  $app.runInTransaction((tx) => {
    tx.save(rec);
    // Clôture déplacée sur un pari déjà clos (avant ou après) : chaque joueur garde sa dernière réponse donnée
    // au plus tard à la nouvelle clôture, comme l'indique le journal des réponses.
    const nouvelle = lib.dateMs(d.cloture);
    if (ancienneCloture && nouvelle !== ancienneCloture && Math.min(nouvelle, ancienneCloture) <= Date.now()) lib.rembobiner(tx, rec);
    if (d.statut === "resolu") lib.recalculerPoints(tx, rec);
  });
  // Un pari relié déjà clos est résolu tout de suite si le tableau contient son résultat.
  if (d.config.lien) lib.synchroniserParis($app);
  // Première publication, case « Prévenir les joueurs par email » cochée : annonce mise en file d'attente.
  let annonces = 0;
  if (b.prevenir === true && d.statut === "publie" && !dejaPublie && lib.dateMs(d.cloture) > Date.now()) {
    annonces = require(`${__hooks}/mails_lib.js`).annoncerPari($app, rec.id);
  }
  return e.json(200, { ok: true, id: rec.id, annonces: annonces });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/jeu/admin/resoudre", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const rec = lib.trouver("paris", "id = {:id}", { id: String(b.pari || "") });
  if (!rec) throw new NotFoundError("Ce pari n’existe pas.");
  const p = lib.pariDepuisRecord(rec);
  if (p.statut === "brouillon") throw new BadRequestError("Ce pari est encore en brouillon.");
  if (Date.now() < lib.dateMs(p.cloture)) throw new BadRequestError("Ce pari n’est pas encore clos : attends la clôture pour saisir le résultat.");
  // Un seul endroit par résultat : celui d'un pari relié vient du tableau des candidats.
  const lienR = lib.LIENS[(p.config || {}).lien];
  if (lienR && !lienR.resultatManuel) throw new BadRequestError("Ce pari est relié au tableau des candidats : son résultat se règle dans le tableau, pas ici.");
  const resultat = lib.normaliserResultat(p, b.resultat);
  rec.set("resultat", resultat);
  rec.set("statut", "resolu");
  if (!rec.getString("resolu_le")) rec.set("resolu_le", new Date().toISOString());
  let n = 0;
  $app.runInTransaction((tx) => {
    tx.save(rec);
    n = lib.recalculerPoints(tx, rec);
  });
  return e.json(200, { ok: true, pronos: n });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/jeu/admin/annuler-resultat", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const rec = lib.trouver("paris", "id = {:id}", { id: String(b.pari || "") });
  if (!rec) throw new NotFoundError("Ce pari n’existe pas.");
  // Sinon un brouillon passerait en « publié » sans le contrôle des probabilités fait à la publication.
  if (rec.getString("statut") !== "resolu") throw new BadRequestError("Ce pari n’a pas de résultat à annuler.");
  const lienA = lib.LIENS[(lib.lireJSON(rec, "config", {}) || {}).lien];
  if (lienA && !lienA.resultatManuel) throw new BadRequestError("Ce pari est relié au tableau des candidats : pour retirer son résultat, décoche la case d’avancement correspondante dans le tableau.");
  rec.set("resultat", null);
  rec.set("statut", "publie");
  rec.set("resolu_le", "");
  $app.runInTransaction((tx) => {
    tx.save(rec);
    lib.recalculerPoints(tx, rec);
  });
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/jeu/admin/supprimer-pari", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const rec = lib.trouver("paris", "id = {:id}", { id: String(b.pari || "") });
  if (!rec) throw new NotFoundError("Ce pari n’existe pas.");
  // Avec des pronos, il faut le demander explicitement : pronos, duels et historique du pari partent avec lui.
  const nb = $app.countRecords("pronos", $dbx.exp("pari = {:p}", { p: rec.id }));
  if (nb > 0 && !b.forcer) throw new BadRequestError("Des joueurs ont parié sur ce pari : confirme la suppression de leurs paris.");
  $app.runInTransaction((tx) => {
    lib.effacerPronosDuPari(tx, rec.id);
    tx.delete(tx.findRecordById("paris", rec.id));
  });
  return e.json(200, { ok: true, pronos: nb });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/jeu/admin/candidat", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const nom = String(b.nom || "").trim();
  if (!nom) throw new BadRequestError("Le nom est obligatoire.");
  const statut = lib.STATUTS_CANDIDAT.indexOf(b.statut) >= 0 ? b.statut : "declare";
  let rec;
  if (b.id) {
    rec = lib.trouver("candidats", "id = {:id}", { id: String(b.id) });
    if (!rec) throw new NotFoundError("Ce candidat n’existe pas.");
  } else {
    rec = new Record($app.findCollectionByNameOrId("candidats"));
  }
  rec.set("nom", nom.slice(0, 80));
  rec.set("parti", String(b.parti || "").trim().slice(0, 120));
  rec.set("statut", statut);
  $app.runInTransaction((tx) => {
    tx.save(rec);
    lib.renommerDansParis(tx, rec.id, rec.getString("nom"));
  });
  lib.synchroniserParis($app);
  return e.json(200, { ok: true, id: rec.id });
}, $apis.requireAuth("users"));

// Clôture anticipée : maintenant, ou à une date passée (un entartage d'hier, par exemple).
// Noms écrits par les joueurs (« Le prochain qui se présente ») que l'admin reconnaît comme le bon candidat.
// Les points sont recalculés si le pari a son résultat.
routerAdd("POST", "/api/jeu/admin/libres-valider", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const rec = lib.trouver("paris", "id = {:id}", { id: String(b.pari || "") });
  if (!rec) throw new NotFoundError("Ce pari n’existe pas.");
  const p = lib.pariDepuisRecord(rec);
  if (!lib.accepteNomLibre(p)) throw new BadRequestError("Ce pari n’accepte pas de noms écrits par les joueurs.");
  const noms = (Array.isArray(b.noms) ? b.noms : []).map((x) => String(x).trim().slice(0, 60)).filter(Boolean);
  const cfg = Object.assign({}, p.config, { libres_valides: noms });
  rec.set("config", cfg);
  let n = 0;
  $app.runInTransaction((tx) => {
    tx.save(rec);
    if (p.statut === "resolu") n = lib.recalculerPoints(tx, rec);
  });
  return e.json(200, { ok: true, recalcules: n });
}, $apis.requireAuth("users"));

// Règles des duels : points gagnés par le vainqueur, points perdus par le perdant. S'appliquent à tous les duels,
// y compris ceux déjà joués : le classement est recalculé à chaque affichage.
routerAdd("POST", "/api/jeu/admin/regles-duels", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const lire = (x, quoi) => {
    const v = Number(String(x === undefined || x === null ? "" : x).replace(",", "."));
    if (String(x).trim() === "" || !isFinite(v) || v < 0 || v > 300 || Math.round(v) !== v) throw new BadRequestError(quoi + " : un nombre entier de 0 à 300.");
    return v;
  };
  const regles = { gain: lire(b.gain, "Points du gagnant"), perte: lire(b.perte, "Points perdus par le perdant") };
  lib.ecrireReglesDuels($app, regles);
  return e.json(200, Object.assign({ ok: true }, regles));
}, $apis.requireAuth("users"));

// Calendrier de l'élection : dates des étapes. { defaut: true } remet les dates de 2027.
// Les dates des paris ne bougent pas : elles se règlent pari par pari.
routerAdd("POST", "/api/jeu/admin/calendrier", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const calendrier = b.defaut ? lib.calendrierParDefaut($app) : lib.ecrireCalendrier($app, b);
  return e.json(200, { ok: true, calendrier: calendrier });
}, $apis.requireAuth("users"));

// Journal des réponses de tous les joueurs sur un pari, avec ce qui compte au regard de la clôture.
routerAdd("GET", "/api/jeu/admin/journal", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const rec = lib.trouver("paris", "id = {:id}", { id: String(e.request.url.query().get("pari") || "") });
  if (!rec) throw new NotFoundError("Ce pari n’existe pas.");
  const p = lib.pariDepuisRecord(rec);
  const pseudos = {};
  lib.tous("users").forEach((u) => { pseudos[u.id] = u.getString("pseudo"); });
  const parJoueur = {};
  lib.tous("historique", "pari = {:p}", "le", { p: p.id }).forEach((h) => {
    const j = h.getString("joueur");
    (parJoueur[j] = parJoueur[j] || []).push({ le: lib.versISO(h.getString("le")), reponse: lib.lireJSON(h, "reponse", null) });
  });
  const joueurs = Object.keys(parJoueur).map((j) => ({ joueur: j, pseudo: pseudos[j] || "?", reponses: lib.journalReponses(parJoueur[j], p.cloture) }))
    .sort((a, b) => a.pseudo.localeCompare(b.pseudo));
  return e.json(200, { cloture: p.cloture, joueurs: joueurs });
}, $apis.requireAuth("users"));

// « Le prochain qui… » : nouvelle manche en brouillon, avec les réponses reprises (relancerPari).
routerAdd("POST", "/api/jeu/admin/relancer", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const rec = lib.trouver("paris", "id = {:id}", { id: String(b.pari || "") });
  if (!rec) throw new NotFoundError("Ce pari n’existe pas.");
  return e.json(200, Object.assign({ ok: true }, lib.relancerPari($app, rec)));
}, $apis.requireAuth("users"));

// Rouvrir un pari clos par erreur, jusqu'à une nouvelle date de clôture.
routerAdd("POST", "/api/jeu/admin/rouvrir", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const rec = lib.trouver("paris", "id = {:id}", { id: String(b.pari || "") });
  if (!rec) throw new NotFoundError("Ce pari n’existe pas.");
  let n = 0;
  $app.runInTransaction((tx) => {
    n = lib.rouvrir(tx, tx.findRecordById("paris", rec.id), String(b.cloture || ""));
  });
  lib.synchroniserParis($app);
  return e.json(200, { ok: true, retablis: n });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/jeu/admin/clore", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const rec = lib.trouver("paris", "id = {:id}", { id: String(b.pari || "") });
  if (!rec) throw new NotFoundError("Ce pari n’existe pas.");
  let n = 0;
  $app.runInTransaction((tx) => {
    const r = tx.findRecordById("paris", rec.id);
    n = lib.clore(tx, r, b.date ? String(b.date) : "");
  });
  const bilan = lib.synchroniserParis($app);
  return e.json(200, { ok: true, rembobines: n, bilan: bilan });
}, $apis.requireAuth("users"));

// Ce que le tableau des candidats donne comme résultat pour un pari relié, sans rien enregistrer.
routerAdd("GET", "/api/jeu/admin/apercu-resultat", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const rec = lib.trouver("paris", "id = {:id}", { id: String(e.request.url.query().get("pari") || "") });
  if (!rec) throw new NotFoundError("Ce pari n’existe pas.");
  const p = lib.pariDepuisRecord(rec);
  const lien = lib.LIENS[(p.config || {}).lien];
  if (!lien) return e.json(200, { relie: false });
  let resultat = null;
  try {
    const brut = lien.resultat(lib.contexteTableau($app), p);
    resultat = brut ? lib.normaliserResultat(p, brut) : null;
  } catch (err) {
    resultat = null;
  }
  return e.json(200, { relie: true, manuel: !!lien.resultatManuel, resultat: resultat });
}, $apis.requireAuth("users"));

// Relance la résolution des paris reliés (sinon faite toutes les 10 minutes).
routerAdd("POST", "/api/jeu/admin/synchroniser", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  return e.json(200, { ok: true, bilan: lib.synchroniserParis($app) });
}, $apis.requireAuth("users"));

// ---------- Guildes : nom, couleur et fausses pubs ----------
routerAdd("GET", "/api/jeu/admin/guildes", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const membres = {};
  lib.tous("users").forEach((u) => { const g = u.getString("guilde"); membres[g] = (membres[g] || 0) + 1; });
  const pubs = lib.pubsDesGuildes($app);
  const guildes = lib.tous("guildes", "", "ordre").map((g) => Object.assign(lib.guildeDepuisRecord(g), {
    membres: membres[g.id] || 0, pubs: pubs.filter((p) => p.guilde === g.id),
  }));
  return e.json(200, { guildes: guildes });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/jeu/admin/guilde-maj", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const g = lib.trouver("guildes", "id = {:id}", { id: String(b.id || "") });
  if (!g) throw new NotFoundError("Cette guilde n’existe pas.");
  const nom = String(b.nom || "").trim();
  if (!nom) throw new BadRequestError("Le nom de la guilde est obligatoire.");
  const couleur = String(b.couleur || "").trim();
  if (couleur && !/^#[0-9a-fA-F]{6}$/.test(couleur)) throw new BadRequestError("La couleur doit être au format #RRVVBB.");
  g.set("nom", nom.slice(0, 80));
  if (couleur) g.set("couleur", couleur);
  $app.save(g);
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/jeu/admin/guilde-ajouter", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const nom = String(b.nom || "").trim().replace(/\s+/g, " ");
  if (!nom) throw new BadRequestError("Le nom de la guilde est obligatoire.");
  const couleur = String(b.couleur || "").trim();
  if (couleur && !/^#[0-9a-fA-F]{6}$/.test(couleur)) throw new BadRequestError("La couleur doit être au format #RRVVBB.");
  const existantes = lib.tous("guildes", "", "ordre");
  if (existantes.some((g) => g.getString("nom").toLowerCase() === nom.toLowerCase())) throw new BadRequestError("Une guilde porte déjà ce nom.");
  const g = new Record($app.findCollectionByNameOrId("guildes"));
  g.set("nom", nom.slice(0, 80));
  g.set("couleur", couleur || "#5A6A85");
  g.set("ordre", existantes.reduce((m, x) => Math.max(m, x.getInt("ordre")), 0) + 1);
  $app.save(g);
  return e.json(200, { ok: true, id: g.id });
}, $apis.requireAuth("users"));

// Réglages d'une pub : lien facultatif (http ou https), adresse et bouton affichés ou non, texte du bouton.
routerAdd("POST", "/api/jeu/admin/guilde-pub-infos", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const g = lib.trouver("guildes", "id = {:id}", { id: String(b.id || "") });
  if (!g) throw new NotFoundError("Cette guilde n’existe pas.");
  const fichier = String(b.fichier || "");
  if ((g.get("pubs") || []).map(String).indexOf(fichier) < 0) throw new NotFoundError("Cette pub n’existe pas.");
  const lien = String(b.lien || "").trim();
  if (lien && (!/^https?:\/\/[^\s]+\.[^\s]+$/i.test(lien) || lien.length > 500)) throw new BadRequestError("Le lien doit commencer par https:// ou http://, sans espace.");
  const texte = String(b.texte || "").trim().slice(0, 40);
  const infos = lib.lireJSON(g, "pubs_infos", {}) || {};
  infos[fichier] = { lien: lien, adresse: b.adresse === true, bouton: b.bouton === true, texte: texte || "En savoir plus" };
  g.set("pubs_infos", infos);
  $app.save(g);
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

// Suppression d'une guilde : ses joueurs passent dans la guilde « vers », avec leurs points et leurs paris.
// Ses pubs sont supprimées avec elle.
routerAdd("POST", "/api/jeu/admin/guilde-supprimer", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const g = lib.trouver("guildes", "id = {:id}", { id: String(b.id || "") });
  if (!g) throw new NotFoundError("Cette guilde n’existe pas.");
  if ($app.countRecords("guildes") <= 1) throw new BadRequestError("Il faut garder au moins une guilde.");
  const membres = lib.tous("users", "guilde = {:g}", "", { g: g.id });
  let vers = null;
  if (membres.length) {
    vers = lib.trouver("guildes", "id = {:id}", { id: String(b.vers || "") });
    if (!vers || vers.id === g.id) throw new BadRequestError("Choisis la guilde qui accueille ses " + membres.length + " joueurs.");
  }
  $app.runInTransaction((tx) => {
    membres.forEach((u) => {
      const r = tx.findRecordById("users", u.id);
      r.set("guilde", vers.id);
      tx.save(r);
    });
    tx.delete(tx.findRecordById("guildes", g.id));
  });
  return e.json(200, { ok: true, transferes: membres.length });
}, $apis.requireAuth("users"));

// Ajout d'images ou de GIF : formulaire multipart, champ « fichiers ».
routerAdd("POST", "/api/jeu/admin/guilde-pub", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const id = String(e.request.formValue("id") || "");
  const g = lib.trouver("guildes", "id = {:id}", { id: id });
  if (!g) throw new NotFoundError("Cette guilde n’existe pas.");
  let fichiers = [];
  try { fichiers = e.findUploadedFiles("fichiers") || []; } catch (err) { fichiers = []; }
  if (!fichiers.length) throw new BadRequestError("Choisis au moins une image.");
  g.set("pubs+", fichiers);
  try {
    $app.save(g);
  } catch (err) {
    throw new BadRequestError("Image refusée : formats acceptés PNG, JPEG, GIF et WebP, 5 Mo au plus par image, 30 images par guilde.");
  }
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/jeu/admin/guilde-pub-supprimer", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const g = lib.trouver("guildes", "id = {:id}", { id: String(b.id || "") });
  if (!g) throw new NotFoundError("Cette guilde n’existe pas.");
  const fichier = String(b.fichier || "");
  const infos = lib.lireJSON(g, "pubs_infos", {}) || {};
  delete infos[fichier];
  g.set("pubs-", [fichier]);
  g.set("pubs_infos", infos);
  $app.save(g);
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

routerAdd("GET", "/api/jeu/admin/invitations", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const liste = lib.tous("invitations", "", "-created").map((r) => ({
    id: r.id,
    code: r.getString("code"),
    utilisations: r.getInt("utilisations"),
    utilisations_max: r.getInt("utilisations_max"),
    note: r.getString("note"),
    cree: lib.versISO(r.getString("created")),
  }));
  return e.json(200, { invitations: liste });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/jeu/admin/invitation", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const max = Math.max(1, Math.min(200, parseInt(b.utilisations_max || 1, 10) || 1));
  const r = new Record($app.findCollectionByNameOrId("invitations"));
  r.set("code", $security.randomStringWithAlphabet(8, "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"));
  r.set("utilisations_max", max);
  r.set("utilisations", 0);
  r.set("note", String(b.note || "").trim().slice(0, 200));
  $app.save(r);
  return e.json(200, { ok: true, code: r.getString("code") });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/jeu/admin/invitation-supprimer", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const r = lib.trouver("invitations", "id = {:id}", { id: String(b.id || "") });
  if (r) $app.delete(r);
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

routerAdd("GET", "/api/jeu/admin/joueurs", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const pronos = lib.tous("pronos").map(lib.pronoDepuisRecord);
  const liste = lib.tous("users", "", "pseudo").map((u) => ({
    id: u.id,
    pseudo: u.getString("pseudo"),
    email: u.getString("email"),
    guilde: u.getString("guilde"),
    role: u.getString("role") || "joueur",
    inscrit: lib.versISO(u.getString("created")),
    nbParis: pronos.filter((p) => p.joueur === u.id).length,
    dernierPari: pronos.filter((p) => p.joueur === u.id).reduce((m, p) => (p.maj > m ? p.maj : m), ""),
    horsGuilde: u.getBool("hors_guilde"),
  }));
  return e.json(200, { joueurs: liste });
}, $apis.requireAuth("users"));

// Joueur mis hors calcul de sa guilde, ou de nouveau compté : { id, hors: true | false }.
routerAdd("POST", "/api/jeu/admin/hors-guilde", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const u = lib.trouver("users", "id = {:id}", { id: String(b.id || "") });
  if (!u) throw new NotFoundError("Ce joueur n’existe pas.");
  u.set("hors_guilde", b.hors === true);
  $app.save(u);
  return e.json(200, { ok: true, horsGuilde: u.getBool("hors_guilde") });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/jeu/admin/role", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const u = lib.trouver("users", "id = {:id}", { id: String(b.id || "") });
  if (!u) throw new NotFoundError("Ce joueur n’existe pas.");
  const role = b.role === "admin" ? "admin" : "joueur";
  if (role === "joueur" && u.id === e.auth.id) throw new BadRequestError("Tu ne peux pas retirer ton propre rôle d’admin.");
  u.set("role", role);
  $app.save(u);
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

routerAdd("GET", "/api/jeu/admin/tableau", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  return e.json(200, lib.etatTableau($app));
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/jeu/admin/tableau", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const lire = (v, min, max, quoi, nom) => {
    const n = lib.nombreOuNull(v);
    if (v !== "" && v !== null && v !== undefined && n === null) throw new BadRequestError(quoi + " de « " + nom + " » : ce n'est pas un nombre.");
    if (n !== null && (n < min || n > max)) throw new BadRequestError(quoi + " de « " + nom + " » : entre " + min + " et " + max + " %.");
    return n;
  };
  const supprimes = (b.supprimes || []).map(String).filter(Boolean);
  const avantStatut = {};
  lib.tous("candidats").forEach((r) => { avantStatut[r.id] = r.getString("statut"); });
  const aujourdhui = lib.aujourdhuiParis();
  const lignes = (b.candidats || []).filter((c) => supprimes.indexOf(String(c.id || "")) < 0).map((c) => {
    const nom = String(c.nom || "").trim();
    if (!nom) throw new BadRequestError("Chaque candidat doit avoir un nom.");
    let statut = lib.STATUTS_CANDIDAT.indexOf(c.statut) >= 0 ? c.statut : "declare";
    let declaration = lib.lireJour(c.date_declaration, "La date de déclaration de « " + nom + " »");
    let retrait = lib.lireJour(c.date_retrait, "La date de retrait de « " + nom + " »");
    if (declaration && debutApres(declaration)) throw new BadRequestError("La date de déclaration de « " + nom + " » est dans le futur.");
    if (retrait && debutApres(retrait)) throw new BadRequestError("La date de retrait de « " + nom + " » est dans le futur.");
    if (declaration && retrait && retrait < declaration) throw new BadRequestError("« " + nom + " » ne peut pas se retirer avant de s'être déclaré.");
    // Une date de retrait fait passer en « Retiré » ; « Retiré » sans date prend la date du jour.
    if (retrait) statut = "retire";
    else if (statut === "retire" && avantStatut[c.id] !== "retire") retrait = aujourdhui;
    // Un pressenti qui devient candidat sans date de déclaration est déclaré aujourd'hui.
    if (statut === "pressenti" && declaration) statut = "declare";
    if (!declaration && avantStatut[c.id] === "pressenti" && (statut === "declare" || statut === "officiel")) declaration = aujourdhui;
    const nbParrainages = lib.nombreOuNull(c.parrainages);
    if (c.parrainages !== "" && c.parrainages !== null && c.parrainages !== undefined &&
        (nbParrainages === null || nbParrainages < 0 || nbParrainages > 5000 || Math.round(nbParrainages) !== nbParrainages)) {
      throw new BadRequestError("Les parrainages de « " + nom + " » : un nombre entier entre 0 et 5 000.");
    }
    const rallie = retrait && c.rallie_a && String(c.rallie_a) !== String(c.id || "") ? String(c.rallie_a) : null;
    return {
      id: String(c.id || ""),
      nom: nom.slice(0, 80),
      parti: String(c.parti || "").trim().slice(0, 120),
      statut: statut,
      donnees: {
        cote_parrainages: lire(c.cote_parrainages, 1, 99, "La cote des 500 signatures", nom),
        intention_t1: lire(c.intention_t1, 0, 100, "L'intention de vote au 1er tour", nom),
        intention_t2: lire(c.intention_t2, 0, 100, "L'intention de vote au 2nd tour", nom),
        score_t1: lire(c.score_t1, 0, 100, "Le score au 1er tour", nom),
        score_t2: lire(c.score_t2, 0, 100, "Le score au 2nd tour", nom),
        bord: lib.BORDS.indexOf(c.bord) >= 0 ? c.bord : "",
        date_declaration: declaration,
        date_retrait: retrait,
        rallie_a: rallie,
        parrainages: nbParrainages,
      },
    };
  });
  function debutApres(jour) { return lib.debutJourParis(jour) > Date.now(); }
  // Un ralliement vise un candidat du tableau.
  const idsTableau = {};
  lignes.forEach((l) => { if (l.id) idsTableau[l.id] = true; });
  lignes.forEach((l) => {
    if (l.donnees.rallie_a && !idsTableau[l.donnees.rallie_a]) throw new BadRequestError("« " + l.nom + " » se rallie à un candidat qui n'est plus dans le tableau.");
  });
  const sb = b.scrutin || {};
  const s = lib.lireScrutin($app);
  s.liste_officielle = !!sb.liste_officielle;
  s.resultats_t1 = !!sb.resultats_t1;
  s.resultats_t2 = !!sb.resultats_t2;
  ["t1", "t2"].forEach((t) => {
    const src = sb[t] || {};
    s[t] = {
      abstention: lire(src.abstention, 0, 100, "L'abstention", t === "t1" ? "1er tour" : "2nd tour"),
      blanc: lire(src.blanc, 0, 100, "Le vote blanc", t === "t1" ? "1er tour" : "2nd tour"),
    };
  });
  // Contrôles de cohérence : rien n'est enregistré tant qu'il reste une erreur.
  const erreurs = lib.controlesTableau(lignes, s);
  if (erreurs.length) return e.json(200, { ok: false, erreurs: erreurs });
  // Un retrait ou une déclaration qui clôt un pari ouvert doit être confirmé par l'admin.
  const impacts = lib.impactsTableau($app, lignes);
  if (impacts.length && !b.confirmer) return e.json(200, { ok: false, aConfirmer: impacts });
  // Un candidat ne peut être supprimé que s'il ne figure dans aucun pari où des joueurs ont parié.
  // Sinon, le passer en « Retiré ».
  const parisAvecPronos = lib.tous("paris").filter((pr) => $app.countRecords("pronos", $dbx.exp("pari = {:p}", { p: pr.id })) > 0);
  supprimes.forEach((id) => {
    const rec = lib.trouver("candidats", "id = {:id}", { id: id });
    if (!rec) return;
    parisAvecPronos.forEach((pr) => {
      if ((lib.lireJSON(pr, "options", []) || []).some((o) => o.id === id)) {
        throw new BadRequestError("« " + rec.getString("nom") + " » figure dans le pari « " + pr.getString("titre") + " », où des joueurs ont déjà parié. Pour le supprimer quand même : ouvre ce pari (onglet Paris, Modifier) et clique sur « Effacer les paris des joueurs », ou supprime le pari ; ou utilise la remise à zéro des tests de l’onglet Paris. Sinon, passe-le en « Retiré ».");
      }
    });
  });
  $app.runInTransaction((tx) => {
    supprimes.forEach((id) => {
      let rec = null;
      try { rec = tx.findRecordById("candidats", id); } catch (err) { rec = null; }
      if (!rec) return;
      // Retiré des réponses des paris sans pronos.
      tx.findRecordsByFilter("paris", "id != ''", "", 0, 0).forEach((pr) => {
        const options = lib.lireJSON(pr, "options", []) || [];
        const reste = options.filter((o) => o.id !== id);
        if (reste.length !== options.length) {
          pr.set("options", reste);
          tx.save(pr);
        }
      });
      lib.ajouterIgnore(tx, rec.getString("nom"));
      tx.delete(rec);
    });
    lignes.forEach((l) => {
      let rec;
      if (!l.id) {
        rec = new Record(tx.findCollectionByNameOrId("candidats"));
      } else {
        try { rec = tx.findRecordById("candidats", l.id); } catch (err) { throw new BadRequestError("Le candidat « " + l.nom + " » n'existe plus : recharge la page."); }
      }
      const ancienNom = rec.getString("nom");
      rec.set("nom", l.nom);
      rec.set("parti", l.parti);
      rec.set("statut", l.statut);
      rec.set("donnees", l.donnees);
      tx.save(rec);
      if (l.id && ancienNom !== l.nom) lib.renommerDansParis(tx, rec.id, l.nom);
    });
    lib.ecrireScrutin(tx, s);
    // Clôtures provoquées par un retrait ou une déclaration, confirmées par l'admin.
    impacts.forEach((i) => {
      let pr = null;
      try { pr = tx.findRecordById("paris", i.pari); } catch (err) { pr = null; }
      if (!pr) return;
      pr.set("cloture", i.cloture);
      tx.save(pr);
      lib.rembobiner(tx, pr);
    });
  });
  const bilan = lib.synchroniserParis($app);
  bilan.clos = impacts.length;
  return e.json(200, Object.assign({ ok: true, bilan: bilan, clotures: impacts }, lib.etatTableau($app)));
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/jeu/admin/import-sondages", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const rapport = lib.importerSondages($app);
  const bilan = lib.synchroniserParis($app);
  return e.json(200, Object.assign({ ok: true, rapport: rapport, bilan: bilan }, lib.etatTableau($app)));
}, $apis.requireAuth("users"));

// Toutes les 10 minutes : les paris reliés au tableau qui viennent de fermer
// sont résolus si leur résultat est déjà saisi.
cronAdd("flop-paris-relies", "*/10 * * * *", () => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  try { lib.synchroniserParis($app, true); } catch (err) { $app.logger().error("Synchronisation des paris reliés", "erreur", String(err)); }
});

// Emails : chaque minute, le récapitulatif du dimanche à 18 h et un paquet d'emails de la file (mails_lib.js).
cronAdd("flop-emails", "* * * * *", () => {
  const mails = require(`${__hooks}/mails_lib.js`);
  try { mails.tache($app); } catch (err) { $app.logger().error("Envoi des emails", "erreur", String(err)); }
});

// Administration des emails : compteurs, derniers envois, prochain récapitulatif.
routerAdd("GET", "/api/jeu/admin/mails", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  return e.json(200, require(`${__hooks}/mails_lib.js`).etatAdmin($app));
}, $apis.requireAuth("users"));

// Récapitulatif préparé tout de suite, sans attendre dimanche.
routerAdd("POST", "/api/jeu/admin/mails-recap", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const mails = require(`${__hooks}/mails_lib.js`);
  const n = mails.preparerRecap($app);
  return e.json(200, Object.assign({ ok: true, prepares: n }, mails.etatAdmin($app)));
}, $apis.requireAuth("users"));

// Les emails en échec repartent dans la file.
routerAdd("POST", "/api/jeu/admin/mails-relancer", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const mails = require(`${__hooks}/mails_lib.js`);
  const n = mails.relancerEchecs($app);
  return e.json(200, Object.assign({ ok: true, relances: n }, mails.etatAdmin($app)));
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/jeu/admin/import-candidats", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const rapport = lib.importerCandidats($app);
  const bilan = lib.synchroniserParis($app);
  return e.json(200, Object.assign({ ok: true, rapportCandidats: rapport, bilan: bilan }, lib.etatTableau($app)));
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/jeu/admin/cotes-parrainages", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const rapport = lib.calculerCotesParrainages($app);
  const bilan = lib.synchroniserParis($app);
  return e.json(200, Object.assign({ ok: true, rapportCotes: rapport, bilan: bilan }, lib.etatTableau($app)));
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/jeu/admin/guilde", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const u = lib.trouver("users", "id = {:id}", { id: String(b.id || "") });
  if (!u) throw new NotFoundError("Ce joueur n’existe pas.");
  const g = lib.trouver("guildes", "id = {:id}", { id: String(b.guilde || "") });
  if (!g) throw new BadRequestError("Cette guilde n’existe pas.");
  u.set("guilde", g.id);
  $app.save(u);
  return e.json(200, { ok: true });
}, $apis.requireAuth("users"));

// ---------- Médias : image d'accueil, musique et sons ----------
// Public : image d'accueil, musique et sons, gérés dans l'onglet Médias de l'administration.
// Public parce que la page de connexion affiche l'image d'accueil.
routerAdd("GET", "/api/jeu/medias", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  const m = lib.lireMedias($app);
  const urls = (k) => (m[k] || []).map((x) => x.url);
  const bords = {};
  lib.BORDS.forEach((b) => { bords[b] = urls(b); });
  // musique : la liste des morceaux (un seul : en boucle ; plusieurs : lecture aléatoire, voir app.js).
  return e.json(200, { affiche: urls("affiche")[0] || null, musique: urls("musique"), valider: urls("valider"), bords: bords });
});

routerAdd("GET", "/api/jeu/admin/medias", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  return e.json(200, { medias: lib.lireMedias($app) });
}, $apis.requireAuth("users"));

// Ajout de fichiers : formulaire multipart, champs « cle » et « fichiers ».
// Image d'accueil : le nouveau fichier remplace l'ancien. Autres emplacements : les fichiers s'ajoutent.
routerAdd("POST", "/api/jeu/admin/media-ajouter", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const cle = String(e.request.formValue("cle") || "");
  const def = lib.MEDIAS[cle];
  if (!def) throw new BadRequestError("Emplacement inconnu.");
  let fichiers = [];
  try { fichiers = e.findUploadedFiles("fichiers") || []; } catch (err) { fichiers = []; }
  if (!fichiers.length) throw new BadRequestError("Choisis au moins un fichier.");
  const ext = lib.EXTENSIONS_MEDIAS[def.genre];
  const refuses = fichiers.filter((f) => !ext.test(String(f.originalName || f.name || "")));
  if (refuses.length) {
    throw new BadRequestError(def.genre === "image"
      ? "Image refusée : formats acceptés PNG, JPEG, WebP et GIF."
      : "Son refusé : formats acceptés MP3, OGG, WAV, M4A et AAC.");
  }
  if (def.unique && fichiers.length > 1) throw new BadRequestError("Un seul fichier pour cet emplacement.");
  const rec = lib.recordMedia($app, cle);
  if (def.unique) rec.set("fichiers", fichiers);
  else rec.set("fichiers+", fichiers);
  try {
    $app.save(rec);
  } catch (err) {
    throw new BadRequestError("Fichier refusé : 20 Mo au plus par fichier, 50 fichiers par emplacement, formats image (PNG, JPEG, WebP, GIF) ou son (MP3, OGG, WAV, M4A, AAC).");
  }
  return e.json(200, { ok: true, medias: lib.lireMedias($app) });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/jeu/admin/media-supprimer", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const cle = String(b.cle || "");
  if (!lib.MEDIAS[cle]) throw new BadRequestError("Emplacement inconnu.");
  const rec = lib.recordMedia($app, cle);
  if (rec.id) {
    rec.set("fichiers-", [String(b.fichier || "")]);
    $app.save(rec);
  }
  return e.json(200, { ok: true, medias: lib.lireMedias($app) });
}, $apis.requireAuth("users"));

// ---------- Remise à zéro, pour les tests ----------

// Efface les paris des joueurs sur un pari (pronos, duels, historique) et son résultat : le pari redevient vierge,
// en brouillon. Ses cotes ne sont plus figées.
routerAdd("POST", "/api/jeu/admin/effacer-pronos", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  const rec = lib.trouver("paris", "id = {:id}", { id: String(b.pari || "") });
  if (!rec) throw new NotFoundError("Ce pari n’existe pas.");
  let n = 0;
  $app.runInTransaction((tx) => {
    n = lib.effacerPronosDuPari(tx, rec.id);
    const r = tx.findRecordById("paris", rec.id);
    r.set("resultat", null);
    r.set("resolu_le", "");
    r.set("statut", "brouillon");
    tx.save(r);
  });
  lib.synchroniserParis($app);
  return e.json(200, { ok: true, pronos: n });
}, $apis.requireAuth("users"));

// Remise à zéro générale : tous les paris des joueurs, duels et historiques, et tous les résultats.
// Les trois cases d'avancement du tableau sont décochées. Les paris, les candidats et leurs chiffres,
// les joueurs, les guildes et les autres réglages sont conservés.
// Les paris qui avaient un résultat repassent en « Publié », sans résultat.
routerAdd("POST", "/api/jeu/admin/remise-a-zero", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  const b = e.requestInfo().body || {};
  if (String(b.confirmation || "").trim().toUpperCase() !== "EFFACER") throw new BadRequestError("Pour confirmer, tape EFFACER.");
  const bilan = { pronos: 0, duels: 0, resultats: 0, cases: 0 };
  $app.runInTransaction((tx) => {
    // Les résultats des paris reliés viennent des trois cases du tableau : elles sont décochées,
    // sinon ces paris seraient aussitôt résolus de nouveau. Les chiffres saisis dans le tableau sont gardés.
    const sc = lib.lireScrutin(tx);
    ["liste_officielle", "resultats_t1", "resultats_t2"].forEach((k) => { if (sc[k]) { sc[k] = false; bilan.cases++; } });
    if (bilan.cases) lib.ecrireScrutin(tx, sc);
    bilan.pronos = tx.countRecords("pronos");
    bilan.duels = tx.countRecords("duels");
    ["pronos", "duels", "historique"].forEach((c) => {
      tx.findRecordsByFilter(c, "id != ''", "", 0, 0).forEach((r) => tx.delete(r));
    });
    tx.findRecordsByFilter("paris", "statut = 'resolu'", "", 0, 0).forEach((r) => {
      r.set("resultat", null);
      r.set("resolu_le", "");
      r.set("statut", "publie");
      tx.save(r);
      bilan.resultats++;
    });
  });
  lib.synchroniserParis($app);
  return e.json(200, Object.assign({ ok: true }, bilan));
}, $apis.requireAuth("users"));

// Les candidats supprimés ne sont plus rajoutés par l'import : cette route vide la liste.
routerAdd("POST", "/api/jeu/admin/import-ignores-vider", (e) => {
  const lib = require(`${__hooks}/jeu_lib.js`);
  lib.exigerAdmin(e);
  lib.ecrireIgnores($app, []);
  return e.json(200, Object.assign({ ok: true }, lib.etatTableau($app)));
}, $apis.requireAuth("users"));

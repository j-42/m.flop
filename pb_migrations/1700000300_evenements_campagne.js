/// <reference path="../pb_data/types.d.ts" />

// Événements de campagne et nouveaux paris.
// - Types de paris : nombres (parrainages par candidat), ralliements, top (top d'un sondage).
// - Historique de toutes les réponses des joueurs : en cas de clôture fixée après coup
//   (le jour d'un désistement, par exemple), on retrouve la dernière réponse donnée avant.
// - Fausses pubs : images et GIF par guilde, montrées aux seuls membres de la guilde.
// - Le pari « Qui aura ses 500 signatures ? » devient « Combien de parrainages ? », le Boulet passe
//   sur les signatures, et cinq nouveaux paris sont ajoutés en brouillon.
// Ne touche ni aux paris qui ont déjà des pronos, ni à ceux que l'admin a renommés.

migrate((app) => {
  const paris = app.findCollectionByNameOrId("paris");
  const champType = paris.fields.getByName("type");
  ["nombres", "ralliements", "top"].forEach((t) => {
    if (champType.values.indexOf(t) < 0) champType.values = champType.values.concat([t]);
  });
  app.save(paris);

  const guildes = app.findCollectionByNameOrId("guildes");
  if (!guildes.fields.getByName("pubs")) {
    guildes.fields.add(new FileField({
      name: "pubs", maxSelect: 30, maxSize: 5242880,
      mimeTypes: ["image/png", "image/jpeg", "image/gif", "image/webp"],
    }));
    app.save(guildes);
  }

  let historique = null;
  try { historique = app.findCollectionByNameOrId("historique"); } catch (err) { historique = null; }
  if (!historique) {
    const users = app.findCollectionByNameOrId("users");
    historique = new Collection({
      type: "base",
      name: "historique",
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [
        { type: "relation", name: "joueur", collectionId: users.id, maxSelect: 1, required: true, cascadeDelete: true },
        { type: "relation", name: "pari", collectionId: paris.id, maxSelect: 1, required: true, cascadeDelete: true },
        { type: "json", name: "reponse", maxSize: 50000 },
        { type: "date", name: "le", required: true },
      ],
      indexes: ["CREATE INDEX idx_historique_pari_joueur ON historique (pari, joueur, le)"],
    });
    app.save(historique);
    // Les pronos déjà posés entrent dans l'historique avec leur date.
    app.findRecordsByFilter("pronos", "id != ''", "", 0, 0).forEach((pr) => {
      const h = new Record(historique);
      h.set("joueur", pr.getString("joueur"));
      h.set("pari", pr.getString("pari"));
      h.set("reponse", pr.get("reponse"));
      h.set("le", pr.getString("parie_le") || pr.getString("created"));
      app.save(h);
    });
  }

  const lire = (rec, champ) => {
    try {
      const t = toString(rec.get(champ));
      return t && t !== "null" ? JSON.parse(t) : null;
    } catch (err) { return null; }
  };
  const nbPronos = (id) => app.countRecords("pronos", $dbx.exp("pari = {:p}", { p: id }));
  const liens = {};
  app.findRecordsByFilter("paris", "id != ''", "", 0, 0).forEach((rec) => {
    const c = lire(rec, "config") || {};
    if (c.lien) liens[c.lien] = rec;
  });

  // « Qui aura ses 500 signatures ? » : le nombre de parrainages de chaque candidat.
  const sig = liens.parrainages;
  let ouvertureSig = new Date().toISOString();
  let clotureSig = "2027-01-31T19:00:00.000Z";
  if (sig) {
    ouvertureSig = sig.getString("ouverture") || ouvertureSig;
    clotureSig = sig.getString("cloture") || clotureSig;
  }
  if (sig && nbPronos(sig.id) === 0 && sig.getString("statut") !== "resolu") {
    sig.set("type", "nombres");
    sig.set("titre", "Combien de parrainages pour chaque candidat ?");
    sig.set("description", "Pour chaque candidat de ton choix, devine son nombre de parrainages validés par le Conseil constitutionnel. Plus tu es proche, plus tu gagnes, et un nombre tout pile rapporte un gros bonus.");
    sig.set("coef", 1);
    sig.set("options", []);
    sig.set("config", { lien: "parrainages_nb", bonus_pile: 200 });
    app.save(sig);
    delete liens.parrainages;
    liens.parrainages_nb = sig;
  }

  // Le Boulet passe sur les signatures : le moins de parrainages parmi les candidats non retirés.
  const boulet = liens.boulet_t1;
  if (boulet && nbPronos(boulet.id) === 0 && boulet.getString("statut") !== "resolu") {
    boulet.set("titre", "Le Boulet des signatures : qui aura le moins de parrainages ?");
    boulet.set("description", "Le candidat qui aura le moins de parrainages validés par le Conseil constitutionnel, parmi ceux qui ne se sont pas retirés avant la clôture du pari.");
    boulet.set("phase", "parrainages");
    boulet.set("ouverture", ouvertureSig);
    boulet.set("cloture", clotureSig);
    boulet.set("options", []);
    boulet.set("config", { lien: "boulet_parrainages", pct_ajout: 5 });
    app.save(boulet);
    delete liens.boulet_t1;
    liens.boulet_parrainages = boulet;
  }

  // « Mon vote » : tous les candidats et un choix libre.
  ["vote_t1", "vote_t2"].forEach((k) => {
    const v = liens[k];
    if (!v || nbPronos(v.id) > 0) return;
    v.set("description", "Facultatif et sans points. Pour qui tu vas voter, et pour qui tu aimerais voter : n'importe quel candidat, même retiré ou pressenti, ou un choix libre. Les réponses de tout le monde sont dévoilées une fois les résultats saisis.");
    app.save(v);
  });

  // ---------- Nouveaux paris, en brouillon ----------
  const maintenant = new Date().toISOString();
  const FIN_COLLECTE = "2027-03-12T17:00:00.000Z"; // estimation : 12 mars 2027, 18h
  const unMois = new Date(Date.now() + 30 * 86400000).toISOString();
  const nouveaux = [
    {
      titre: "Le prochain qui se désiste", type: "choix", phase: "campagne", ouverture: maintenant, cloture: FIN_COLLECTE,
      description: "Parmi les candidats déclarés à l'ouverture du pari, qui sera le prochain à se retirer ? Le pari se clôt tout seul le jour du premier retrait.",
      config: { lien: "desistement", points_fixes: 100 },
    },
    {
      titre: "Le prochain qui se présente", type: "choix", phase: "campagne", ouverture: maintenant, cloture: FIN_COLLECTE,
      description: "Parmi les personnalités pressenties, qui sera la prochaine à se déclarer officiellement ? Le pari se clôt tout seul le jour de la première déclaration.",
      config: { lien: "candidature", points_fixes: 100 },
    },
    {
      titre: "Les ralliements", type: "ralliements", phase: "parrainages", ouverture: maintenant, cloture: FIN_COLLECTE,
      description: "Pour chaque candidat de ton choix : ira-t-il jusqu'au bout, se retirera-t-il sans soutenir personne, ou se retirera-t-il en se ralliant à un autre ? Si tu prévois un ralliement, dis à qui.",
      config: { lien: "ralliements", pts_reste: 2, pts_retrait: 40, pts_ralliement: 40, bonus_rallie: 60 },
    },
    {
      titre: "Le prochain entarté", type: "choix", phase: "campagne", ouverture: maintenant, cloture: FIN_COLLECTE,
      description: "Qui sera le prochain candidat à recevoir une tarte à la crème ? Tous les noms comptent, même les retirés et les pressentis.",
      config: { lien: "entartage", points_fixes: 100 },
    },
    {
      titre: "Top 5 du prochain sondage", type: "top", phase: "campagne", ouverture: maintenant, cloture: unMois,
      description: "Le top 5 du prochain sondage du 1er tour, dans l'ordre. En bonus, donne le score de chacun : plus tu es proche, plus tu gagnes. Préciser ici l'institut et la date de publication attendue.",
      config: { places: 5, pts_place: 30, pts_present: 10, pts_pct: 20, pente_pct: 10 },
    },
  ];
  nouveaux.forEach((p) => {
    if (p.config.lien && liens[p.config.lien]) return;
    if (!p.config.lien && app.countRecords("paris", $dbx.exp("titre = {:t}", { t: p.titre })) > 0) return;
    const r = new Record(paris);
    r.set("titre", p.titre);
    r.set("description", p.description);
    r.set("type", p.type);
    r.set("phase", p.phase);
    r.set("ouverture", p.ouverture);
    r.set("cloture", p.cloture);
    r.set("coef", 1);
    r.set("options", []);
    r.set("config", p.config);
    r.set("statut", "brouillon");
    app.save(r);
  });
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("historique")); } catch (err) {}
  const guildes = app.findCollectionByNameOrId("guildes");
  guildes.fields.removeByName("pubs");
  app.save(guildes);
});

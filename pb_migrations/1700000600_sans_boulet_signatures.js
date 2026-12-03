/// <reference path="../pb_data/types.d.ts" />

// Le pari « Le Boulet des signatures » est retiré du jeu : trop de candidats sans soutien finissent à
// 0 parrainage, à égalité, et chacun d'eux devient une bonne réponse.
// - Sans pronos : le pari redevient « Le Boulet : qui fera le pire score ? » du 1er tour, en brouillon,
//   comme dans le catalogue de départ (la migration 1700000300 l'avait transformé).
// - Avec pronos : le pari est supprimé, avec ses pronos, duels et historique.

migrate((app) => {
  const lire = (rec, champ) => {
    const brut = rec.get(champ);
    if (brut === null || brut === undefined) return null;
    let t = "";
    try { t = toString(brut); } catch (err) { t = "" + brut; }
    try {
      return t && t !== "null" ? JSON.parse(t) : null;
    } catch (err) { return null; }
  };
  app.findRecordsByFilter("paris", "id != ''", "", 0, 0).forEach((rec) => {
    const c = lire(rec, "config") || {};
    if (c.lien !== "boulet_parrainages") return;
    const nbPronos = app.countRecords("pronos", $dbx.exp("pari = {:p}", { p: rec.id }));
    if (nbPronos === 0 && rec.getString("statut") !== "resolu") {
      ["duels", "historique"].forEach((col) => {
        app.findRecordsByFilter(col, "pari = {:p}", "", 0, 0, { p: rec.id }).forEach((r) => app.delete(r));
      });
      rec.set("titre", "Le Boulet : qui fera le pire score ?");
      rec.set("description", "Le candidat qui obtiendra le plus petit score au 1er tour.");
      rec.set("phase", "premier_tour");
      rec.set("ouverture", "2027-03-16T08:00:00.000Z"); // estimation : publication de la liste officielle
      rec.set("cloture", "2027-04-18T18:00:00.000Z"); // 18 avril 2027, 20 h
      rec.set("statut", "brouillon");
      rec.set("options", []);
      rec.set("config", { lien: "boulet_t1" });
      app.save(rec);
      return;
    }
    ["pronos", "duels", "historique"].forEach((col) => {
      app.findRecordsByFilter(col, "pari = {:p}", "", 0, 0, { p: rec.id }).forEach((r) => app.delete(r));
    });
    app.delete(rec);
  });
}, (app) => {
  // Pas de retour arrière : le pari d'origine ne peut pas être recréé à l'identique.
});

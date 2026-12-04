/// <reference path="../pb_data/types.d.ts" />

// Emails aux joueurs : annonces de nouveaux paris et récapitulatif hebdomadaire.
// - users.sans_mail_recap, users.sans_mail_nouveaux : désabonnements (faux par défaut : le joueur est abonné).
// - users.jeton_mails : jeton des liens de désabonnement, créé au premier email. Caché de l'API.
// - Collection « emails » : file d'attente, lue par la tâche planifiée « flop-emails » (main.pb.js).

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  let change = false;
  ["sans_mail_recap", "sans_mail_nouveaux"].forEach((nom) => {
    if (!users.fields.getByName(nom)) { users.fields.add(new BoolField({ name: nom })); change = true; }
  });
  if (!users.fields.getByName("jeton_mails")) {
    users.fields.add(new TextField({ name: "jeton_mails", max: 64, hidden: true }));
    change = true;
  }
  if (change) app.save(users);

  let emails = null;
  try { emails = app.findCollectionByNameOrId("emails"); } catch (err) { emails = null; }
  if (emails) return;
  emails = new Collection({
    type: "base",
    name: "emails",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { type: "text", name: "joueur", required: true, max: 30 },
      { type: "select", name: "type", required: true, maxSelect: 1, values: ["nouveaux", "recap"] },
      { type: "json", name: "paris", maxSize: 20000 },
      { type: "select", name: "statut", required: true, maxSelect: 1, values: ["attente", "envoye", "echec", "annule"] },
      { type: "number", name: "essais" },
      { type: "text", name: "erreur", max: 500 },
      // Dates en ISO UTC : « apres » = pas d'envoi avant cette date (regroupement, nouvel essai).
      { type: "text", name: "apres", max: 30 },
      { type: "text", name: "envoye_le", max: 30 },
      { type: "autodate", name: "created", onCreate: true, onUpdate: false },
    ],
    indexes: ["CREATE INDEX idx_emails_file ON emails (statut, apres)", "CREATE INDEX idx_emails_joueur ON emails (joueur)"],
  });
  app.save(emails);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("emails")); } catch (err) { /* absente */ }
  const users = app.findCollectionByNameOrId("users");
  ["sans_mail_recap", "sans_mail_nouveaux", "jeton_mails"].forEach((nom) => {
    if (users.fields.getByName(nom)) users.fields.removeByName(nom);
  });
  app.save(users);
});

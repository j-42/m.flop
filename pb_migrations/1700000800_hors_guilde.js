/// <reference path="../pb_data/types.d.ts" />

// users.hors_guilde : joueur mis hors calcul par l'admin (inactif, par exemple). Ses points ne comptent pas
// dans la moyenne de sa guilde ; il reste dans le classement général et peut continuer à jouer.

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  if (users.fields.getByName("hors_guilde")) return;
  users.fields.add(new BoolField({ name: "hors_guilde" }));
  app.save(users);
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  if (users.fields.getByName("hors_guilde")) {
    users.fields.removeByName("hors_guilde");
    app.save(users);
  }
});

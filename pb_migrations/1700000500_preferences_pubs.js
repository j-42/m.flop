/// <reference path="../pb_data/types.d.ts" />

// Pubs :
// - users.pubs_generales : préférence de chaque joueur. Faux par défaut : il voit les pubs de sa guilde ;
//   vrai : celles de toutes les guildes.
// - guildes.pubs_infos : réglages de chaque pub, par nom de fichier : { lien, adresse, bouton, texte }.

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  if (!users.fields.getByName("pubs_generales")) {
    users.fields.add(new BoolField({ name: "pubs_generales" }));
    app.save(users);
  }
  const guildes = app.findCollectionByNameOrId("guildes");
  if (!guildes.fields.getByName("pubs_infos")) {
    guildes.fields.add(new JSONField({ name: "pubs_infos", maxSize: 100000 }));
    app.save(guildes);
  }
}, (app) => {
  const guildes = app.findCollectionByNameOrId("guildes");
  if (guildes.fields.getByName("pubs_infos")) {
    guildes.fields.removeByName("pubs_infos");
    app.save(guildes);
  }
  const users = app.findCollectionByNameOrId("users");
  if (users.fields.getByName("pubs_generales")) {
    users.fields.removeByName("pubs_generales");
    app.save(users);
  }
});

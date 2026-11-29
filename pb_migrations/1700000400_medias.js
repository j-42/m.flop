/// <reference path="../pb_data/types.d.ts" />

// Médias du jeu gérés depuis l'administration : image d'accueil, musique de fond,
// son « Valider mon pari » et sons par bord politique.
// Un enregistrement par emplacement (champ « cle »), avec ses fichiers.
// Clés : affiche, musique, valider, et les bords (extreme_gauche, gauche, ecolo, centre, droite, extreme_droite, autre).

migrate((app) => {
  let medias = null;
  try { medias = app.findCollectionByNameOrId("medias"); } catch (err) { medias = null; }
  if (medias) return;
  medias = new Collection({
    type: "base",
    name: "medias",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { type: "text", name: "cle", required: true, max: 40 },
      {
        type: "file", name: "fichiers", maxSelect: 50, maxSize: 20971520,
        mimeTypes: [
          "audio/mpeg", "audio/mp3", "audio/ogg", "audio/wav", "audio/x-wav", "audio/wave", "audio/mp4", "audio/x-m4a", "audio/aac",
          "image/png", "image/jpeg", "image/webp", "image/gif",
        ],
      },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_medias_cle ON medias (cle)"],
  });
  app.save(medias);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("medias")); } catch (err) { /* absente */ }
});

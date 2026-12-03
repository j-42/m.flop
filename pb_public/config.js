// Réglages du jeu modifiables sans toucher au reste du code.
// Les dates du calendrier se règlent dans l'administration, onglet Calendrier.

window.JEU = {
  nom: "Monsieur Flop",
  sousTitre: "Politiques et manigances",

  // L'image d'accueil, la musique de fond et les sons se gèrent dans l'administration, onglet Médias.

  // Les grades de la carrière politique : nom, points nécessaires, icône.
  // Repères : catalogue de départ et un pari ponctuel (sondage ou autre) toutes les deux semaines jusqu'au
  // 2nd tour. Un joueur moyen finit vers 2 000 à 2 500 points, un très bon joueur vers 3 500.
  // Les écarts grandissent : les premiers grades viennent vite, la présidence se mérite.
  grades: [
    ["Militant de base", 0, "📣"],
    ["Colleur d’affiches", 150, "🪣"],
    ["Conseiller municipal", 400, "🪑"],
    ["Maire", 800, "🎗️"],
    ["Député", 1400, "🏛️"],
    ["Ministre", 2200, "💼"],
    ["Président", 3200, "👑"],
  ],

  // Les grandes étapes du jeu, dans l'ordre, et leur texte de présentation.
  // Les dates se règlent dans l'administration, onglet Calendrier.
  calendrier: [
    {
      phase: "campagne",
      nom: "Campagne",
      texte: "Les candidats se déclarent, se retirent, se rallient. Les premiers paris portent sur qui ira jusqu’au bout.",
    },
    {
      phase: "parrainages",
      nom: "Parrainages",
      texte: "Les élus envoient leurs parrainages au Conseil constitutionnel. Il en faut 500 pour être sur le bulletin.",
    },
    {
      phase: "premier_tour",
      nom: "Premier tour",
      texte: "La liste officielle est connue. On parie sur le podium, le flop, le boulet, les scores, l’abstention et le vote blanc.",
    },
    {
      phase: "second_tour",
      nom: "Second tour",
      texte: "Deux finalistes. On parie sur le vainqueur et sur son score.",
    },
  ],
};

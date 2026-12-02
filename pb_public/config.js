// Réglages du jeu modifiables sans toucher au reste du code.
// Les dates marquées « estimation: true » sont à corriger quand le décret de convocation sera publié.
// Format des dates : AAAA-MM-JJ, ou AAAA-MM-JJTHH:MM pour une heure précise (heure de Paris).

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

  // Les grandes étapes du jeu, dans l'ordre.
  calendrier: [
    {
      phase: "campagne",
      nom: "Campagne",
      debut: "2026-11-01",
      fin: "2027-02-07",
      texte: "Les candidats se déclarent, se retirent, se rallient. Les premiers paris portent sur qui ira jusqu’au bout.",
    },
    {
      phase: "parrainages",
      nom: "Parrainages",
      debut: "2027-02-07",
      fin: "2027-03-12T18:00",
      estimation: true,
      texte: "Les élus envoient leurs parrainages au Conseil constitutionnel. Il en faut 500 pour être sur le bulletin.",
    },
    {
      phase: "premier_tour",
      nom: "Premier tour",
      debut: "2027-03-12T18:00",
      fin: "2027-04-18T20:00",
      texte: "La liste officielle est connue. On parie sur le podium, le flop, le boulet, les scores, l’abstention et le vote blanc.",
    },
    {
      phase: "second_tour",
      nom: "Second tour",
      debut: "2027-04-18T20:00",
      fin: "2027-05-02T20:00",
      texte: "Deux finalistes. On parie sur le vainqueur et sur son score.",
    },
  ],

  // Les dates clés affichées dans le calendrier.
  jalons: [
    { date: "2027-02-07", label: "Publication du décret de convocation, au plus tard", estimation: true },
    { date: "2027-03-12T18:00", label: "Fin de la collecte des parrainages", estimation: true },
    { date: "2027-04-18T20:00", label: "Premier tour : fermeture des bureaux de vote à 20h" },
    { date: "2027-05-02T20:00", label: "Second tour : fermeture des bureaux de vote à 20h" },
    { date: "2027-05-03", label: "Remise des trophées" },
  ],
};

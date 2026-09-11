export const studyPhases = [
  {
    id: 1,
    name: "Comprende",
    description: "Explora las ideas esenciales del tema.",
  },
  {
    id: 2,
    name: "Reconstruye",
    description: "Recupera lo aprendido con tus palabras.",
  },
  {
    id: 3,
    name: "Explica",
    description: "Profundiza explicando y aplicando lo que sabes.",
  },
  {
    id: 4,
    name: "Practica",
    description: "Afianza lo aprendido con práctica espaciada.",
  },
] as const;

export const phaseById = (id: number) =>
  studyPhases.find((phase) => phase.id === id) ?? studyPhases[0];

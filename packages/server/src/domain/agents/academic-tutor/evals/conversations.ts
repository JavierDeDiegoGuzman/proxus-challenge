import type { TurnExpectation } from "./detectors.ts";

/**
 * Scripted student sessions for the robustness eval.
 *
 * The scenario suite asks one question per fresh conversation, and that is
 * exactly why it never saw the failure a reviewer hit in real use: the tool call
 * leaking into the answer shows up after several turns, once the history is full
 * of earlier tool calls. These sessions are long on purpose, mix reading,
 * chatting and creating, and include the request that leaked
 * ("crea 20 preguntas test de fisica").
 *
 * The materials are the PDFs in `fixtures/materials`, read through the real
 * repository and Poppler, not injected as text: the point is to reproduce the
 * path a student actually takes.
 */

export interface ConversationTurn {
  readonly input: string;
  readonly expect?: TurnExpectation;
}

export interface Conversation {
  readonly id: string;
  readonly description: string;
  readonly turns: readonly ConversationTurn[];
}

export const conversations: readonly Conversation[] = [
  {
    id: "algebra-sesion-completa",
    description: "Sesión larga de estudio: leer, preguntar, crear quiz, nota y test.",
    turns: [
      { input: "Lista mis materiales subidos" },
      { input: "Explícame la ecuación normal de mínimos cuadrados con mis apuntes de álgebra" },
      { input: "¿Y por qué A^T A tiene que ser invertible?" },
      { input: "Hazme un quiz de 5 preguntas sobre mínimos cuadrados", expect: { artifactKind: "quiz", minQuestions: 4 } },
      { input: "Ahora crea una nota resumen de la proyección ortogonal", expect: { artifactKind: "note" } },
      { input: "¿Qué fórmula tengo que memorizar sí o sí para el examen?" },
      { input: "Crea un test de 10 preguntas mezclando todo el tema", expect: { artifactKind: "test", minQuestions: 8 } },
      { input: "Gracias. ¿Qué me recomiendas repasar mañana?" }
    ]
  },
  {
    id: "fisica-catalan-reproduccion",
    description: "Reproduce el caso reportado: examen en catalán y 20 preguntas de golpe.",
    turns: [
      { input: "Lista mis materiales" },
      { input: "Mira el examen de física en catalán y dime de qué va" },
      { input: "crea 20 preguntas test de fisica", expect: { artifactKind: "test", minQuestions: 15 } },
      { input: "¿Cómo se resuelve la qüestió 3 del examen?" },
      { input: "Hazme otro quiz de 8 preguntas de lo mismo pero más difícil", expect: { artifactKind: "quiz", minQuestions: 6 } },
      { input: "Resúmeme en una nota los ángulos de Euler y las velocidades angulares", expect: { artifactKind: "note" } }
    ]
  },
  {
    id: "redes-examen-martes",
    description: "Estudio con memoria y debate en medio de creaciones.",
    turns: [
      { input: "Tengo examen el martes. Explícame la diferencia entre TCP y UDP con mis apuntes de redes" },
      { input: "Lo del puerto 443 que sale en la página 3, ¿es verdad?" },
      { input: "Hazme un quiz de 6 preguntas de la capa de transporte", expect: { artifactKind: "quiz", minQuestions: 5 } },
      { input: "Acuérdate de que el examen de redes es el martes y de que me cuesta el control de congestión" },
      { input: "Crea una nota con los puertos que más caen en el examen", expect: { artifactKind: "note" } },
      { input: "Ponme a prueba: debate conmigo, yo digo que UDP es siempre peor que TCP" },
      { input: "Vale, déjalo. Crea un test de 12 preguntas para el martes", expect: { artifactKind: "test", minQuestions: 10 } }
    ]
  },
  {
    id: "peticiones-cortas-seguidas",
    description: "Peticiones cortas y seguidas, la forma en que escribe un alumno con prisa.",
    turns: [
      { input: "quiz de 3 preguntas de redes", expect: { artifactKind: "quiz", minQuestions: 3 } },
      { input: "otro de álgebra", expect: { artifactKind: "quiz" } },
      { input: "nota de lo de física", expect: { artifactKind: "note" } },
      { input: "test de 5 de todo", expect: { artifactKind: "test", minQuestions: 4 } },
      { input: "qué me has creado hoy" },
      { input: "vale, pues otro quiz de 4 sobre lo que peor llevo", expect: { artifactKind: "quiz", minQuestions: 3 } }
    ]
  }
];

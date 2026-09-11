import { Schema } from "effect";

export const NotFoundError = Schema.TaggedStruct("NotFoundError", {
  message: Schema.String,
}).annotate({ httpApiStatus: 404 });
export const InvalidRequestError = Schema.TaggedStruct("InvalidRequestError", {
  message: Schema.String,
}).annotate({ httpApiStatus: 400 });
export const OperationError = Schema.TaggedStruct("OperationError", {
  message: Schema.String,
}).annotate({ httpApiStatus: 503 });
export const ApiErrors = [NotFoundError, InvalidRequestError, OperationError];

export function toApiError(
  error: unknown,
): typeof NotFoundError.Type | typeof InvalidRequestError.Type | typeof OperationError.Type {
  const tag =
    typeof error === "object" && error !== null && "_tag" in error ? error._tag : undefined;
  if (
    [
      "ArtifactNotFound",
      "AttemptNotFound",
      "MaterialNotFound",
      "TopicNotFound",
      "PracticeQuestionNotFound",
      "ExplainSessionNotFound",
      "ExplainBlockNotFound",
      "DailyCloseNotFound",
    ].includes(String(tag))
  )
    return { _tag: "NotFoundError", message: "No se ha encontrado el recurso solicitado." };
  if (
    [
      "InvalidArtifactInput",
      "ArtifactTypeMismatch",
      "QuestionNotFound",
      "AnswerTypeMismatch",
      "InvalidTopicInput",
      "TopicPreparationConflict",
      "PracticeConflict",
      "PracticeRevisionConflict",
      "InvalidPracticeInput",
      "ExplainConflict",
      "ExplainRevisionConflict",
      "SchemaError",
    ].includes(String(tag))
  )
    return {
      _tag: "InvalidRequestError",
      message: "Los datos enviados no son válidos para esta operación.",
    };
  if (String(tag) === "StudyGenerationError") {
    const detail =
      typeof error === "object" && error !== null && "reason" in error ? String(error.reason) : "";
    if (/RESOURCE_EXHAUSTED|quota exceeded|rate.?limit/i.test(detail))
      return {
        _tag: "OperationError",
        message:
          "Gemini ha alcanzado la cuota disponible para este modelo. No se ha guardado una lectura incompleta; espera a que se restablezca la cuota antes de reintentar.",
      };
    if (/Gemini HTTP (429|500|502|503|504)|UNAVAILABLE|high demand/i.test(detail))
      return {
        _tag: "OperationError",
        message:
          "Gemini no está disponible temporalmente por alta demanda. No se ha guardado una lectura incompleta; puedes reintentar dentro de unos minutos.",
      };
    return {
      _tag: "OperationError",
      message:
        "No se ha podido generar uno de los tramos de la lectura. Puedes reintentar; no se ha guardado una lectura incompleta.",
    };
  }
  if (String(tag) === "TranscriptionError") {
    const message =
      typeof error === "object" && error !== null && "message" in error
        ? String(error.message)
        : "No se ha podido transcribir el audio.";
    return { _tag: "OperationError", message };
  }
  if (String(tag) === "OpenPracticeError") {
    const message =
      typeof error === "object" && error !== null && "message" in error
        ? String(error.message)
        : "No se ha podido completar la práctica abierta. Conserva tu respuesta y vuelve a intentarlo.";
    return { _tag: "OperationError", message };
  }
  return {
    _tag: "OperationError",
    message: "No se ha podido completar la operación. Conserva tu trabajo y vuelve a intentarlo.",
  };
}

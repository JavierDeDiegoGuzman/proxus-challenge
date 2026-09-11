import { HttpApi, OpenApi } from "effect/unstable/httpapi";
import { ArtifactsApi } from "./artifacts.ts";
import { MaterialsApi } from "./materials.ts";
import { TutorApi } from "./tutor.ts";
import { TopicsApi } from "./topics.ts";
import { PracticeApi } from "./practice.ts";
import { StudyApi } from "./study.ts";
import { RecallApi } from "./recall.ts";
import { ExplainApi } from "./explain.ts";
import { DailyCloseApi } from "./daily-close.ts";
import { FinalExamApi } from "./final-exam.ts";
import { TranscriptionApi } from "./transcription.ts";

export class ProxusApi extends HttpApi.make("proxus-api")
  .add(TutorApi)
  .add(MaterialsApi)
  .add(ArtifactsApi)
  .add(TopicsApi)
  .add(PracticeApi)
  .add(StudyApi)
  .add(RecallApi)
  .add(ExplainApi)
  .add(DailyCloseApi)
  .add(FinalExamApi)
  .add(TranscriptionApi)
  .prefix("/api")
  .annotateMerge(
    OpenApi.annotations({
      title: "Proxus API",
    }),
  ) {}

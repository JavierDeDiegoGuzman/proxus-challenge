import { HttpApi, OpenApi } from "effect/unstable/httpapi";
import { ArtifactsApi } from "./artifacts.ts";
import { DocumentsApi } from "./documents.ts";
import { MaterialsApi } from "./materials.ts";

export class ProxusApi extends HttpApi.make("proxus-api")
  .add(MaterialsApi)
  .add(ArtifactsApi)
  .add(DocumentsApi)
  .prefix("/api")
  .annotateMerge(OpenApi.annotations({
    title: "Proxus API"
  }))
{}

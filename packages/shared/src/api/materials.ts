import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";
import { MaterialListResponse, MaterialPageImages, PageImage, PdfMaterial } from "../schemas/material.ts";

export const MaterialPagesStreamEvent = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("start"),
    material: PdfMaterial
  }),
  Schema.Struct({
    type: Schema.Literal("page"),
    page: PageImage
  }),
  Schema.Struct({
    type: Schema.Literal("done")
  })
]);
export type MaterialPagesStreamEvent = typeof MaterialPagesStreamEvent.Type;

export class MaterialsApi extends HttpApiGroup.make("materials")
  .add(
    HttpApiEndpoint.get("list", "/", {
      success: MaterialListResponse
    }),
    HttpApiEndpoint.get("get", "/:id", {
      params: {
        id: Schema.String
      },
      success: PdfMaterial
    }),
    HttpApiEndpoint.get("pages", "/:id/pages", {
      params: {
        id: Schema.String
      },
      success: MaterialPageImages
    })
  )
  .prefix("/materials")
  {}

import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";
import {
  CreateDirectoryRequest,
  MaterialDirectoryListResponse,
  MaterialListResponse,
  MaterialPageImages,
  MoveMaterialRequest,
  PageImage,
  PdfMaterial,
  RenameMaterialRequest
} from "../schemas/material.ts";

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
    }),
    HttpApiEndpoint.patch("rename", "/:id", {
      params: {
        id: Schema.String
      },
      payload: RenameMaterialRequest,
      success: PdfMaterial
    }),
    HttpApiEndpoint.delete("delete", "/:id", {
      params: {
        id: Schema.String
      }
    }),
    HttpApiEndpoint.get("listDirectories", "/directories", {
      success: MaterialDirectoryListResponse
    }),
    HttpApiEndpoint.post("createDirectory", "/directories", {
      payload: CreateDirectoryRequest
    }),
    HttpApiEndpoint.post("move", "/:id/move", {
      params: {
        id: Schema.String
      },
      payload: MoveMaterialRequest,
      success: PdfMaterial
    })
  )
  .prefix("/materials")
  {}

import { ApiErrors } from "./errors.ts";
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";
import {
  DeleteMaterialInput,
  DeleteMaterialResponse,
  MaterialListResponse,
  PdfMaterial,
} from "../schemas/material.ts";

export class MaterialsApi extends HttpApiGroup.make("materials")
  .add(
    HttpApiEndpoint.get("list", "/", {
      success: MaterialListResponse,
      error: ApiErrors,
    }),
    HttpApiEndpoint.get("get", "/:id", {
      params: {
        id: Schema.String,
      },
      success: PdfMaterial,
      error: ApiErrors,
    }),
    HttpApiEndpoint.make("DELETE")("remove", "/:id", {
      params: { id: Schema.String },
      payload: DeleteMaterialInput,
      success: DeleteMaterialResponse,
      error: ApiErrors,
    }),
  )
  .prefix("/materials") {}

import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/unstable/httpapi";
import { MaterialListResponse, PdfMaterial,UploadPdfMaterialRequest } from "../schemas/material.ts";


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
    HttpApiEndpoint.post("upload", "/", {
      payload: UploadPdfMaterialRequest,
      success: PdfMaterial
    }),
    HttpApiEndpoint.delete("remove", "/:id", {
      params: {
        id: Schema.String
      },
      success: PdfMaterial
    })
    
  )
  .prefix("/materials")
{}

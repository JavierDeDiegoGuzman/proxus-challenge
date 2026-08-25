import { Schema } from "effect";

export const PdfMaterial = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  fileName: Schema.String,
  pageCount: Schema.Number,
  uploadedAt: Schema.String
});
export type PdfMaterial = typeof PdfMaterial.Type;

export const MAX_PDF_UPLOAD_SIZE = 10 * 1024 * 1024;

export const UploadPdfMaterialRequest = Schema.Struct({
  fileName: Schema.String,
  mediaType: Schema.Literal("application/pdf"),
  contentBase64: Schema.String
});

export const PageImage = Schema.Struct({
  page: Schema.Number,
  mediaType: Schema.Literal("image/png"),
  data: Schema.String
});
export type UploadPdfMaterialRequest = typeof UploadPdfMaterialRequest.Type;

export const MaterialPageImages = Schema.Struct({
  type: Schema.Literal("material-page-images"),
  material: PdfMaterial,
  pages: Schema.Array(PageImage)
});
export type MaterialPageImages = typeof MaterialPageImages.Type;

export const MaterialListResponse = Schema.Struct({
  materials: Schema.Array(PdfMaterial)
});
export type MaterialListResponse = typeof MaterialListResponse.Type;

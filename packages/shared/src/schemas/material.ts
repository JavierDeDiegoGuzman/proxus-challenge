import { Schema } from "effect";

export const PdfMaterial = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  fileName: Schema.String,
  pageCount: Schema.Number,
  uploadedAt: Schema.String,
  directory: Schema.String
});
export type PdfMaterial = typeof PdfMaterial.Type;

export const PageImage = Schema.Struct({
  page: Schema.Number,
  mediaType: Schema.Literal("image/png"),
  data: Schema.String
});
export type PageImage = typeof PageImage.Type;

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

export const RenameMaterialRequest = Schema.Struct({
  title: Schema.String
});
export type RenameMaterialRequest = typeof RenameMaterialRequest.Type;

export const CreateDirectoryRequest = Schema.Struct({
  path: Schema.String
});
export type CreateDirectoryRequest = typeof CreateDirectoryRequest.Type;

export const MoveMaterialRequest = Schema.Struct({
  directory: Schema.String
});
export type MoveMaterialRequest = typeof MoveMaterialRequest.Type;

export const MaterialDirectory = Schema.Struct({
  path: Schema.String,
  name: Schema.String
});
export type MaterialDirectory = typeof MaterialDirectory.Type;

export const MaterialDirectoryListResponse = Schema.Struct({
  directories: Schema.Array(MaterialDirectory)
});
export type MaterialDirectoryListResponse = typeof MaterialDirectoryListResponse.Type;

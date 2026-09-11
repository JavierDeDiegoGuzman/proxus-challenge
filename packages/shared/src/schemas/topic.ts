import { Schema } from "effect";

const TrimmedString = Schema.NonEmptyString.check(
  Schema.makeFilter((value) => value.trim().length > 0),
);

export const TopicPage = Schema.Int.check(Schema.makeFilter((value) => value > 0));

export const TopicSource = Schema.Struct({
  materialId: TrimmedString,
  title: TrimmedString,
  fileName: TrimmedString,
  uploadedAt: Schema.String,
  pages: Schema.NonEmptyArray(TopicPage).check(
    Schema.makeFilter((pages) => new Set(pages).size === pages.length),
  ),
});
export type TopicSource = typeof TopicSource.Type;

export const StudyTopic = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  revision: Schema.Int.check(Schema.makeFilter((value) => value > 0)),
  id: TrimmedString,
  title: TrimmedString,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  sources: Schema.NonEmptyArray(TopicSource),
});
export type StudyTopic = typeof StudyTopic.Type;

export const TopicSummary = Schema.Struct({
  id: TrimmedString,
  title: TrimmedString,
  sourceCount: Schema.Int.check(Schema.makeFilter((value) => value > 0)),
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type TopicSummary = typeof TopicSummary.Type;

export const TopicListResponse = Schema.Struct({
  topics: Schema.Array(TopicSummary),
});
export type TopicListResponse = typeof TopicListResponse.Type;

export const PrepareTopicInput = Schema.Struct({
  requestId: TrimmedString,
  title: TrimmedString,
  materialId: TrimmedString,
  pages: Schema.NonEmptyArray(TopicPage).check(
    Schema.makeFilter((pages) => new Set(pages).size === pages.length),
  ),
});
export type PrepareTopicInput = typeof PrepareTopicInput.Type;

export const PrepareTopicResponse = Schema.Struct({
  topic: StudyTopic,
  created: Schema.Boolean,
});
export type PrepareTopicResponse = typeof PrepareTopicResponse.Type;

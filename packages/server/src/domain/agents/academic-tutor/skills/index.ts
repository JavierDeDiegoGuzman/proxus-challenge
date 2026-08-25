export { UseUploadedMaterialsSkill } from "./use-uploaded-materials.ts";
export { CreateStudyArtifactsSkill } from "./create-study-artifacts.ts";
export { RandomTeachBackSkill } from "./random-teach-back.ts";

import { UseUploadedMaterialsSkill } from "./use-uploaded-materials.ts";
import { CreateStudyArtifactsSkill } from "./create-study-artifacts.ts";
import { RandomTeachBackSkill } from "./random-teach-back.ts";

export const AcademicTutorSkills = [
  UseUploadedMaterialsSkill,
  CreateStudyArtifactsSkill,
  RandomTeachBackSkill
] as const;

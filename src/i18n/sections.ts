import type { ExamFormat } from "@/lib/test-schema";
import type { Messages } from ".";

/** Names of the sections as this type of exam calls them: in Education Society the writing is "Reflection". */
export function sectionNames(common: Messages["common"], format: ExamFormat | undefined): Messages["common"]["sections"] {
  return format === "education" ? { ...common.sections, ...common.educationSections } : common.sections;
}

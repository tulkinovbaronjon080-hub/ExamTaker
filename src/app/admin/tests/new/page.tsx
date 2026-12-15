import type { Metadata } from "next";
import { BackLink, PageHeader } from "@/components/ui";
import { getMessages } from "@/i18n/server";
import { aiConfigured } from "@/lib/ai-grading";
import { requireUser } from "@/lib/auth";
import { formatsFor, ownSubjects } from "@/lib/subject-rules";
import { allSubjects } from "@/lib/subjects";
import { studentGroups } from "@/lib/groups";
import { usesBlob } from "@/lib/storage";
import { TestEditor } from "../TestEditor";

export const metadata: Metadata = { title: "New test" };

export default async function NewTestPage() {
  const [me, m, groupOptions, known] = await Promise.all([requireUser(["admin", "teacher"]), getMessages(), studentGroups(), allSubjects()]);
  return (
    <>
      <BackLink href="/admin/tests">{m.nav.tests}</BackLink>
      <PageHeader title={m.tests.newTitle} description={m.tests.newDesc} />
      <TestEditor texts={{ editor: m.editor, common: m.common, answerKey: m.answerKey, builder: m.builder }}
        directUpload={usesBlob()} aiReady={aiConfigured()} groupOptions={groupOptions} subjectOptions={ownSubjects(me) ?? known} formats={formatsFor(ownSubjects(me))} />
    </>
  );
}

import { and, eq, isNull } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink, PageHeader } from "@/components/ui";
import { db } from "@/db";
import { tests } from "@/db/schema";
import { getMessages } from "@/i18n/server";
import { aiConfigured } from "@/lib/ai-grading";
import { requireUser } from "@/lib/auth";
import { formatsFor, ownSubjects } from "@/lib/subject-rules";
import { allSubjects, subjectScope } from "@/lib/subjects";
import { usesBlob } from "@/lib/storage";
import { studentGroups } from "@/lib/groups";
import { dateTimeValue } from "@/lib/time";
import { PreviewButton } from "../PreviewButton";
import { TestEditor } from "../TestEditor";

export const metadata: Metadata = { title: "Edit test" };

export default async function EditTestPage({ params }: PageProps<"/admin/tests/[testId]">) {
  const [me, m, known] = await Promise.all([requireUser(["admin", "teacher"]), getMessages(), allSubjects()]);
  const { testId } = await params;
  const [[test], groupOptions] = await Promise.all([
    db.select().from(tests).where(and(eq(tests.id, Number(testId)), isNull(tests.deletedAt), subjectScope(me))).limit(1),
    studentGroups(),
  ]);
  if (!test) notFound();
  return (
    <>
      <BackLink href="/admin/tests">{m.nav.tests}</BackLink>
      <PageHeader
        title={test.title}
        description={m.tests.editDesc}
        actions={<PreviewButton testId={test.id} label={m.tests.preview} help={m.tests.previewHelp} />}
      />
      <TestEditor
        texts={{ editor: m.editor, common: m.common, answerKey: m.answerKey, builder: m.builder }}
        directUpload={usesBlob()} aiReady={aiConfigured()}
        groupOptions={groupOptions} subjectOptions={ownSubjects(me) ?? known} formats={formatsFor(ownSubjects(me))}
        test={{
          rules: {
            maxAttempts: test.maxAttempts == null ? "" : String(test.maxAttempts),
            opensAt: dateTimeValue(test.opensAt),
            closesAt: dateTimeValue(test.closesAt),
            accessCode: test.accessCode ?? "",
            groups: (test.groups ?? []).join(", "),
            shuffleOptions: test.shuffleOptions ?? false,
            shuffleQuestions: test.shuffleQuestions ?? false,
            requirePhoto: test.requirePhoto ?? false,
            cameraWatch: test.cameraWatch ?? false,
          },
          id: test.id,
          title: test.title,
          subject: test.subject ?? "",
          description: test.description,
          published: test.published,
          showAnswers: test.showAnswers,
          content: JSON.stringify(test.content, null, 2),
        }}
      />
    </>
  );
}

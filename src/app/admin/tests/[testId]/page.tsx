import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink, PageHeader } from "@/components/ui";
import { db } from "@/db";
import { tests } from "@/db/schema";
import { getMessages } from "@/i18n/server";
import { requireUser } from "@/lib/auth";
import { usesBlob } from "@/lib/storage";
import { TestEditor } from "../TestEditor";

export const metadata: Metadata = { title: "Edit test" };

export default async function EditTestPage({ params }: PageProps<"/admin/tests/[testId]">) {
  const [, m] = await Promise.all([requireUser(["admin", "teacher"]), getMessages()]);
  const { testId } = await params;
  const [test] = await db.select().from(tests).where(eq(tests.id, Number(testId))).limit(1);
  if (!test) notFound();
  return (
    <>
      <BackLink href="/admin/tests">{m.nav.tests}</BackLink>
      <PageHeader title={test.title} description={m.tests.editDesc} />
      <TestEditor
        texts={{ editor: m.editor, common: m.common, answerKey: m.answerKey, builder: m.builder }}
        directUpload={usesBlob()}
        test={{
          id: test.id,
          title: test.title,
          description: test.description,
          published: test.published,
          showAnswers: test.showAnswers,
          content: JSON.stringify(test.content, null, 2),
        }}
      />
    </>
  );
}

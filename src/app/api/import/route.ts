import { getCurrentUser } from "@/lib/auth";
import { extractText, ImportFileError } from "@/lib/import/extract";
import { parseGeneralTemplate } from "@/lib/import/general";
import { parseTestTemplate } from "@/lib/import/template";

const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

/** Reading a scanned PDF (text recognition) takes a few seconds per page. */
export const maxDuration = 120;

/**
 * Staff upload a test written with the template; the response is the test
 * content (JSON) plus warnings. Nothing is saved — the editor shows it for review.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role === "student" || user.mustChangePassword) {
    return Response.json({ error: "Only staff can import tests." }, { status: 403 });
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "No file received." }, { status: 400 });
  if (file.size > MAX_IMPORT_BYTES) return Response.json({ error: "File is larger than 20 MB." }, { status: 413 });

  let extracted;
  try {
    extracted = await extractText(file.name, Buffer.from(await file.arrayBuffer()));
  } catch (e) {
    const message = e instanceof ImportFileError ? e.message : "Could not read this file. Is it a valid Word or PDF document?";
    return Response.json({ error: message }, { status: 415 });
  }
  if (!extracted.text.trim()) {
    return Response.json(
      { error: "No text found in the file. If it is a scan, check that the pages are clear and the right way up." },
      { status: 422 },
    );
  }

  // The exam type chosen in the editor decides how the document is read.
  const general = form?.get("format") === "general";
  const result = general ? parseGeneralTemplate(extracted.text) : parseTestTemplate(extracted.text);
  return Response.json({ ...result, notes: [...extracted.notes, ...(result.notes ?? [])] });
}

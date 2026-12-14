import { after } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { extractText, ImportFileError } from "@/lib/import/extract";
import { parseEducationTest } from "@/lib/import/education";
import { parseGeneralTemplate } from "@/lib/import/general";
import { parseTestTemplate } from "@/lib/import/template";
import { IMPORT_TYPES, MAX_IMPORT_BYTES, SAFE_NAME } from "@/lib/media";
import { deleteFiles, deleteStaleBlobFiles, readBlobFile, usesBlob } from "@/lib/storage";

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
  const blobName = form?.get("blob");

  // Either the file itself (local server, small files), or — on Vercel, which accepts at most
  // 4.5 MB per request — the name of the copy the browser has just uploaded to Blob storage.
  let fileName: string;
  let data: Buffer;
  if (file instanceof File) {
    if (file.size > MAX_IMPORT_BYTES) return Response.json({ error: "File is larger than 20 MB." }, { status: 413 });
    fileName = file.name;
    data = Buffer.from(await file.arrayBuffer());
  } else if (typeof blobName === "string" && usesBlob()) {
    const ext = SAFE_NAME.exec(blobName)?.[1];
    if (!ext || !IMPORT_TYPES[ext]) return Response.json({ error: "Bad request." }, { status: 400 });
    const stored = await readBlobFile("imports", blobName, MAX_IMPORT_BYTES);
    // The uploaded copy is only needed for this one read; also clear any left by closed tabs.
    after(() => Promise.all([deleteFiles("imports", [blobName]), deleteStaleBlobFiles("imports", 60 * 60_000).catch(() => {})]));
    if (!stored) return Response.json({ error: "The uploaded file was not found. Please try again." }, { status: 404 });
    fileName = String(form?.get("name") || blobName);
    data = stored;
  } else {
    return Response.json({ error: "No file received." }, { status: 400 });
  }

  let extracted;
  try {
    extracted = await extractText(fileName, data);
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
  const format = form?.get("format");
  const result =
    format === "education"
      ? parseEducationTest(extracted.text)
      : format === "general" || format === "academic"
        ? parseGeneralTemplate(extracted.text, format)
        : parseTestTemplate(extracted.text);
  return Response.json({ ...result, notes: [...extracted.notes, ...(result.notes ?? [])] });
}

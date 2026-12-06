import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { getCurrentUser } from "@/lib/auth";
import { IMPORT_TYPES, MAX_IMPORT_BYTES, MAX_UPLOAD_BYTES, MEDIA_TYPES, SAFE_NAME } from "@/lib/media";

/**
 * Vercel: the editor uploads test audio/images (and Word/PDF files to import) straight from the browser to Blob storage,
 * because Vercel Functions accept at most 4.5 MB per request. This route only hands out
 * a short-lived upload token — to staff, for a "media/<safe name>" path.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as HandleUploadBody | null;
  if (!body) return Response.json({ error: "Bad request." }, { status: 400 });

  try {
    const result = await handleUpload({
      request,
      body,
      onBeforeGenerateToken: async (pathname) => {
        const user = await getCurrentUser();
        if (!user || user.role === "student" || user.mustChangePassword) throw new Error("Only staff can upload files.");
        // media/<name>: test audio and pictures. imports/<name>: a Word/PDF test on its way to /api/import.
        const match = /^(media|imports)\/(.+)$/.exec(pathname);
        const ext = match && SAFE_NAME.exec(match[2])?.[1];
        const types = match?.[1] === "imports" ? IMPORT_TYPES : MEDIA_TYPES;
        if (!ext || !types[ext]) throw new Error("This file type is not allowed.");
        return {
          allowedContentTypes: [types[ext]],
          maximumSizeInBytes: match?.[1] === "imports" ? MAX_IMPORT_BYTES : MAX_UPLOAD_BYTES,
          addRandomSuffix: false,
          allowOverwrite: false,
        };
      },
    });
    return Response.json(result);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}

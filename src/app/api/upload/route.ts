import { randomBytes } from "node:crypto";
import { getCurrentUser } from "@/lib/auth";
import { extensionOf, MAX_UPLOAD_BYTES, MEDIA_TYPES, mediaFileName } from "@/lib/media";
import { saveFile } from "@/lib/storage";

/**
 * Staff upload test audio/images through the server. Files are served back by /api/media/[file].
 * (On Vercel the editor uploads straight to Blob storage instead — see ./blob/route.ts.)
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role === "student" || user.mustChangePassword) {
    return Response.json({ error: "Only staff can upload files." }, { status: 403 });
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "No file received." }, { status: 400 });
  if (file.size > MAX_UPLOAD_BYTES) return Response.json({ error: "File is larger than 100 MB." }, { status: 413 });

  const ext = extensionOf(file.name);
  if (!MEDIA_TYPES[ext]) return Response.json({ error: `.${ext || "?"} files are not allowed.` }, { status: 415 });

  const name = mediaFileName(file.name, randomBytes(6).toString("hex"));
  await saveFile("uploads", name, Buffer.from(await file.arrayBuffer()), MEDIA_TYPES[ext]);
  return Response.json({ url: `/api/media/${name}` });
}

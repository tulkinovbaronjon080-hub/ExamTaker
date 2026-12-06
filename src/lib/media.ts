/** Test media (audio and images). Safe to import from client components. */

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

export const MEDIA_TYPES: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
};

/** Word / PDF / text documents a test can be imported from, and the largest one accepted. */
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;
export const IMPORT_TYPES: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
  pdf: "application/pdf",
  txt: "text/plain",
};

/** Stored names look like "a1b2c3d4e5f6-my-audio.mp3". Anything else is rejected. */
export const SAFE_NAME = /^[a-f0-9]{12}-[a-z0-9-]{1,60}\.([a-z0-9]{2,4})$/;

/** The file's extension in lower case ("Track 1.MP3" → "mp3"), or "" when it has none. */
export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : "";
}

/**
 * Stored name for an uploaded file: 12 random hex characters + a readable slug + extension.
 * `hex` must be 12 random hex characters (crypto.randomBytes(6) or crypto.getRandomValues).
 */
export function mediaFileName(fileName: string, hex: string): string {
  const ext = extensionOf(fileName);
  const stem = ext ? fileName.slice(0, -(ext.length + 1)) : fileName;
  const base =
    stem
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "file";
  return `${hex}-${base}.${ext}`;
}

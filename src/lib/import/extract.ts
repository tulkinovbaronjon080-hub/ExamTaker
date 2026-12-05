import "server-only";
import path from "node:path";

/** A problem the teacher can act on; its message is shown as is. */
export class ImportFileError extends Error {}

export type ExtractedText = { text: string; notes: string[] };

/** Scans longer than this are cut off: OCR takes a few seconds per page. */
const OCR_MAX_PAGES = 12;
/** Fewer characters than this per page means the PDF is pictures of pages, not text. */
const MIN_CHARS_PER_PAGE = 40;

/** Pull the plain text out of a Word document (.docx or old .doc), a PDF (text or scanned) or a .txt file. */
export async function extractText(fileName: string, buffer: Buffer): Promise<ExtractedText> {
  const ext = path.extname(fileName).toLowerCase();

  if (ext === ".docx") {
    const mammoth = await import("mammoth");
    const { value } = await mammoth.extractRawText({ buffer });
    return { text: value, notes: [] };
  }

  if (ext === ".doc") {
    // Word 97–2003 binary format, read directly (no Word or LibreOffice needed).
    const { default: WordExtractor } = await import("word-extractor");
    const doc = await new WordExtractor().extract(buffer).catch(() => {
      throw new ImportFileError("This .doc file could not be read. Open it in Word and save it as .docx, then upload it again.");
    });
    return { text: doc.getBody(), notes: [] };
  }

  if (ext === ".pdf") {
    const { extractText: pdfText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await pdfText(pdf, { mergePages: true });
    if (text.replace(/\s+/g, "").length >= MIN_CHARS_PER_PAGE * pdf.numPages) return { text, notes: [] };

    // A scanned PDF: render each page and read it with text recognition.
    const pages = Math.min(pdf.numPages, OCR_MAX_PAGES);
    const notes = [
      "Check every question and answer carefully: this PDF is a scan, so it was read with text recognition (OCR), which can misread letters and layout.",
    ];
    if (pdf.numPages > OCR_MAX_PAGES) {
      notes.push(`Only the first ${OCR_MAX_PAGES} of ${pdf.numPages} pages were read. Upload the Word file to import the whole test.`);
    }
    return { text: await ocrPdf(pdf, pages), notes };
  }

  if (ext === ".txt") return { text: buffer.toString("utf8"), notes: [] };

  throw new ImportFileError("Upload a .docx, .doc, .pdf or .txt file.");
}

type PdfProxy = Awaited<ReturnType<typeof import("unpdf").getDocumentProxy>>;

async function ocrPdf(pdf: PdfProxy, pages: number): Promise<string> {
  const { renderPageAsImage } = await import("unpdf");
  const { createWorker } = await import("tesseract.js");
  // English model shipped in node_modules, so OCR works without internet access.
  const langPath = path.join(process.cwd(), "node_modules", "@tesseract.js-data", "eng", "4.0.0_best_int");
  const worker = await createWorker("eng", 1, { langPath, gzip: true, cacheMethod: "none" });
  try {
    // Keep runs of spaces: options on one line ("A  6 pm   B  7 pm") depend on them.
    await worker.setParameters({ preserve_interword_spaces: "1" });
    const out: string[] = [];
    for (let i = 1; i <= pages; i++) {
      const png = await renderPageAsImage(pdf, i, { canvasImport: () => import("@napi-rs/canvas"), scale: 2 });
      const { data } = await worker.recognize(Buffer.from(png));
      out.push(data.text);
    }
    return out.join("\n");
  } finally {
    await worker.terminate();
  }
}

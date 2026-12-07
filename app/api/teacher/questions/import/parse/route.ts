import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { DocxError, DOCX_MAX_BYTES, readDocx } from "@/lib/questions/docx";
import { isReady, parseQuestions } from "@/lib/questions/parse";
import { IMPORT_TEXT_MAX, importParseSchema } from "@/lib/validation/exam-schemas";

/**
 * Preview only: turns pasted text or a .docx file into questions for the
 * teacher to check. Writes nothing.
 */
export const POST = route(async (request: NextRequest) => {
  await requireRole(["teacher", "academic_admin"]);

  let text: string;
  let source: { kind: "text" | "docx"; images: number; equations: number; tables: number; unlabelled_list_items: number } = {
    kind: "text",
    images: 0,
    equations: 0,
    tables: 0,
    unlabelled_list_items: 0,
  };

  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("multipart/form-data")) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new ApiError("VALIDATION_ERROR", "Expected a file", { reason: "IMPORT_FILE_REQUIRED" });
    }
    const file = form.get("file");
    if (!(file instanceof File)) throw new ApiError("VALIDATION_ERROR", "File is required", { reason: "IMPORT_FILE_REQUIRED" });
    if (file.size > DOCX_MAX_BYTES) throw new ApiError("VALIDATION_ERROR", "File too large", { reason: "IMPORT_FILE_TOO_LARGE" });
    const name = file.name.toLowerCase();
    if (name.endsWith(".doc")) {
      throw new ApiError("VALIDATION_ERROR", "Old .doc format", { reason: "IMPORT_DOC_NOT_SUPPORTED" });
    }
    if (!name.endsWith(".docx")) {
      throw new ApiError("VALIDATION_ERROR", "Only .docx is accepted", { reason: "IMPORT_FILE_TYPE" });
    }
    try {
      const docx = await readDocx(await file.arrayBuffer());
      text = docx.text;
      source = { kind: "docx", images: docx.images, equations: docx.equations, tables: docx.tables, unlabelled_list_items: docx.unlabelled_list_items };
    } catch (error) {
      if (error instanceof DocxError) {
        throw new ApiError("VALIDATION_ERROR", "The file could not be read", { reason: "IMPORT_FILE_UNREADABLE" });
      }
      throw error;
    }
    if (text.length > IMPORT_TEXT_MAX) {
      throw new ApiError("VALIDATION_ERROR", "Too much text", { reason: "IMPORT_TEXT_TOO_LONG" });
    }
  } else {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new ApiError("VALIDATION_ERROR", "Body is not valid JSON");
    }
    text = importParseSchema.parse(body).text;
  }

  const result = parseQuestions(text);
  const ready = result.questions.filter(isReady).length;
  return ok({
    source,
    summary: {
      found: result.questions.length,
      ready,
      need_fixing: result.questions.length - ready,
      unparsed_lines: result.unparsed.length,
      missing_numbers: result.missing_numbers,
    },
    questions: result.questions,
    unparsed: result.unparsed,
  });
});

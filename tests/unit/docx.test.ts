import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { DocxError, readDocx } from "@/lib/questions/docx";
import { EQUATION_MARK, IMAGE_MARK, isReady, parseQuestions } from "@/lib/questions/parse";
import { buildDocx, equation, image, p } from "../helpers/docx";

const read = async (body: string) => readDocx((await buildDocx(body)).buffer);
const q = { numId: 1, level: 0 };
const c = { numId: 1, level: 1 };

describe("readDocx", () => {
  it("reads typed numbering and Thai text as it is", async () => {
    const result = await read(p("1. เมืองหลวงของไทยคือข้อใด") + p("ก. เชียงใหม่") + p("ข. กรุงเทพมหานคร") + p("เฉลย ข"));
    expect(result.text).toBe("1. เมืองหลวงของไทยคือข้อใด\nก. เชียงใหม่\nข. กรุงเทพมหานคร\nเฉลย ข");
    expect(result).toMatchObject({ images: 0, equations: 0, tables: 0, unlabelled_list_items: 0 });
  });

  it("rebuilds Word's automatic numbering, restarting choices for each question", async () => {
    const result = await read(
      p("2 + 2 เท่ากับเท่าใด", q) + p("3", c) + p("4", c) + p("เฉลย ข") + p("3 + 3 เท่ากับเท่าใด", q) + p("6", c) + p("9", c) + p("เฉลย ก"),
    );
    expect(result.text.split("\n")).toEqual([
      "1. 2 + 2 เท่ากับเท่าใด", "ก. 3", "ข. 4", "เฉลย ข",
      "2. 3 + 3 เท่ากับเท่าใด", "ก. 6", "ข. 9", "เฉลย ก",
    ]);
    const parsed = parseQuestions(result.text);
    expect(parsed.questions).toHaveLength(2);
    expect(parsed.questions.every(isReady)).toBe(true);
    expect(parsed.questions[1].options.map((o) => o.is_correct)).toEqual([true, false]);
  });

  it("marks and counts pictures and equations instead of dropping them", async () => {
    const result = await read(
      `<w:p><w:r><w:t>1. ดูรูปแล้วตอบ</w:t></w:r>${image}</w:p>` + p("ก. ใช่") + `<w:p><w:r><w:t>ข. </w:t></w:r>${equation}</w:p>` + p("เฉลย ก"),
    );
    expect(result.images).toBe(1);
    expect(result.equations).toBe(1);
    expect(result.text).toContain(IMAGE_MARK);
    expect(result.text).toContain(EQUATION_MARK);

    const [question] = parseQuestions(result.text).questions;
    expect(isReady(question)).toBe(false);
    expect(question.issues.map((i) => i.code)).toEqual(expect.arrayContaining(["IMAGE_NOT_IMPORTED", "EQUATION_NOT_IMPORTED"]));
  });

  it("reads a picture once when Word stores a fallback copy", async () => {
    const result = await read(
      `<w:p><w:r><mc:AlternateContent><mc:Choice>${"<w:drawing/>"}</mc:Choice><mc:Fallback><w:pict/></mc:Fallback></mc:AlternateContent></w:r></w:p>`,
    );
    expect(result.images).toBe(1);
  });

  it("keeps text inside tables and counts the tables", async () => {
    const result = await read(`<w:tbl><w:tr><w:tc>${p("1. คำถามในตาราง")}</w:tc><w:tc>${p("ก. ตัวเลือก")}</w:tc></w:tr></w:tbl>`);
    expect(result.tables).toBe(1);
    expect(result.text).toBe("1. คำถามในตาราง\nก. ตัวเลือก");
  });

  it("counts list items whose numbering style it cannot reproduce", async () => {
    const result = await read(p("ข้อความ", { numId: 2, level: 0 }));
    expect(result.unlabelled_list_items).toBe(1);
    expect(result.text).toBe("ข้อความ");
  });

  it("ignores deleted (tracked change) text and decodes entities", async () => {
    const result = await read(`<w:p><w:r><w:t>1. A &amp; B &lt; C</w:t></w:r><w:del><w:r><w:delText>ลบแล้ว</w:delText></w:r></w:del></w:p>`);
    expect(result.text).toBe("1. A & B < C");
  });

  it("rejects files that are not Word documents", async () => {
    await expect(readDocx(new TextEncoder().encode("not a zip").buffer)).rejects.toBeInstanceOf(DocxError);
    const zip = new JSZip();
    zip.file("hello.txt", "x");
    await expect(readDocx(await zip.generateAsync({ type: "arraybuffer" }))).rejects.toBeInstanceOf(DocxError);
  });

  it("stops reading a file that expands beyond the limit", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", "<w:document>" + " ".repeat(45 * 1024 * 1024) + "</w:document>");
    const bomb = await zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" });
    expect(bomb.byteLength).toBeLessThan(1024 * 1024);
    await expect(readDocx(bomb)).rejects.toThrow("TOO_LARGE");
  });
});

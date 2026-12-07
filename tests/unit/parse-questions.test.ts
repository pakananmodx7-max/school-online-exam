import { describe, expect, it } from "vitest";
import { EQUATION_MARK, IMAGE_MARK, isReady, parseQuestions } from "@/lib/questions/parse";

const codes = (q: { issues: { code: string }[] }) => q.issues.map((i) => i.code);

describe("parseQuestions", () => {
  it("reads Thai-labelled multiple choice with an answer line and points", () => {
    const { questions, unparsed, missing_numbers } = parseQuestions(`
1. เมืองหลวงของประเทศไทยคือเมืองใด
ก. เชียงใหม่
ข. กรุงเทพมหานคร
ค. ภูเก็ต
ง. ขอนแก่น
เฉลย: ข
คะแนน: 2

2. 2 + 2 เท่ากับเท่าใด (3 คะแนน)
ก. 3
*ข. 4
ค. 5
`);
    expect(unparsed).toEqual([]);
    expect(missing_numbers).toEqual([]);
    expect(questions).toHaveLength(2);
    expect(questions[0]).toMatchObject({ number: 1, type: "mcq", points: 2, stem: "เมืองหลวงของประเทศไทยคือเมืองใด" });
    expect(questions[0].options.map((o) => [o.label, o.body, o.is_correct])).toEqual([
      ["ก", "เชียงใหม่", false],
      ["ข", "กรุงเทพมหานคร", true],
      ["ค", "ภูเก็ต", false],
      ["ง", "ขอนแก่น", false],
    ]);
    expect(questions[1]).toMatchObject({ number: 2, points: 3, stem: "2 + 2 เท่ากับเท่าใด" });
    expect(questions[1].options.filter((o) => o.is_correct).map((o) => o.label)).toEqual(["ข"]);
    expect(questions.every(isReady)).toBe(true);
  });

  it("reads Latin labels, ')' separators, trailing marks and several choices on one line", () => {
    const { questions } = parseQuestions(
      ["1) Which is a prime number?", "A) 4   B) 6   C) 7 *   D) 9", "", "ข้อ 2. ข้อใดเป็นสัตว์เลี้ยงลูกด้วยนม", "ก. ปลา ข. นก ค. วาฬ ง. กบ", "ตอบ ค"].join("\n"),
    );
    expect(questions[0].options.map((o) => o.body)).toEqual(["4", "6", "7", "9"]);
    expect(questions[0].options.findIndex((o) => o.is_correct)).toBe(2);
    expect(questions[1].options.map((o) => o.body)).toEqual(["ปลา", "นก", "วาฬ", "กบ"]);
    expect(questions[1].options.findIndex((o) => o.is_correct)).toBe(2);
    expect(questions.every(isReady)).toBe(true);
  });

  it("keeps multi-line stems and choices together", () => {
    const { questions } = parseQuestions("1. อ่านข้อความต่อไปนี้\nแล้วตอบคำถาม\nก. ตัวเลือกยาว\nต่อบรรทัดที่สอง\nข. อีกตัวเลือก\nเฉลย ก");
    expect(questions[0].stem).toBe("อ่านข้อความต่อไปนี้\nแล้วตอบคำถาม");
    expect(questions[0].options[0].body).toBe("ตัวเลือกยาว ต่อบรรทัดที่สอง");
    expect(isReady(questions[0])).toBe(true);
  });

  it("does not mistake ordinary text for a choice or a question", () => {
    const { questions } = parseQuestions("1. น้ำหนัก 1.5 กิโลกรัม เท่ากับกี่กรัม\nA. Einstein เคยกล่าวไว้\nก. 150\nข. 1500\nเฉลย ข");
    // "A. Einstein" comes before any Thai choice, so it is the first (Latin) choice;
    // the Thai labels that follow do not continue that sequence and are kept as text.
    expect(questions).toHaveLength(1);
    expect(questions[0].stem).toContain("1.5 กิโลกรัม");
    expect(isReady(questions[0])).toBe(false);
  });

  it("treats a question without choices as an essay and reads model answer and rubric", () => {
    const { questions } = parseQuestions("1. จงอธิบายวัฏจักรของน้ำ (10 คะแนน)\nแนวคำตอบ: การระเหย การควบแน่น\nและการตกเป็นฝน\nเกณฑ์: ครบ 3 ขั้นตอน ได้เต็ม");
    expect(questions[0]).toMatchObject({
      type: "essay",
      points: 10,
      model_answer: "การระเหย การควบแน่น\nและการตกเป็นฝน",
      rubric: "ครบ 3 ขั้นตอน ได้เต็ม",
    });
    expect(codes(questions[0])).toEqual(["ESSAY_ASSUMED"]);
    expect(isReady(questions[0])).toBe(true); // a warning, not an error
  });

  it("flags a missing answer, a missing choice, multiple answers and a wrong answer letter", () => {
    const { questions } = parseQuestions(
      [
        "1. ไม่มีเฉลย",
        "ก. หนึ่ง",
        "ข. สอง",
        "2. ตัวเลือกหาย",
        "ก. หนึ่ง",
        "ค. สาม",
        "เฉลย ก",
        "3. เฉลยสองตัว",
        "*ก. หนึ่ง",
        "*ข. สอง",
        "4. เฉลยไม่ตรง",
        "ก. หนึ่ง",
        "ข. สอง",
        "เฉลย ง",
        "5. ตัวเลือกเดียว",
        "ก. หนึ่ง",
        "เฉลย ก",
      ].join("\n"),
    );
    expect(codes(questions[0])).toEqual(["NO_ANSWER"]);
    expect(codes(questions[1])).toEqual(expect.arrayContaining(["OPTION_GAP", "OPTION_EMPTY"]));
    expect(codes(questions[2])).toEqual(["MULTIPLE_ANSWERS"]);
    expect(codes(questions[3])).toEqual(["ANSWER_NOT_IN_OPTIONS"]);
    expect(codes(questions[4])).toEqual(["OPTION_COUNT"]);
    expect(questions.some(isReady)).toBe(false);
  });

  it("reports an answer whose choices were lost", () => {
    const { questions } = parseQuestions("1. ข้อนี้ตัวเลือกหายหมด\nเฉลย ข");
    expect(codes(questions[0])).toEqual(["ANSWER_WITHOUT_OPTIONS"]);
    expect(isReady(questions[0])).toBe(false);
  });

  it("reports gaps in numbering, duplicate numbers and text it could not place", () => {
    const { questions, missing_numbers, unparsed } = parseQuestions(
      ["แบบทดสอบปลายภาค วิชาวิทยาศาสตร์", "1. หนึ่ง", "ก. a", "ข. b", "เฉลย ก", "ข้อความหลงหลังเฉลย", "2. สอง", "4. สี่", "4. สี่ซ้ำ"].join("\n"),
    );
    expect(missing_numbers).toEqual([3]);
    expect(unparsed).toEqual([
      { line: 1, text: "แบบทดสอบปลายภาค วิชาวิทยาศาสตร์" },
      { line: 6, text: "ข้อความหลงหลังเฉลย" },
    ]);
    expect(codes(questions[3])).toContain("DUPLICATE_NUMBER");
  });

  it("makes unreadable pictures and equations block saving until the teacher edits them", () => {
    const { questions } = parseQuestions(`1. จากรูป ${IMAGE_MARK} มุม x มีค่าเท่าใด\nก. ${EQUATION_MARK}\nข. 90\nเฉลย ข`);
    expect(codes(questions[0])).toEqual(["IMAGE_NOT_IMPORTED", "EQUATION_NOT_IMPORTED"]);
    expect(isReady(questions[0])).toBe(false);
  });

  it("accepts Thai digits and ignores invisible characters", () => {
    const { questions } = parseQuestions("﻿๑. คำถาม​\nก. หนึ่ง\nข. สอง *");
    expect(questions[0]).toMatchObject({ number: 1, stem: "คำถาม" });
    expect(questions[0].options.map((o) => o.body)).toEqual(["หนึ่ง", "สอง"]);
    expect(isReady(questions[0])).toBe(true);
  });

  it("returns nothing for empty input and never throws on junk", () => {
    expect(parseQuestions("")).toEqual({ questions: [], unparsed: [], missing_numbers: [] });
    expect(() => parseQuestions("*\n()\n1.\nก.\nเฉลย\n" + "x".repeat(5000))).not.toThrow();
  });
});

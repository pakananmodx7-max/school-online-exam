import { XMLParser } from "fast-xml-parser";
import JSZip from "jszip";
import { EQUATION_MARK, IMAGE_MARK } from "./parse";

/**
 * Reads the text of a Word (.docx) file, paragraph by paragraph, keeping the
 * automatic numbering Word shows ("1.", "ก.", "a.") so that the question
 * parser sees what the teacher sees.
 *
 * Only text is imported. Pictures, drawings and equations are replaced by a
 * visible marker in the place where they stood, and counted, so that nothing
 * disappears without the teacher being told.
 */

export const DOCX_MAX_BYTES = 5 * 1024 * 1024;
const MAX_XML_BYTES = 8 * 1024 * 1024; // guards against zip bombs; a text-only exam paper is far smaller

export type DocxText = {
  text: string;
  images: number;
  equations: number;
  tables: number;
  /** Paragraphs numbered in a style this reader does not understand (e.g. roman numerals, bullets). */
  unlabelled_list_items: number;
};

type Node = Record<string, unknown>;
const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: "",
  trimValues: false,
  processEntities: true,
});

const tagOf = (node: Node) => Object.keys(node).find((k) => k !== ":@") ?? "";
const childrenOf = (node: Node): Node[] => {
  const value = node[tagOf(node)];
  return Array.isArray(value) ? (value as Node[]) : [];
};
const attrsOf = (node: Node) => (node[":@"] ?? {}) as Record<string, string>;

function find(nodes: Node[], tag: string): Node | undefined {
  return nodes.find((n) => tagOf(n) === tag);
}

const THAI_LETTERS = "กขคงจฉชซฌญฎฏฐฑฒณดตถทธนบปผฝพฟภมยรลวศษสหฬอฮ";

function formatLabel(format: string, level: number, n: number): string | null {
  switch (format) {
    case "decimal":
    case "thaiNumbers":
    case "decimalZero":
      // A numbered sub-level under a question is a list of choices.
      return level === 0 ? `${n}.` : n <= 6 ? `${THAI_LETTERS[n - 1]}.` : null;
    case "thaiLetters":
      return n <= THAI_LETTERS.length ? `${THAI_LETTERS[n - 1]}.` : null;
    case "upperLetter":
    case "lowerLetter":
      return n <= 26 ? `${String.fromCharCode(64 + n)}.` : null;
    default:
      return null; // bullets, roman numerals, none
  }
}

type Numbering = Map<string, Map<number, { format: string; start: number }>>;

function readNumbering(xml: string | undefined): Numbering {
  const result: Numbering = new Map();
  if (!xml) return result;
  const root = find(parser.parse(xml) as Node[], "w:numbering");
  if (!root) return result;

  const abstracts = new Map<string, Map<number, { format: string; start: number }>>();
  for (const node of childrenOf(root)) {
    if (tagOf(node) !== "w:abstractNum") continue;
    const levels = new Map<number, { format: string; start: number }>();
    for (const level of childrenOf(node)) {
      if (tagOf(level) !== "w:lvl") continue;
      const kids = childrenOf(level);
      const format = attrsOf(find(kids, "w:numFmt") ?? {})["w:val"] ?? "decimal";
      const start = Number(attrsOf(find(kids, "w:start") ?? {})["w:val"] ?? 1);
      levels.set(Number(attrsOf(level)["w:ilvl"] ?? 0), { format, start: Number.isFinite(start) ? start : 1 });
    }
    abstracts.set(attrsOf(node)["w:abstractNumId"], levels);
  }
  for (const node of childrenOf(root)) {
    if (tagOf(node) !== "w:num") continue;
    const abstractId = attrsOf(find(childrenOf(node), "w:abstractNumId") ?? {})["w:val"];
    const levels = abstracts.get(abstractId);
    if (levels) result.set(attrsOf(node)["w:numId"], levels);
  }
  return result;
}

export class DocxError extends Error {}

/** Decompresses one entry, giving up as soon as it grows past the cap (zip bomb guard). */
function readCapped(file: JSZip.JSZipObject): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const stream = file.nodeStream("nodebuffer");
    stream
      .on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_XML_BYTES) {
          stream.pause();
          reject(new DocxError("TOO_LARGE"));
          return;
        }
        chunks.push(chunk);
      })
      .on("error", () => reject(new DocxError("NOT_DOCX")))
      .on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

export async function readDocx(data: ArrayBuffer): Promise<DocxText> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    throw new DocxError("NOT_DOCX");
  }
  const documentFile = zip.file("word/document.xml");
  if (!documentFile) throw new DocxError("NOT_DOCX");

  const documentXml = await readCapped(documentFile);
  const numberingFile = zip.file("word/numbering.xml");
  const numberingXml = numberingFile ? await readCapped(numberingFile) : undefined;

  const numbering = readNumbering(numberingXml);
  const counters = new Map<string, number>();
  const stats = { images: 0, equations: 0, tables: 0, unlabelled_list_items: 0 };
  const lines: string[] = [];

  const paragraphText = (nodes: Node[]): string => {
    let out = "";
    for (const node of nodes) {
      const tag = tagOf(node);
      switch (tag) {
        case "#text":
          break; // whitespace between elements
        case "w:t":
          out += childrenOf(node)
            .map((c) => (typeof c["#text"] === "string" || typeof c["#text"] === "number" ? String(c["#text"]) : ""))
            .join("");
          break;
        case "w:tab":
          out += "\t";
          break;
        case "w:br":
        case "w:cr":
          out += "\n";
          break;
        case "w:drawing":
        case "w:pict":
        case "w:object":
          stats.images++;
          out += ` ${IMAGE_MARK} `;
          break;
        case "m:oMath":
        case "m:oMathPara":
          stats.equations++;
          out += ` ${EQUATION_MARK} `;
          break;
        case "mc:AlternateContent": {
          // Choice and Fallback describe the same object; read it once.
          const choice = find(childrenOf(node), "mc:Choice") ?? childrenOf(node)[0];
          if (choice) out += paragraphText(childrenOf(choice));
          break;
        }
        case "w:del":
        case "w:instrText":
        case "w:pPr":
        case "w:rPr":
          break;
        default:
          out += paragraphText(childrenOf(node));
      }
    }
    return out;
  };

  const paragraph = (node: Node) => {
    const kids = childrenOf(node);
    const numPr = find(childrenOf(find(kids, "w:pPr") ?? {}), "w:numPr");
    let label = "";
    if (numPr) {
      const numId = attrsOf(find(childrenOf(numPr), "w:numId") ?? {})["w:val"];
      const level = Number(attrsOf(find(childrenOf(numPr), "w:ilvl") ?? {})["w:val"] ?? 0);
      const definition = numbering.get(numId)?.get(level);
      if (numId && numId !== "0" && definition) {
        const key = `${numId}:${level}`;
        const n = (counters.get(key) ?? definition.start - 1) + 1;
        counters.set(key, n);
        // A new item restarts every deeper level of the same list.
        for (const other of [...counters.keys()]) {
          const [id, lvl] = other.split(":");
          if (id === numId && Number(lvl) > level) counters.delete(other);
        }
        const formatted = formatLabel(definition.format, level, n);
        if (formatted) label = formatted + " ";
        else stats.unlabelled_list_items++;
      }
    }
    const text = paragraphText(kids).replace(/[ \t]+/g, " ").trim();
    if (text) lines.push(...(label + text).split("\n"));
  };

  const walk = (nodes: Node[]) => {
    for (const node of nodes) {
      const tag = tagOf(node);
      if (tag === "w:p") paragraph(node);
      else if (tag === "w:tbl") {
        stats.tables++;
        walk(childrenOf(node));
      } else if (tag !== "#text" && tag !== ":@") walk(childrenOf(node));
    }
  };

  const root = find(parser.parse(documentXml) as Node[], "w:document");
  const body = root ? find(childrenOf(root), "w:body") : undefined;
  if (!body) throw new DocxError("NOT_DOCX");
  walk(childrenOf(body));

  return { text: lines.join("\n"), ...stats };
}

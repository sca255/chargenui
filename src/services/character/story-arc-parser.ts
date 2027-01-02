/**
 * Dynamic Story Arc Parser & Formatter.
 * Tolerantly parses structured story arcs returned by diverse LLMs:
 *  - JSON ({ acts: [...] }, { storyArc: [...] }, or top-level array)
 *  - Labeled headers (Act/Phase/Chapter/Part/Scene/Arc/Beat with numbers or Roman numerals,
 *    optional markdown hashes, bold/italic markers, or bullets)
 *  - Numbered markdown lists (e.g. "1. **Title**: description")
 * Also extracts inline image references (e.g. "[Images: 1, 2]", "(Image 3)") into 0-based indices.
 */

export interface ParsedStoryArcAct {
  act: number;
  title: string;
  description: string;
  imageIndices?: number[];
}

const ROMAN_MAP: Record<string, number> = {
  I: 1,
  V: 5,
  X: 10,
  L: 50,
  C: 100,
};

function parseActNumber(token: string, fallback: number): number {
  const cleaned = token.trim();
  if (/^\d+$/.test(cleaned)) {
    const n = parseInt(cleaned, 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  }
  const upper = cleaned.toUpperCase();
  if (/^[IVXLC]+$/.test(upper)) {
    let total = 0;
    for (let i = 0; i < upper.length; i++) {
      const curr = ROMAN_MAP[upper[i]] || 0;
      const next = ROMAN_MAP[upper[i + 1]] || 0;
      total += curr < next ? -curr : curr;
    }
    if (total > 0) return total;
  }
  return fallback;
}

/**
 * Extracts 0-based image indices from inline markers like:
 *  - "[Images: 1, 2]"
 *  - "[Image 3]"
 *  - "(imgs: 1 & 2, 4)"
 *  - "[Image 1-3]"
 */
export function extractImageIndices(text: string): number[] {
  if (!text) return [];
  const found = new Set<number>();
  const markerRegex = /[\[(]\s*(?:images?|imgs?|refs?|references?)\s*[:#]?\s*([\d,\s&/\-and]+?)\s*[\])]/gi;
  let match: RegExpExecArray | null;
  while ((match = markerRegex.exec(text)) !== null) {
    const body = match[1];
    const rangeRegex = /(\d+)\s*(?:-|to)\s*(\d+)/gi;
    let rMatch: RegExpExecArray | null;
    while ((rMatch = rangeRegex.exec(body)) !== null) {
      const start = parseInt(rMatch[1], 10);
      const end = parseInt(rMatch[2], 10);
      if (start > 0 && end >= start && end - start < 200) {
        for (let k = start; k <= end; k++) found.add(k - 1);
      }
    }
    const strippedRanges = body.replace(rangeRegex, " ");
    const numMatches = strippedRanges.match(/\d+/g) || [];
    for (const numStr of numMatches) {
      const num = parseInt(numStr, 10);
      if (Number.isFinite(num) && num > 0) found.add(num - 1);
    }
  }
  return Array.from(found).sort((a, b) => a - b);
}

function stripImageMarkers(text: string): string {
  return text
    .replace(/\s*[\[(]\s*(?:images?|imgs?|refs?|references?)\s*[:#]?\s*[\d,\s&/\-and]+?\s*[\])]/gi, "")
    .trim();
}

function cleanMarkdownTitle(title: string): string {
  return stripImageMarkers(title)
    .replace(/^\*{1,3}|\*{1,3}$/g, "")
    .replace(/^_{1,2}|_{1,2}$/g, "")
    .replace(/^`+|`+$/g, "")
    .replace(/[:\-–—]+\s*$/, "")
    .trim();
}

function normalizeImageIndexArray(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const nums = Array.from(
    new Set(
      raw
        .map((v) => {
          const n = typeof v === "number" ? v : parseInt(String(v), 10);
          return Number.isInteger(n) && n >= 0 ? n : -1;
        })
        .filter((n) => n >= 0)
    )
  ).sort((a, b) => a - b);
  return nums.length > 0 ? nums : undefined;
}

function tryParseJsonActs(trimmed: string): ParsedStoryArcAct[] | null {
  let candidate = trimmed;
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fenceMatch) {
    candidate = fenceMatch[1].trim();
  }
  if (!candidate.startsWith("{") && !candidate.startsWith("[")) {
    return null;
  }

  let parsed: any;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return null;
  }

  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.acts)
    ? parsed.acts
    : Array.isArray(parsed?.storyArc)
    ? parsed.storyArc
    : Array.isArray(parsed?.beats)
    ? parsed.beats
    : null;

  if (!list || list.length === 0) return null;

  const acts: ParsedStoryArcAct[] = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (typeof item === "string" && item.trim()) {
      const imgs = extractImageIndices(item);
      acts.push({
        act: i + 1,
        title: `Act ${i + 1}`,
        description: stripImageMarkers(item),
        ...(imgs.length > 0 ? { imageIndices: imgs } : {}),
      });
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const rawNum = item.act ?? item.number ?? item.index;
    const actNum = typeof rawNum === "number" && rawNum > 0 ? Math.floor(rawNum) : i + 1;
    const rawTitle = String(item.title ?? item.heading ?? item.name ?? item.label ?? `Act ${actNum}`).trim();
    const rawDesc = String(item.description ?? item.beat ?? item.summary ?? item.content ?? item.text ?? "").trim();

    let imageIndices = normalizeImageIndexArray(item.imageIndices ?? item.image_indices);
    if (!imageIndices && Array.isArray(item.images)) {
      // Treat 1-based JSON `images: [1, 2]` if all values >= 1
      const parsedImgs = item.images
        .map((v: any) => (typeof v === "number" ? v : parseInt(String(v), 10)))
        .filter((n: number) => Number.isInteger(n) && n > 0)
        .map((n: number) => n - 1);
      if (parsedImgs.length > 0) {
        imageIndices = Array.from(new Set<number>(parsedImgs)).sort((a, b) => a - b);
      }
    }
    if (!imageIndices) {
      const inlineImgs = extractImageIndices(`${rawTitle} ${rawDesc}`);
      if (inlineImgs.length > 0) imageIndices = inlineImgs;
    }

    acts.push({
      act: actNum,
      title: cleanMarkdownTitle(rawTitle) || `Act ${actNum}`,
      description: stripImageMarkers(rawDesc),
      ...(imageIndices ? { imageIndices } : {}),
    });
  }

  return acts.length > 0 ? acts : null;
}

const SECTION_HEADER_REGEX =
  /^\s*(?:#{1,6}\s*)?(?:[-*•]\s*)?(?:\d+[.)]\s*)?(?:\*{1,2}|_{1,2})?(?:Act|Phase|Chapter|Part|Scene|Arc|Beat)\s+(\d+|[IVXLC]+)(?:\*{1,2}|_{1,2})?\s*(?:[:\-–—.]|\s+)(?:\*{1,2}|_{1,2})?\s*(.+?)\s*$/i;

const NUMBERED_LIST_REGEX =
  /^\s*(?:#{1,6}\s*)?(\d+)[.)]\s+(.+?)\s*$/;

function parseLabeledSections(lines: string[]): ParsedStoryArcAct[] {
  const acts: ParsedStoryArcAct[] = [];
  let current: { num: number; headerTitle: string; bodyLines: string[]; headerRaw: string } | null = null;

  const flush = () => {
    if (!current) return;
    const rawBody = current.bodyLines.join("\n").trim();
    let title = current.headerTitle;
    let description = rawBody;

    // Handle single-line "Act 1: Title — Description" when body is empty
    if (!description) {
      const splitMatch = /^([^—–:]+?)\s*(?:—|–|\s-\s|:\s+)\s*(.+)$/.exec(cleanMarkdownTitle(title));
      if (splitMatch && splitMatch[2].trim().length > 15) {
        title = splitMatch[1].trim();
        description = splitMatch[2].trim();
      }
    }

    const imageIndices = extractImageIndices(`${current.headerRaw}\n${rawBody}`);
    acts.push({
      act: current.num,
      title: cleanMarkdownTitle(title) || `Act ${current.num}`,
      description: stripImageMarkers(description),
      ...(imageIndices.length > 0 ? { imageIndices } : {}),
    });
    current = null;
  };

  for (const line of lines) {
    const m = SECTION_HEADER_REGEX.exec(line);
    if (m) {
      flush();
      const num = parseActNumber(m[1], acts.length + 1);
      const rawTitle = m[2].replace(/^\s*[:\-–—]\s*/, "").trim();
      current = {
        num,
        headerTitle: rawTitle,
        bodyLines: [],
        headerRaw: line,
      };
    } else if (current) {
      current.bodyLines.push(line);
    }
  }
  flush();
  return acts;
}

function parseNumberedList(lines: string[]): ParsedStoryArcAct[] {
  const items: { num: number; headerRaw: string; bodyLines: string[] }[] = [];
  let current: { num: number; headerRaw: string; bodyLines: string[] } | null = null;

  for (const line of lines) {
    const m = NUMBERED_LIST_REGEX.exec(line);
    if (m) {
      if (current) items.push(current);
      current = {
        num: parseInt(m[1], 10) || items.length + 1,
        headerRaw: m[2].trim(),
        bodyLines: [],
      };
    } else if (current) {
      current.bodyLines.push(line);
    }
  }
  if (current) items.push(current);

  if (items.length < 2) return [];

  return items.map((item) => {
    const rawBody = item.bodyLines.join("\n").trim();
    let title = item.headerRaw;
    let description = rawBody;

    // Split "**Title**: Description" or "Title — Description"
    const boldSplit = /^\*{1,2}([^*]+?)\*{1,2}\s*[:\-–—]?\s*(.*)$/.exec(item.headerRaw);
    if (boldSplit) {
      title = boldSplit[1].trim();
      description = [boldSplit[2].trim(), rawBody].filter(Boolean).join("\n");
    } else if (!description) {
      const sepSplit = /^([^:–—]+?)\s*(?::|—|–|\s-\s)\s*(.+)$/.exec(item.headerRaw);
      if (sepSplit) {
        title = sepSplit[1].trim();
        description = sepSplit[2].trim();
      }
    }

    const imageIndices = extractImageIndices(`${item.headerRaw}\n${rawBody}`);
    return {
      act: item.num,
      title: cleanMarkdownTitle(title) || `Act ${item.num}`,
      description: stripImageMarkers(description),
      ...(imageIndices.length > 0 ? { imageIndices } : {}),
    };
  });
}

export function parseStoryArcActs(raw?: string): ParsedStoryArcAct[] {
  const trimmed = (raw || "").trim();
  if (!trimmed) return [];

  // 1. JSON format (raw or fenced)
  const jsonActs = tryParseJsonActs(trimmed);
  if (jsonActs) return jsonActs;

  const lines = trimmed.split(/\r?\n/);

  // 2. Labeled sections (Act/Phase/Chapter/Part/Scene/Arc/Beat, Arabic or Roman numerals, optional markdown)
  const labeled = parseLabeledSections(lines);
  if (labeled.length > 0) return labeled;

  // 3. Numbered markdown lists (requires 2+ items to avoid misclassifying prose)
  const numbered = parseNumberedList(lines);
  if (numbered.length > 0) return numbered;

  return [];
}

/**
 * Formats parsed acts into canonical `Act N: Title [Images: ...]\nDescription` blocks.
 */
export function formatStoryArcActs(acts: ParsedStoryArcAct[]): string {
  return acts
    .map((a, idx) => {
      const num = idx + 1;
      const imgTag =
        a.imageIndices && a.imageIndices.length > 0
          ? ` [Images: ${a.imageIndices.map((i) => i + 1).join(", ")}]`
          : "";
      const titleLine = `Act ${num}: ${a.title}${imgTag}`;
      return a.description ? `${titleLine}\n${a.description}` : titleLine;
    })
    .join("\n\n");
}

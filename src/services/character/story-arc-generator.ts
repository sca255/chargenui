/**
 * Story Arc Generator Service.
 * Generates structured 3-phase narrative trajectories (Act 1 -> Act 2 -> Act 3)
 * tailored to {{char}} and {{user}}, compatible with any active ProviderConfig (Gemini, OpenRouter, local llama.cpp).
 */

import type { ProviderConfig, ChatMessage } from "../../types/provider";
import type { RoleplayCharacter } from "../../types/character";
import { routeLLMCompletion } from "../llm/provider-router";
import { getEffectiveStoryArcPrompt } from "../config/prompt-config";
import {
  parseStoryArcActs,
  formatStoryArcActs,
  type ParsedStoryArcAct,
} from "./story-arc-parser";

export type ImageSendMode = "off" | "on" | "fragmented";

export interface StoryArcRequest {
  character?: RoleplayCharacter;
  roughStoryHint?: string;
  minActs?: number;
  eraPromptSnippet?: string;
  mode?: "reimagine" | "redesign" | "inspire" | "spark" | "image_only";
  imageOnly?: boolean;
  imageSendMode?: ImageSendMode;
  fragmentSize?: number;
  images?: string[];
  provider: ProviderConfig;
}

export interface StoryArcResponse {
  storyArc: string;
  acts: ParsedStoryArcAct[];
  imageCount: number;
  fragmentedBatches?: number;
  truncated?: boolean;
  warning?: string;
}

const DEFAULT_FRAGMENT_SIZE = 2;

const IMAGE_ONLY_STORY_ARC_SYSTEM_PROMPT = `You are an elite visual storyteller and narrative architect.
Study ONLY the attached image(s) carefully — their characters, expressions, poses, wardrobe, props, settings, lighting, atmosphere, and implied relationships or transitions across the image(s).
Synthesize a compelling story arc trajectory between the depicted character(s) and {{user}} purely from what you see in the image(s).

STRICT OUTPUT RULES:
- Generate as many acts as the image(s) genuinely inspire — there is NO minimum and NO maximum number of acts. Do NOT pad to an arbitrary count and do NOT cut short if the image(s) suggest a longer progression.
- Number them sequentially: Act 1, Act 2, Act 3, ... (or continue from the specified act number when continuing an earlier batch).
- Tag each act with the attached image number(s) that inspired it using [Images: 1] or [Images: 1, 2].
- Use this concise format for each act (1–2 punchy sentences per act):
Act [N]: [Evocative Title] [Images: ...]
[Brief 1–2 sentence escalation beat detailing conflict, stakes, and progression grounded in the visual cues]
- Output ONLY the numbered acts. No preamble, conversational filler, or wrap-up.`;

function detectLikelyTruncation(raw: string, maxTokens: number): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const approxTokens = Math.ceil(trimmed.length / 4);
  if (approxTokens >= maxTokens * 0.9) return true;
  if (/^```/.test(trimmed) && !/```$/.test(trimmed)) return true;
  if (trimmed.startsWith("{") && !trimmed.endsWith("}")) return true;
  if (trimmed.startsWith("[") && !trimmed.endsWith("]")) return true;
  // Ends abruptly mid-sentence (not sentence-ending punctuation or closing quote/bracket)
  if (approxTokens > 200 && !/[.!?"'”’)\]}…]$/.test(trimmed)) return true;
  return false;
}

function buildNumberedImageContent(text: string, batchImages: string[]): ChatMessage["content"] {
  if (batchImages.length === 0) return text;
  const parts: Exclude<ChatMessage["content"], string> = [{ type: "text", text }];
  batchImages.forEach((url, idx) => {
    parts.push({ type: "text", text: `Image ${idx + 1}:` });
    parts.push({ type: "image_url", image_url: { url } });
  });
  return parts;
}

export async function generateStoryArc(req: StoryArcRequest): Promise<StoryArcResponse> {
  const {
    character,
    roughStoryHint,
    minActs = 3,
    eraPromptSnippet,
    mode = "reimagine",
    imageOnly = false,
    imageSendMode,
    fragmentSize = DEFAULT_FRAGMENT_SIZE,
    images = [],
    provider,
  } = req;

  const isImageOnly = Boolean(imageOnly) || mode === "image_only";
  const effectiveImageMode: ImageSendMode =
    imageSendMode || (isImageOnly ? "on" : "on");

  const validImages =
    effectiveImageMode === "off"
      ? []
      : Array.isArray(images)
      ? images.filter((u) => typeof u === "string" && u.startsWith("data:image/"))
      : [];

  if (isImageOnly && validImages.length === 0) {
    throw new Error("Image-only story arc mode requires at least one valid attached image.");
  }

  const chunkSize = Math.max(1, Math.floor(fragmentSize || DEFAULT_FRAGMENT_SIZE));
  const shouldFragment = effectiveImageMode === "fragmented" && validImages.length > chunkSize;

  const runSingleCall = async (
    batchImages: string[],
    priorActs: ParsedStoryArcAct[],
    batchIndex: number,
    totalBatches: number
  ): Promise<{ raw: string; acts: ParsedStoryArcAct[]; truncated: boolean }> => {
    const startActNum = priorActs.length + 1;
    const isContinuation = priorActs.length > 0;
    const priorSummary = isContinuation
      ? `\nPREVIOUS ACTS ALREADY GENERATED (continue seamlessly from Act ${startActNum}; do NOT repeat earlier beats):\n${priorActs
          .map((a) => `Act ${a.act}: ${a.title} — ${a.description.slice(0, 140)}`)
          .join("\n")}\n`
      : "";

    let messages: ChatMessage[];
    let temperature = 0.72;
    let maxTokens: number;

    if (isImageOnly) {
      const batchNote =
        totalBatches > 1
          ? ` (batch ${batchIndex + 1} of ${totalBatches}; start numbering at Act ${startActNum})`
          : "";
      const text = `Study the attached image(s)${batchNote} carefully and generate as many sequential Act beats as these visuals naturally inspire (no minimum or maximum). Tag each act with [Images: ...] matching the Image numbers above.${priorSummary}`;
      messages = [
        { role: "system", content: IMAGE_ONLY_STORY_ARC_SYSTEM_PROMPT },
        { role: "user", content: buildNumberedImageContent(text, batchImages) },
      ];
      temperature = 0.8;
      maxTokens = 16384;
    } else {
      const targetActs = Math.max(1, minActs);
      const safeChar = character || ({} as RoleplayCharacter);
      const name = safeChar.name || "Character";
      const desc = safeChar.description || "";
      const personality = safeChar.personality || "";
      const scenario = safeChar.scenario || "";
      const firstMes = safeChar.first_mes || "";
      const alts = Array.isArray(safeChar.alternate_greetings) ? safeChar.alternate_greetings : [];

      const hintBlock = roughStoryHint?.trim() ? `\nUSER STORY DIRECTION & GUIDANCE:\n${roughStoryHint.trim()}\n` : "";
      const eraBlock = eraPromptSnippet?.trim() ? `\nHISTORICAL ERA / SETTING CONTEXT:\n${eraPromptSnippet.trim()}\n` : "";

      const isSpark = mode === "spark";
      const isInspire = mode === "inspire";
      temperature = isInspire ? 0.85 : 0.72;

      let greetingsBlock = "";
      if (!isSpark && !isContinuation && (firstMes.trim() || alts.length > 0)) {
        if (isInspire) {
          greetingsBlock += `\nINSPIRATIONAL REFERENCE SCENES & SEEDS (Use for thematic inspiration, emotional dynamics, and motif ideas to craft fresh, similarly weighted arc beats):\n`;
          if (firstMes.trim()) {
            greetingsBlock += `[Reference Opening Seed]:\n${firstMes.slice(0, 800)}\n`;
          }
          alts.forEach((alt, idx) => {
            greetingsBlock += `[Reference Dynamic Seed ${idx + 1}]:\n${alt.slice(0, 400)}\n`;
          });
        } else {
          greetingsBlock += `\nEXISTING CHARACTER STORY & SCENES (EXACT CONTINUITY TO CONDENSE INTO ARCS):\n`;
          if (firstMes.trim()) {
            greetingsBlock += `[Established Initial Greeting - Act 1 Baseline]:\n${firstMes.slice(0, 800)}\n`;
          }
          alts.forEach((alt, idx) => {
            greetingsBlock += `[Existing Alternate Scene ${idx + 2}]:\n${alt.slice(0, 400)}\n`;
          });
        }
      }

      const systemPrompt =
        getEffectiveStoryArcPrompt(isSpark, targetActs, name, provider) ||
        (isSpark
          ? `You are an elite narrative designer and creative writer designing a compelling ${targetActs}-Act story arc trajectory for a new roleplay character (${name}) and {{user}}.
Synthesize a dramatic, high-tension narrative arc with escalating stakes, emotional tension, interpersonal conflict, and meaningful progression.

STRICT OUTPUT RULES:
- Output ALL ${targetActs} acts in a SINGLE uninterrupted message. Do not stop until all ${targetActs} acts are written.
- Number them sequentially: Act 1, Act 2, Act 3 ... Act ${targetActs}.
- Use this concise format for each act (1–2 punchy sentences per act):
Act [N]: [Evocative Title]
[Brief 1–2 sentence escalation beat detailing conflict, stakes, and progression]
- Output ONLY the numbered acts. No preamble, conversational filler, or wrap-up.`
          : isInspire
          ? `You are an elite narrative designer crafting an INSPIRED story arc trajectory for ${name} and {{user}}.
Use the character's reference seeds as creative springboards: synthesize fresh, similarly sized narrative phases, surprising twists, and elevated stakes.

STRICT OUTPUT RULES:
- Output ALL ${targetActs} acts in a SINGLE uninterrupted message. Do not stop until all ${targetActs} acts are written.
- Number them sequentially: Act 1, Act 2, Act 3 ... Act ${targetActs}.
- Use this concise format for each act (1–2 punchy sentences per act):
Act [N]: [Evocative Title]
[Brief 1–2 sentence escalation beat detailing conflict, stakes, and progression]
- Output ONLY the numbered acts. No preamble, conversational filler, or wrap-up.`
          : `You are a master dramaturge and narrative architect for ${name} and {{user}}.
Condense the existing character story, first message, and alternate scenes into an exact, high-tension ${targetActs}-Act trajectory.

STRICT OUTPUT RULES:
- Output ALL ${targetActs} acts in a SINGLE uninterrupted message. Do not stop until all ${targetActs} acts are written.
- Number them sequentially: Act 1, Act 2, Act 3 ... Act ${targetActs}.
- Act 1 MUST anchor the established first message / opening encounter.
- The existing alternate scenes must be condensed and mapped into the progression of subsequent acts, advancing into climax and resolution.
- Use this concise format for each act (1–2 punchy sentences per act):
Act [N]: [Evocative Title]
[Brief 1–2 sentence escalation beat detailing conflict, stakes, and progression]
- Output ONLY the numbered acts. No preamble, conversational filler, or wrap-up.`);

      const batchDirective =
        totalBatches > 1
          ? `\nFRAGMENTED IMAGE BATCH ${batchIndex + 1} of ${totalBatches}: Continue the arc starting at Act ${startActNum} using the attached image(s).`
          : `\nGenerate all ${targetActs} acts of the story arc in a single output now:`;

      const imageHint =
        batchImages.length > 0
          ? "\n\nVISUAL REFERENCE IMAGES:\nStudy the attached character/scene image(s) in detail (appearance, wardrobe, props, lighting, environment, and mood). Weave those visual cues into the acts and tag each visually inspired act with [Images: 1] or [Images: 1, 2] matching the Image numbers below."
          : "";

      const userPrompt = `CHARACTER PROFILE:
Name: ${name}
Description: ${desc.slice(0, 600)}
Personality: ${personality.slice(0, 400)}
Current Scenario: ${scenario.slice(0, 500)}
${greetingsBlock}
${hintBlock}${eraBlock}${priorSummary}${batchDirective}${imageHint}`;

      messages = [
        { role: "system", content: systemPrompt },
        { role: "user", content: buildNumberedImageContent(userPrompt, batchImages) },
      ];

      maxTokens = Math.min(32768, Math.max(1024, targetActs * 140 + batchImages.length * 160));
    }

    const raw = (
      await routeLLMCompletion(provider, messages, {
        temperature,
        maxTokens,
      })
    ).trim();

    const truncated = detectLikelyTruncation(raw, maxTokens);
    const parsed = parseStoryArcActs(raw);
    return { raw, acts: parsed, truncated };
  };

  if (!shouldFragment) {
    const result = await runSingleCall(validImages, [], 0, 1);
    const normalizedActs = result.acts.map((a, idx) => ({
      ...a,
      act: idx + 1,
      ...(a.imageIndices
        ? { imageIndices: a.imageIndices.filter((i) => i >= 0 && i < validImages.length) }
        : {}),
    }));
    const warningParts: string[] = [];
    if (result.truncated) {
      warningParts.push(
        "Output appears truncated near the token limit — consider enabling Fragmented image mode or reducing verbosity."
      );
    }
    if (result.raw && normalizedActs.length === 0) {
      warningParts.push(
        "Could not detect structured Act headings in the response; kept raw text as-is."
      );
    }

    return {
      storyArc: result.raw,
      acts: normalizedActs,
      imageCount: validImages.length,
      ...(result.truncated ? { truncated: true } : {}),
      ...(warningParts.length > 0 ? { warning: warningParts.join(" ") } : {}),
    };
  }

  // Fragmented sequential batching for short-context models
  const batches: string[][] = [];
  for (let i = 0; i < validImages.length; i += chunkSize) {
    batches.push(validImages.slice(i, i + chunkSize));
  }

  const allActs: ParsedStoryArcAct[] = [];
  const rawFallbacks: string[] = [];
  let anyTruncated = false;

  for (let b = 0; b < batches.length; b++) {
    const offset = b * chunkSize;
    const batchImgs = batches[b];
    const result = await runSingleCall(batchImgs, allActs, b, batches.length);
    if (result.truncated) anyTruncated = true;

    if (result.acts.length > 0) {
      for (const act of result.acts) {
        const remapped =
          act.imageIndices && act.imageIndices.length > 0
            ? act.imageIndices
                .filter((i) => i >= 0 && i < batchImgs.length)
                .map((i) => i + offset)
            : Array.from({ length: batchImgs.length }, (_, k) => offset + k);

        allActs.push({
          act: allActs.length + 1,
          title: act.title,
          description: act.description,
          imageIndices: remapped,
        });
      }
    } else if (result.raw) {
      rawFallbacks.push(result.raw);
    }
  }

  const storyArc =
    allActs.length > 0
      ? formatStoryArcActs(allActs)
      : rawFallbacks.join("\n\n");

  const warnings: string[] = [];
  if (anyTruncated) {
    warnings.push(
      `One or more fragmented batches (${batches.length} total) appeared truncated; review the final acts.`
    );
  }
  if (allActs.length === 0 && rawFallbacks.length > 0) {
    warnings.push("Could not detect structured Act headings across fragmented batches; combined raw outputs.");
  }

  return {
    storyArc,
    acts: allActs,
    imageCount: validImages.length,
    fragmentedBatches: batches.length,
    ...(anyTruncated ? { truncated: true } : {}),
    ...(warnings.length > 0 ? { warning: warnings.join(" ") } : {}),
  };
}

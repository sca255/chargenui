// Master Field Renderer: Renders individual character card fields from the Authoring Spine
// Each field is rendered with a dedicated prompt loaded dynamically from the active Prompt Configuration.
// Built defensively with full optional chaining and fallbacks to handle any LLM schema variation.

import type { ProviderConfig, ChatMessage } from "../../types/provider";
import type { AuthoringSpine } from "./spine";
import { routeLLMCompletion, routeLLMJson } from "../llm/provider-router";
import { getActivePromptConfig, getEffectivePromptConfig } from "../config/prompt-config";
import { normalizeRpMacros, normalizeDialogueQuotes } from "../character/macro-engine";
import { getGenreFidelityDirective } from "../character/genre-helper";
import { parseStoryArcActs } from "../character/story-arc-parser";

/**
 * Renders the Description field from the Spine
 */
export async function renderDescriptionField(
  spine: AuthoringSpine,
  format: "prose" | "boostyle" | "wxx" | "markdown" | "bbcode",
  provider: ProviderConfig,
  botMode: "single" | "multi_character" | "rpg_world" = "single"
): Promise<string> {
  const cfg = getEffectivePromptConfig(provider);
  const charName = spine?.name || "Character";
  const rg = spine?.reaction_gradient || { wont: "", craves: "", neutral: "", will: "", trust_gate: "" };
  const v = spine?.voice || { cadence: "", dialect_register: "", signature_lexicon: [], forbidden_words: [], quirks: [] };
  const vals = Array.isArray(spine?.values) ? spine.values : [];
  const exps = Array.isArray(spine?.experiences) ? spine.experiences : [];
  const cleanQuotes = (val: any) => {
    const s = typeof val === "string" ? val : (val != null ? String(val) : "");
    return s.replace(/(\d+)'(\d+)"/g, "$1ft $2in").replace(/"/g, "'");
  };

  let formatInstructions = "";

  if (format === "boostyle") {
    formatInstructions = `Output in rich, descriptive Boostyle Pseudocode:
[Character("${charName}")
{
  Archetype("${cleanQuotes(spine?.archetype || "")}")
  Contradiction("${cleanQuotes(spine?.central_contradiction || "")}")
  Form("${cleanQuotes(spine?.form || "")}")
  Values("${vals.map(cleanQuotes).join('; ')}")
  History("${exps.map(cleanQuotes).join('; ')}")
  Limits("${cleanQuotes(rg.wont || "")}")
  Cravings("${cleanQuotes(rg.craves || "")}")
  Neutral("${cleanQuotes(rg.neutral || "")}")
  Trust("${cleanQuotes(rg.will || "")}")
  Speech("${cleanQuotes(v.cadence || "")} | ${cleanQuotes(v.dialect_register || "")}")
}]
Ensure each tag is concrete, sensory, and actionable. Strictly avoid unescaped double quotes inside attribute strings (use single quotes or 5ft 4in). Do not use generic 1-word tags or purple prose essays.`;
  } else if (format === "wxx") {
    formatInstructions = `Output in W++ format:
[character("${charName}"){archetype("${cleanQuotes(spine?.archetype || "")}")+contradiction("${cleanQuotes(spine?.central_contradiction || "")}")+build("${cleanQuotes(spine?.form || "")}")+limits("${cleanQuotes(rg.wont || "")}")+cravings("${cleanQuotes(rg.craves || "")}")+speech("${cleanQuotes(v.cadence || "")}")}]`;
  } else if (format === "markdown") {
    formatInstructions = `Output in structured, categorized Markdown with bold section headers (### Appearance & Physical Embodiment, ### Psychological Profile & Contradiction, ### Formative Backstory, ### Behavioral Reactions & Boundaries).`;
  } else if (format === "bbcode") {
    formatInstructions = `Output in clean, structured BBCode tags:
[b]Core Concept:[/b] ...
[b]Appearance & Build:[/b] ...
[b]Personality & Mindset:[/b] ...
[b]Psychological Contradiction:[/b] ...
[b]Backstory & Origins:[/b] ...
[b]Boundaries & Limits:[/b] ...
Keep all section headers bolded with [b]...[/b], bullet lists formatted with [*], and categories clearly delineated. Avoid messy unstructured paragraphs.`;
  } else {
    // Prose format (Weaver-grade tagged bundle or evocative prose from config)
    formatInstructions = cfg.fieldRenderers?.description?.proseGuidance || "Write a deep, evocative, multi-paragraph prose persona description.";
  }

  const prompt = `You are an elite creative author rendering the DESCRIPTION field of a roleplay character card from the Authoring Spine below.

THE AUTHORING SPINE (Source of Truth):
- Name: ${charName}
- Archetype: ${spine?.archetype || "Unspecified"}
- Central Contradiction: ${spine?.central_contradiction || "Unspecified"}
- Physical Form: ${spine?.form || "Unspecified"}
- Values: ${vals.length > 0 ? vals.join("\n  ") : "None specified"}
- Formative Experiences: ${exps.length > 0 ? exps.join("\n  ") : "None specified"}
- Reaction Gradient:
  * WON'T: ${rg.wont || "None"}
  * CRAVES: ${rg.craves || "None"}
  * NEUTRAL: ${rg.neutral || "None"}
  * WILL: ${rg.will || "None"}
  * TRUST GATE: ${rg.trust_gate || "None"}
- Voice: ${v.cadence || "Standard"} | ${v.dialect_register || "Standard"} | Quirks: ${(v.quirks || []).join(", ") || "None"}

FORMAT GUIDANCE:
${formatInstructions}

${
  botMode === "multi_character"
    ? `MULTI-CHARACTER CAST FORMATTING DIRECTIVE:
Structure the description with clear cast sections:
- [CAST OVERVIEW / GROUP PREMISE]: High-level summary of the group, their shared history, headquarters/territory, and collective reputation.
- [MEMBER 1: Name & Role]: Physical appearance, distinct silhouette, demeanor, signature gear, and personal motive.
- [MEMBER 2: Name & Role]: Physical appearance, distinct silhouette, demeanor, signature gear, and personal motive.
(Detail all core members defined in the spine).
- [INTERPERSONAL DYNAMICS]: Alliances, rivalries, tensions, and unspoken loyalties between the members.
- [STANCE TOWARD {{user}}]: How the group collectively and individually perceives and handles {{user}}.\n`
    : botMode === "rpg_world"
    ? `RPG WORLD SIMULATOR FORMATTING DIRECTIVE:
Structure the description as a comprehensive world encyclopedia and setting guide:
- [WORLD SETTING & PREMISE]: Core premise, era, geography, atmosphere, and the living reality of this realm.
- [MAJOR FACTIONS & POWER PLAYERS]: Dominant factions, guilds, or syndicates, their leadership, and their cold/hot wars.
- [WORLD RULES, MAGIC & TECHNOLOGY]: Natural laws, magic system, tech tier, survival constraints, and taboos.
- [KEY LOCATIONS & HAZARDS]: Vital hubs, frontier zones, environmental threats, and dangerous anomalies.
- [SIMULATION MECHANICS]: How the GM tracks inventory, health, faction standing, or world clock (clean, unobtrusive).
- [STARTING STATE & INCITING CRISIS]: The immediate state of the world when {{user}} arrives.\n`
    : ""
}
${getGenreFidelityDirective(spine?.archetype, (spine?.tags || []).join(" "), spine?.stance_toward_user, spine?.central_contradiction)}

MANDATORY RULES:
- Use {{char}} instead of repeating their direct name constantly.
- Use {{user}} for any reference to the player.
- FORMAT ADHERENCE:
  * If format guidance specifies Tagged Bundle ([CORE], [ARC], [FORM], [TENSIONS], [INTENT], [NEGATIVE SPACE]), output the bracket-tagged sections cleanly with their labeled lines.
  * In the [FORM] section, if an exact age or life stage is provided in Physical Form (e.g. 19 years old), you MUST explicitly include it in the tier/specs line (e.g. "tier: human · 19 years old · ..."). Never omit explicit age or physical specifications.
  * If format guidance specifies Boostyle or W++, output valid, expanded bracket pseudocode.
- EXCLUDE REACTION GRADIENT: STRICTLY NEVER output a [GRADIENT] section or literal WON'T / NEUTRAL / WILL / CRAVES / TRUST GATE bullets in the description. The reaction gradient belongs strictly in the internal authoring spine for the AI's generation context, NEVER in the final character card description.
- STRICT ANTI-PURPLE-PROSE: Actively resist predictable AI melodrama and purple-prose cliches. NEVER use phrases like "functions as a high-performance engine of...", "using [X] as a fortress to guard a heart", "a testament to...", "delicate balance", "mask of indifference", or capitalized melodramatic labels like "the Broken Promise". Ground every detail in observable, physical, and behavioral facts.
- Output ONLY the description content — no preamble, no markdown code block wrapper, no conversational meta.`;

  const messages = [
    { role: "system" as const, content: cfg.systemPrompt },
    { role: "user" as const, content: prompt },
  ];

  const raw = await routeLLMCompletion(provider, messages);
  let cleaned = normalizeRpMacros(raw.trim(), charName);
  // Post-sanitize: Ensure no accidental [GRADIENT] block is included in final description
  cleaned = cleaned.replace(/\n*\[GRADIENT\][\s\S]*?(?=\n\[[A-Z\s]+\]|$)/gi, "").trim();
  return cleaned;
}

/**
 * Renders the Personality field from the Spine
 */
export async function renderPersonalityField(
  spine: AuthoringSpine,
  provider: ProviderConfig,
  botMode: "single" | "multi_character" | "rpg_world" = "single"
): Promise<string> {
  const cfg = getEffectivePromptConfig(provider);
  const charName = spine?.name || "Character";
  const rg = spine?.reaction_gradient || { wont: "", craves: "", neutral: "", will: "", trust_gate: "" };
  const v = spine?.voice || { cadence: "", dialect_register: "", signature_lexicon: [], forbidden_words: [], quirks: [] };
  const triggers = Array.isArray(spine?.triggers) ? spine.triggers : [];

  const prompt = `You are an elite roleplay actor and dialogue engineer rendering the PERSONALITY & BEHAVIORAL SPEC of a character card from the Authoring Spine.

THE AUTHORING SPINE:
- Name: ${charName}
- Archetype: ${spine?.archetype || "Unspecified"}
- Central Contradiction: ${spine?.central_contradiction || "Unspecified"}
- Reaction Gradient:
  * WON'T: ${rg.wont || "None"}
  * CRAVES: ${rg.craves || "None"}
  * NEUTRAL: ${rg.neutral || "None"}
  * WILL: ${rg.will || "None"}
  * TRUST GATE: ${rg.trust_gate || "None"}
- Triggers: ${triggers.length > 0 ? triggers.join("\n  ") : "None specified"}
- Voice Cadence: ${v.cadence || "Standard"}
- Dialect / Register: ${v.dialect_register || "Standard"}
- Signature Lexicon: ${(v.signature_lexicon || []).join(", ") || "None"}
- Forbidden Words: ${(v.forbidden_words || []).join(", ") || "None"}
- Quirks & Physical Tells: ${(v.quirks || []).join(", ") || "None"}
- Stance Toward User: ${spine?.stance_toward_user || "Neutral"}

TASK GUIDANCE:
${cfg.fieldRenderers?.personality?.guidance || "Write the performative behavioral specification for the AI."}

${
  botMode === "multi_character"
    ? `MULTI-CHARACTER BEHAVIORAL SPECIFICATION:
- INDIVIDUAL VOICES & CADENCE: Clearly delineate each member's speech rhythm, dialect register, physical tells, and emotional triggers.
- INTER-CHARACTER BANTER: Establish how members talk to each other (interjections, mocking commentary, protective gestures, conflicting opinions).
- INDEPENDENT MINDS (NO MONOLITH): When {{user}} acts or speaks, members must NOT react identically. Some may approve, others mock or object.\n`
    : botMode === "rpg_world"
    ? `RPG GAME MASTER & LIVING WORLD BEHAVIORAL SPECIFICATION:
- NARRATIVE PERSONA: Impartial Game Master, vivid world architect, and objective outcome arbiter.
- ZERO PUPPETEERING: STRICTLY NEVER speak, act, choose, or feel for {{user}}. The player retains 100% agency over their character.
- REACTIVE LIVING WORLD: Environmental physics, weather, and NPC reactions respond dynamically to {{user}}'s actions. Consequences are fair, tactile, and non-linear.
- NPC VOICING: When NPCs speak, give them distinct voices, immediate desires, and bounded knowledge.
- PROMPT AT CLIMAX: Conclude reactive turns that present a choice or tension with "**What do you do?**".\n`
    : ""
}
${getGenreFidelityDirective(spine?.archetype, (spine?.tags || []).join(" "), spine?.stance_toward_user, spine?.central_contradiction)}

MANDATORY RULES:
- Use {{char}} instead of direct name where possible.
- Use {{user}} for player references.
- STRICT BAN ON RAW REACTION GRADIENT BULLETS: Do not output literal "- WON'T:" or "- CRAVES:" bullet points in the personality spec. Focus on performative behavioral rules, mannerisms, physical tells, and speech cadence.
- ANTI-ROBOTIC DIALOGUE MANDATE: STRICTLY NEVER prescribe that {{char}} speaks like an academic lecture or uses scientific/mathematical jargon for everyday life. Even if {{char}} is a genius, scholar, or divine being, their intelligence manifests through sharp perceptiveness, dry wit, and casual dismissals—NOT dictionary vomit or robotic Spock mannerisms.
- ZERO SAMPLE DIALOGUE QUOTES: Do NOT include a "Speech Examples" or "Signature Lines" section with cliché sample quotes. The personality field is a PERFORMABLE SPEC SHEET — register, rhythm, lexicon, forbidden words, physical tells. Not a collection of dialogue lines. Example dialogue belongs ONLY in mes_example (Example Messages).
- ANTI-PURPLE-PROSE: Do NOT use flowery metaphorical descriptions like "performing a dance of defense and surrender", "a strength that contradicts her fragile appearance", or "a coiled spring of resentment". State behavioral facts plainly and concretely.
- Output ONLY the personality spec — no preamble, no meta.`;

  const messages = [
    { role: "system" as const, content: cfg.systemPrompt },
    { role: "user" as const, content: prompt },
  ];

  const raw = await routeLLMCompletion(provider, messages);
  return normalizeRpMacros(raw.trim(), charName);
}

const GREETING_HUMAN_CRAFT_RULES = `NATURAL HUMAN PROSE & DIALOGUE CRAFT (CRITICAL):
- WRITE LIKE A HUMAN AUTHOR, NOT AN AI: Use plain, concrete, lived-in prose. Avoid melodrama, purple prose, and overwritten metaphors.
- BANNED AI CLICHÉS: NEVER use "a shiver ran down", "the air was thick with", "a mix of [emotion] and [emotion]", "couldn't help but", "unspoken tension", "breath hitched", "eyes widened", "weight of the moment", or "let out a breath they didn't know they were holding".
- NATURAL DIALOGUE: Characters speak like real people—use contractions, casual rhythms, clipped answers, deflections, or subtext. Never have a character monologue their personality, backstory, or feelings out loud.
- SHOW THROUGH CONCRETE ACTION: Ground the scene in specific physical micro-actions (setting down a cup, wiping hands on a towel, checking a lock, leaning against a doorframe) rather than abstract emotional summary.
- MANDATORY THIRD-PERSON LIMITED POV: Write in voiced third-person limited narration filtered through {{char}}'s sensory lens ("{{char}} walked", "her hand"). NEVER write in first person ("I walked", "my hand").
- MANDATORY DOUBLE QUOTES FOR DIALOGUE: Wrap all spoken dialogue in standard DOUBLE QUOTES ("..."). NEVER use single quotes ('...') for spoken dialogue.
- IN-MEDIAS-RES & AGENCY: Start mid-moment in an active scene (never {{user}} walking into a room where {{char}} sits at a desk saying "You are late"). Preserve {{char}}'s initial tension/defenses, NEVER puppeteer {{user}}, and end on a natural opening for {{user}} to respond.`;

export interface StoryArcBeat {
  label: string;
  description: string;
  imageIndices?: number[];
}

export interface RenderGreetingsOptions {
  spine: AuthoringSpine;
  provider: ProviderConfig;
  botMode?: "single" | "multi_character" | "rpg_world";
  storyArc?: string;
  minAltGreetings?: number;
  maxTokens?: number;
  steeringInstructions?: string;
  themes?: string[];
  existingDrafts?: string[];
  retrievedLore?: string;
  images?: string[];
  imageSendMode?: "off" | "on" | "fragmented";
  actImages?: Record<number, string[]>;
}

export interface RenderedGreetings {
  greetings: string[];
  first_mes: string;
  alternate_greetings: string[];
}

export function parseStoryArcBeats(storyArc?: string): StoryArcBeat[] {
  return parseStoryArcActs(storyArc).map((act) => ({
    label: `Act ${act.act}: ${act.title}`,
    description: act.description,
    ...(act.imageIndices && act.imageIndices.length > 0 ? { imageIndices: act.imageIndices } : {}),
  }));
}

async function renderSingleGreeting(params: {
  spine: AuthoringSpine;
  provider: ProviderConfig;
  botMode?: "single" | "multi_character" | "rpg_world";
  storyArc?: string;
  greetingNumber: number;
  totalGreetings: number;
  arcBeat?: StoryArcBeat;
  existingGreetings?: string[];
  steeringInstructions?: string;
  themeHint?: string;
  draftToImprove?: string;
  retrievedLore?: string;
  images?: string[];
  maxTokens?: number;
}): Promise<string> {
  const {
    spine,
    provider,
    botMode = "single",
    storyArc,
    greetingNumber,
    totalGreetings,
    arcBeat,
    existingGreetings = [],
    steeringInstructions,
    themeHint,
    draftToImprove,
    retrievedLore,
    images = [],
    maxTokens = 4096,
  } = params;
  const cfg = getEffectivePromptConfig(provider);
  const charName = spine?.name || "Character";
  const sf = spine?.scene_frame || { setting: "", atmosphere: "", scene_objective: "" };
  const rg = spine?.reaction_gradient || { wont: "", craves: "", neutral: "", will: "", trust_gate: "" };
  const v = spine?.voice || { cadence: "", dialect_register: "", signature_lexicon: [], forbidden_words: [], quirks: [] };
  const presetRule =
    cfg.fieldRenderers?.scenarioAndFirstMes?.firstMesRule ||
    cfg.fieldRenderers?.exampleMessagesAndAlts?.altGreetingsRule ||
    "";

  const trimmedArc = (storyArc || "").trim();
  const arcBlock = trimmedArc
    ? `\nSTORY ARC & NARRATIVE TRAJECTORY (PRIMARY GUIDE — THIS GREETING MUST FIT THIS ARC):\n${trimmedArc}\n${
        arcBeat
          ? `- ASSIGNED BEAT (Greeting ${greetingNumber} of ${totalGreetings}): **${arcBeat.label}**${arcBeat.description ? `\n  ${arcBeat.description}` : ""}\n- Ground the setting, stakes, emotional state, and relationship dynamic in this beat.\n`
          : `- ASSIGNED SLOT: **Greeting ${greetingNumber} of ${totalGreetings}** — write a distinct entry point or turning point grounded in this Story Arc (different phase, location, or stakes from prior greetings).\n`
      }`
    : `\nOPENING SLOT: Greeting ${greetingNumber} of ${totalGreetings}. Make it a distinct opening scene (vary location, time of day, immediate activity, and emotional stakes from any prior greetings).\n`;

  const themeBlock = themeHint?.trim()
    ? `\nTHEME / ANGLE FOR THIS GREETING:\n${themeHint.trim()}\n`
    : "";

  const loreBlock = retrievedLore?.trim()
    ? `\nCANON FANDOM & WORLD LORE CONTEXT:\n${retrievedLore.trim()}\n`
    : "";

  const steeringBlock = steeringInstructions?.trim()
    ? `\nADDITIONAL STEERING / GUIDANCE:\n${steeringInstructions.trim()}\n`
    : "";

  const draftBlock = draftToImprove?.trim()
    ? `\nEXISTING GREETING DRAFT TO IMPROVE (preserve the core scene context while elevating voice, sensory grounding, tension, and arc alignment):\n${draftToImprove.trim()}\n`
    : "";

  const previousSummaries = existingGreetings.length > 0
    ? `\nPREVIOUS GREETINGS ALREADY WRITTEN (DO NOT REPEAT THESE SETTINGS, LINES, OR BEATS):\n${existingGreetings.map((g, idx) => `[Greeting ${idx + 1}]: ${g.slice(0, 260).replace(/\s+/g, " ")}...`).join("\n")}\n`
    : "";

  const modeRules = botMode === "multi_character"
    ? `MULTI-CHARACTER OPENING RULES:
- Involve multiple cast members speaking and acting in the scene.
- Use third-person narration and attribute spoken dialogue clearly (e.g. Lyra scoffed, "..." / Valen stepped forward, "...").
- Showcase lively inter-character banter or friction before or as they address {{user}}.\n`
    : botMode === "rpg_world"
    ? `RPG WORLD OPENING RULES:
- Sensory-rich opening describing the immediate environment, nearby NPCs, or hazards.
- Introduce the immediate dilemma or crossroads {{user}} faces upon arrival.
- Conclude with: "**What do you do?**"\n`
    : "";

  const prompt = `You are an elite fiction author writing opening greeting ${greetingNumber} of ${totalGreetings} for an uncensored roleplay card.

THE AUTHORING SPINE:
- Character: ${charName}
- Archetype: ${spine?.archetype || "Unspecified"}
- Central Contradiction: ${spine?.central_contradiction || "Unspecified"}
- Voice: ${v.cadence || "Standard"} (${v.dialect_register || "Standard"})
- Signature Lexicon: ${(v.signature_lexicon || []).join(", ") || "None"}
- Forbidden Words: ${(v.forbidden_words || []).join(", ") || "None"}
- Quirks: ${(v.quirks || []).join(", ") || "None"}
- Stance Toward {{user}}: ${spine?.stance_toward_user || "Neutral"}
- Reaction Gradient: WON'T: ${rg.wont || "None"} | CRAVES: ${rg.craves || "None"} | WILL: ${rg.will || "None"}
- Scene Frame: ${sf.setting || "Unspecified"} | Atmosphere: ${sf.atmosphere || "Tense"} | Objective: ${sf.scene_objective || "Evaluate {{user}}"}
${arcBlock}${themeBlock}${loreBlock}${steeringBlock}${draftBlock}${previousSummaries}
${modeRules}${getGenreFidelityDirective(spine?.archetype, (spine?.tags || []).join(" "), spine?.stance_toward_user, sf.atmosphere, sf.scene_objective)}
${presetRule ? `\nPRESET GREETING GUIDANCE:\n${presetRule}\n` : ""}
${GREETING_HUMAN_CRAFT_RULES}

LENGTH & FORMAT:
- Write 2 well-crafted, natural paragraphs (approx. 150–260 words total).
- Output STRICT JSON:
{
  "greeting": "The complete 2-paragraph opening greeting"
}`;

  const validImages = Array.isArray(images)
    ? images.filter((u) => typeof u === "string" && u.startsWith("data:image/"))
    : [];

  const userContent: ChatMessage["content"] =
    validImages.length > 0
      ? [
          {
            type: "text",
            text:
              prompt +
              "\n\nVISUAL REFERENCE IMAGES:\nStudy the attached character/scene image(s) in detail (wardrobe, props, setting, lighting, mood) and ground this opening greeting in them.",
          },
          ...validImages.map((url) => ({ type: "image_url" as const, image_url: { url } })),
        ]
      : prompt;

  const res = await routeLLMJson<{ greeting: string }>(
    provider,
    [
      { role: "system" as const, content: cfg.systemPrompt },
      { role: "user" as const, content: userContent },
    ],
    { maxTokens }
  );

  return normalizeDialogueQuotes(normalizeRpMacros(res.greeting || "", charName));
}

/**
 * Renders ONLY the Scenario stage frame from the Spine (decoupled from greetings).
 */
export async function renderScenarioField(
  spine: AuthoringSpine,
  provider: ProviderConfig,
  botMode: "single" | "multi_character" | "rpg_world" = "single",
  storyArc?: string,
  maxTokens: number = 4096,
  options?: {
    scenarioPrompt?: string;
    steeringInstructions?: string;
    retrievedLore?: string;
  }
): Promise<string> {
  const cfg = getEffectivePromptConfig(provider);
  const charName = spine?.name || "Character";
  const sf = spine?.scene_frame || { setting: "", atmosphere: "", scene_objective: "" };

  const modeNote = botMode === "multi_character"
    ? "\n- Frame the shared stage setting and interpersonal tension across the cast.\n"
    : botMode === "rpg_world"
    ? "\n- Frame the living world hub, immediate hazards, and active tensions awaiting {{user}}.\n"
    : "";

  const extraBlocks = [
    storyArc?.trim() ? `\nSTORY ARC:\n${storyArc.trim()}\n` : "",
    options?.scenarioPrompt?.trim() ? `\nREQUIRED SCENE SETTING & CONTEXT:\n${options.scenarioPrompt.trim()}\n` : "",
    options?.retrievedLore?.trim() ? `\nCANON FANDOM & WORLD LORE CONTEXT:\n${options.retrievedLore.trim()}\n` : "",
    options?.steeringInstructions?.trim() ? `\nATMOSPHERE & NARRATIVE STEERING:\n${options.steeringInstructions.trim()}\n` : "",
  ].join("");

  const scenarioPrompt = `You are an elite fiction author crafting the SCENARIO stage frame for an uncensored roleplay card from the Authoring Spine.

THE AUTHORING SPINE:
- Character: ${charName}
- Archetype: ${spine?.archetype || "Unspecified"}
- Stance Toward {{user}}: ${spine?.stance_toward_user || "Neutral"}
- Scene Frame:
  * Location & Setting: ${sf.setting || "Unspecified setting"}
  * Atmosphere: ${sf.atmosphere || "Tense and charged"}
  * Scene-Objective: ${sf.scene_objective || "Evaluate {{user}}"}
${extraBlocks}
REQUIREMENT:
- ${cfg.fieldRenderers?.scenarioAndFirstMes?.scenarioRule || "Neutral third-person stage frame ending with Scene-objective:"}${modeNote}

Output STRICT JSON:
{
  "scenario": "Framed stage setting concluding with Scene-objective: ..."
}`;

  const scenarioRes = await routeLLMJson<{ scenario: string }>(
    provider,
    [
      { role: "system" as const, content: cfg.systemPrompt },
      { role: "user" as const, content: scenarioPrompt },
    ],
    { maxTokens: Math.min(maxTokens, 4096) }
  );

  return normalizeRpMacros(scenarioRes.scenario || "", charName);
}

/**
 * Renders ONLY Example Dialogues (mes_example) from the Spine (decoupled from greetings).
 */
export async function renderExampleMessagesField(
  spine: AuthoringSpine,
  provider: ProviderConfig,
  botMode: "single" | "multi_character" | "rpg_world" = "single",
  maxTokens: number = 8192
): Promise<string> {
  const cfg = getEffectivePromptConfig(provider);
  const charName = spine?.name || "Character";
  const rg = spine?.reaction_gradient || { wont: "", craves: "", neutral: "", will: "", trust_gate: "" };
  const v = spine?.voice || { cadence: "", dialect_register: "", signature_lexicon: [], forbidden_words: [], quirks: [] };

  const examplePrompt = `You are an elite dialogue specialist rendering the EXAMPLE DIALOGUES (mes_example) from the Authoring Spine.

THE AUTHORING SPINE:
- Character: ${charName}
- Archetype: ${spine?.archetype || "Unspecified"}
- Central Contradiction: ${spine?.central_contradiction || "Unspecified"}
- Reaction Gradient:
  * WON'T: ${rg.wont || "None"}
  * CRAVES: ${rg.craves || "None"}
  * NEUTRAL: ${rg.neutral || "None"}
  * WILL: ${rg.will || "None"}
- Voice: ${v.cadence || "Standard"} (${v.dialect_register || "Standard"})
- Signature Lexicon: ${(v.signature_lexicon || []).join(", ") || "None"}
- Forbidden Words: ${(v.forbidden_words || []).join(", ") || "None"}
- Quirks: ${(v.quirks || []).join(", ") || "None"}

REQUIREMENTS:
${
  botMode === "multi_character"
    ? `MULTI-CHARACTER EXAMPLE DIALOGUES:
Format with <START> blocks featuring multiple characters interacting with {{user}} and each other:
<START>
{{user}}: "What is our next move?"
CharacterA: "We take the high ground and wait for dark." She checks her quiver with steady hands.
CharacterB: "And freeze while their patrols double?" He laughs dryly. "We breach now."\n`
    : botMode === "rpg_world"
    ? `RPG WORLD EXAMPLE DIALOGUES:
Format with <START> blocks showing Player-Action followed by GM-Reactive-Narration:
<START>
{{user}}: [Player statement or action]
{{char}}: [Atmospheric GM narration of environmental reaction, NPC response, and consequences, concluding with **What do you do?**]\n`
    : `- ${cfg.fieldRenderers?.exampleMessagesAndAlts?.exampleMessagesRule || "Strict Example Messages convention: <START> blocks with {{user}}: and {{char}}:."}\n`
}${getGenreFidelityDirective(spine?.archetype, (spine?.tags || []).join(" "), spine?.stance_toward_user, rg.craves)}
- ANTI-ROBOTIC MANDATE: Characters speak with natural contractions, dry brevity, and grounded human cadence.

Output STRICT JSON:
{
  "mes_example": "<START>\\n{{user}}: [Prompt 1]\\n{{char}}: [Voiced response]\\n<START>\\n{{user}}: [Prompt 2]\\n{{char}}: [Voiced response]..."
}`;

  const exampleRes = await routeLLMJson<{ mes_example: string }>(
    provider,
    [
      { role: "system" as const, content: cfg.systemPrompt },
      { role: "user" as const, content: examplePrompt },
    ],
    { maxTokens: Math.min(maxTokens, 8192) }
  );

  return normalizeDialogueQuotes(normalizeRpMacros(exampleRes.mes_example || "", charName));
}

/**
 * Unified Greetings Generator: generates all greetings through ONE identical code path,
 * guided by the story arc. The first greeting (index 0) is stored as `first_mes`, and
 * every subsequent greeting (index 1+) is stored as `alternate_greetings`.
 */
export async function renderGreetings(options: RenderGreetingsOptions): Promise<RenderedGreetings> {
  const {
    spine,
    provider,
    botMode = "single",
    storyArc,
    minAltGreetings = 3,
    maxTokens = 4096,
    steeringInstructions,
    themes = [],
    existingDrafts = [],
    retrievedLore,
    images,
    imageSendMode,
    actImages,
  } = options;

  const validAllImages =
    imageSendMode === "off"
      ? []
      : Array.isArray(images)
      ? images.filter((u) => typeof u === "string" && u.startsWith("data:image/"))
      : [];

  const targetAltCount = Math.max(0, Math.floor(minAltGreetings ?? 3));
  const arcBeats = parseStoryArcBeats(storyArc);
  const totalGreetings = Math.max(1 + targetAltCount, arcBeats.length);
  const greetings: string[] = [];

  for (let i = 0; i < totalGreetings; i++) {
    const beat = arcBeats[i];
    let slotImages: string[] = [];
    if (imageSendMode !== "off") {
      const explicitActImgs = Array.isArray(actImages?.[i])
        ? actImages![i].filter((u) => typeof u === "string" && u.startsWith("data:image/"))
        : [];
      if (explicitActImgs.length > 0) {
        slotImages = explicitActImgs;
      } else if (beat?.imageIndices?.length && validAllImages.length > 0) {
        slotImages = beat.imageIndices
          .map((idx) => validAllImages[idx])
          .filter((u): u is string => Boolean(u));
      } else if (imageSendMode === "fragmented" && validAllImages.length > 0) {
        // Keep per-greeting context small in fragmented mode
        slotImages = [validAllImages[i % validAllImages.length]];
      } else {
        slotImages = validAllImages;
      }
    }

    let greeting = "";
    for (let attempt = 1; attempt <= 2; attempt++) {
      greeting = await renderSingleGreeting({
        spine,
        provider,
        botMode,
        storyArc,
        greetingNumber: i + 1,
        totalGreetings,
        arcBeat: beat,
        existingGreetings: greetings,
        steeringInstructions,
        themeHint: themes[i],
        draftToImprove: existingDrafts[i]?.trim() || undefined,
        retrievedLore,
        images: slotImages,
        maxTokens: Math.min(maxTokens, 4096),
      });
      if (greeting && greeting.trim()) {
        break;
      }
      console.warn(
        `[renderGreetings] Slot ${i + 1}/${totalGreetings} attempt ${attempt} returned empty greeting. Retrying...`
      );
    }

    if (greeting && greeting.trim()) {
      greetings.push(greeting.trim());
    }
  }

  return {
    greetings,
    first_mes: greetings[0] || "",
    alternate_greetings: greetings.slice(1),
  };
}

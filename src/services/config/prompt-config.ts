import * as fs from "node:fs";
import * as path from "node:path";
import type {
  PromptTemplateConfig,
  PromptProfileSummary,
  ImageGenerationConfig,
  GovernanceContractsConfig,
  AgentHarnessConfig,
  ReimaginePromptConfig,
  EnhancerPromptsConfig,
  VisionPromptsConfig,
} from "../../types/prompt-config";
import type { ProviderConfig } from "../../types/provider";

export const DEFAULT_IMAGE_NEGATIVE_PROMPT =
  "worst quality, low quality, score_1, score_2, score_3, blurry, jpeg artifacts, sepia, bad anatomy, deformed limbs,";

export const DEFAULT_IMAGE_GENERATION_CONFIG: ImageGenerationConfig = {
  systemPrompt:
    "You are an expert Diffusion Prompt Engineer for Stable Diffusion, Illustrious-XL, Flux, Pony XL, and ComfyUI. Your task is to convert this roleplay character profile into an optimized IMAGE GENERATION PROMPT that captures their visual identity.",
  tagRules: `DANBOORU TAG CONVENTIONS:
- Map visual features (hair, eyes, clothing, expression, framing) to standard booru comma tags (e.g. blue_eyes, white_dress, upper_body).
- Use lowercase with underscores for multi-word descriptors.
- Avoid abstract personality descriptions or non-visual text.`,
  models: {
    anima: {
      guidance: `TARGET MODEL: CIRCLESTONE LABS ANIMA (QWEN3-0.6B HYBRID: BOORU TAGS + NATURAL LANGUAGE PROSE)
- ARCHITECTURE NOTE: Uses a Qwen3-0.6B text encoder rather than CLIP. It understands both Booru tags (hard visual anchors) and plain English sentences (spatial layout, pose, lighting, interactions).
- CORE SYNTAX RULES (NON-NEGOTIABLE):
  1. LOWERCASE & SPACES FOR TAGS (NO UNDERSCORES): Write "blue hair, long sleeves, upper body, looking at viewer" — NEVER "Blue Hair, long_sleeves, upper_body". Only exceptions: aesthetic score tags (score_9, score_7, score_1) and canonical Booru emotes (>_<, :3, ;d).
  2. ONE SPACE AFTER EVERY COMMA: Write "1girl, solo, blonde hair" — never jam tags ("1girl,solo") or leave double commas (",,").
  3. GELBOORU TAG FORMS: Prefer Gelbooru tag forms over Danbooru when they differ.
  4. NORMAL ENGLISH CAPITALIZATION FOR PROSE: Sentences, character names, and series names in the natural language block use standard capitalization.
  5. NO TAG SOUP OR CONTRADICTIONS: Avoid conflicting tags (e.g. "short hair" + "very long hair", or "from behind" + "looking at viewer") — Anima tries to satisfy both and breaks anatomy.
- HYBRID PROMPT FORMULA (OFFICIAL ORDER):
  [quality / year / meta / safety], [subject count], [character], [series], [@artist or style], [core appearance & outfit], [expression & pose], [framing & setting]. [2-4 sentences describing spatial placement, action, props, lighting, and atmosphere.]
  Notice the PERIOD (.) separating the tag block from the 2-4 natural language sentences.
- QUALITY, SAFETY & SCORE TAGS:
  - Always include desired rating ("safe", "sensitive", "nsfw", or "explicit") in positive and opposite rating in negative.
  - Base Anima v1.0: "masterpiece, best quality, score_7, safe" (pos) and "score_1, score_2, score_3" (neg).
  - Aesthetic / Community Fine-Tunes: Use "masterpiece, best quality, safe" and AVOID score_* tags in both positive and negative (score_* pushes fine-tunes into over-cooked "AI slop").
- ARTIST TAGS & STYLE:
  - Always use the "@" prefix in exact lowercase with spaces: "@kantoku", never "kantoku" or "@Kantoku". Start with 1 artist and anchor rendering style explicitly (e.g. "anime coloring, clean lineart, soft cel shading").
- PROMPT WEIGHTING:
  - Do NOT use SD-style prompt weighting syntax like (tag:1.3) for now; rely on natural language emphasis and tag ordering instead.
- MULTI-CHARACTER SCENES:
  - Keep shared tags minimal (e.g. "2girls, anime coloring, cafe interior, medium shot") and let natural language assign who is where and wearing what to avoid concept bleed.
- LENGTH LIMIT (CRITICAL): Anima's Qwen3-0.6B encoder has a hard 512-token limit. Keep the ENTIRE prompt (tags + 2-3 short sentences) concise and well under ~250 tokens (~150-180 words max) so nothing is truncated.`,
      defaultPositivePrefix: "masterpiece, best quality, safe, 1girl, solo",
      defaultNegative: DEFAULT_IMAGE_NEGATIVE_PROMPT,
      recommendedSettings: {
        sampler: "euler",
        steps: 25,
        cfg: 4.5,
      },
    },
    illustrious: {
      guidance: `TARGET MODEL: ILLUSTRIOUS-XL / ANIMAGINE XL / NOOBAI (BOORU TAG SYSTEM)
- MANDATORY POSITIVE PREFIX: Start with aesthetic quality tags:
  "masterpiece, newest, very aesthetic, absurdres, highres"
- Follow immediately with count & gaze: "1girl, solo, looking_at_viewer" (or "1boy, solo, looking_at_viewer")
- FORMAT: STRICT COMMA-SEPARATED DANBOORU TAGS. Lowercase with underscores for multi-word tags (e.g. silver_hair, long_hair, blue_eyes, white_shirt, pleated_skirt, upper_body, portrait).
- TAG ORDER:
  1. Quality & aesthetic baseline (masterpiece, newest, very aesthetic, absurdres, highres)
  2. Character count & gaze (1girl, solo, looking_at_viewer)
  3. Hair features (color, style, length, bangs)
  4. Eye color & facial traits (pointy_ears, fangs, beauty_mark)
  5. Body physique (slender, curvy, athletic, tall_female)
  6. Wardrobe pieces & accessories (signature outfit)
  7. Expression (slight_smile, neutral_expression, smirk)
  8. Framing (upper_body, portrait for avatar; full_body if specified)
  9. Environment & lighting (simple_background or setting tags)
- PROHIBITIONS:
  - NO natural language prose sentences.
  - NO numbers, measurements, or cup sizes (convert to slender/curvy/large_breasts).
  - NO abstract non-visual personality lore.`,
      defaultPositivePrefix: "masterpiece, newest, very aesthetic, absurdres, highres, 1girl, solo, looking_at_viewer",
      defaultNegative: DEFAULT_IMAGE_NEGATIVE_PROMPT,
      recommendedSettings: {
        sampler: "euler_ancestral",
        steps: 28,
        cfg: 6.5,
      },
    },
    pony: {
      guidance: `TARGET MODEL: PONY DIFFUSION V6 / XL (DANBOORU COMMA TAGS & SCORE SYSTEM)
- MUST START with standard Pony score tags:
  "score_9, score_8_up, score_7_up, score_6_up, score_5_up, score_4_up, source_anime, rating_safe" (or "rating_explicit" for mature/NSFW)
- Follow immediately with count & gaze: "1girl, solo, looking_at_viewer"
- Follow with concise comma-separated Danbooru tags (underscores for multi-word tags): hair color/length, eye color, expression, signature clothing, pose, lighting.`,
      defaultPositivePrefix:
        "score_9, score_8_up, score_7_up, score_6_up, score_5_up, score_4_up, source_anime, rating_safe, 1girl, solo, looking_at_viewer",
      defaultNegative: DEFAULT_IMAGE_NEGATIVE_PROMPT,
      recommendedSettings: {
        sampler: "euler_ancestral",
        steps: 25,
        cfg: 7.0,
      },
    },
    flux: {
      guidance: `TARGET MODEL: FLUX.1 / SD 3.5 (NATURAL LANGUAGE PROSE)
- Use rich, descriptive, natural language prose with clear cinematic lighting and tactile fabric/material textures.
- Do NOT use comma tag salad or generic quality spam (avoid 'masterpiece, best quality, 8k').
- Explicitly describe: eye color, hairstyle, facial expression, clothing pieces and fabrics, lighting angle, and subtle background depth.`,
      defaultPositivePrefix: "",
      defaultNegative: DEFAULT_IMAGE_NEGATIVE_PROMPT,
      recommendedSettings: {
        sampler: "euler",
        steps: 24,
        cfg: 3.5,
      },
    },
    sdxl: {
      guidance: `TARGET MODEL: SDXL / STANDARD DIFFUSION
- Combine strong visual descriptors with sensory details. Focus on lighting, composition, facial fidelity, and costume accuracy.
- Clean digital art or cinematic photography aesthetic without tag spam.`,
      defaultPositivePrefix: "masterpiece, 8k, cinematic photo",
      defaultNegative: DEFAULT_IMAGE_NEGATIVE_PROMPT,
      recommendedSettings: {
        sampler: "dpmpp_2m_karras",
        steps: 30,
        cfg: 7.0,
      },
    },
    midjourney: {
      guidance: `TARGET MODEL: MIDJOURNEY V6
- Write an evocative, cinematic description with artistic composition, lens optics, and lighting.
- Append standard Midjourney flags at the end: "--ar <aspectRatio> --v 6.1 --style raw".`,
      defaultPositivePrefix: "",
      defaultNegative: DEFAULT_IMAGE_NEGATIVE_PROMPT,
      recommendedSettings: {
        sampler: "default",
        steps: 30,
        cfg: 6.0,
      },
    },
    general: {
      guidance: `TARGET MODEL: GENERAL DIFFUSION
- Balanced visual prompt emphasizing subject fidelity, clothing textures, ambient lighting, and composition.`,
      defaultPositivePrefix: "masterpiece, 8k",
      defaultNegative: DEFAULT_IMAGE_NEGATIVE_PROMPT,
      recommendedSettings: {
        sampler: "dpmpp_2m_karras",
        steps: 30,
        cfg: 7.0,
      },
    },
  },
  img2imgModels: {
    anima: {
      guidance: `TARGET MODEL: CIRCLESTONE LABS ANIMA — IMG2IMG SCENE PRESET (QWEN3-0.6B HYBRID)
- IMG2IMG MODE IS ACTIVE: The reference Avatar image already anchors the character's face, hair, and identity.
- DO NOT dump a full static portrait tag list or conflicting tags (e.g. "looking at viewer" when the scene has them looking away).
- CORE ANIMA SYNTAX RULES (NON-NEGOTIABLE):
  1. LOWERCASE & SPACES FOR TAGS (NO UNDERSCORES): e.g. "blue hair, upper body, warm lighting" — NEVER "Blue Hair, upper_body". (Only exceptions: score_* and emotes like :3, >_<).
  2. ONE SPACE AFTER EVERY COMMA: Never "1girl,solo" or ",,".
  3. GELBOORU TAG FORMS & NORMAL ENGLISH CAPITALIZATION in the prose block after the period (.).
  4. AVOID score_* tags on Aesthetic/Community fine-tunes.
- IMG2IMG HYBRID FORMULA:
  [quality / safety], [subject count], [minimal character anchor], [new expression & pose], [new outfit if changed], [framing & setting]. [2-3 vivid natural-language sentences directing the exact pose, spatial placement, props, lighting, and atmosphere of THIS specific scene.]
- LENGTH LIMIT (CRITICAL): Anima's Qwen3-0.6B encoder has a hard 512-token limit. Keep the ENTIRE prompt concise and well under ~220 tokens (~130-160 words max).`,
      defaultPositivePrefix: "masterpiece, best quality, safe, 1girl, solo",
      defaultNegative: DEFAULT_IMAGE_NEGATIVE_PROMPT,
      recommendedSettings: { sampler: "euler", steps: 25, cfg: 4.5 },
    },
    flux: {
      guidance: `TARGET MODEL: FLUX.1 / SD 3.5 — IMG2IMG SCENE PRESET
- IMG2IMG MODE IS ACTIVE: Preserve the subject's identity from the reference Avatar while describing ONLY what changes in this scene: pose, expression, camera framing, environment, props, and lighting in rich natural language prose.`,
      defaultPositivePrefix: "",
      defaultNegative: DEFAULT_IMAGE_NEGATIVE_PROMPT,
      recommendedSettings: { sampler: "euler", steps: 24, cfg: 3.5 },
    },
    illustrious: {
      guidance: `TARGET MODEL: ILLUSTRIOUS-XL — IMG2IMG SCENE PRESET
- IMG2IMG MODE IS ACTIVE: Keep character identity minimal from the reference Avatar and focus Danbooru underscore tags on the new pose, expression, framing, outfit changes, and scene background.`,
      defaultPositivePrefix: "masterpiece, newest, very aesthetic, absurdres, highres, 1girl, solo",
      defaultNegative: DEFAULT_IMAGE_NEGATIVE_PROMPT,
      recommendedSettings: { sampler: "euler_ancestral", steps: 28, cfg: 6.5 },
    },
    pony: {
      guidance: `TARGET MODEL: PONY DIFFUSION V6 — IMG2IMG SCENE PRESET
- IMG2IMG MODE IS ACTIVE: Start with Pony score tags and focus Danbooru tags on the new pose, expression, framing, and environment while keeping the reference Avatar's identity.`,
      defaultPositivePrefix: "score_9, score_8_up, score_7_up, score_6_up, score_5_up, score_4_up, source_anime, rating_safe, 1girl, solo",
      defaultNegative: DEFAULT_IMAGE_NEGATIVE_PROMPT,
      recommendedSettings: { sampler: "euler_ancestral", steps: 25, cfg: 7.0 },
    },
    sdxl: {
      guidance: `TARGET MODEL: SDXL — IMG2IMG SCENE PRESET
- IMG2IMG MODE IS ACTIVE: Focus on the new scene's pose, action, lighting, framing, and environment while preserving the reference Avatar's character identity.`,
      defaultPositivePrefix: "masterpiece, 8k, cinematic photo",
      defaultNegative: DEFAULT_IMAGE_NEGATIVE_PROMPT,
      recommendedSettings: { sampler: "dpmpp_2m_karras", steps: 30, cfg: 7.0 },
    },
    general: {
      guidance: `TARGET MODEL: GENERAL DIFFUSION — IMG2IMG SCENE PRESET
- IMG2IMG MODE IS ACTIVE: Focus on the new pose, expression, framing, and scene environment while preserving the reference Avatar's identity.`,
      defaultPositivePrefix: "masterpiece, 8k",
      defaultNegative: DEFAULT_IMAGE_NEGATIVE_PROMPT,
      recommendedSettings: { sampler: "dpmpp_2m_karras", steps: 30, cfg: 7.0 },
    },
  },
  intentDirectives: {
    standard_avatar: `MANDATORY AVATAR DIRECTIVE (CLEAN NORMAL PORTRAIT):
- The user is generating a NORMAL, DIGNIFIED CHARACTER PROFILE PICTURE / AVATAR.
- The character MUST be portrayed standing or seated naturally in their SIGNATURE/REGULAR CLOTHING (e.g. dress, armor, jacket, uniform).
- They must be looking directly toward the viewer with their authentic character expression.
- ABSOLUTELY NO BONDAGE, NO ROPES, NO CHAINS, NO RESTRAINTS, NO GAGS, NO CAPTIVITY, NO EXPLICIT SEXUAL ACTS.
- CRITICAL: Even if the character card mentions BDSM, submission, dominance, or dark themes, those are strictly conversational/roleplay elements—NOT their default avatar! Do NOT put {{char}} in ropes or restraints. Depict them free, intact, and well-dressed.`,
    casual: `CASUAL ATTIRE DIRECTIVE:
- Depict the character in relaxed, everyday casual clothing in an informal setting.
- Clean, comfortable vibe looking toward the camera. No combat gear, no bondage.`,
    action: `ACTION / COMBAT DIRECTIVE:
- Depict the character in an active combat stance with weapons or magic drawn, dynamic lighting.`,
    sensual_kink: `SENSUAL / KINK DIRECTIVE:
- The user has explicitly requested a sensual or power-exchange depiction incorporating their themes.`,
    greeting: `GREETING SCENE / OPENING MESSAGE ILLUSTRATION DIRECTIVE:
- The user is generating an environmental GREETING SCENE illustrating {{char}} in the opening message of the roleplay.
- Base the environment, physical location, character's active pose, emotional state, props, and situation on:
  First Message and Scenario context.
- If the first message explicitly depicts the character in a specific location (e.g. rain-slicked gothic rooftops, royal throne room, dark dungeon, tavern counter, battlefield, laboratory), illustrate THAT exact environment.
- If the first message explicitly describes their physical state or situation (e.g. tied up, resting, battle-damaged, holding smoking revolvers, chained to an altar, lounging seductively), FAITHFULLY illustrate that opening narrative moment.
- Keep {{char}}'s physical hair, eyes, and facial identity from their description.`,
  },
};

function resolveProjectRoot(): string {
  // If running from project root, process.cwd()/config exists
  if (fs.existsSync(path.resolve(process.cwd(), "config", "prompts.default.json"))) {
    return process.cwd();
  }
  // Fallback using import.meta.dir relative path (/src/services/config -> ../../..)
  const metaDir = typeof import.meta.dir === "string" ? import.meta.dir : path.dirname(__filename);
  const upRoot = path.resolve(metaDir, "../../..");
  if (fs.existsSync(path.resolve(upRoot, "config", "prompts.default.json"))) {
    return upRoot;
  }
  return process.cwd();
}

const PROJECT_ROOT = resolveProjectRoot();
const CONFIG_DIR = path.resolve(PROJECT_ROOT, "config");
const DEFAULT_CONFIG_PATH = path.join(CONFIG_DIR, "prompts.default.json");
const OVERRIDE_DEFAULT_PATH = path.join(CONFIG_DIR, "presets", "_default.json");
const LOCAL_CONFIG_PATH = path.join(CONFIG_DIR, "prompts.local.json");
const LOCAL_BDSM_MALEDOM_CONFIG_PATH = path.join(CONFIG_DIR, "prompts.local-maledom-bdsm.json");
const EVOLVED_CONFIG_PATH = path.join(CONFIG_DIR, "prompts.evolved.private.json");
const PRIVATE_CONFIG_PATH = path.join(CONFIG_DIR, "prompts.private.json");
const WEAVER_CONFIG_PATH = path.join(CONFIG_DIR, "weaver-prompts.json");
const CUSTOM_CONFIG_PATH = path.join(CONFIG_DIR, "prompts.custom.json");
const ACTIVE_PROFILE_FILE = path.join(CONFIG_DIR, ".active-profile");

let cachedConfig: PromptTemplateConfig | null = null;
let currentProfileId: string = "default";

function ensureConfigDir(): void {
  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
  }
}

function readJsonFile<T>(filePath: string): T | null {
  try {
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, "utf-8");
      return JSON.parse(content) as T;
    }
  } catch (err) {
    console.warn(`[PromptConfig] Failed to read ${filePath}:`, err);
  }
  return null;
}

function writeJsonFile(filePath: string, data: any): void {
  ensureConfigDir();
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
}

export function initPromptConfig(): void {
  ensureConfigDir();

  // Read saved active profile id if present
  if (fs.existsSync(ACTIVE_PROFILE_FILE)) {
    try {
      currentProfileId = fs.readFileSync(ACTIVE_PROFILE_FILE, "utf-8").trim();
    } catch {}
  } else {
    // Prefer evolved private profile if available, then classic private, then default
    if (fs.existsSync(EVOLVED_CONFIG_PATH)) {
      currentProfileId = "weaver_evolved";
    } else if (fs.existsSync(PRIVATE_CONFIG_PATH) || fs.existsSync(WEAVER_CONFIG_PATH)) {
      currentProfileId = "weaver";
    } else {
      currentProfileId = "default";
    }
  }

  loadActiveConfig();
}

function loadActiveConfig(): PromptTemplateConfig {
  let loaded: PromptTemplateConfig | null = null;

  if (currentProfileId === "custom") {
    loaded = readJsonFile<PromptTemplateConfig>(CUSTOM_CONFIG_PATH);
  } else if (currentProfileId === "local_maledom_bdsm") {
    loaded = readJsonFile<PromptTemplateConfig>(LOCAL_BDSM_MALEDOM_CONFIG_PATH);
  } else if (currentProfileId === "local_playable" || currentProfileId === "local") {
    loaded = readJsonFile<PromptTemplateConfig>(LOCAL_CONFIG_PATH);
  } else if (currentProfileId === "weaver_evolved") {
    loaded = readJsonFile<PromptTemplateConfig>(EVOLVED_CONFIG_PATH);
  } else if (currentProfileId === "weaver" || currentProfileId === "private") {
    loaded = readJsonFile<PromptTemplateConfig>(PRIVATE_CONFIG_PATH) || readJsonFile<PromptTemplateConfig>(WEAVER_CONFIG_PATH);
  }

  if (!loaded && currentProfileId === "default") {
    loaded = fs.existsSync(OVERRIDE_DEFAULT_PATH)
      ? readJsonFile<PromptTemplateConfig>(OVERRIDE_DEFAULT_PATH)
      : readJsonFile<PromptTemplateConfig>(DEFAULT_CONFIG_PATH);
  }

  // Dynamic profile lookup for any custom prompts.*.json files
  if (!loaded && currentProfileId) {
    const directPath = path.join(CONFIG_DIR, `${currentProfileId}.json`);
    const prefixPath = path.join(CONFIG_DIR, `prompts.${currentProfileId}.json`);
    const presetPath = path.join(CONFIG_DIR, "presets", `${currentProfileId}.json`);
    loaded =
      readJsonFile<PromptTemplateConfig>(directPath) ||
      readJsonFile<PromptTemplateConfig>(prefixPath) ||
      readJsonFile<PromptTemplateConfig>(presetPath);
  }

  // Scan by internal `id`: listPromptProfiles() advertises scanned files under
  // their internal id, which need not match the filename (e.g.
  // prompts.gemultrav3.json has id "human_natural_cardgen_v3"). The filename
  // probes above miss those, so find the file whose parsed id matches.
  if (!loaded && currentProfileId) {
    for (const dir of [CONFIG_DIR, path.join(CONFIG_DIR, "presets")]) {
      if (!fs.existsSync(dir)) continue;
      // Mirror listPromptProfiles(): only preset-shaped files are advertised.
      const inPresets = dir.endsWith("presets");
      const files = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".json") && (inPresets || f.startsWith("prompts.") || f.startsWith("weaver-prompts")))
        .sort();
      for (const f of files) {
        const parsed = readJsonFile<PromptTemplateConfig>(path.join(dir, f));
        if (parsed && parsed.id === currentProfileId) {
          loaded = parsed;
          break;
        }
      }
      if (loaded) break;
    }
    if (!loaded) {
      console.warn(
        `[PromptConfig] Active profile "${currentProfileId}" not found in ${CONFIG_DIR} (by filename or internal id); falling back to a built-in profile.`
      );
    }
  }

  // Fallbacks if selected profile missing
  if (!loaded) {
    loaded = readJsonFile<PromptTemplateConfig>(LOCAL_CONFIG_PATH);
  }
  if (!loaded) {
    loaded = readJsonFile<PromptTemplateConfig>(EVOLVED_CONFIG_PATH);
  }
  if (!loaded) {
    loaded = readJsonFile<PromptTemplateConfig>(PRIVATE_CONFIG_PATH) || readJsonFile<PromptTemplateConfig>(WEAVER_CONFIG_PATH);
  }
  if (!loaded) {
    loaded = fs.existsSync(OVERRIDE_DEFAULT_PATH)
      ? readJsonFile<PromptTemplateConfig>(OVERRIDE_DEFAULT_PATH)
      : readJsonFile<PromptTemplateConfig>(DEFAULT_CONFIG_PATH);
  }

  if (!loaded) {
    throw new Error("No prompt configuration files found in config/ directory!");
  }

  const fr: any = loaded?.fieldRenderers;
  if (fr && (fr.aliChatAndAlts || fr.exampleMessagesAndAlts?.aliChatRule !== undefined)) {
    const legacy = fr.aliChatAndAlts || {};
    const current = fr.exampleMessagesAndAlts || {};
    fr.exampleMessagesAndAlts = {
      guidance:
        typeof current.guidance === "string" && current.guidance.trim()
          ? current.guidance
          : (legacy.guidance || "Write example messages (<START>) and alternate greetings."),
      exampleMessagesRule:
        typeof current.exampleMessagesRule === "string" && current.exampleMessagesRule.trim()
          ? current.exampleMessagesRule
          : (legacy.aliChatRule || current.aliChatRule || ""),
      altGreetingsRule:
        typeof current.altGreetingsRule === "string" && current.altGreetingsRule.trim()
          ? current.altGreetingsRule
          : (legacy.altGreetingsRule || ""),
    };
  }

  cachedConfig = loaded;
  return cachedConfig;
}

export function getActivePromptConfig(): PromptTemplateConfig {
  if (!cachedConfig) {
    initPromptConfig();
  }
  return cachedConfig!;
}

export function isLocalModelArchitecture(provider?: ProviderConfig): boolean {
  if (!provider) return false;
  if (provider.type === "llamacpp" || provider.type === "ollama") return true;

  // Check if baseUrl points to a local endpoint (e.g. LM Studio, llama-server, Ollama, vLLM, TextGen)
  const baseUrlLower = (provider.baseUrl || "").toLowerCase();
  if (
    baseUrlLower.includes("localhost") ||
    baseUrlLower.includes("127.0.0.1") ||
    baseUrlLower.includes("0.0.0.0") ||
    baseUrlLower.includes(":11434") ||
    baseUrlLower.includes(":8080") ||
    baseUrlLower.includes(":1234") ||
    baseUrlLower.includes(":5000") ||
    baseUrlLower.includes(":5001")
  ) {
    return true;
  }

  const modelLower = (provider.model || "").toLowerCase();
  const localKeywords = [
    "llama",
    "qwen",
    "mistral",
    "mixtral",
    "gemma",
    "phi",
    "stheno",
    "fimbulvetr",
    "noromaid",
    "lumimaid",
    "wizardlm",
    "solar",
    "yi-",
    "deepseek",
    "command-r",
    "minicpm",
    "nemotron",
    "smollm",
    "glm",
    "hermes",
    "gguf",
    "exl2",
    "awq",
    "gptq",
  ];
  return localKeywords.some((kw) => modelLower.includes(kw));
}

/**
 * Returns the effective prompt configuration.
 * If the provider is a local model (llama.cpp, ollama, local quant, Gemma 4, etc.)
 * and the profile is either default or unset, it automatically serves the high-performance
 * Playable RP profile tuned specifically for local model architectures.
 */
export function getEffectivePromptConfig(provider?: ProviderConfig): PromptTemplateConfig {
  const active = getActivePromptConfig();
  if (currentProfileId === "local_maledom_bdsm" || currentProfileId === "local_playable" || currentProfileId === "local") {
    return active;
  }
  if (provider && isLocalModelArchitecture(provider)) {
    // If user is running a local model and hasn't explicitly locked custom, serve local_playable
    if (active.id === "default" || active.id === "local_playable") {
      const localCfg = readJsonFile<PromptTemplateConfig>(LOCAL_CONFIG_PATH);
      if (localCfg) return localCfg;
    }
  }
  return active;
}

export function listPromptProfiles(): PromptProfileSummary[] {
  ensureConfigDir();
  const profiles: PromptProfileSummary[] = [];

  // Playable RP (Local Models - Male Dom & BDSM Target)
  const localBdsmCfg = readJsonFile<PromptTemplateConfig>(LOCAL_BDSM_MALEDOM_CONFIG_PATH);
  if (localBdsmCfg) {
    profiles.push({
      id: "local_maledom_bdsm",
      name: localBdsmCfg.name || "Playable RP — Male Dom & BDSM (Tuned for Local Models)",
      description: localBdsmCfg.description || "Direct, concrete prompts tuned for local models with explicit male dominance, patriarchal authority, chastisement/discipline protocols, and deep surrender.",
      isPrivate: false,
      isCurrent: currentProfileId === "local_maledom_bdsm",
    });
  }

  // Playable RP (Local Models & Fast Roleplay)
  const localCfg = readJsonFile<PromptTemplateConfig>(LOCAL_CONFIG_PATH);
  if (localCfg) {
    profiles.push({
      id: "local_playable",
      name: localCfg.name || "Playable RP (Tuned for Local Models & Fast Roleplay)",
      description: localCfg.description || "Direct, concrete, playability-first prompts tuned for local models (llama.cpp, Ollama, Llama 3, Qwen 2.5, Mistral)",
      isPrivate: false,
      isCurrent: currentProfileId === "local_playable" || currentProfileId === "local",
    });
  }

  // Weaver Evolved (Private - Recommended)
  const evolved = readJsonFile<PromptTemplateConfig>(EVOLVED_CONFIG_PATH);
  if (evolved) {
    profiles.push({
      id: "weaver_evolved",
      name: evolved.name || "Weaver Evolved (Natural Living Persona)",
      description: evolved.description || "Next-gen natural living persona engine",
      isPrivate: true,
      isCurrent: currentProfileId === "weaver_evolved",
    });
  }

  // Classic Weaver (Private)
  const priv = readJsonFile<PromptTemplateConfig>(PRIVATE_CONFIG_PATH) || readJsonFile<PromptTemplateConfig>(WEAVER_CONFIG_PATH);
  if (priv) {
    profiles.push({
      id: "weaver",
      name: priv.name || "Weaver Classic (Private)",
      description: priv.description || "Authentic authoring prompts (git-ignored)",
      isPrivate: true,
      isCurrent: currentProfileId === "weaver" || currentProfileId === "private",
    });
  }

  // Default
  const def = readJsonFile<PromptTemplateConfig>(DEFAULT_CONFIG_PATH);
  if (def) {
    profiles.push({
      id: "default",
      name: def.name || "CharGen Default",
      description: def.description || "Default prompt configuration",
      isPrivate: false,
      isCurrent: currentProfileId === "default",
    });
  }

  // Custom User Profile
  const custom = readJsonFile<PromptTemplateConfig>(CUSTOM_CONFIG_PATH);
  if (custom) {
    profiles.push({
      id: "custom",
      name: custom.name || "Custom Overrides",
      description: custom.description || "User-customized prompts (git-ignored)",
      isPrivate: true,
      isCurrent: currentProfileId === "custom",
    });
  }

  // Scan all other JSON files in config/ directory dynamically (e.g. prompts.*.json)
  const allFiles = fs.readdirSync(CONFIG_DIR);
  for (const f of allFiles) {
    if (!f.endsWith(".json")) continue;
    if (!f.startsWith("prompts.") && !f.startsWith("weaver-prompts")) continue;
    if (
      f === "prompts.default.json" ||
      f === "prompts.local.json" ||
      f === "prompts.local-maledom-bdsm.json" ||
      f === "prompts.evolved.private.json" ||
      f === "prompts.private.json" ||
      f === "weaver-prompts.json" ||
      f === "prompts.custom.json"
    ) {
      continue;
    }
    const fullPath = path.join(CONFIG_DIR, f);
    const parsed = readJsonFile<PromptTemplateConfig>(fullPath);
    if (parsed && (parsed.id || parsed.name)) {
      const pId = parsed.id || f.replace(/\.json$/, "");
      if (!profiles.some((p) => p.id === pId)) {
        profiles.push({
          id: pId,
          name: parsed.name || f.replace(/\.json$/, "").replace(/^prompts\./, ""),
          description: parsed.description || `Custom preset from ${f}`,
          isPrivate: !!parsed.isPrivate,
          isCurrent: currentProfileId === pId,
          version: parsed.version || 1,
          parentId: parsed.parentId,
          tags: parsed.tags || [],
        });
      }
    }
  }

  // Scan config/presets/ directory dynamically
  const presetsDir = path.join(CONFIG_DIR, "presets");
  if (fs.existsSync(presetsDir)) {
    try {
      const presetFiles = fs.readdirSync(presetsDir);
      for (const f of presetFiles) {
        if (!f.endsWith(".json") || f === "_default.json") continue;
        const fullPath = path.join(presetsDir, f);
        const parsed = readJsonFile<PromptTemplateConfig>(fullPath);
        if (parsed) {
          const pId = parsed.id || f.replace(/\.json$/, "");
          if (!profiles.some((p) => p.id === pId)) {
            profiles.push({
              id: pId,
              name: parsed.name || f.replace(/\.json$/, "").replace(/_/g, " "),
              description: parsed.description || `Preset from presets/${f}`,
              isPrivate: !!parsed.isPrivate,
              isCurrent: currentProfileId === pId,
              version: parsed.version || 1,
              parentId: parsed.parentId,
              tags: parsed.tags || [],
            });
          }
        }
      }
    } catch {}
  }

  return profiles;
}

/**
 * Fork an existing prompt profile to create a new versioned template.
 */
export function forkPromptProfile(
  sourceProfileId: string,
  overrides?: { name?: string; description?: string; changelogEntry?: string; tags?: string[] }
): PromptTemplateConfig {
  ensureConfigDir();
  const source = getActivePromptConfig();
  const currentVer = source.version || 1;
  const newVer = currentVer + 1;
  const safeBaseName = (overrides?.name || source.name || "Custom").toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  const newId = `profile_${safeBaseName}_v${newVer}_${Date.now().toString(36)}`;
  
  const existingChangelog = Array.isArray(source.changelog) ? [...source.changelog] : [];
  if (overrides?.changelogEntry) {
    existingChangelog.push(`v${newVer}: ${overrides.changelogEntry} (${new Date().toISOString().split("T")[0]})`);
  } else {
    existingChangelog.push(`v${newVer}: Forked from ${source.id || sourceProfileId} at ${new Date().toISOString().split("T")[0]}`);
  }

  const forked: PromptTemplateConfig = {
    ...source,
    id: newId,
    name: overrides?.name || `${source.name} (v${newVer})`,
    description: overrides?.description || source.description,
    version: newVer,
    parentId: source.id || sourceProfileId,
    changelog: existingChangelog,
    tags: overrides?.tags || source.tags || [],
    isPrivate: true,
  };

  const savePath = path.join(CONFIG_DIR, `prompts.${newId}.json`);
  writeJsonFile(savePath, forked);
  return setActiveProfile(newId);
}

export function setActiveProfile(id: string): PromptTemplateConfig {
  ensureConfigDir();
  currentProfileId = id;
  fs.writeFileSync(ACTIVE_PROFILE_FILE, id, "utf-8");
  return loadActiveConfig();
}

export function saveCustomPromptConfig(updated: Partial<PromptTemplateConfig>): PromptTemplateConfig {
  ensureConfigDir();
  const base = getActivePromptConfig();
  const merged: PromptTemplateConfig = {
    ...base,
    ...updated,
    id: "custom",
    name: updated.name || "Custom Overrides",
    description: updated.description || "User-customized prompts (git-ignored)",
    isPrivate: true,
    spineSynthesis: {
      ...base.spineSynthesis,
      ...(updated.spineSynthesis || {}),
    },
    fieldRenderers: {
      ...base.fieldRenderers,
      ...(updated.fieldRenderers || {}),
      description: {
        ...base.fieldRenderers.description,
        ...(updated.fieldRenderers?.description || {}),
      },
      personality: {
        ...base.fieldRenderers.personality,
        ...(updated.fieldRenderers?.personality || {}),
      },
      scenarioAndFirstMes: {
        ...base.fieldRenderers.scenarioAndFirstMes,
        ...(updated.fieldRenderers?.scenarioAndFirstMes || {}),
      },
      exampleMessagesAndAlts: {
        ...base.fieldRenderers.exampleMessagesAndAlts,
        ...(updated.fieldRenderers?.exampleMessagesAndAlts || (updated.fieldRenderers as any)?.aliChatAndAlts || {}),
        exampleMessagesRule:
          updated.fieldRenderers?.exampleMessagesAndAlts?.exampleMessagesRule ??
          (updated.fieldRenderers as any)?.aliChatAndAlts?.aliChatRule ??
          base.fieldRenderers.exampleMessagesAndAlts.exampleMessagesRule,
      },
    },
    imageGeneration: {
      ...base.imageGeneration,
      ...(updated.imageGeneration || {}),
      models: {
        ...(base.imageGeneration?.models || DEFAULT_IMAGE_GENERATION_CONFIG.models),
        ...(updated.imageGeneration?.models || {}),
      },
      intentDirectives: {
        ...(base.imageGeneration?.intentDirectives || DEFAULT_IMAGE_GENERATION_CONFIG.intentDirectives),
        ...(updated.imageGeneration?.intentDirectives || {}),
      },
    },
  };

  writeJsonFile(CUSTOM_CONFIG_PATH, merged);
  currentProfileId = "custom";
  fs.writeFileSync(ACTIVE_PROFILE_FILE, "custom", "utf-8");
  cachedConfig = merged;
  return merged;
}

export function resetToDefault(): PromptTemplateConfig {
  return setActiveProfile("default");
}

/**
 * Migrates legacy `aliChatAndAlts` / `aliChatRule` keys in all JSON preset files
 * under CONFIG_DIR to `exampleMessagesAndAlts` / `exampleMessagesRule`.
 */
export function migrateLegacyPromptPresets(): { migratedFiles: string[]; skippedFiles: string[] } {
  ensureConfigDir();
  const migratedFiles: string[] = [];
  const skippedFiles: string[] = [];

  if (!fs.existsSync(CONFIG_DIR)) {
    return { migratedFiles, skippedFiles };
  }

  const candidatePaths: string[] = fs
    .readdirSync(CONFIG_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => path.join(CONFIG_DIR, f));

  const presetsDir = path.join(CONFIG_DIR, "presets");
  if (fs.existsSync(presetsDir)) {
    for (const f of fs.readdirSync(presetsDir).filter((x) => x.endsWith(".json"))) {
      candidatePaths.push(path.join(presetsDir, f));
    }
  }

  for (const filePath of candidatePaths) {
    const file = path.relative(CONFIG_DIR, filePath);
    try {
      const raw = fs.readFileSync(filePath, "utf-8");
      const parsed = JSON.parse(raw);
      const fr = parsed?.fieldRenderers;
      if (fr && (fr.aliChatAndAlts || fr.exampleMessagesAndAlts?.aliChatRule !== undefined)) {
        const legacy = fr.aliChatAndAlts || {};
        const current = fr.exampleMessagesAndAlts || {};
        const resolvedExampleRule =
          (typeof current.exampleMessagesRule === "string" && current.exampleMessagesRule.trim())
            ? current.exampleMessagesRule
            : (legacy.aliChatRule || current.aliChatRule || "");
        const resolvedAltRule =
          (typeof current.altGreetingsRule === "string" && current.altGreetingsRule.trim())
            ? current.altGreetingsRule
            : (legacy.altGreetingsRule || "");
        fr.exampleMessagesAndAlts = {
          guidance:
            (typeof current.guidance === "string" && current.guidance.trim())
              ? current.guidance
              : (legacy.guidance || "Write example messages (<START>) and alternate greetings."),
          exampleMessagesRule: resolvedExampleRule,
          altGreetingsRule: resolvedAltRule,
        };
        delete fr.exampleMessagesAndAlts.aliChatRule;
        delete fr.aliChatAndAlts;

        fs.writeFileSync(filePath, JSON.stringify(parsed, null, 2), "utf-8");
        migratedFiles.push(file);
      } else {
        skippedFiles.push(file);
      }
    } catch {
      skippedFiles.push(file);
    }
  }

  if (migratedFiles.length > 0) {
    loadActiveConfig();
  }

  return { migratedFiles, skippedFiles };
}

export function getImageGenerationConfig(provider?: ProviderConfig): ImageGenerationConfig {
  const active = getEffectivePromptConfig(provider);
  const defaultCfg = readJsonFile<PromptTemplateConfig>(DEFAULT_CONFIG_PATH);
  const baseConfig: ImageGenerationConfig = defaultCfg?.imageGeneration || DEFAULT_IMAGE_GENERATION_CONFIG;
  if (active.imageGeneration?.models) {
    return {
      ...baseConfig,
      ...active.imageGeneration,
      models: {
        ...baseConfig.models,
        ...active.imageGeneration.models,
      },
    };
  }
  return baseConfig;
}

// =========================================================================
// Effective Dynamic Subsystem Prompt Getters
// =========================================================================

export function getEffectiveUncensoredPrompt(provider?: ProviderConfig): string {
  const active = getEffectivePromptConfig(provider);
  if (active.uncensoredSystemPrompt && active.uncensoredSystemPrompt.trim()) {
    return active.uncensoredSystemPrompt.trim();
  }
  const defaultCfg = readJsonFile<PromptTemplateConfig>(DEFAULT_CONFIG_PATH);
  return defaultCfg?.uncensoredSystemPrompt?.trim() || active.systemPrompt?.trim() || "";
}

export function getEffectiveGovernanceContracts(provider?: ProviderConfig): GovernanceContractsConfig {
  const active = getEffectivePromptConfig(provider);
  const defaultCfg = readJsonFile<PromptTemplateConfig>(DEFAULT_CONFIG_PATH);
  return {
    ...(defaultCfg?.governanceContracts || {}),
    ...(active.governanceContracts || {}),
  };
}

export function getEffectiveAgentSystemPrompt(format: "native" | "xml" = "native", provider?: ProviderConfig): string {
  const active = getEffectivePromptConfig(provider);
  const defaultCfg = readJsonFile<PromptTemplateConfig>(DEFAULT_CONFIG_PATH);
  const uncensored = getEffectiveUncensoredPrompt(provider);

  const harnessCfg: AgentHarnessConfig = {
    ...(defaultCfg?.agentHarness || {}),
    ...(active.agentHarness || {}),
  };

  const baseTemplate = harnessCfg.systemPromptBase || "";
  const specificTemplate = format === "xml" ? harnessCfg.systemPromptXml : harnessCfg.systemPromptNative;

  if (baseTemplate && specificTemplate) {
    return `${uncensored}\n${baseTemplate}\n\n${specificTemplate}`;
  }
  return specificTemplate || baseTemplate || uncensored;
}

export function getEffectiveAgentCompactPrompt(provider?: ProviderConfig): string {
  const active = getEffectivePromptConfig(provider);
  const defaultCfg = readJsonFile<PromptTemplateConfig>(DEFAULT_CONFIG_PATH);
  return (
    active.agentHarness?.compactSummaryPrompt ||
    defaultCfg?.agentHarness?.compactSummaryPrompt ||
    "You are an expert dialogue and character engineering summarizer.\nYour goal is to distill a multi-turn character card engineering conversation into a crystal-clear, dense executive summary.\nKeep it concise, actionable, and structured (under 300 words). Do not include pleasantries."
  );
}

export function getEffectiveEraArchitectPrompt(provider?: ProviderConfig): string {
  const active = getEffectivePromptConfig(provider);
  const defaultCfg = readJsonFile<PromptTemplateConfig>(DEFAULT_CONFIG_PATH);
  const uncensored = getEffectiveUncensoredPrompt(provider);
  const body = active.eraArchitectPrompt || defaultCfg?.eraArchitectPrompt || "";
  return `${uncensored}\n\n${body}`;
}

export function getEffectiveAudioDirectorPrompt(provider?: ProviderConfig): string {
  const active = getEffectivePromptConfig(provider);
  const defaultCfg = readJsonFile<PromptTemplateConfig>(DEFAULT_CONFIG_PATH);
  return active.audioDirectorPrompt || defaultCfg?.audioDirectorPrompt || "";
}

export function getEffectiveStoryArcPrompt(
  isSpark: boolean = false,
  targetActs: number = 3,
  name: string = "",
  provider?: ProviderConfig
): string {
  const active = getEffectivePromptConfig(provider);
  const defaultCfg = readJsonFile<PromptTemplateConfig>(DEFAULT_CONFIG_PATH);
  const arcCfg = active.storyArcPrompt || defaultCfg?.storyArcPrompt;
  let rawTemplate = "";
  if (typeof arcCfg === "string") {
    rawTemplate = arcCfg;
  } else if (arcCfg && typeof arcCfg === "object") {
    rawTemplate = isSpark ? (arcCfg.spark || "") : (arcCfg.standard || "");
  }
  if (!rawTemplate) {
    rawTemplate = `You are an elite narrative designer and creative writer designing a compelling ${targetActs}-Act story arc trajectory for a new roleplay character (${name}) and {{user}}.`;
  }
  return rawTemplate.replace(/\$\{targetActs\}/g, String(targetActs)).replace(/\$\{name\}/g, name);
}

export function getEffectiveVisionPrompts(provider?: ProviderConfig): VisionPromptsConfig {
  const active = getEffectivePromptConfig(provider);
  const defaultCfg = readJsonFile<PromptTemplateConfig>(DEFAULT_CONFIG_PATH);
  return {
    ...(defaultCfg?.visionPrompts || {}),
    ...(active.visionPrompts || {}),
  };
}

export function getEffectiveEnhancerPrompts(provider?: ProviderConfig): EnhancerPromptsConfig {
  const active = getEffectivePromptConfig(provider);
  const defaultCfg = readJsonFile<PromptTemplateConfig>(DEFAULT_CONFIG_PATH);
  return {
    ...(defaultCfg?.enhancerPrompts || {}),
    ...(active.enhancerPrompts || {}),
  };
}

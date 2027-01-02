import type { ProviderConfig } from "../../types/provider";
import type { RoleplayCharacter } from "../../types/character";
import type { EnhanceOptions } from "../../types/harness";
import { buildFallbackSpineFromCharacter, type AuthoringSpine } from "../generator/spine";
import { renderScenarioField, renderGreetings, type RenderedGreetings } from "../generator/field-renderer";

/**
 * Revamps the Scenario (independently) and regenerates ALL greetings
 * (index 0 -> first_mes, index 1+ -> alternate_greetings) through the
 * single unified renderGreetings path.
 */
export async function punchUpGreetingsAndAlts(
  char: RoleplayCharacter,
  provider: ProviderConfig,
  customThemes?: string[],
  options?: EnhanceOptions
): Promise<{
  scenario: string;
  first_mes: string;
  alternate_greetings: string[];
  greetings: string[];
}> {
  const spine = buildFallbackSpineFromCharacter(char);
  const creationInputs = (char.extensions as Record<string, any>)?.["chargenui:creationInputs"] as any;
  const storyArc = options?.storyArcOverride ?? creationInputs?.storyArc;
  const minAltGreetings = options?.minAltGreetings ?? 3;

  const scenario = await renderScenarioField(spine, provider, "single", storyArc, 4096, {
    scenarioPrompt: options?.scenarioPrompt,
    steeringInstructions: options?.steeringInstructions,
    retrievedLore: options?.retrievedLore,
  });

  const greetingsResult = await renderGreetings({
    spine,
    provider,
    botMode: "single",
    storyArc,
    minAltGreetings,
    steeringInstructions: options?.steeringInstructions,
    themes: (customThemes || []).filter((t) => Boolean(t && t.trim())),
    retrievedLore: options?.retrievedLore,
    images: options?.images,
    imageSendMode: options?.imageSendMode,
    actImages: options?.actImages,
  });

  return {
    scenario,
    ...greetingsResult,
  };
}

/**
 * Regenerates ALL greetings (index 0 -> first_mes, index 1+ -> alternate_greetings)
 * from a stored AuthoringSpine and story arc via the single unified renderGreetings path.
 * Decoupled from scenario and mes_example (neither is regenerated or modified).
 */
export async function regenerateGreetingsWithSpine(
  _char: RoleplayCharacter,
  spine: AuthoringSpine,
  provider: ProviderConfig,
  storyArc?: string,
  minAltGreetings: number = 3,
  options?: {
    steeringInstructions?: string;
    retrievedLore?: string;
    images?: string[];
    imageSendMode?: "off" | "on" | "fragmented";
    actImages?: Record<number, string[]>;
  }
): Promise<RenderedGreetings> {
  return renderGreetings({
    spine,
    provider,
    botMode: "single",
    storyArc,
    minAltGreetings,
    steeringInstructions: options?.steeringInstructions,
    retrievedLore: options?.retrievedLore,
    images: options?.images,
    imageSendMode: options?.imageSendMode,
    actImages: options?.actImages,
  });
}

/**
 * Regenerates ALL greetings (index 0 -> first_mes, index 1+ -> alternate_greetings)
 * WITHOUT a stored spine, using a fallback spine built from the card plus originalPrompt
 * as steering context. Decoupled from scenario and mes_example.
 */
export async function regenerateGreetingsWithoutSpine(
  char: RoleplayCharacter,
  provider: ProviderConfig,
  originalPrompt: string,
  storyArc?: string,
  minAltGreetings: number = 3,
  images?: string[],
  options?: {
    steeringInstructions?: string;
    retrievedLore?: string;
    imageSendMode?: "off" | "on" | "fragmented";
    actImages?: Record<number, string[]>;
  }
): Promise<RenderedGreetings> {
  const spine = buildFallbackSpineFromCharacter(char);
  const combinedSteering = [
    originalPrompt?.trim() ? `ORIGINAL CHARACTER PROMPT:\n${originalPrompt.trim()}` : "",
    options?.steeringInstructions?.trim() || "",
  ]
    .filter(Boolean)
    .join("\n\n");

  return renderGreetings({
    spine,
    provider,
    botMode: "single",
    storyArc,
    minAltGreetings,
    steeringInstructions: combinedSteering || undefined,
    retrievedLore: options?.retrievedLore,
    images,
    imageSendMode: options?.imageSendMode,
    actImages: options?.actImages,
  });
}

/**
 * Improves Scenario (independently) and ALL greetings (first_mes + alternate_greetings)
 * by passing existing drafts through the single unified renderGreetings path.
 */
export async function improveGreetings(
  char: RoleplayCharacter,
  provider: ProviderConfig,
  storyArc?: string,
  steeringInstructions?: string,
  minAltGreetings?: number,
  retrievedLore?: string,
  options?: {
    images?: string[];
    imageSendMode?: "off" | "on" | "fragmented";
    actImages?: Record<number, string[]>;
  }
): Promise<{
  scenario: string;
  first_mes: string;
  alternate_greetings: string[];
  greetings: string[];
}> {
  const spine = buildFallbackSpineFromCharacter(char);
  const existingAlts = Array.isArray(char.alternate_greetings) ? char.alternate_greetings : [];
  const existingDrafts = [char.first_mes || "", ...existingAlts];
  const targetAltCount =
    minAltGreetings !== undefined
      ? Math.max(0, Math.floor(minAltGreetings))
      : existingAlts.length > 0
      ? existingAlts.length
      : 3;

  const scenario = await renderScenarioField(spine, provider, "single", storyArc, 4096, {
    steeringInstructions,
    retrievedLore,
  });

  const greetingsResult = await renderGreetings({
    spine,
    provider,
    botMode: "single",
    storyArc,
    minAltGreetings: targetAltCount,
    steeringInstructions,
    existingDrafts,
    retrievedLore,
    images: options?.images,
    imageSendMode: options?.imageSendMode,
    actImages: options?.actImages,
  });

  return {
    scenario,
    ...greetingsResult,
  };
}

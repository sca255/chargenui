import { describe, it, expect, beforeEach, mock } from "bun:test";
import type { AuthoringSpine } from "./spine";
import type { ProviderConfig } from "../../types/provider";
import type { RoleplayCharacter } from "../../types/character";

const calls: { messages: any[]; opts?: any }[] = [];
let nextResponses: any[] = [];

mock.module("../config/prompt-config", () => ({
  getEffectivePromptConfig: () => ({
    id: "test",
    name: "Test Profile",
    description: "Test",
    systemPrompt: "TEST_SYSTEM",
    spineSynthesis: { systemDirective: "", instructions: "", schemaInstructions: "" },
    fieldRenderers: {
      description: { proseGuidance: "" },
      personality: { guidance: "" },
      scenarioAndFirstMes: { scenarioRule: "TEST_SCENARIO_RULE", firstMesRule: "TEST_GREETING_RULE" },
      exampleMessagesAndAlts: {
        guidance: "",
        exampleMessagesRule: "TEST_EXAMPLE_RULE",
        altGreetingsRule: "",
      },
    },
  }),
  getActivePromptConfig: () => ({
    id: "test",
    name: "Test Profile",
    description: "Test",
    systemPrompt: "TEST_SYSTEM",
  }),
}));

mock.module("../llm/provider-router", () => ({
  routeLLMJson: async (_provider: ProviderConfig, messages: any[], opts?: any) => {
    calls.push({ messages, opts });
    const next = nextResponses.shift();
    if (typeof next === "function") return next(messages, opts);
    return next;
  },
  routeLLMCompletion: async (_provider: ProviderConfig, messages: any[], opts?: any) => {
    calls.push({ messages, opts });
    return "";
  },
}));

const { parseStoryArcBeats, renderScenarioField, renderGreetings, renderExampleMessagesField } =
  await import("./field-renderer");
const { processEnhanceRequest } = await import("../enhancer/index");

const provider: ProviderConfig = {
  type: "llamacpp",
  model: "test-model",
  baseUrl: "http://127.0.0.1:8080/v1",
};

const spine: AuthoringSpine = {
  name: "Kaelen",
  tags: ["noir"],
  archetype: "Weary Inquisitor",
  central_contradiction: "Duty vs mercy",
  values: ["truth"],
  experiences: ["burnt bridge"],
  reaction_gradient: { wont: "betray", craves: "peace", neutral: "wait", will: "protect", trust_gate: "honesty" },
  triggers: ["lies"],
  form: "Tall, scarred",
  voice: { cadence: "clipped", dialect_register: "plain", signature_lexicon: [], forbidden_words: [], quirks: [] },
  stance_toward_user: "guarded",
  intents: { super_objective: "survive", obstacle: "guilt", strategy: "test {{user}}" },
  scene_frame: { setting: "rainy archive", atmosphere: "tense", scene_objective: "find the key" },
};

const storyArc = `Act 1: The Amber Vault
Kaelen confronts {{user}} over the stolen cipher key.
Act 2: Fractured Truce
Alarms seal the archive; they must cooperate to escape.
Act 3: Dawn Ledger
Kaelen reveals who forged the arrest warrant.
Act 4: Ashes on the Pier
One final bargain before the ferry departs.`;

beforeEach(() => {
  calls.length = 0;
  nextResponses = [];
});

describe("parseStoryArcBeats", () => {
  it("extracts numbered Act beats and ignores incidental prose mentions", () => {
    const beats = parseStoryArcBeats(storyArc);
    expect(beats.length).toBe(4);
    expect(beats[0].label).toBe("Act 1: The Amber Vault");
    expect(beats[0].description).toContain("stolen cipher key");
    expect(beats[3].label).toBe("Act 4: Ashes on the Pier");

    const proseOnly = "They must act 2 times faster before dawn.";
    expect(parseStoryArcBeats(proseOnly)).toEqual([]);
  });
});

describe("decoupled scenario & example messages", () => {
  it("renderScenarioField makes 1 standalone call with no greeting generation", async () => {
    nextResponses = [{ scenario: "Rain drums on the skylight. Scene-objective: interrogate {{user}}." }];
    const scenario = await renderScenarioField(spine, provider, "single", storyArc);

    expect(calls.length).toBe(1);
    expect(scenario).toContain("Scene-objective:");
    expect(calls[0].messages[1].content).toContain("TEST_SCENARIO_RULE");
    expect(calls[0].messages[1].content).not.toContain('"greeting":');
  });

  it("renderExampleMessagesField makes 1 standalone call with no greeting generation", async () => {
    nextResponses = [{ mes_example: '<START>\n{{user}}: Hi\nKaelen: "State your business."' }];
    const ex = await renderExampleMessagesField(spine, provider, "single");

    expect(calls.length).toBe(1);
    expect(ex).toContain("{{char}}:");
    expect(calls[0].messages[1].content).toContain("TEST_EXAMPLE_RULE");
  });
});

describe("unified renderGreetings", () => {
  it("generates all greetings via one identical code path guided by the story arc", async () => {
    nextResponses = [
      { greeting: "Greeting one. 'Wait.'" },
      { greeting: "Greeting two. 'Move.'" },
      { greeting: "Greeting three. 'Look.'" },
      { greeting: "Greeting four. 'Choose.'" },
    ];

    const res = await renderGreetings({
      spine,
      provider,
      storyArc,
      minAltGreetings: 2, // arc has 4 acts, so total = max(1+2, 4) = 4
    });

    expect(calls.length).toBe(4);
    expect(res.greetings.length).toBe(4);
    expect(res.first_mes).toBe('Greeting one. "Wait."');
    expect(res.alternate_greetings).toEqual([
      'Greeting two. "Move."',
      'Greeting three. "Look."',
      'Greeting four. "Choose."',
    ]);

    // Every slot uses the same greeting prompt without scenarioContext coupling
    for (let i = 0; i < 4; i++) {
      const userPrompt: string = calls[i].messages[1].content;
      expect(userPrompt).toContain(`opening greeting ${i + 1} of 4`);
      expect(userPrompt).toContain("ASSIGNED BEAT");
      expect(userPrompt).toContain("TEST_GREETING_RULE");
      expect(userPrompt).not.toContain("Current Scenario Frame:");
    }

    // Slot 2 sees Greeting 1 (first_mes) in PREVIOUS GREETINGS
    expect(calls[1].messages[1].content).toContain("[Greeting 1]: Greeting one.");
    // Slot 4 sees Greetings 1-3
    expect(calls[3].messages[1].content).toContain("[Greeting 1]: Greeting one.");
    expect(calls[3].messages[1].content).toContain("[Greeting 3]: Greeting three.");
  });

  it("retries only an empty slot instead of discarding earlier greetings", async () => {
    nextResponses = [
      { greeting: "First scene." },
      { greeting: "   " },
      { greeting: "Second scene after retry." },
    ];

    const res = await renderGreetings({ spine, provider, minAltGreetings: 1 });
    expect(calls.length).toBe(3);
    expect(res.first_mes).toBe("First scene.");
    expect(res.alternate_greetings).toEqual(["Second scene after retry."]);
  });

  it("maps per-act images into each greeting slot and respects fragmented mode", async () => {
    const img1 = "data:image/png;base64,ONE";
    const img2 = "data:image/png;base64,TWO";
    const img3 = "data:image/png;base64,THREE";
    const arcWithImgs = `Act 1: Vault [Images: 1, 3]
First beat.
Act 2: Bridge [Image 2]
Second beat.`;

    nextResponses = [
      { greeting: "Scene 1." },
      { greeting: "Scene 2." },
    ];

    await renderGreetings({
      spine,
      provider,
      storyArc: arcWithImgs,
      minAltGreetings: 1,
      images: [img1, img2, img3],
      imageSendMode: "on",
    });

    const firstImgs = calls[0].messages[1].content
      .filter((p: any) => p.type === "image_url")
      .map((p: any) => p.image_url.url);
    const secondImgs = calls[1].messages[1].content
      .filter((p: any) => p.type === "image_url")
      .map((p: any) => p.image_url.url);
    expect(firstImgs).toEqual([img1, img3]);
    expect(secondImgs).toEqual([img2]);
  });
});

describe("regenerate_with_spine integration", () => {
  it("regenerates first_mes and alternate_greetings without touching scenario or mes_example and forwards steering", async () => {
    nextResponses = [
      { greeting: "New Act 1 opening." },
      { greeting: "New Act 2 opening." },
      { greeting: "New Act 3 opening." },
      { greeting: "New Act 4 opening." },
    ];

    const char: RoleplayCharacter = {
      id: "c1",
      name: "Kaelen",
      description: "Desc",
      personality: "Pers",
      scenario: "EXISTING_SCENARIO",
      first_mes: "OLD_FIRST",
      mes_example: "EXISTING_EXAMPLES",
      alternate_greetings: ["OLD_ALT"],
      system_prompt: "",
      post_history_instructions: "",
      creator_notes: "",
      tags: [],
      extensions: {
        "chargenui:authoringSpine": spine,
        "chargenui:creationInputs": { storyArc, minAltGreetings: 3 },
      },
    };

    const result = await processEnhanceRequest({
      character: char,
      mode: "regenerate_with_spine",
      provider,
      options: { steeringInstructions: "STEER_TEST_TOKEN" },
    });

    // Exactly 4 calls: 1 per greeting (no scenario call, no mes_example call)
    expect(calls.length).toBe(4);
    expect(calls[0].messages[1].content).toContain("STEER_TEST_TOKEN");
    expect(result.character.scenario).toBe("EXISTING_SCENARIO");
    expect(result.character.mes_example).toBe("EXISTING_EXAMPLES");
    expect(result.character.first_mes).toBe("New Act 1 opening.");
    expect(result.character.alternate_greetings).toEqual([
      "New Act 2 opening.",
      "New Act 3 opening.",
      "New Act 4 opening.",
    ]);
  });
});

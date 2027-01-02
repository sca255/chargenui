import { describe, it, expect, beforeEach, mock } from "bun:test";
import type { ProviderConfig } from "../../types/provider";

const calls: { messages: any[]; opts?: any }[] = [];
let mockReply = "";
let replyQueue: string[] = [];

mock.module("../config/prompt-config", () => ({
  getEffectiveStoryArcPrompt: () => "PROFILE_FIXED_ACT_PROMPT",
}));

mock.module("../llm/provider-router", () => ({
  routeLLMCompletion: async (_provider: ProviderConfig, messages: any[], opts?: any) => {
    calls.push({ messages, opts });
    return replyQueue.length > 0 ? replyQueue.shift()! : mockReply;
  },
}));

const { generateStoryArc } = await import("./story-arc-generator");
const { parseStoryArcActs } = await import("./story-arc-parser");
const { agentRoutes } = await import("../../routes/agent");

const provider: ProviderConfig = {
  type: "llamacpp",
  model: "test-vision",
  baseUrl: "http://127.0.0.1:8080/v1",
};

const sampleImg = "data:image/png;base64,iVBORw0KGgo=";
const makeImg = (n: number) => `data:image/png;base64,IMG_${n}`;

beforeEach(() => {
  calls.length = 0;
  mockReply = "";
  replyQueue = [];
});

describe("generateStoryArc image-only mode", () => {
  it("throws if no valid data:image/ URL is supplied", async () => {
    await expect(
      generateStoryArc({ imageOnly: true, images: [], provider })
    ).rejects.toThrow("Image-only story arc mode requires at least one valid attached image.");
    expect(calls.length).toBe(0);
  });

  it("ignores text profile, hints, era, and minActs and allows any number of acts", async () => {
    mockReply = [
      "Act 1: Wet Pavement",
      "A figure waits under neon rain.",
      "Act 2: Broken Seal",
      "The wax letter falls open.",
      "Act 3: Lantern Chase",
      "Shadows race across the rooftops.",
      "Act 4: Quiet Pier",
      "Two silhouettes trade silence.",
      "Act 5: Morning Ash",
      "Only a brass key remains on the sill.",
    ].join("\n");

    const res = await generateStoryArc({
      character: {
        id: "c1",
        name: "SHOULD_NOT_APPEAR",
        description: "SECRET_DESC",
        personality: "SECRET_PERS",
        scenario: "SECRET_SCENARIO",
        first_mes: "SECRET_FIRST",
        mes_example: "",
        alternate_greetings: [],
        system_prompt: "",
        post_history_instructions: "",
        creator_notes: "",
        tags: [],
      },
      roughStoryHint: "SECRET_HINT",
      eraPromptSnippet: "SECRET_ERA",
      minActs: 2,
      imageOnly: true,
      images: [sampleImg],
      provider,
    });

    expect(calls.length).toBe(1);
    const [sysMsg, userMsg] = calls[0].messages;
    expect(sysMsg.content).toContain("NO minimum and NO maximum");
    expect(sysMsg.content).not.toContain("PROFILE_FIXED_ACT_PROMPT");

    expect(Array.isArray(userMsg.content)).toBe(true);
    const textPart = userMsg.content.find((p: any) => p.type === "text")?.text || "";
    const imgParts = userMsg.content.filter((p: any) => p.type === "image_url");
    expect(imgParts.length).toBe(1);
    expect(imgParts[0].image_url.url).toBe(sampleImg);

    expect(textPart).not.toContain("SHOULD_NOT_APPEAR");
    expect(textPart).not.toContain("SECRET_DESC");
    expect(textPart).not.toContain("SECRET_HINT");
    expect(textPart).not.toContain("SECRET_ERA");
    expect(calls[0].opts?.maxTokens).toBe(16384);
    expect(res.imageCount).toBe(1);
    expect(res.acts.length).toBe(5);
    expect(res.acts[4]).toEqual({
      act: 5,
      title: "Morning Ash",
      description: "Only a brass key remains on the sill.",
    });
  });

  it("sends more than 6 images with no hard cap and tags image numbers", async () => {
    const eightImages = Array.from({ length: 8 }, (_, i) => makeImg(i + 1));
    mockReply = "Act 1: Arrival [Images: 1, 8]\nFrom shore to tower.";

    const res = await generateStoryArc({
      imageOnly: true,
      imageSendMode: "on",
      images: eightImages,
      provider,
    });

    expect(calls.length).toBe(1);
    const imgParts = calls[0].messages[1].content.filter((p: any) => p.type === "image_url");
    expect(imgParts.length).toBe(8);
    expect(res.imageCount).toBe(8);
    expect(res.acts[0].imageIndices).toEqual([0, 7]);
  });

  it("fragments images into sequential batches and remaps image indices globally", async () => {
    const fiveImages = Array.from({ length: 5 }, (_, i) => makeImg(i + 1));
    replyQueue = [
      "Act 1: Gate [Images: 1]\nFirst beat.\nAct 2: Bridge [Images: 2]\nSecond beat.",
      "Act 3: Hall [Images: 1, 2]\nThird beat.",
      "Act 4: Dawn [Images: 1]\nFinal beat.",
    ];

    const res = await generateStoryArc({
      imageOnly: true,
      imageSendMode: "fragmented",
      fragmentSize: 2,
      images: fiveImages,
      provider,
    });

    expect(calls.length).toBe(3);
    expect(res.fragmentedBatches).toBe(3);
    expect(res.imageCount).toBe(5);
    expect(res.acts.map((a) => a.act)).toEqual([1, 2, 3, 4]);
    expect(res.acts[0].imageIndices).toEqual([0]);
    expect(res.acts[1].imageIndices).toEqual([1]);
    expect(res.acts[2].imageIndices).toEqual([2, 3]);
    expect(res.acts[3].imageIndices).toEqual([4]);
  });

  it("flags likely truncation with a warning", async () => {
    mockReply = "Act 1: Cut Off\n" + "Word ".repeat(240) + "trailing fragment without punctuation";
    const res = await generateStoryArc({
      imageOnly: true,
      images: [sampleImg],
      provider,
    });
    expect(res.truncated).toBe(true);
    expect(res.warning).toBeDefined();
  });

  it("parses diverse LLM formats dynamically (JSON, Roman numerals, headers, numbered lists)", () => {
    const jsonActs = parseStoryArcActs(
      '```json\n{"acts":[{"title":"Opening","description":"Starts here.","images":[1,3]}]}\n```'
    );
    expect(jsonActs).toEqual([
      { act: 1, title: "Opening", description: "Starts here.", imageIndices: [0, 2] },
    ]);

    const romanActs = parseStoryArcActs(
      "### **Act II:** Mirror Room [Image 2]\nTension spikes.\n### **Act III** — Collapse\nGlass breaks."
    );
    expect(romanActs.length).toBe(2);
    expect(romanActs[0]).toEqual({
      act: 2,
      title: "Mirror Room",
      description: "Tension spikes.",
      imageIndices: [1],
    });
    expect(romanActs[1].act).toBe(3);

    const listActs = parseStoryArcActs(
      "1. **First Glance**: Eye contact across the rain.\n2. **Second Turn** — A blade drops."
    );
    expect(listActs.length).toBe(2);
    expect(listActs[0].title).toBe("First Glance");
    expect(listActs[1].title).toBe("Second Turn");

    const plainProse = parseStoryArcActs("A single plain paragraph without structured act headings.");
    expect(plainProse).toEqual([]);
  });

  it("route allows missing character in image-only mode and returns 400 without images", async () => {
    const route = agentRoutes.find((r) => r.path === "/api/story-arc/generate")!;
    const badRes = await route.handler(
      new Request("http://localhost/api/story-arc/generate", {
        method: "POST",
        body: JSON.stringify({ imageOnly: true, images: [], provider }),
      })
    );
    expect(badRes.status).toBe(400);

    mockReply = "Act 1: First Glimpse\nVisual opening beat.";
    const okRes = await route.handler(
      new Request("http://localhost/api/story-arc/generate", {
        method: "POST",
        body: JSON.stringify({ mode: "image_only", images: [sampleImg], provider }),
      })
    );
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as any;
    expect(body.acts.length).toBe(1);
  });
});

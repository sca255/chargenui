// Application State
export const state = {
  character: {
    id: "",
    name: "",
    avatar: null,
    tags: [],
    description: "",
    personality: "",
    scenario: "",
    first_mes: "",
    mes_example: "",
    alternate_greetings: [],
    system_prompt: "",
    post_history_instructions: "",
    creator_notes: "",
    character_book: {
      name: "",
      entries: []
    }
  },

  provider: {
    type: "none",
    apiKey: "",
    disableReasoning: true,
    baseUrl: "",
    model: "",
    temperature: 0.85
  },

  visionImageBase64: null,
  visionImages: [],
  imageSendMode: (() => {
    const raw = localStorage.getItem("cg_send_gallery_images_to_ai");
    if (raw === "fragmented" || raw === "on" || raw === "off") return raw;
    if (raw === "true") return "on";
    return "off";
  })(),
  sendGalleryImagesToAi: (() => {
    const raw = localStorage.getItem("cg_send_gallery_images_to_ai");
    return raw === "on" || raw === "fragmented" || raw === "true";
  })(),
  storyArcImages: [],
  storyArcActImages: {},
  envKeys: {},
  selectedThemes: [],

  // Card Library & Deck State
  savedCards: [],
  activeCardId: null,

  // Revision History & Diff State
  history: [],
  selectedDiffIndex: 0,
  selectedDiffField: "description",

  // Scenario Matrix State
  scenarioMatrix: null,

  // Weaver Guided Interview State
  weaverInterview: null,

  // Bot Generation Mode: "single" | "multi_character" | "rpg_world"
  botMode: "single",

  // Agent Mode State
  agentChatHistory: [],
  agentPinnedRules: [],

  // Enhancer Web Search & Lore Cache
  enhanceRetrievedLore: null,
  enhanceRetrievedLoreQuery: null,

  // Image Prompt Queue State
  imageQueue: [],
  pendingImg2ImgQueue: JSON.parse(localStorage.getItem("chargen_pending_img2img_queue") || "[]"),
  lastGeneratedImagePrompt: null,
  imageConfig: {
    defaultTargetModel: "flux",
    defaultArtStyle: "anime",
    defaultNegativePrompt: "worst quality, low quality, score_1, score_2, score_3, blurry, jpeg artifacts, sepia, bad anatomy, deformed limbs,",
    img2imgMode: false,
  },

  // Decision Model (Clef / Jev) Config
  decisionConfig: {
    provider: "disabled",
    endpoint: "",
    apiKey: "",
    modelName: "",
    fallbackAction: "llm", // "llm" | "cancel_step" | "pass_through"
  },

  // Historical & Fantasy Eras State
  eras: [],
  selectedEra: null,
  eraCategoryFilter: "All",
  eraRegionFilter: "All",
  eraSearchQuery: "",
};

import { apiPost } from "../core/api.js";

export const $ = (id) => document.getElementById(id);

export const appState = {
  cardId: null,
  avatarBase64: null,
  selectedEraId: null,
  weaverQuestions: [],
  weaverAnswers: {},
  character: {
    name: "", description: "", personality: "", scenario: "",
    first_mes: "", mes_example: "", alternate_greetings: [],
    tags: [], creator_notes: "", post_history_instructions: "",
  },
  altIndex: 0,
  savedCards: [],
};

export function showStatus(el, msg, type = "") {
  el.textContent = msg;
  el.className = "status-box show " + type;
}

export async function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] || "");
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

export function renderAltGreeting() {
  const alts = appState.character.alternate_greetings;
  if (!alts.length) {
    $("alt-counter").textContent = "0 / 0";
    $("c-alt-mes").value = "";
    return;
  }
  appState.altIndex = Math.max(0, Math.min(appState.altIndex, alts.length - 1));
  $("alt-counter").textContent = `${appState.altIndex + 1} / ${alts.length}`;
  $("c-alt-mes").value = alts[appState.altIndex] || "";
}

export function syncCardToUI() {
  const c = appState.character;
  $("active-card-sub").textContent = c.name ? `${c.name}${appState.cardId ? " (Saved)" : " (Draft)"}` : "No card loaded";
  const av = $("header-avatar");
  if (appState.avatarBase64) {
    av.src = appState.avatarBase64.startsWith("data:") ? appState.avatarBase64 : `data:image/png;base64,${appState.avatarBase64}`;
    av.classList.add("show");
  } else if (appState.cardId) {
    av.src = `/api/cards/${appState.cardId}/avatar`;
    av.classList.add("show");
    av.onerror = () => av.classList.remove("show");
  } else {
    av.classList.remove("show");
  }

  $("c-name").value = c.name;
  $("c-desc").value = c.description;
  $("c-pers").value = c.personality;
  $("c-scen").value = c.scenario;
  $("c-tags").value = (c.tags || []).join(", ");
  $("c-phi").value = c.post_history_instructions;
  $("c-notes").value = c.creator_notes;
  $("c-examples").value = c.mes_example;
  $("c-first-mes").value = c.first_mes;
  renderAltGreeting();
}

export function applyCharacter(c, id = null, avatarBase64 = null) {
  if (id !== undefined) appState.cardId = id;
  if (avatarBase64 !== undefined) appState.avatarBase64 = avatarBase64;
  appState.character = {
    name: c.name || "",
    description: c.description || "",
    personality: c.personality || "",
    scenario: c.scenario || "",
    first_mes: c.first_mes || "",
    mes_example: c.mes_example || "",
    alternate_greetings: Array.isArray(c.alternate_greetings) ? [...c.alternate_greetings] : [],
    tags: Array.isArray(c.tags) ? [...c.tags] : [],
    creator_notes: c.creator_notes || "",
    post_history_instructions: c.post_history_instructions || "",
  };
  appState.altIndex = 0;
  syncCardToUI();
}

let autosaveTimer = null;
export function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    if (!appState.character.name && !appState.character.description) return;
    apiPost("/api/cards/autosave", {
      character: appState.character,
      avatarBase64: appState.avatarBase64,
    }).catch(() => {});
  }, 1500);
}

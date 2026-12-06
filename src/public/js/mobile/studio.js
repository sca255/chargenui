import { apiGet, apiPost } from "../core/api.js";
import { $, appState, showStatus, applyCharacter } from "./state.js";
import { getProviderConfig } from "./settings.js";

export function initStudio() {
  $("btn-agent-modify").addEventListener("click", async () => {
    const instruction = $("agent-instruction").value.trim();
    if (!instruction) return showStatus($("agent-status"), "Enter an instruction.", "err");
    showStatus($("agent-status"), "Running Agent Modify…");
    try {
      const res = await apiPost("/api/agent/modify", { character: appState.character, instruction, provider: getProviderConfig() });
      if (res.character) applyCharacter(res.character, appState.cardId, appState.avatarBase64);
      showStatus($("agent-status"), res.summary || "Modification applied.", "ok");
    } catch (err) { showStatus($("agent-status"), err.message, "err"); }
  });

  $("btn-agent-compact").addEventListener("click", async () => {
    showStatus($("agent-status"), "Compacting character…");
    try {
      const res = await apiPost("/api/agent/compact", { character: appState.character, provider: getProviderConfig() });
      if (res.character) applyCharacter(res.character, appState.cardId, appState.avatarBase64);
      showStatus($("agent-status"), "Character compacted.", "ok");
    } catch (err) { showStatus($("agent-status"), err.message, "err"); }
  });

  async function runReimagine(mode) {
    showStatus($("agent-status"), `Running Reimagine (${mode})…`);
    try {
      const res = await apiPost("/api/agent/reimagine", {
        character: appState.character,
        mode,
        instruction: $("agent-instruction").value.trim() || undefined,
        provider: getProviderConfig(),
      });
      if (res.character) applyCharacter(res.character, null, appState.avatarBase64);
      showStatus($("agent-status"), `Reimagine (${mode}) complete!`, "ok");
    } catch (err) { showStatus($("agent-status"), err.message, "err"); }
  }
  $("btn-agent-redesign").addEventListener("click", () => runReimagine("redesign"));
  $("btn-agent-inspire").addEventListener("click", () => runReimagine("inspire"));

  $("btn-enhance").addEventListener("click", async () => {
    showStatus($("enhance-status"), "Enhancing card…");
    try {
      const res = await apiPost("/api/enhance", { character: appState.character, focus: $("enhance-focus").value.trim() || undefined, provider: getProviderConfig() });
      if (res.character) applyCharacter(res.character, appState.cardId, appState.avatarBase64);
      showStatus($("enhance-status"), "Card enhanced.", "ok");
    } catch (err) { showStatus($("enhance-status"), err.message, "err"); }
  });

  $("btn-incorporate").addEventListener("click", async () => {
    const promptText = $("enhance-focus").value.trim();
    if (!promptText) return showStatus($("enhance-status"), "Enter text to incorporate above.", "err");
    showStatus($("enhance-status"), "Incorporating into card…");
    try {
      const res = await apiPost("/api/incorporate-prompt", { character: appState.character, prompt: promptText, provider: getProviderConfig() });
      if (res.character) applyCharacter(res.character, appState.cardId, appState.avatarBase64);
      showStatus($("enhance-status"), "Incorporated into card.", "ok");
    } catch (err) { showStatus($("enhance-status"), err.message, "err"); }
  });

  $("btn-audit").addEventListener("click", async () => {
    try {
      const res = await apiPost("/api/audit", { character: appState.character });
      showStatus($("enhance-status"), JSON.stringify(res, null, 2), "ok");
    } catch (err) { showStatus($("enhance-status"), err.message, "err"); }
  });

  $("btn-judge").addEventListener("click", async () => {
    showStatus($("enhance-status"), "Running LLM Judge…");
    try {
      const res = await apiPost("/api/character/judge", { character: appState.character, provider: getProviderConfig() });
      showStatus($("enhance-status"), JSON.stringify(res, null, 2), "ok");
    } catch (err) { showStatus($("enhance-status"), err.message, "err"); }
  });

  $("btn-story-arc").addEventListener("click", async () => {
    showStatus($("enhance-status"), "Generating Story Arc…");
    try {
      const res = await apiPost("/api/story-arc/generate", { character: appState.character, provider: getProviderConfig() });
      showStatus($("enhance-status"), res.storyArc || JSON.stringify(res, null, 2), "ok");
    } catch (err) { showStatus($("enhance-status"), err.message, "err"); }
  });

  $("btn-voice-spec").addEventListener("click", async () => {
    showStatus($("enhance-status"), "Generating Voice Spec…");
    try {
      const res = await apiPost("/api/voice/spec", { character: appState.character, provider: getProviderConfig() });
      showStatus($("enhance-status"), JSON.stringify(res, null, 2), "ok");
    } catch (err) { showStatus($("enhance-status"), err.message, "err"); }
  });

  $("btn-scenario-matrix").addEventListener("click", async () => {
    showStatus($("enhance-status"), "Generating Scenario Matrix…");
    try {
      const res = await apiPost("/api/scenario-matrix", { character: appState.character, provider: getProviderConfig() });
      showStatus($("enhance-status"), JSON.stringify(res, null, 2), "ok");
    } catch (err) { showStatus($("enhance-status"), err.message, "err"); }
  });

  $("btn-multiverse-fork").addEventListener("click", async () => {
    const universe = $("enhance-focus").value.trim() || "Cyberpunk Noir";
    showStatus($("enhance-status"), `Forking into "${universe}"…`);
    try {
      const res = await apiPost("/api/multiverse/fork", { character: appState.character, universe, provider: getProviderConfig() });
      if (res.character) applyCharacter(res.character, null, appState.avatarBase64);
      showStatus($("enhance-status"), `Forked into "${universe}".`, "ok");
    } catch (err) { showStatus($("enhance-status"), err.message, "err"); }
  });

  $("btn-refresh-branches").addEventListener("click", async () => {
    if (!appState.cardId) return showStatus($("branches-status"), "Save or load a card first.", "err");
    try {
      const data = await apiGet(`/api/characters/${appState.cardId}/branches`);
      const el = $("branches-list");
      el.innerHTML = "";
      (data.branches || []).forEach((b) => {
        const name = b.name || b;
        const item = document.createElement("div");
        item.className = "list-item";
        item.innerHTML = `<div class="list-item-main"><div class="list-item-title">${name}</div></div>`;
        const btn = document.createElement("button");
        btn.className = "btn sm";
        btn.textContent = "Checkout";
        btn.addEventListener("click", async () => {
          const res = await apiPost(`/api/characters/${appState.cardId}/checkout`, { branch: name });
          if (res.character) applyCharacter(res.character, appState.cardId, appState.avatarBase64);
          showStatus($("branches-status"), `Checked out ${name}.`, "ok");
        });
        const mergeBtn = document.createElement("button");
        mergeBtn.className = "btn sm";
        mergeBtn.textContent = "Merge";
        mergeBtn.addEventListener("click", async () => {
          await apiPost(`/api/characters/${appState.cardId}/merge`, { sourceBranch: name });
          showStatus($("branches-status"), `Merged ${name}.`, "ok");
        });
        item.appendChild(btn);
        item.appendChild(mergeBtn);
        el.appendChild(item);
      });
    } catch (err) { showStatus($("branches-status"), err.message, "err"); }
  });

  $("btn-create-branch").addEventListener("click", async () => {
    if (!appState.cardId) return showStatus($("branches-status"), "Save or load a card first.", "err");
    const name = $("new-branch-name").value.trim();
    if (!name) return;
    try {
      await apiPost(`/api/characters/${appState.cardId}/branches`, { name, character: appState.character });
      $("btn-refresh-branches").click();
      showStatus($("branches-status"), `Created branch ${name}.`, "ok");
    } catch (err) { showStatus($("branches-status"), err.message, "err"); }
  });

  $("btn-view-commits").addEventListener("click", async () => {
    if (!appState.cardId) return showStatus($("branches-status"), "Save or load a card first.", "err");
    try {
      const res = await apiGet(`/api/characters/${appState.cardId}/commits`);
      showStatus($("branches-status"), JSON.stringify(res.commits || res, null, 2), "ok");
    } catch (err) { showStatus($("branches-status"), err.message, "err"); }
  });

  $("btn-view-diff").addEventListener("click", async () => {
    if (!appState.cardId) return showStatus($("branches-status"), "Save or load a card first.", "err");
    try {
      const res = await apiGet(`/api/characters/${appState.cardId}/diff`);
      showStatus($("branches-status"), JSON.stringify(res, null, 2), "ok");
    } catch (err) { showStatus($("branches-status"), err.message, "err"); }
  });

  $("btn-timeline-load").addEventListener("click", async () => {
    if (!appState.cardId) return showStatus($("timeline-status"), "Save or load a card first.", "err");
    try {
      const res = await apiGet(`/api/characters/${appState.cardId}/timeline`);
      showStatus($("timeline-status"), JSON.stringify(res, null, 2), "ok");
    } catch (err) { showStatus($("timeline-status"), err.message, "err"); }
  });

  $("btn-continue-arc").addEventListener("click", async () => {
    showStatus($("timeline-status"), "Continuing story arc…");
    try {
      const url = appState.cardId ? `/api/characters/${appState.cardId}/continue-arc` : "/api/continue-arc";
      const res = await apiPost(url, { character: appState.character, provider: getProviderConfig() });
      showStatus($("timeline-status"), JSON.stringify(res, null, 2), "ok");
    } catch (err) { showStatus($("timeline-status"), err.message, "err"); }
  });
}

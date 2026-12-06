import { apiGet, apiPost, apiDelete } from "../core/api.js";
import { $, appState, showStatus, applyCharacter } from "./state.js";
import { getProviderConfig, getDecisionConfig } from "./settings.js";

async function loadPlugins() {
  try {
    const data = await apiGet("/api/plugins");
    const el = $("plugins-list");
    el.innerHTML = "";
    (data.plugins || []).forEach((pl) => {
      const item = document.createElement("div");
      item.className = "list-item";
      item.innerHTML = `<div class="list-item-main"><div class="list-item-title">${pl.name || pl.id}</div><div class="list-item-sub">${pl.enabled ? "Enabled" : "Disabled"}</div></div>`;
      const btn = document.createElement("button");
      btn.className = "btn sm";
      btn.textContent = pl.enabled ? "Disable" : "Enable";
      btn.addEventListener("click", async () => {
        await apiPost(`/api/plugins/${pl.id}/toggle`, {});
        loadPlugins();
      });
      item.appendChild(btn);
      el.appendChild(item);
    });
  } catch {}
}

export function initMore() {
  loadPlugins();

  $("btn-comfy-status").addEventListener("click", async () => {
    try {
      const res = await apiGet("/api/comfyui/status");
      showStatus($("img-status"), JSON.stringify(res, null, 2), "ok");
    } catch (err) { showStatus($("img-status"), err.message, "err"); }
  });

  $("btn-img-extract").addEventListener("click", async () => {
    showStatus($("img-status"), "Extracting visual tags…");
    try {
      const res = await apiPost("/api/image-prompts/extract-tags", { character: appState.character, provider: getProviderConfig() });
      showStatus($("img-status"), JSON.stringify(res.visualIdentity || res, null, 2), "ok");
    } catch (err) { showStatus($("img-status"), err.message, "err"); }
  });

  $("btn-img-gen").addEventListener("click", async () => {
    showStatus($("img-status"), "Generating image prompt…");
    try {
      const res = await apiPost("/api/image-prompts/generate", {
        character: appState.character,
        sceneDescription: $("img-scene-desc").value.trim() || undefined,
        provider: getProviderConfig(),
      });
      showStatus($("img-status"), JSON.stringify(res.result || res, null, 2), "ok");
    } catch (err) { showStatus($("img-status"), err.message, "err"); }
  });

  $("btn-img-requeue-check").addEventListener("click", async () => {
    try {
      const res = await apiPost("/api/image-prompts/smart-requeue-check", {
        character: appState.character,
        decisionConfig: getDecisionConfig(),
        provider: getProviderConfig(),
      });
      showStatus($("img-status"), JSON.stringify(res, null, 2), "ok");
    } catch (err) { showStatus($("img-status"), err.message, "err"); }
  });

  $("btn-gen-assets").addEventListener("click", async () => {
    if (!appState.cardId) return showStatus($("img-status"), "Save or load a card first.", "err");
    showStatus($("img-status"), "Generating card assets…");
    try {
      const res = await apiPost(`/api/characters/${appState.cardId}/generate-assets`, { character: appState.character, provider: getProviderConfig() });
      showStatus($("img-status"), JSON.stringify(res, null, 2), "ok");
    } catch (err) { showStatus($("img-status"), err.message, "err"); }
  });

  $("btn-img-queue-load").addEventListener("click", async () => {
    try {
      const res = await apiGet("/api/image-prompts/queue");
      const el = $("img-queue-list");
      el.innerHTML = "";
      (res.queue || []).forEach((q) => {
        const item = document.createElement("div");
        item.className = "list-item";
        item.innerHTML = `<div class="list-item-main"><div class="list-item-title">${q.characterName || q.id}</div><div class="list-item-sub">${(q.positive || q.prompt || "").slice(0, 80)}</div></div>`;
        const del = document.createElement("button");
        del.className = "btn sm danger";
        del.textContent = "🗑";
        del.addEventListener("click", async () => {
          await apiDelete(`/api/image-prompts/queue/${q.id}`);
          $("btn-img-queue-load").click();
        });
        item.appendChild(del);
        el.appendChild(item);
      });
    } catch (err) { showStatus($("img-status"), err.message, "err"); }
  });

  $("btn-comfy-dispatch").addEventListener("click", async () => {
    showStatus($("img-status"), "Dispatching to ComfyClient…");
    try {
      const res = await apiPost("/api/comfyui/dispatch", { character: appState.character });
      showStatus($("img-status"), JSON.stringify(res, null, 2), "ok");
    } catch (err) { showStatus($("img-status"), err.message, "err"); }
  });

  $("btn-households-load").addEventListener("click", async () => {
    try {
      const res = await apiGet("/api/households");
      const el = $("households-list");
      el.innerHTML = "";
      (res.households || []).forEach((h) => {
        const item = document.createElement("div");
        item.className = "list-item";
        item.innerHTML = `<div class="list-item-main"><div class="list-item-title">${h.name || h.id}</div><div class="list-item-sub">${(h.members || []).length} members</div></div>`;
        const encBtn = document.createElement("button");
        encBtn.className = "btn sm primary";
        encBtn.textContent = "🎭 Encounter";
        encBtn.addEventListener("click", async () => {
          const enc = await apiPost(`/api/households/${h.id}/encounter`, { provider: getProviderConfig() });
          showStatus($("households-status"), JSON.stringify(enc, null, 2), "ok");
        });
        item.appendChild(encBtn);
        el.appendChild(item);
      });
    } catch (err) { showStatus($("households-status"), err.message, "err"); }
  });

  $("btn-household-create").addEventListener("click", async () => {
    const name = $("new-household-name").value.trim();
    if (!name) return;
    try {
      await apiPost("/api/households", { name, members: [] });
      $("new-household-name").value = "";
      $("btn-households-load").click();
    } catch (err) { showStatus($("households-status"), err.message, "err"); }
  });

  $("btn-lore-analyze").addEventListener("click", async () => {
    try {
      const raw = $("lore-input").value.trim();
      const lorebook = raw.startsWith("{") || raw.startsWith("[") ? JSON.parse(raw) : { entries: [{ content: raw }] };
      const res = await apiPost("/api/lorebook/analyze", { lorebook });
      showStatus($("lore-status"), JSON.stringify(res.summary || res, null, 2), "ok");
    } catch (err) { showStatus($("lore-status"), err.message, "err"); }
  });

  $("btn-lore-nodes").addEventListener("click", async () => {
    showStatus($("lore-status"), "Generating lorebook nodes…");
    try {
      const res = await apiPost("/api/lorebook/generate-nodes", {
        character: appState.character,
        context: $("lore-input").value.trim(),
        provider: getProviderConfig(),
      });
      showStatus($("lore-status"), JSON.stringify(res, null, 2), "ok");
    } catch (err) { showStatus($("lore-status"), err.message, "err"); }
  });

  $("btn-lore-companion").addEventListener("click", async () => {
    showStatus($("lore-status"), "Generating companion from lorebook…");
    try {
      const res = await apiPost("/api/lorebook/generate-companion", {
        lorebook: $("lore-input").value.trim(),
        provider: getProviderConfig(),
      });
      if (res.character) applyCharacter(res.character, null, null);
      showStatus($("lore-status"), "Companion generated and loaded into Editor.", "ok");
    } catch (err) { showStatus($("lore-status"), err.message, "err"); }
  });

  $("btn-lore-search").addEventListener("click", async () => {
    const query = $("lore-input").value.trim();
    if (!query) return;
    showStatus($("lore-status"), "Searching lore…");
    try {
      const res = await apiPost("/api/search-lore", { query });
      showStatus($("lore-status"), JSON.stringify(res, null, 2), "ok");
    } catch (err) { showStatus($("lore-status"), err.message, "err"); }
  });

  $("btn-plugins-reload").addEventListener("click", async () => {
    try {
      await apiPost("/api/plugins/reload", {});
      await loadPlugins();
      showStatus($("plugins-status"), "Plugins reloaded.", "ok");
    } catch (err) { showStatus($("plugins-status"), err.message, "err"); }
  });

  $("btn-env-keys").addEventListener("click", async () => {
    try {
      const res = await apiGet("/api/env-keys");
      showStatus($("plugins-status"), JSON.stringify(res, null, 2), "ok");
    } catch (err) { showStatus($("plugins-status"), err.message, "err"); }
  });
}

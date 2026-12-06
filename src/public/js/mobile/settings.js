import { apiGet, apiPost } from "../core/api.js";
import { $, showStatus } from "./state.js";

export function loadSettings() {
  try {
    const llm = JSON.parse(localStorage.getItem("chargen_provider_config") || "{}");
    if (llm.type) $("s-llm-type").value = llm.type;
    if (llm.endpoint) $("s-llm-endpoint").value = llm.endpoint;
    if (llm.apiKey) $("s-llm-key").value = llm.apiKey;
    if (llm.model) $("s-llm-model").value = llm.model;

    const dec = JSON.parse(localStorage.getItem("chargen_decision_config") || "{}");
    if (dec.provider) $("s-dec-provider").value = dec.provider;
    if (dec.endpoint) $("s-dec-endpoint").value = dec.endpoint;
    if (dec.apiKey) $("s-dec-key").value = dec.apiKey;
    if (typeof dec.cacheMaxReuses === "number") $("s-dec-cache").value = String(dec.cacheMaxReuses);
  } catch {}
}

export function getProviderConfig() {
  return {
    type: $("s-llm-type").value,
    endpoint: $("s-llm-endpoint").value.trim(),
    apiKey: $("s-llm-key").value.trim(),
    model: $("s-llm-model").value.trim(),
  };
}

export function getDecisionConfig() {
  const parsed = parseInt($("s-dec-cache").value, 10);
  return {
    provider: $("s-dec-provider").value,
    endpoint: $("s-dec-endpoint").value.trim(),
    apiKey: $("s-dec-key").value.trim(),
    cacheMaxReuses: Number.isFinite(parsed) && parsed >= 0 ? parsed : 2,
  };
}

export async function loadPromptProfiles() {
  try {
    const data = await apiGet("/api/prompts");
    const sel = $("s-prompt-profile");
    sel.innerHTML = (data.profiles || []).map((p) => `<option value="${p.id}">${p.name || p.id}</option>`).join("");
    if (data.activeProfile) sel.value = data.activeProfile;
  } catch {}
}

export function initSettings() {
  loadSettings();
  loadPromptProfiles();

  $("btn-save-settings").addEventListener("click", () => {
    localStorage.setItem("chargen_provider_config", JSON.stringify(getProviderConfig()));
    localStorage.setItem("chargen_decision_config", JSON.stringify(getDecisionConfig()));
    showStatus($("settings-status"), "Settings saved.", "ok");
  });

  $("s-prompt-profile").addEventListener("change", async (e) => {
    try {
      await apiPost("/api/prompts/select", { profileId: e.target.value });
      showStatus($("cache-status"), `Switched profile to ${e.target.value}.`, "ok");
    } catch (err) { showStatus($("cache-status"), err.message, "err"); }
  });

  $("btn-prompt-fork").addEventListener("click", async () => {
    const name = prompt("Name for forked prompt profile:");
    if (!name) return;
    try {
      await apiPost("/api/prompts/fork", { sourceProfileId: $("s-prompt-profile").value, name });
      await loadPromptProfiles();
      showStatus($("cache-status"), `Forked profile "${name}".`, "ok");
    } catch (err) { showStatus($("cache-status"), err.message, "err"); }
  });

  $("btn-prompt-reset").addEventListener("click", async () => {
    try {
      await apiPost("/api/prompts/reset", {});
      await loadPromptProfiles();
      showStatus($("cache-status"), "Reset prompt profile to default.", "ok");
    } catch (err) { showStatus($("cache-status"), err.message, "err"); }
  });

  $("btn-cache-toggle").addEventListener("click", async () => {
    try {
      const res = await apiPost("/api/llm/cache/toggle", {});
      showStatus($("cache-status"), `LLM Cache: ${res.enabled ? "Enabled" : "Disabled"}`, "ok");
    } catch (err) { showStatus($("cache-status"), err.message, "err"); }
  });

  $("btn-cache-clear").addEventListener("click", async () => {
    try {
      await apiPost("/api/llm/cache/clear", {});
      showStatus($("cache-status"), "LLM Cache cleared.", "ok");
    } catch (err) { showStatus($("cache-status"), err.message, "err"); }
  });
}

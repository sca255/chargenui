import { apiGet, apiPost, apiDelete } from "../core/api.js";
import { $, appState, showStatus, fileToBase64, applyCharacter, syncCardToUI, renderAltGreeting, scheduleAutosave } from "./state.js";
import { getProviderConfig } from "./settings.js";

async function exportBinary(endpoint, ext) {
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ character: appState.character, avatarBase64: appState.avatarBase64 }),
    });
    if (!res.ok) throw new Error(`Export failed (${res.status})`);
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${(appState.character.name || "character").replace(/[^a-z0-9_-]+/gi, "_")}.${ext}`;
    a.click();
  } catch (err) { showStatus($("editor-status"), err.message, "err"); }
}

function renderLibraryList(overrideCards = null) {
  const q = $("library-filter").value.trim().toLowerCase();
  const el = $("library-list");
  el.innerHTML = "";
  const cards = overrideCards || appState.savedCards.filter((c) => !q || (c.name || "").toLowerCase().includes(q));
  cards.forEach((c) => {
    const item = document.createElement("div");
    item.className = "list-item";
    item.innerHTML = `<div class="list-item-main"><div class="list-item-title">${c.name || c.id}</div><div class="list-item-sub">${(c.tags || []).slice(0, 4).join(", ")}</div></div>`;
    const loadBtn = document.createElement("button");
    loadBtn.className = "btn sm primary";
    loadBtn.textContent = "Load";
    loadBtn.addEventListener("click", async () => {
      const rec = await apiGet(`/api/cards/${c.id}`);
      applyCharacter(rec.character || rec, rec.id || c.id, rec.avatarBase64 || null);
      $("library-sheet").classList.remove("open");
    });
    const dupBtn = document.createElement("button");
    dupBtn.className = "btn sm";
    dupBtn.textContent = "⧉";
    dupBtn.title = "Duplicate";
    dupBtn.addEventListener("click", async () => {
      await apiPost(`/api/cards/${c.id}/duplicate`, {});
      openLibrary();
    });
    const delBtn = document.createElement("button");
    delBtn.className = "btn sm danger";
    delBtn.textContent = "🗑";
    delBtn.addEventListener("click", async () => {
      await apiDelete(`/api/cards/${c.id}`);
      openLibrary();
    });
    item.appendChild(loadBtn);
    item.appendChild(dupBtn);
    item.appendChild(delBtn);
    el.appendChild(item);
  });
}

async function openLibrary() {
  $("library-sheet").classList.add("open");
  try {
    const data = await apiGet("/api/cards");
    appState.savedCards = data.cards || [];
    renderLibraryList();
  } catch (err) { $("library-list").innerHTML = `<div style="color:var(--danger);">${err.message}</div>`; }
}

export function initEditorAndLibrary() {
  [
    ["c-name", "name"], ["c-desc", "description"], ["c-pers", "personality"],
    ["c-scen", "scenario"], ["c-phi", "post_history_instructions"],
    ["c-notes", "creator_notes"], ["c-examples", "mes_example"], ["c-first-mes", "first_mes"],
  ].forEach(([id, key]) => {
    $(id).addEventListener("input", (e) => {
      appState.character[key] = e.target.value;
      if (key === "name") $("active-card-sub").textContent = e.target.value || "Draft";
      scheduleAutosave();
    });
  });

  $("c-tags").addEventListener("input", (e) => {
    appState.character.tags = e.target.value.split(",").map((s) => s.trim()).filter(Boolean);
    scheduleAutosave();
  });

  $("c-alt-mes").addEventListener("input", (e) => {
    if (appState.character.alternate_greetings.length) {
      appState.character.alternate_greetings[appState.altIndex] = e.target.value;
      scheduleAutosave();
    }
  });

  $("btn-alt-prev").addEventListener("click", () => { if (appState.altIndex > 0) { appState.altIndex--; renderAltGreeting(); } });
  $("btn-alt-next").addEventListener("click", () => { if (appState.altIndex < appState.character.alternate_greetings.length - 1) { appState.altIndex++; renderAltGreeting(); } });
  $("btn-alt-add").addEventListener("click", () => {
    appState.character.alternate_greetings.push("");
    appState.altIndex = appState.character.alternate_greetings.length - 1;
    renderAltGreeting();
  });
  $("btn-alt-del").addEventListener("click", () => {
    if (!appState.character.alternate_greetings.length) return;
    appState.character.alternate_greetings.splice(appState.altIndex, 1);
    renderAltGreeting();
    scheduleAutosave();
  });

  $("btn-synth-spine").addEventListener("click", async () => {
    showStatus($("spine-status"), "Synthesizing Authoring Spine…");
    try {
      const res = await apiPost("/api/spine/synthesize", {
        character: appState.character,
        provider: getProviderConfig(),
      });
      showStatus($("spine-status"), JSON.stringify(res.spine || res, null, 2), "ok");
    } catch (err) { showStatus($("spine-status"), err.message, "err"); }
  });

  $("avatar-file").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    appState.avatarBase64 = await fileToBase64(file);
    syncCardToUI();
    scheduleAutosave();
  });

  $("import-card-file").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      if (file.name.endsWith(".json")) {
        const raw = JSON.parse(await file.text());
        applyCharacter(raw.data || raw, null, null);
      } else {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/parse-card", { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Import failed");
        applyCharacter(data.character || data.data || data, null, data.avatarBase64 || null);
      }
      showStatus($("editor-status"), `Imported "${appState.character.name}".`, "ok");
    } catch (err) { showStatus($("editor-status"), err.message, "err"); }
  });

  $("btn-export-json").addEventListener("click", () => {
    const payload = { spec: "chara_card_v2", spec_version: "2.0", data: appState.character };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${(appState.character.name || "character").replace(/[^a-z0-9_-]+/gi, "_")}.json`;
    a.click();
  });

  $("btn-export-png").addEventListener("click", () => exportBinary("/api/export-png", "png"));
  $("btn-export-charx").addEventListener("click", () => exportBinary("/api/export-charx", "charx"));

  $("btn-save-card").addEventListener("click", async () => {
    try {
      const meta = await apiPost("/api/cards", {
        id: appState.cardId || undefined,
        character: appState.character,
        avatarBase64: appState.avatarBase64 || undefined,
      });
      appState.cardId = meta.id || appState.cardId;
      syncCardToUI();
      alert(`Saved "${appState.character.name || "Character"}" to library.`);
    } catch (err) { alert("Save failed: " + err.message); }
  });

  $("btn-library-semantic").addEventListener("click", async () => {
    const query = $("library-filter").value.trim();
    if (!query) return renderLibraryList();
    try {
      const res = await apiPost("/api/cards/search-semantic", { query, provider: getProviderConfig() });
      renderLibraryList(res.results || res.cards || []);
    } catch (err) { alert("Semantic search failed: " + err.message); }
  });

  $("btn-open-library").addEventListener("click", openLibrary);
  $("btn-close-library").addEventListener("click", () => $("library-sheet").classList.remove("open"));
  $("library-filter").addEventListener("input", () => renderLibraryList());
}

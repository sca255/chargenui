import { apiGet, apiPost } from "../core/api.js";
import { $, appState, showStatus, fileToBase64, applyCharacter } from "./state.js";
import { getProviderConfig, getDecisionConfig } from "./settings.js";

function renderWeaverQuestions() {
  const container = $("weaver-questions-list");
  if (!appState.weaverQuestions.length) {
    container.innerHTML = `<div style="color:var(--muted); font-size:13px;">No questions loaded.</div>`;
    $("btn-weaver-forge").disabled = true;
    return;
  }
  container.innerHTML = "";
  appState.weaverQuestions.forEach((q, idx) => {
    const box = document.createElement("div");
    box.style.cssText = "padding:10px; border-radius:10px; background:var(--surface-2); border:1px solid var(--border); display:flex; flex-direction:column; gap:8px;";

    const head = document.createElement("div");
    head.style.cssText = "display:flex; justify-content:space-between; align-items:flex-start; gap:8px;";
    const title = document.createElement("div");
    title.style.cssText = "font-size:13px; font-weight:600; flex:1;";
    title.textContent = `${idx + 1}. ${q.question}`;
    head.appendChild(title);

    const rerollBtn = document.createElement("button");
    rerollBtn.type = "button";
    rerollBtn.className = "btn sm";
    rerollBtn.textContent = "🎲";
    rerollBtn.title = "Reroll options";
    rerollBtn.addEventListener("click", async () => {
      try {
        const res = await apiPost("/api/weaver/reroll-options", {
          concept: $("m-concept").value.trim(),
          question: q,
          provider: getProviderConfig(),
        });
        if (Array.isArray(res.options)) q.options = res.options;
        renderWeaverQuestions();
      } catch (err) { showStatus($("weaver-status"), err.message, "err"); }
    });
    head.appendChild(rerollBtn);
    box.appendChild(head);

    const chips = document.createElement("div");
    chips.className = "chip-list";
    (q.options || []).forEach((opt) => {
      const ch = document.createElement("button");
      ch.type = "button";
      ch.className = "chip" + (appState.weaverAnswers[q.id] === opt ? " selected" : "");
      ch.textContent = opt;
      ch.addEventListener("click", () => {
        appState.weaverAnswers[q.id] = opt;
        renderWeaverQuestions();
      });
      chips.appendChild(ch);
    });
    box.appendChild(chips);

    const inpRow = document.createElement("div");
    inpRow.className = "row";
    const inp = document.createElement("input");
    inp.type = "text";
    inp.placeholder = "Or type custom answer...";
    inp.value = appState.weaverAnswers[q.id] || "";
    inp.addEventListener("input", (e) => { appState.weaverAnswers[q.id] = e.target.value; });

    const checkBtn = document.createElement("button");
    checkBtn.type = "button";
    checkBtn.className = "btn sm";
    checkBtn.style.flex = "0 0 auto";
    checkBtn.textContent = "✓ Check";
    checkBtn.addEventListener("click", async () => {
      try {
        const res = await apiPost("/api/weaver/check-answer", {
          question: q.question,
          answer: appState.weaverAnswers[q.id] || "",
          decisionConfig: getDecisionConfig(),
          provider: getProviderConfig(),
        });
        showStatus($("weaver-status"), `Q${idx + 1} Relevance: ${res.relevant ? "On-Topic" : "Off-Topic"} (${res.reason || ""})`, res.relevant ? "ok" : "err");
      } catch (err) { showStatus($("weaver-status"), err.message, "err"); }
    });

    inpRow.appendChild(inp);
    inpRow.appendChild(checkBtn);
    box.appendChild(inpRow);
    container.appendChild(box);
  });
  $("btn-weaver-forge").disabled = false;
}

export function initForge() {
  $("btn-forge").addEventListener("click", async () => {
    const concept = $("m-concept").value.trim();
    if (!concept) return showStatus($("forge-status"), "Please enter a concept.", "err");
    const btn = $("btn-forge");
    btn.disabled = true;
    showStatus($("forge-status"), "Generating character card…");
    try {
      const data = await apiPost("/api/generate", {
        concept,
        botMode: $("m-bot-mode").value,
        minAltGreetings: parseInt($("m-alt-count").value || "3", 10),
        eraId: appState.selectedEraId || undefined,
        provider: getProviderConfig(),
        decisionConfig: getDecisionConfig(),
      });
      applyCharacter(data.character || data, null, null);
      showStatus($("forge-status"), `Generated "${appState.character.name}".`, "ok");
    } catch (err) { showStatus($("forge-status"), err.message, "err"); }
    finally { btn.disabled = false; }
  });

  $("btn-forge-batch").addEventListener("click", async () => {
    const concept = $("m-concept").value.trim();
    if (!concept) return showStatus($("forge-status"), "Please enter a concept.", "err");
    const count = Math.max(1, Math.min(6, parseInt($("m-batch-count").value || "2", 10)));
    showStatus($("forge-status"), `Batch generating ${count} characters…`);
    try {
      const data = await apiPost("/api/generate/batch", {
        concept,
        count,
        botMode: $("m-bot-mode").value,
        minAltGreetings: parseInt($("m-alt-count").value || "3", 10),
        eraId: appState.selectedEraId || undefined,
        provider: getProviderConfig(),
        decisionConfig: getDecisionConfig(),
      });
      const list = data.characters || [];
      if (list[0]) applyCharacter(list[0], null, null);
      showStatus($("forge-status"), `Batch generated ${list.length} characters (loaded first into Editor).`, "ok");
    } catch (err) { showStatus($("forge-status"), err.message, "err"); }
  });

  $("btn-start-weaver").addEventListener("click", async () => {
    const concept = $("m-concept").value.trim();
    if (!concept) return showStatus($("forge-status"), "Enter a concept first.", "err");
    document.querySelector('[data-pane="forge-weaver"]').click();
    showStatus($("weaver-status"), "Generating Weaver interview questions…");
    try {
      const data = await apiPost("/api/weaver/interview-questions", {
        concept,
        botMode: $("m-bot-mode").value,
        eraId: appState.selectedEraId || undefined,
        provider: getProviderConfig(),
        decisionConfig: getDecisionConfig(),
      });
      appState.weaverQuestions = data.questions || [];
      appState.weaverAnswers = {};
      renderWeaverQuestions();
      showStatus($("weaver-status"), `Loaded ${appState.weaverQuestions.length} Weaver questions.`, "ok");
    } catch (err) { showStatus($("weaver-status"), err.message, "err"); }
  });

  $("btn-weaver-autopick").addEventListener("click", async () => {
    if (!appState.weaverQuestions.length) return;
    showStatus($("weaver-status"), "Running Jev Auto-Pick…");
    try {
      const res = await apiPost("/api/weaver/auto-pick-jev", {
        concept: $("m-concept").value.trim(),
        questions: appState.weaverQuestions,
        provider: getProviderConfig(),
        decisionConfig: getDecisionConfig(),
      });
      if (res.picks) Object.assign(appState.weaverAnswers, res.picks);
      renderWeaverQuestions();
      showStatus($("weaver-status"), "Jev picked options for all questions.", "ok");
    } catch (err) { showStatus($("weaver-status"), err.message, "err"); }
  });

  $("btn-weaver-forge").addEventListener("click", async () => {
    const btn = $("btn-weaver-forge");
    btn.disabled = true;
    showStatus($("weaver-status"), "Forging character from Weaver answers…");
    try {
      const data = await apiPost("/api/weaver/forge", {
        concept: $("m-concept").value.trim(),
        botMode: $("m-bot-mode").value,
        minAltGreetings: parseInt($("m-alt-count").value || "3", 10),
        eraId: appState.selectedEraId || undefined,
        questions: appState.weaverQuestions,
        answers: appState.weaverAnswers,
        provider: getProviderConfig(),
        decisionConfig: getDecisionConfig(),
      });
      applyCharacter(data.character || data, null, null);
      showStatus($("weaver-status"), `Forged "${appState.character.name}"!`, "ok");
    } catch (err) { showStatus($("weaver-status"), err.message, "err"); }
    finally { btn.disabled = false; }
  });

  $("btn-vision-scan").addEventListener("click", async () => {
    const file = $("vision-file").files?.[0];
    if (!file) return showStatus($("vision-status"), "Select an image first.", "err");
    showStatus($("vision-status"), "Scanning image…");
    try {
      const imageBase64 = await fileToBase64(file);
      const data = await apiPost("/api/scan-image", { imageBase64, provider: getProviderConfig() });
      $("m-concept").value = data.description || data.concept || JSON.stringify(data, null, 2);
      showStatus($("vision-status"), "Image scanned and copied to Quick Forge concept.", "ok");
    } catch (err) { showStatus($("vision-status"), err.message, "err"); }
  });

  $("btn-vision-ideas").addEventListener("click", async () => {
    const file = $("vision-file").files?.[0];
    if (!file) return showStatus($("vision-status"), "Select an image first.", "err");
    showStatus($("vision-status"), "Brainstorming concepts from image…");
    try {
      const imageBase64 = await fileToBase64(file);
      const data = await apiPost("/api/vision/ideas", { imageBase64, provider: getProviderConfig() });
      showStatus($("vision-status"), JSON.stringify(data.ideas || data, null, 2), "ok");
    } catch (err) { showStatus($("vision-status"), err.message, "err"); }
  });

  $("btn-vision-weaver").addEventListener("click", async () => {
    const file = $("vision-file").files?.[0];
    if (!file) return showStatus($("vision-status"), "Select an image first.", "err");
    showStatus($("vision-status"), "Generating Vision-seeded Weaver interview…");
    try {
      const imageBase64 = await fileToBase64(file);
      const data = await apiPost("/api/vision/weaver-interview", { imageBase64, provider: getProviderConfig() });
      appState.weaverQuestions = data.questions || [];
      appState.weaverAnswers = {};
      if (data.concept) $("m-concept").value = data.concept;
      renderWeaverQuestions();
      document.querySelector('[data-pane="forge-weaver"]').click();
    } catch (err) { showStatus($("vision-status"), err.message, "err"); }
  });

  $("btn-era-search").addEventListener("click", async () => {
    const q = $("era-search-q").value.trim();
    try {
      const data = await apiGet(q ? `/api/eras/search?q=${encodeURIComponent(q)}` : "/api/eras");
      const list = data.eras || data.results || [];
      const el = $("era-results");
      el.innerHTML = "";
      list.slice(0, 20).forEach((era) => {
        const item = document.createElement("div");
        item.className = "list-item";
        item.innerHTML = `<div class="list-item-main"><div class="list-item-title">${era.name || era.id}</div><div class="list-item-sub">${era.category || ""}</div></div>`;
        const btn = document.createElement("button");
        btn.className = "btn sm";
        btn.textContent = appState.selectedEraId === era.id ? "Selected" : "Select";
        btn.addEventListener("click", () => {
          appState.selectedEraId = appState.selectedEraId === era.id ? null : era.id;
          $("era-selected-label").textContent = appState.selectedEraId ? `Selected Era: ${era.name || era.id}` : "No era selected";
        });
        item.appendChild(btn);
        el.appendChild(item);
      });
    } catch (err) { $("era-results").innerHTML = `<div style="color:var(--danger);">${err.message}</div>`; }
  });

  $("btn-era-create").addEventListener("click", async () => {
    const name = $("era-new-name").value.trim();
    if (!name) return showStatus($("era-status"), "Enter an era name.", "err");
    try {
      const res = await apiPost("/api/eras/user", { name, description: $("era-new-desc").value.trim() });
      showStatus($("era-status"), `Saved User Era: ${res.id || name}`, "ok");
    } catch (err) { showStatus($("era-status"), err.message, "err"); }
  });

  $("btn-era-agent").addEventListener("click", async () => {
    const promptText = $("era-new-desc").value.trim() || $("era-new-name").value.trim();
    if (!promptText) return showStatus($("era-status"), "Enter an era prompt above.", "err");
    showStatus($("era-status"), "Running Era Agent…");
    try {
      const res = await apiPost("/api/eras/agent/chat", { message: promptText, provider: getProviderConfig() });
      showStatus($("era-status"), JSON.stringify(res, null, 2), "ok");
    } catch (err) { showStatus($("era-status"), err.message, "err"); }
  });
}

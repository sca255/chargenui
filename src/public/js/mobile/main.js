import { apiGet } from "../core/api.js";
import { $, appState, applyCharacter } from "./state.js";
import { initSettings } from "./settings.js";
import { initForge } from "./forge.js";
import { initEditorAndLibrary } from "./editor.js";
import { initStudio } from "./studio.js";
import { initMore } from "./more.js";

function initNavigation() {
  document.querySelectorAll("nav.bottom-nav button").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("nav.bottom-nav button").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll("main .view").forEach((v) => v.classList.remove("active"));
      btn.classList.add("active");
      $("view-" + btn.dataset.tab).classList.add("active");
    });
  });

  document.querySelectorAll(".subtabs").forEach((group) => {
    group.querySelectorAll(".subtab").forEach((tab) => {
      tab.addEventListener("click", () => {
        group.querySelectorAll(".subtab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        const parentView = group.closest(".view");
        parentView.querySelectorAll(".subpane").forEach((p) => p.classList.remove("active"));
        $("pane-" + tab.dataset.pane).classList.add("active");
      });
    });
  });
}

initNavigation();
initSettings();
initForge();
initEditorAndLibrary();
initStudio();
initMore();

apiGet("/api/health")
  .then(() => { $("health-pill").textContent = "Online"; $("health-pill").className = "pill ok"; })
  .catch(() => { $("health-pill").textContent = "Offline"; $("health-pill").className = "pill err"; });

apiGet("/api/cards/autosave")
  .then((d) => { if (d?.draft?.character && !appState.character.name) applyCharacter(d.draft.character, null, d.draft.avatarBase64 || null); })
  .catch(() => {});

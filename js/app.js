import { initializeStorage, connectFile, loadJsonFile } from "./storage.js";
import { loadCountries } from "./countries.js";
import { initMap, bindOpenTrip } from "./map.js";
import { initUi, renderAll, openTrip } from "./ui.js";

async function init() {
  bindOpenTrip(openTrip);
  initMap();
  initUi();
  await initializeStorage();
  await loadCountries();
  renderAll();
}

const fileBtn = document.getElementById("fileBtn");
if (fileBtn) {
  fileBtn.addEventListener("click", connectFile);
}

const fileInput = document.getElementById("fileInput");
if (fileInput) {
  fileInput.addEventListener("change", async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    await loadJsonFile(file);
    fileInput.value = "";
  });
}

init();
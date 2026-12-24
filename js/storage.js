import { state, FILE_NAME, HAS_FS, PICKER_TYPES, COLORS } from "./state.js";

let imageDirectory = null;
const newImageId = () => crypto.randomUUID
  ? crypto.randomUUID()
  : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export function setStatus(text) {
  const el = document.getElementById("mapStatus");
  if (el) {
    el.textContent = text;
  }
}

function isValidTrip(trip) {
  return trip && typeof trip === "object" && typeof trip.title === "string" && trip.person in COLORS &&
    Array.isArray(trip.places) && trip.places.length > 0 &&
    trip.places.every((place) => place && typeof place.name === "string" &&
      Number.isFinite(place.latitude) && Number.isFinite(place.longitude));
}

export function normalize(data) {
  const arr = Array.isArray(data) ? data : (data && Array.isArray(data.trips) ? data.trips : []);
  return arr.filter(isValidTrip).map((trip) => ({
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    description: "",
    startDate: "",
    endDate: "",
    ...trip
  }));
}

const idb = () => new Promise((resolve, reject) => {
  const request = indexedDB.open("reisekarte", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("kv");
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function idbGet(key) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const request = db.transaction("kv").objectStore("kv").get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function idbSet(key, value) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("kv", "readwrite");
    transaction.objectStore("kv").put(value, key);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
}

export function hasImageDirectory() {
  return !!imageDirectory;
}

export async function connectImageDirectory() {
  if (!window.showDirectoryPicker) {
    throw new Error("Dieser Browser unterstützt keine Auswahl eines Bildordners.");
  }

  const directory = await window.showDirectoryPicker({ mode: "readwrite" });
  if (directory.name !== "images") {
    throw new Error("Bitte wähle den Ordner „images“ im Reisekarte-Projekt aus.");
  }

  await idbSet("imageDirectory", directory);
  imageDirectory = directory;
}

export async function saveTripImages(files) {
  if (!files.length) return [];
  if (!imageDirectory) {
    throw new Error("Bitte zuerst den Ordner „images“ verbinden.");
  }

  const permission = await imageDirectory.queryPermission({ mode: "readwrite" });
  if (permission !== "granted" &&
    await imageDirectory.requestPermission({ mode: "readwrite" }) !== "granted") {
    throw new Error("Kein Schreibzugriff auf den Ordner „images“.");
  }

  const extensions = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "image/avif": ".avif"
  };
  const names = [];

  for (const file of files) {
    const extension = extensions[file.type];
    if (!extension) {
      throw new Error(`Das Bildformat von „${file.name}“ wird nicht unterstützt.`);
    }

    const name = `${newImageId()}${extension}`;
    const handle = await imageDirectory.getFileHandle(name, { create: true });
    const writer = await handle.createWritable();
    await writer.write(file);
    await writer.close();
    names.push(`images/${name}`);
  }

  return names;
}

export async function loadTrips() {
  try {
    const response = await fetch("trips.json", { cache: "no-store" });
    if (!response.ok) {
      throw new Error("trips.json not found");
    }
    const data = await response.json();
    state.trips = normalize(data);
  } catch {
    state.trips = [];
  }
}

export async function loadFromHandle() {
  try {
    const text = await (await state.fileHandle.getFile()).text();
    state.trips = text.trim() ? normalize(JSON.parse(text)) : [];
    state.mode = "file";
    setStatus("Geladen aus " + state.fileHandle.name);
  } catch {
    state.trips = [];
    state.mode = "error";
    setStatus("Reisedatei nicht lesbar – es wird nichts überschrieben");
  }
  refreshFileBtn();
  const { renderAll } = await import("./ui.js");
  renderAll();
  const { showList } = await import("./ui.js");
  showList();
}

export function saveTrips() {
  if (state.mode !== "file") {
    setStatus("Nicht gespeichert – bitte Reisedatei verbinden");
    return;
  }

  const json = JSON.stringify({ version: 1, trips: state.trips }, null, 2);
  state.writeChain = state.writeChain.then(async () => {
    const writer = await state.fileHandle.createWritable();
    await writer.write(json);
    await writer.close();
    setStatus("Gespeichert in " + state.fileHandle.name);
  }).catch(() => setStatus("Speichern in die Datei fehlgeschlagen"));
}

export function exportJson() {
  const blob = new Blob([JSON.stringify({ version: 1, trips: state.trips }, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = FILE_NAME;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function refreshFileBtn() {
  const button = document.getElementById("fileBtn");
  if (!button) return;

  if (!HAS_FS) {
    button.textContent = "⬇ Exportieren";
    button.title = "Dieser Browser kann keine Datei direkt speichern – JSON herunterladen";
    return;
  }

  if (state.mode === "file") {
    button.textContent = "📁 " + state.fileHandle.name;
    button.title = "Änderungen werden automatisch in diese Datei geschrieben";
    return;
  }

  if (state.mode === "locked") {
    button.textContent = "🔒 Datei freigeben";
    button.title = "Datei freigeben";
    return;
  }

  button.textContent = "📁 Datei verbinden";
  button.title = "trips.json öffnen oder neu anlegen";
}

export async function loadJsonFile(file) {
  try {
    const text = await file.text();
    if (!text.trim()) {
      state.trips = [];
      state.mode = "none";
      setStatus("Leere Datei geladen");
      refreshFileBtn();
      const { renderAll } = await import("./ui.js");
      renderAll();
      return;
    }

    const data = JSON.parse(text);
    state.trips = normalize(data);
    state.mode = "none";
    setStatus("Geladen aus " + file.name);
    refreshFileBtn();
    const { renderAll } = await import("./ui.js");
    renderAll();
  } catch {
    setStatus("JSON-Datei konnte nicht gelesen werden");
  }
}

export async function connectFile() {
  const fileInput = document.getElementById("fileInput");

  if (!HAS_FS) {
    if (fileInput) {
      fileInput.click();
      return;
    }
    exportJson();
    return;
  }

  try {
    if (state.mode === "locked") {
      if (await state.fileHandle.requestPermission({ mode: "readwrite" }) === "granted") {
        await loadFromHandle();
      }
      return;
    }

    let handle;
    if (confirm("Vorhandene Reisedatei öffnen?\nOK = Datei auswählen · Abbrechen = neue Datei anlegen")) {
      [handle] = await window.showOpenFilePicker({ types: PICKER_TYPES, mode: "readwrite" });
      if ((await handle.queryPermission({ mode: "readwrite" }) !== "granted" &&
        await handle.requestPermission({ mode: "readwrite" }) !== "granted")) {
        return;
      }
      state.fileHandle = handle;
      await idbSet("handle", handle);
      await loadFromHandle();
    } else {
      handle = await window.showSaveFilePicker({ suggestedName: FILE_NAME, types: PICKER_TYPES });
      state.fileHandle = handle;
      state.mode = "file";
      await idbSet("handle", handle);
      refreshFileBtn();
      saveTrips();
    }
  } catch (error) {
    if (error.name !== "AbortError") {
      setStatus("Datei konnte nicht verbunden werden");
    }
  }
}

export function canEdit() {
  if (state.mode === "locked" || state.mode === "error") {
    alert("Bitte zuerst die Reisedatei freigeben bzw. verbinden – sonst könnten Änderungen verloren gehen.");
    return false;
  }
  return true;
}

export async function initializeStorage() {
  try {
    imageDirectory = await idbGet("imageDirectory") || null;
  } catch {
    imageDirectory = null;
  }

  if (!HAS_FS) {
    state.mode = "none";
    refreshFileBtn();
    await loadTrips();
    return;
  }

  try {
    state.fileHandle = await idbGet("handle") || null;
    if (state.fileHandle) {
      if (await state.fileHandle.queryPermission({ mode: "readwrite" }) === "granted") {
        await loadFromHandle();
      } else {
        state.mode = "locked";
      }
    }
  } catch {
    state.fileHandle = null;
  }

  if (!state.fileHandle) {
    await loadTrips();
  }
  refreshFileBtn();
}

let filter = 'all', currentId = null, editingId = null;

const $ = id => document.getElementById(id);
const svg = $('mapSvg'), pins = $('pins'), cards = $('cards'), routeLayer = $('routeLayer');
const detail = $('detailView'), list = $('listView'), mapStatus = $('mapStatus');

const color = p => COLORS[p] || '#2e9a55';
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()));
const svgEl = (name, attrs = {}) => {
  const e = document.createElementNS(SVGNS, name);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
};
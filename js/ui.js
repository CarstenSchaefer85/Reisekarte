import { state, COLORS, matchesFilter } from "./state.js";
import { renderPins, goHome, flyTo, startPicking } from "./map.js?v=20261225";
import { updateCountryHighlight, boxForTrip } from "./countries.js";
import { saveTrips, canEdit, hasImageDirectory, connectImageDirectory, saveTripImages } from "./storage.js";

const $ = (id) => document.getElementById(id);
let imageItems = [];
let coverKey = null;

const isImagePath = (path) => typeof path === "string" &&
  /^images\/[A-Za-z0-9_-]+\.(jpg|png|webp|gif|avif)$/i.test(path);
const imageUrl = (path) => path.split("/").map(encodeURIComponent).join("/");
const newImageKey = () => crypto.randomUUID
  ? crypto.randomUUID()
  : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

function formatDate(value) {
  return value ? new Intl.DateTimeFormat("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  }).format(new Date(value + "T12:00:00")) : "";
}

const formatRange = (trip) => `${formatDate(trip.startDate)} – ${formatDate(trip.endDate)}`;
const placeLabel = (place) => place.country ? `${place.name}, ${place.country}` : place.name;

export function visibleTrips() {
  return state.trips
    .filter((trip) => matchesFilter(trip.person))
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
}

function renderCards() {
  const cards = $("cards");
  cards.replaceChildren();
  const items = visibleTrips();

  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = state.mode === "locked" ? "Bitte oben die Reisedatei freigeben." : state.trips.length ? "Keine Reisen für diesen Filter." : "Noch keine Reisen – füge die erste hinzu!";
    cards.append(empty);
    return;
  }

  items.forEach((trip) => {
    const card = document.createElement("div");
    card.className = "card";
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.innerHTML = '<div class="card-top"><div><h3></h3><div class="meta"></div></div><span class="tag"></span></div>';

    card.querySelector("h3").textContent = trip.title;
    card.querySelector(".meta").textContent = `${trip.places.map((place) => place.name).join(", ")} · ${formatRange(trip)}`;
    const tag = card.querySelector(".tag");
    tag.textContent = trip.person;
    tag.style.color = COLORS[trip.person] || "#2e9a55";

    card.addEventListener("click", () => openTrip(trip));
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openTrip(trip);
      }
    });

    cards.append(card);
  });
}

export function renderAll() {
  renderPins();
  renderCards();
  updateCountryHighlight();
}

export function showList() {
  const wasOpen = state.currentId !== null;
  state.currentId = null;
  $("detailView").classList.remove("show");
  $("listView").style.display = "block";
  $("tripPresentation").hidden = true;
  renderPins();
  if (wasOpen) {
    goHome();
  }
}

export function openTrip(trip) {
  if (document.querySelector(".map.picking")) return;

  state.currentId = trip.id;
  $("dPerson").textContent = trip.person;
  $("dPerson").style.color = COLORS[trip.person] || "#2e9a55";
  $("dTitle").textContent = trip.title;
  $("dDate").textContent = formatRange(trip);
  $("dText").textContent = trip.description || "";

  const placesContainer = $("dPlaces");
  placesContainer.replaceChildren();
  trip.places.forEach((place) => {
    const row = document.createElement("div");
    row.className = "place-row";

    const name = document.createElement("span");
    name.textContent = placeLabel(place);

    const coords = document.createElement("span");
    coords.className = "place-coords";
    coords.textContent = `${place.latitude.toFixed(4)}, ${place.longitude.toFixed(4)}`;

    row.append(name, coords);
    placesContainer.append(row);
  });

  $("listView").style.display = "none";
  $("detailView").classList.add("show");
  renderPins();
  flyTo(boxForTrip(trip));
  renderTripGallery(trip);
}

function createPresentationMapSvg(trip) {
  const mapSvg = $("mapSvg").cloneNode(true);
  mapSvg.removeAttribute("id");
  mapSvg.removeAttribute("class");
  mapSvg.style.transform = `translate(${state.tx}px,${state.ty}px) scale(${state.scale})`;
  mapSvg.style.transformOrigin = "center";
  mapSvg.style.setProperty("--inv", 1 / state.scale);
  const map = $("map");
  const rect = map ? map.getBoundingClientRect() : null;
  if (rect) {
    mapSvg.style.setProperty("--px", 1 / (Math.min(rect.width / 1200, rect.height / 650) * state.scale));
  }
  mapSvg.setAttribute("preserveAspectRatio", "xMidYMid meet");

  mapSvg.querySelectorAll(".pin").forEach((pin) => {
    if (pin.dataset.tripId !== trip.id) {
      pin.remove();
      return;
    }

    pin.addEventListener("click", (event) => {
      event.stopPropagation();
      openTrip(trip);
    });
  });

  return mapSvg;
}

function showPresentationMap(trip) {
  const main = $("tripMainImage");
  const mapContainer = $("tripMainMap");

  main.hidden = true;
  mapContainer.hidden = false;
  mapContainer.textContent = "";
  mapContainer.append(createPresentationMapSvg(trip));
}

function renderTripGallery(trip) {
  const presentation = $("tripPresentation");
  const main = $("tripMainImage");
  const counter = $("imageCounter");
  const thumbnails = $("presentationThumbnails");
  thumbnails.replaceChildren();

  const images = Array.isArray(trip.images) ? trip.images.filter(isImagePath) : [];
  const mapButton = document.createElement("button");
  mapButton.type = "button";
  mapButton.className = "trip-thumbnail trip-thumbnail-map active";
  mapButton.setAttribute("aria-label", "Reisekarte anzeigen");

  mapButton.append(createPresentationMapSvg(trip));

  thumbnails.append(mapButton);

  if (!images.length) {
    presentation.hidden = false;
    presentation.dataset.available = "true";
    showPresentationMap(trip);
    counter.textContent = `1 / 1`;
    return;
  }

  presentation.dataset.available = "true";
  const cover = images.includes(trip.coverImage) ? trip.coverImage : images[0];
  let selectedIndex = -1;
  main.hidden = true;
  $("tripMainMap").hidden = false;
  showPresentationMap(trip);
  counter.textContent = `1 / ${images.length + 1}`;

  mapButton.addEventListener("click", () => {
    selectedIndex = -1;
    showPresentationMap(trip);
    counter.textContent = `1 / ${images.length + 1}`;
    thumbnails.querySelectorAll(".trip-thumbnail").forEach((thumbnail) => {
      thumbnail.classList.toggle("active", thumbnail === mapButton);
    });
  });

  images.forEach((name, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "trip-thumbnail";
    button.classList.toggle("active", false);
    button.setAttribute("aria-label", index === selectedIndex ? "Titelbild" : "Foto anzeigen");

    const image = document.createElement("img");
    image.src = imageUrl(name);
    image.alt = "";
    button.append(image);
    button.addEventListener("click", () => {
      selectedIndex = index;
      main.hidden = false;
      $("tripMainMap").hidden = true;
      main.src = imageUrl(name);
      main.alt = `${trip.title} – Foto ${index + 1}`;
      counter.textContent = `${index + 2} / ${images.length + 1}`;
      thumbnails.querySelectorAll(".trip-thumbnail").forEach((thumbnail) => {
        thumbnail.classList.toggle("active", thumbnail === button);
      });
    });
    thumbnails.append(button);
  });

  presentation.hidden = false;
}

function field(labelText, inputElement) {
  const wrapper = document.createElement("div");
  wrapper.className = "field";
  const label = document.createElement("label");
  label.textContent = labelText;
  wrapper.append(label, inputElement);
  return wrapper;
}

function inputElement(className, attributes = {}) {
  const input = document.createElement("input");
  input.className = className;
  Object.assign(input, attributes);
  return input;
}

function updateImageDirectoryStatus() {
  const connected = hasImageDirectory();
  $("imageDirectoryStatus").textContent = connected
    ? "Bildordner „images“ ist verbunden."
    : "Bildordner noch nicht verbunden.";
  $("imageDirectoryBtn").textContent = connected ? "Bildordner wechseln" : "Bildordner verbinden";
  $("tripImagesInput").disabled = !connected;
}

function renderImageEditor() {
  const editor = $("tripImagesEditor");
  editor.replaceChildren();
  imageItems.forEach((item) => {
    const card = document.createElement("div");
    card.className = "image-editor-card";

    const image = document.createElement("img");
    image.src = item.previewUrl || imageUrl(item.path);
    image.alt = item.file ? item.file.name : item.path;

    const actions = document.createElement("div");
    actions.className = "image-editor-actions";

    const cover = document.createElement("button");
    cover.type = "button";
    cover.textContent = item.key === coverKey ? "Titelbild" : "Als Titelbild";
    cover.classList.toggle("selected", item.key === coverKey);
    cover.addEventListener("click", () => {
      coverKey = item.key;
      renderImageEditor();
    });

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Entfernen";
    remove.addEventListener("click", () => {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      imageItems = imageItems.filter((candidate) => candidate !== item);
      if (coverKey === item.key) coverKey = (imageItems[0] && imageItems[0].key) || null;
      renderImageEditor();
    });

    actions.append(cover, remove);
    card.append(image, actions);
    editor.append(card);
  });
}

function clearImageEditor() {
  imageItems.forEach((item) => {
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
  });
  imageItems = [];
  coverKey = null;
  renderImageEditor();
  $("tripImagesInput").value = "";
}

function addPlaceEditor(place = {}) {
  const editor = $("placesEditor");
  const row = document.createElement("div");
  row.className = "place-editor";

  row.append(
    field("Ort", inputElement("p-name", { placeholder: "z. B. Rom", value: place.name || "" })),
    field("Land (optional)", inputElement("p-country", { placeholder: "z. B. Italien", value: place.country || "" })),
    field("Breitengrad", inputElement("p-lat", { type: "number", step: "any", min: -90, max: 90, placeholder: "41.9028", value: place.latitude != null ? place.latitude : "" })),
    field("Längengrad", inputElement("p-lon", { type: "number", step: "any", min: -180, max: 180, placeholder: "12.4964", value: place.longitude != null ? place.longitude : "" }))
  );

  const actions = document.createElement("div");
  actions.className = "place-actions";

  const pick = document.createElement("button");
  pick.type = "button";
  pick.className = "pick-place";
  pick.textContent = "📍 Auf Karte wählen";
  pick.onclick = () => startPicking(row);

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "remove-place";
  remove.textContent = "Ort entfernen";
  remove.onclick = () => {
    if (editor.children.length > 1) {
      row.remove();
    }
  };

  actions.append(pick, remove);
  row.append(actions);
  editor.append(row);
}

export function setFilter(value) {
  if (value === "all") {
    state.filter = "all";
  } else {
    const selected = state.filter === "all" ? [] : [...state.filter];
    const index = selected.indexOf(value);
    if (index === -1) {
      selected.push(value);
    } else {
      selected.splice(index, 1);
    }
    state.filter = selected.length ? selected : "all";
  }

  document.querySelectorAll(".filter").forEach((button) => {
    const active = button.dataset.filter === "all"
      ? state.filter === "all"
      : Array.isArray(state.filter) && state.filter.includes(button.dataset.filter);
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", active);
  });
}

function showError(message) {
  const error = $("formError");
  error.textContent = message;
  error.classList.add("show");
}

function openForm(trip = null) {
  if (!canEdit()) {
    return;
  }

  state.editingId = trip ? trip.id : null;
  const form = $("tripForm");
  const editor = $("placesEditor");
  const error = $("formError");

  form.reset();
  editor.replaceChildren();
  error.classList.remove("show");
  clearImageEditor();
  updateImageDirectoryStatus();

  $("formEyebrow").textContent = trip ? "Reise bearbeiten" : "Neue Reise";
  $("formTitle").textContent = trip ? trip.title : "Reise hinzufügen";

  if (trip) {
    $("tripTitle").value = trip.title;
    $("tripPerson").value = trip.person;
    $("tripStart").value = trip.startDate;
    $("tripEnd").value = trip.endDate;
    $("tripDescription").value = trip.description || "";
    trip.places.forEach(addPlaceEditor);
    imageItems = (Array.isArray(trip.images) ? trip.images : [])
      .filter(isImagePath)
      .map((path) => ({ key: path, path }));
    coverKey = imageItems.some((item) => item.key === trip.coverImage)
      ? trip.coverImage
      : (imageItems[0] && imageItems[0].key) || null;
    renderImageEditor();
  } else {
    addPlaceEditor();
  }

  $("tripDialog").showModal();
}

export function initUi() {
  window.addEventListener("reisekarte:open-trip", (event) => {
    const trip = state.trips.find((item) => item.id === event.detail.tripId);
    if (trip) openTrip(trip);
  });

  $("back").onclick = showList;
  document.querySelectorAll(".filter").forEach((button) => {
    button.addEventListener("click", () => {
      setFilter(button.dataset.filter);
      renderAll();
      showList();
    });
  });

  $("deleteTrip").onclick = () => {
    if (!canEdit()) return;
    const trip = state.trips.find((item) => item.id === state.currentId);
    if (!trip || !confirm(`„${trip.title}“ wirklich löschen?`)) return;
    state.trips = state.trips.filter((item) => item.id !== trip.id);
    saveTrips();
    renderAll();
    showList();
  };

  $("editTrip").onclick = () => {
    const trip = state.trips.find((item) => item.id === state.currentId);
    if (trip) {
      openForm(trip);
    }
  };

  $("addTrip").onclick = () => openForm();
  $("addPlace").onclick = () => addPlaceEditor();
  $("closeDialog").onclick = () => $("tripDialog").close();
  $("cancelDialog").onclick = () => $("tripDialog").close();
  $("tripDialog").addEventListener("close", clearImageEditor);

  $("imageDirectoryBtn").onclick = async () => {
    try {
      await connectImageDirectory();
      updateImageDirectoryStatus();
    } catch (error) {
      if (error.name !== "AbortError") {
        $("imageDirectoryStatus").textContent = error.message;
      }
    }
  };

  $("tripImagesInput").addEventListener("change", (event) => {
    const input = event.currentTarget;
    const files = Array.from(input.files || []);
    files.forEach((file) => {
      if (!file.type.startsWith("image/") || !file.size || file.size > 20 * 1024 * 1024) {
        showError(`„${file.name}“ ist kein unterstütztes Bild oder größer als 20 MB.`);
        return;
      }
      if (!["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"].includes(file.type)) {
        showError(`Das Bildformat von „${file.name}“ wird nicht unterstützt.`);
        return;
      }
      imageItems.push({
        key: newImageKey(),
        file,
        previewUrl: URL.createObjectURL(file)
      });
      if (!coverKey) coverKey = imageItems[imageItems.length - 1].key;
    });
    input.value = "";
    renderImageEditor();
  });

  $("tripForm").addEventListener("submit", async (event) => {
    event.preventDefault();

    const title = $("tripTitle").value.trim();
    const startDate = $("tripStart").value;
    const endDate = $("tripEnd").value;

    if (!title) return showError("Bitte gib einen Titel ein.");
    if (!startDate || !endDate) return showError("Bitte gib Start- und Enddatum an.");
    if (endDate < startDate) return showError("Das Enddatum darf nicht vor dem Startdatum liegen.");

    const places = [];
    for (const row of $("placesEditor").querySelectorAll(".place-editor")) {
      const name = row.querySelector(".p-name").value.trim();
      const latText = row.querySelector(".p-lat").value.trim();
      const lonText = row.querySelector(".p-lon").value.trim();
      const lat = Number(latText);
      const lon = Number(lonText);

      if (!name || !latText || !lonText || !Number.isFinite(lat) || !Number.isFinite(lon) ||
        lat < -90 || lat > 90 || lon < -180 || lon > 180) {
        return showError("Jeder Ort braucht einen Namen, Breitengrad (−90 bis 90) und Längengrad (−180 bis 180).");
      }

      places.push({
        name,
        country: row.querySelector(".p-country").value.trim(),
        latitude: lat,
        longitude: lon
      });
    }

    const pendingImages = imageItems.filter((item) => item.file);
    let savedImageNames;
    const saveButton = $("tripForm").querySelector('button[type="submit"]');
    saveButton.disabled = true;
    try {
      savedImageNames = await saveTripImages(pendingImages.map((item) => item.file));
    } catch (error) {
      return showError(error.message || "Die Bilder konnten nicht gespeichert werden.");
    } finally {
      saveButton.disabled = false;
    }

    let savedImageIndex = 0;
    const images = imageItems.map((item) => item.path || savedImageNames[savedImageIndex++]);
    const coverImage = images[imageItems.findIndex((item) => item.key === coverKey)] || images[0] || "";
    const data = {
      title,
      person: $("tripPerson").value,
      startDate,
      endDate,
      description: $("tripDescription").value.trim(),
      images,
      coverImage,
      places
    };

    let trip;
    if (state.editingId) {
      trip = state.trips.find((item) => item.id === state.editingId);
      Object.assign(trip, data);
    } else {
      trip = { id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), ...data };
      state.trips.push(trip);
    }

    saveTrips();
    $("tripDialog").close();
    if (state.filter !== "all" && !state.filter.includes(trip.person)) {
      setFilter("all");
    }
    renderAll();
    openTrip(trip);
  });

  document.querySelectorAll(".filter").forEach((button) => {
    const active = button.dataset.filter === "all"
      ? state.filter === "all"
      : Array.isArray(state.filter) && state.filter.includes(button.dataset.filter);
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", active);
  });
}

export { openForm };

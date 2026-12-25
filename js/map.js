import { state, COLORS, SVGNS, matchesFilter } from "./state.js";

const $ = (id) => document.getElementById(id);
let openTripCallback = null;

export function projectLonLat(lon, lat) {
  return [1200 * (lon + 180) / 360, 325 - (650 * lat / 180)];
}

function visibleTrips() {
  return state.trips
    .filter((trip) => matchesFilter(trip.person))
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
}

function svgEl(name, attrs = {}) {
  const element = document.createElementNS(SVGNS, name);
  Object.entries(attrs).forEach(([key, value]) => element.setAttribute(key, value));
  return element;
}

function placeAt(element, x, y) {
  element.style.transform = `translate(${x}px,${y}px) scale(var(--inv, 1))`;
}

function routePath(places) {
  const point = (lon, lat) => projectLonLat(lon, lat).map((value) => value.toFixed(2)).join(",");
  let path = `M${point(places[0].longitude, places[0].latitude)}`;

  for (let i = 1; i < places.length; i++) {
    const previous = places[i - 1];
    const current = places[i];

    if (Math.abs(current.longitude - previous.longitude) > 180) {
      const edge = previous.longitude > 0 ? 180 : -180;
      const lon2 = current.longitude + (current.longitude < previous.longitude ? 360 : -360);
      const lat = previous.latitude + (edge - previous.longitude) / (lon2 - previous.longitude) * (current.latitude - previous.latitude);
      path += `L${point(edge, lat)}M${point(-edge, lat)}`;
    }

    path += `L${point(current.longitude, current.latitude)}`;
  }

  return path;
}

function makePin(trip, place, label, dim) {
  const [x, y] = projectLonLat(place.longitude, place.latitude);
  const group = svgEl("g", { class: "pin", "data-trip-id": trip.id, role: "button", tabindex: "0", "aria-label": `${trip.title}, ${place.name}` });
  placeAt(group, x, y);
  if (dim) {
    group.style.opacity = ".5";
  }

  group.append(
    svgEl("line", { class: "pin-stem", x1: 0, y1: -14, x2: 0, y2: 0 }),
    svgEl("circle", { class: "pin-circle", r: 3, fill: COLORS[trip.person] || "#2e9a55" }),
    svgEl("circle", { class: "pin-circle", cy: -24, r: 10, fill: COLORS[trip.person] || "#2e9a55" }),
    svgEl("path", { d: "M 0 -25 l 7 -4 v 9 l -7 4 z", fill: "white", opacity: ".95" })
  );

  if (label) {
    const text = svgEl("text", { class: "pin-label", x: 14, y: -20 });
    text.textContent = label;
    group.append(text);
  }

  const open = () => {
    if (state.picking || state.currentId === trip.id) return;

    if (openTripCallback) {
      openTripCallback(trip);
      return;
    }

    window.dispatchEvent(new CustomEvent("reisekarte:open-trip", { detail: { tripId: trip.id } }));
  };

  group.addEventListener("click", open);
  group.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      open();
    }
  });

  return group;
}

export function renderPins() {
  const pins = $("pins");
  const routeLayer = $("routeLayer");
  if (!pins || !routeLayer) return;

  pins.replaceChildren();
  routeLayer.replaceChildren();

  const opened = state.trips.find((trip) => trip.id === state.currentId);

  visibleTrips().forEach((trip) => {
    if (opened && trip.id === opened.id) return;
    const mainPlace = trip.places.find((place) => place.name === trip.mainPinPlace) || trip.places[0];
    pins.append(makePin(trip, mainPlace, "", !!opened));
  });

  if (opened && opened.places.length > 1) {
    const d = routePath(opened.places);
    routeLayer.append(
      svgEl("path", { class: "route-halo", d }),
      svgEl("path", { class: "route", d, stroke: COLORS[opened.person] || "#2e9a55" })
    );
  }

  if (opened) {
    const multi = opened.places.length > 1;
    opened.places.forEach((place, index) => {
      pins.append(makePin(opened, place, multi ? `${index + 1} ${place.name}` : place.name, false));
    });
  }
}

const MAX_ZOOM = 30;
let flyTimer = null;
const REGION_BOUNDS = [
  { name: "Nordamerika", bounds: [-168, 5, -50, 83] },
  { name: "Südamerika", bounds: [-82, -56, -34, 13] },
  { name: "Europa", bounds: [-25, 34, 45, 72] },
  { name: "Afrika", bounds: [-18, -35, 52, 38] },
  { name: "Asien", bounds: [25, -12, 180, 82] },
  { name: "Australien", bounds: [110, -45, 155, -10] },
  { name: "Deutschland", bounds: [5.8, 47.2, 15.1, 55.1] }
];

function initRegionButtons() {
  const container = $("continents");
  if (!container) return;

  container.replaceChildren();
  REGION_BOUNDS.forEach(({ name, bounds }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cont";
    button.textContent = name;
    button.addEventListener("click", () => flyTo(bounds));
    container.append(button);
  });
}

export function applyTransform() {
  const svg = $("mapSvg");
  const map = $("map");
  if (!svg || !map) return;

  svg.style.transform = `translate(${state.tx}px,${state.ty}px) scale(${state.scale})`;
  svg.style.setProperty("--inv", 1 / state.scale);
  const rect = map.getBoundingClientRect();
  svg.style.setProperty("--px", 1 / (Math.min(rect.width / 1200, rect.height / 650) * state.scale));
}

function zoomAt(factor, x, y) {
  const map = $("map");
  if (!map) return;

  const rect = map.getBoundingClientRect();
  const ox = x - (rect.left + rect.width / 2);
  const oy = y - (rect.top + rect.height / 2);
  const nextScale = Math.min(MAX_ZOOM, Math.max(.8, state.scale * factor));
  const ratio = nextScale / state.scale;

  state.tx = ox - ratio * (ox - state.tx);
  state.ty = oy - ratio * (oy - state.ty);
  state.scale = nextScale;
  applyTransform();
}

function zoomCenter(factor) {
  const map = $("map");
  if (!map) return;
  const rect = map.getBoundingClientRect();
  zoomAt(factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
}

export function goHome() {
  state.scale = 1;
  state.tx = 0;
  state.ty = 0;
  const svg = $("mapSvg");
  if (!svg) return;
  svg.classList.add("animating");
  applyTransform();
  clearTimeout(flyTimer);
  flyTimer = setTimeout(() => svg.classList.remove("animating"), 700);
}

export function calculateFlyTransform(box, width, height) {
  const k = Math.min(width / 1200, height / 650);
  const [x1, y1] = projectLonLat(box[0], box[3]);
  const [x2, y2] = projectLonLat(box[2], box[1]);
  const scale = Math.min(MAX_ZOOM, .9 * Math.min(width / ((x2 - x1) * k), height / ((y2 - y1) * k)));

  return {
    scale,
    tx: -scale * ((x1 + x2) / 2 - 600) * k,
    ty: -scale * ((y1 + y2) / 2 - 325) * k
  };
}

export function flyTo(box) {
  const map = $("map");
  if (!map) return;

  const rect = map.getBoundingClientRect();
  const transform = calculateFlyTransform(box, rect.width, rect.height);
  state.scale = transform.scale;
  state.tx = transform.tx;
  state.ty = transform.ty;

  const svg = $("mapSvg");
  if (!svg) return;
  svg.classList.add("animating");
  applyTransform();
  clearTimeout(flyTimer);
  flyTimer = setTimeout(() => svg.classList.remove("animating"), 700);
}

export function clientToLonLat(clientX, clientY) {
  const svg = $("mapSvg");
  if (!svg) return null;

  const rect = svg.getBoundingClientRect();
  const k = Math.min(rect.width / 1200, rect.height / 650);
  const x = (clientX - rect.left - (rect.width - 1200 * k) / 2) / k;
  const y = (clientY - rect.top - (rect.height - 650 * k) / 2) / k;

  if (x < 0 || x > 1200 || y < 0 || y > 650) return null;

  return {
    lon: +(x / 1200 * 360 - 180).toFixed(4),
    lat: +((325 - y) * 180 / 650).toFixed(4)
  };
}

export function startPicking(row) {
  state.picking = row;
  const layer = $("pickLayer");
  const banner = $("pickBanner");
  const dialog = $("tripDialog");
  const map = $("map");

  if (layer) {
    layer.replaceChildren();
    const lat = parseFloat(row.querySelector(".p-lat").value);
    const lon = parseFloat(row.querySelector(".p-lon").value);

    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      const [x, y] = projectLonLat(lon, lat);
      const group = svgEl("g");
      placeAt(group, x, y);
      group.append(svgEl("circle", { r: 10, fill: "none", stroke: "#c85b43", "stroke-width": 3, "stroke-dasharray": "4 3" }));
      layer.append(group);
    }
  }

  if (banner) banner.hidden = false;
  if (map) map.classList.add("picking");
  if (dialog) dialog.close();
}

function stopPicking(point) {
  const row = state.picking;
  state.picking = null;
  const map = $("map");
  const banner = $("pickBanner");
  const layer = $("pickLayer");
  const dialog = $("tripDialog");

  if (map) map.classList.remove("picking");
  if (banner) banner.hidden = true;
  if (layer) layer.replaceChildren();

  if (point && row) {
    row.querySelector(".p-lat").value = point.lat;
    row.querySelector(".p-lon").value = point.lon;
  }

  if (dialog) dialog.showModal();
}

export function bindOpenTrip(callback) {
  openTripCallback = callback;
}

export function initMap() {
  const map = $("map");
  const zin = $("zin");
  const zout = $("zout");
  const reset = $("reset");
  const pickCancel = $("pickCancel");

  if (!map) return;

  initRegionButtons();
  window.addEventListener("resize", applyTransform);
  if (zin) zin.onclick = () => zoomCenter(1.4);
  if (zout) zout.onclick = () => zoomCenter(1 / 1.4);
  if (reset) reset.onclick = goHome;
  if (pickCancel) pickCancel.onclick = () => stopPicking(null);

  map.addEventListener("wheel", (event) => {
    event.preventDefault();
    zoomAt(event.deltaY < 0 ? 1.25 : .8, event.clientX, event.clientY);
  }, { passive: false });

  map.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button")) return;
    if (!state.picking && event.target.closest(".pin")) return;
    state.down = true;
    state.sx = event.clientX;
    state.sy = event.clientY;
    state.dragDist = 0;
    map.classList.add("dragging");
    map.setPointerCapture(event.pointerId);
  });

  map.addEventListener("pointermove", (event) => {
    if (!state.down) return;
    const dx = event.clientX - state.sx;
    const dy = event.clientY - state.sy;
    state.dragDist += Math.abs(dx) + Math.abs(dy);
    state.tx += dx;
    state.ty += dy;
    state.sx = event.clientX;
    state.sy = event.clientY;
    applyTransform();
  });

  const endDrag = () => {
    state.down = false;
    map.classList.remove("dragging");
  };

  map.addEventListener("pointerup", (event) => {
    const wasDown = state.down;
    endDrag();
    if (wasDown && state.picking && state.dragDist < 6) {
      const point = clientToLonLat(event.clientX, event.clientY);
      if (point) {
        stopPicking(point);
      }
    }
  });

  map.addEventListener("pointercancel", endDrag);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.picking) {
      stopPicking(null);
    }
  });
}

export function setMapStatus(text) {
  const status = $("mapStatus");
  if (status) {
    status.textContent = text;
  }
}

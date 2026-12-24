import { state, matchesFilter } from "./state.js";
import { projectLonLat, setMapStatus } from "./map.js";

const $ = (id) => document.getElementById(id);
const countryList = [];

function ringPath(ring) {
  let offset = 0;
  let previous = ring[0][0];

  const points = ring.map(([lon, lat]) => {
    if (lon - previous > 180) offset -= 360;
    else if (previous - lon > 180) offset += 360;
    previous = lon;
    return [lon + offset, lat];
  });

  const raw = offset === 0 ? points : ring;
  const draw = (data, shift) => data.map((point, index) => {
    const [lon, lat] = point;
    const q = projectLonLat(lon + shift, lat);
    return `${index ? "L" : "M"}${q[0].toFixed(2)},${q[1].toFixed(2)}`;
  }).join(" ") + "Z";

  let output = draw(raw, 0);
  if (offset === 0 && raw.some((point) => point[0] > 180 || point[0] < -180)) {
    output += " " + draw(raw, raw.some((point) => point[0] > 180) ? -360 : 360);
  }
  return output;
}

function geometryPath(geometry) {
  if (geometry.type === "Polygon") return geometry.coordinates.map(ringPath).join(" ");
  if (geometry.type === "MultiPolygon") return geometry.coordinates.map((polygon) => polygon.map(ringPath).join(" ")).join(" ");
  return "";
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

const pointInPolygon = (lon, lat, polygon) =>
  pointInRing(lon, lat, polygon[0]) && !polygon.slice(1).some((hole) => pointInRing(lon, lat, hole));

function polyBox(polygon) {
  const box = [180, 90, -180, -90];
  polygon[0].forEach(([lon, lat]) => {
    if (lon < box[0]) box[0] = lon;
    if (lat < box[1]) box[1] = lat;
    if (lon > box[2]) box[2] = lon;
    if (lat > box[3]) box[3] = lat;
  });
  return box;
}

function countryBoxFor(point) {
  for (const country of countryList) {
    if (point.longitude < country.bbox[0] || point.longitude > country.bbox[2] ||
      point.latitude < country.bbox[1] || point.latitude > country.bbox[3]) {
      continue;
    }

    const base = country.polys.find((polygon) => pointInPolygon(point.longitude, point.latitude, polygon));
    if (!base) continue;

    const boxBase = polyBox(base);
    const margin = 12;
    const box = boxBase.slice();

    country.polys.forEach((polygon) => {
      const bounds = polyBox(polygon);
      const centerX = (bounds[0] + bounds[2]) / 2;
      const centerY = (bounds[1] + bounds[3]) / 2;
      if (centerX > boxBase[0] - margin && centerX < boxBase[2] + margin &&
        centerY > boxBase[1] - margin && centerY < boxBase[3] + margin) {
        box[0] = Math.min(box[0], bounds[0]);
        box[1] = Math.min(box[1], bounds[1]);
        box[2] = Math.max(box[2], bounds[2]);
        box[3] = Math.max(box[3], bounds[3]);
      }
    });

    return box;
  }

  return null;
}

export function boxForTrip(trip) {
  const box = [180, 90, -180, -90];
  const add = (bounds) => {
    box[0] = Math.min(box[0], bounds[0]);
    box[1] = Math.min(box[1], bounds[1]);
    box[2] = Math.max(box[2], bounds[2]);
    box[3] = Math.max(box[3], bounds[3]);
  };

  trip.places.forEach((place) => {
    add(countryBoxFor(place) || [place.longitude - 3, place.latitude - 2, place.longitude + 3, place.latitude + 2]);
    add([place.longitude, place.latitude, place.longitude, place.latitude]);
  });

  if (box[2] - box[0] < 4) {
    const center = (box[0] + box[2]) / 2;
    box[0] = center - 2;
    box[2] = center + 2;
  }

  if (box[3] - box[1] < 3) {
    const center = (box[1] + box[3]) / 2;
    box[1] = center - 1.5;
    box[3] = center + 1.5;
  }

  return box;
}

function visibleTrips() {
  return state.trips
    .filter((trip) => matchesFilter(trip.person))
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
}

export function updateCountryHighlight() {
  const points = visibleTrips().flatMap((trip) => trip.places);
  if (!countryList.length) return;

  let count = 0;
  countryList.forEach((country) => {
    const hit = points.some((point) =>
      point.longitude >= country.bbox[0] && point.longitude <= country.bbox[2] &&
      point.latitude >= country.bbox[1] && point.latitude <= country.bbox[3] &&
      country.polys.some((polygon) => pointInPolygon(point.longitude, point.latitude, polygon))
    );

    country.path.classList.toggle("visited", hit);
    if (hit) count++;
  });

  const visitedCount = $("visitedCount");
  if (visitedCount) {
    visitedCount.textContent = count;
  }
}

export async function loadCountries() {
  try {
    const urls = [
      "https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json",
      "https://unpkg.com/world-atlas@2/countries-50m.json"
    ];

    let topo;
    for (const url of urls) {
      try {
        const response = await fetch(url);
        if (!response.ok) continue;
        topo = await response.json();
        break;
      } catch {
        // Try the next CDN.
      }
    }

    if (!topo || !window.topojson) throw new Error("map");

    const geo = window.topojson.feature(topo, topo.objects.countries);
    const layer = $("countryBoundaries");
    if (!layer) return;

    geo.features.forEach((feature) => {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("class", "country");
      path.setAttribute("d", geometryPath(feature.geometry));
      path.addEventListener("click", (event) => {
        event.stopPropagation();
        setMapStatus(feature.properties?.name || "Land");
      });
      layer.append(path);

      const geometry = feature.geometry;
      const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
      const bbox = [180, 90, -180, -90];
      polygons.forEach((polygon) => polygon[0].forEach(([lon, lat]) => {
        if (lon < bbox[0]) bbox[0] = lon;
        if (lat < bbox[1]) bbox[1] = lat;
        if (lon > bbox[2]) bbox[2] = lon;
        if (lat > bbox[3]) bbox[3] = lat;
      }));

      countryList.push({ path, polys: polygons, bbox });
    });

    updateCountryHighlight();
    setMapStatus("Detaillierte Ländergrenzen · 50m");
  } catch {
    setMapStatus("Weltkarte · Detaildaten offline");
  }
}

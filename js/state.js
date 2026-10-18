export const state = {
  trips: [],
  filter: "all",
  currentId: null,
  editingId: null,
  mode: "none",
  fileHandle: null,
  writeChain: Promise.resolve(),
  picking: null,
  scale: 1,
  tx: 0,
  ty: 0,
  down: false,
  sx: 0,
  sy: 0,
  dragDist: 0
};

export function matchesFilter(person) {
  return state.filter === "all" || (Array.isArray(state.filter) && state.filter.includes(person));
}

export const COLORS = {
  Carsten: "#d63c3c",
  Martina: "#2f6fd0",
  Gemeinsam: "#2e9a55"
};

export const SVGNS = "http://www.w3.org/2000/svg";
export const FILE_NAME = "trips.json";
export const HAS_FS = "showOpenFilePicker" in window && "showSaveFilePicker" in window;
export const PICKER_TYPES = [{ description: "JSON", accept: { "application/json": [".json"] } }];

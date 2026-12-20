// format.js - .chgscr files: one scene, JSON, version 2.
//
// The scene's name is the file name (bottom_bar.chgscr -> bottom_bar, drawBottomBar()).
// background.scene is the path of another .chgscr, relative to this one, drawn below
// as a placeholder. Sprites are named by their C name (SPR_BUTTON_A).
import { stringify } from "../common/json.js";

export const SCENE_EXT = ".chgscr";
export const SCENE_VERSION = 2;

export function stemOf(file) {
  const base = String(file).split(/[\\/]/).pop() || "";
  return base.toLowerCase().endsWith(SCENE_EXT) ? base.slice(0, -SCENE_EXT.length) : base;
}

export function defaultScene() {
  return {
    version: SCENE_VERSION,
    funcName: "",
    offset: false,
    clear: null,
    defaultFont: null,
    notes: "",
    background: { image: null, opacity: 0.6, fit: "stretch", scene: null },
    elements: [],
  };
}

/** Fills in what a scene file leaves out; name comes from the file. */
export function normalizeScene(data, name) {
  const d = defaultScene();
  const scene = Object.assign(d, data && typeof data === "object" ? data : {}, { name });
  scene.background = Object.assign(defaultScene().background, scene.background || {});
  scene.elements = Array.isArray(scene.elements) ? scene.elements : [];
  scene.version = SCENE_VERSION;
  return scene;
}

/** Parses a .chgscr: { scene } or { error }. */
export function parseScene(text, name) {
  if (!String(text).trim()) return { scene: normalizeScene({}, name) };
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { error: `not valid JSON: ${e.message}` };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return { error: "expected a JSON object" };
  if (data.elements !== undefined && !Array.isArray(data.elements)) return { error: "elements must be a list" };
  return { scene: normalizeScene(data, name) };
}

/** The file text: without the name (that is the file name). */
export function serializeScene(scene) {
  const { name, file, ...rest } = scene;
  return stringify({ ...rest, version: SCENE_VERSION });
}

/** A version 1 scene of ui-designer (scenes/<name>.json) -> a version 2 .chgscr object. */
export function migrateSceneV1(data) {
  const { name, ...rest } = data;
  const scene = { ...rest, version: SCENE_VERSION };
  if (scene.background && scene.background.scene) scene.background = { ...scene.background, scene: `${scene.background.scene}${SCENE_EXT}` };
  return scene;
}

/** Every sprite element that names `from` gets `to`. Returns how many changed. */
export function renameSpriteInScene(scene, from, to) {
  let n = 0;
  for (const el of scene.elements || []) {
    if (el.type === "sprite" && el.sprite === from) { el.sprite = to; n++; }
  }
  return n;
}

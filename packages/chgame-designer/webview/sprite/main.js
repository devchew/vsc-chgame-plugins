// main.js - the sprite editor (.chgspr): draw, animate, turn. Ported from DiamondMine's
// ui-designer/sprite-editor.js. Pixels are palette indices 0..15; 15 is transparent
// (SPRITE_TRANSPARENT). The document in VS Code is the only source of truth: every
// finished change sends the whole sprite to the host. Undo, redo and save are VS Code's.
import "../shared/base.css";
import "./style.css";
import { checkSprite, spriteCName } from "../../src/sprites/format.js";
import { headerFor, groupOf } from "../../src/sprites/headers.js";
import { post, on, ask, notify, prefs, setPrefs, savePrefs } from "../shared/bridge.js";

const T = 15;
const MAX_FRAME = 128;
const MAX_FRAMES = 32;

let ed = null;      // the sprite and the editor's state
let project = null; // { palette, paletteRGB, spritesCfg }
let file = "";      // the .chgspr, relative to the workspace root
let docError = null;

// ------------------------------------------------------------------ model
function blank(w, h) { return new Uint8Array(w * h).fill(T); }

const frame = () => ed.frames[ed.cur];

// pushUndo() before a change, as in the old editor; refresh() after it sends the sprite.
function pushUndo() {
  ed.pending = true;
}

function toData() {
  const data = { ...ed.extra, version: 1 };
  if (ed.name) data.name = ed.name;
  if (ed.group !== null && ed.group !== undefined) data.group = ed.group;
  data.kind = ed.kind;
  data.w = ed.w;
  data.h = ed.h;
  data.frames = ed.frames.map((f) => {
    const rows = [];
    for (let y = 0; y < ed.h; y++) {
      let r = "";
      for (let x = 0; x < ed.w; x++) r += f[y * ed.w + x].toString(16);
      rows.push(r);
    }
    return rows;
  });
  return data;
}

function commit() {
  ed.pending = false;
  post({ type: "edit", data: toData() });
}

// The document's text -> ed. Tools, colours, zoom and the current frame stay.
function setDocument(text) {
  let data;
  try {
    data = text.trim() ? JSON.parse(text) : { version: 1, kind: "single", w: 16, h: 16, frames: [Array(16).fill("f".repeat(16))] };
  } catch (e) {
    return fail(`not valid JSON: ${e.message}`);
  }
  const r = checkSprite(data, file);
  if (r.error) return fail(r.error);
  docError = null;
  const s = r.sprite;
  // eslint-disable-next-line no-unused-vars
  const { version, name, group, kind, w, h, frames, ...extra } = data;
  const view = ed || {
    cur: 0, tool: "pencil", primary: 1, secondary: T,
    mirrorX: false, mirrorY: false, onion: true, grid: true, tile: false, play: true, fps: 6, allFrames: false,
    drag: null, hover: null, zoom: 16, anim: 0, warning: null,
  };
  const sizeChanged = !ed || ed.w !== s.w || ed.h !== s.h;
  ed = Object.assign(view, {
    name: s.name, group: s.group, kind: s.kind, w: s.w, h: s.h, extra,
    frames: s.frames.map((f) => Uint8Array.from(f.flat())),
    pending: false, drag: null,
  });
  ed.cur = Math.min(ed.cur, ed.frames.length - 1);
  ed.warning = r.warning || null;
  $("app").hidden = false;
  if (sizeChanged) fitZoom();
  refresh();
  return true;
}

function fail(message) {
  docError = message;
  showMsg(`${file}: ${message}. Fix it in the text editor (Reopen Editor With… → Text Editor).`, "error");
  if (!ed) $("app").hidden = true;
  return false;
}

// ------------------------------------------------------------------ UI skeleton
const $ = (id) => document.getElementById(id);
const root = document.body;

function build() {
  document.body.innerHTML = `
  <div class="se-bar">
    <strong id="seTitle" class="logo"></strong>
    <button id="seRename" title="Rename the file: the C name comes from it (scenes that use the sprite follow)">Rename…</button>
    <label title="The header the sprite goes into with [sprites] layout=groups. Empty: the folder's name.">group <input id="seGroup" type="text" spellcheck="false" size="12"></label>
    <label>type <select id="seKind">
      <option value="single">single</option>
      <option value="frames">animation</option>
      <option value="r4">4 turns</option>
    </select></label>
    <label>size <input id="seW" type="number" min="1" max="${MAX_FRAME}"> x <input id="seH" type="number" min="1" max="${MAX_FRAME}"></label>
    <select id="seAnchor" title="Where the old pixels stay when you resize">
      <option value="tl">keep top-left</option><option value="c">keep centre</option>
    </select>
    <button id="seResize">Resize</button>
    <span class="grow"></span>
    <code id="seCName" class="status"></code>
    <button id="seImport" title="Load a PNG/JPG; colours go to the nearest palette colour">Import image…</button>
  </div>
  <div id="seMsg" class="banner" hidden></div>
  <div class="se-main" id="app" hidden>
    <aside class="se-left">
      <h2>Tools</h2>
      <div class="tools" id="seTools">
        <button data-tool="pencil" title="Pencil (B). Left: colour 1, right: colour 2">Pencil <kbd>B</kbd></button>
        <button data-tool="eraser" title="Eraser: transparent (E)">Eraser <kbd>E</kbd></button>
        <button data-tool="fill" title="Flood fill (G)">Fill <kbd>G</kbd></button>
        <button data-tool="picker" title="Pick a colour (I, or Alt+click)">Picker <kbd>I</kbd></button>
        <button data-tool="line" title="Line (L)">Line <kbd>L</kbd></button>
        <button data-tool="rect" title="Rectangle (R)">Rect <kbd>R</kbd></button>
        <button data-tool="frect" title="Filled rectangle (Shift+R)">Fill rect <kbd>⇧R</kbd></button>
        <button data-tool="move" title="Drag the pixels around, wrapping at the edges (M)">Move <kbd>M</kbd></button>
      </div>
      <label class="check"><input type="checkbox" id="seMirrorX"> mirror ↔</label>
      <label class="check"><input type="checkbox" id="seMirrorY"> mirror ↕</label>
      <h2>Colours <span class="hint">left / right click</span></h2>
      <div class="se-current"><div id="sePrimary" class="swatch"></div><div id="seSecondary" class="swatch"></div><span id="seColInfo" class="status"></span></div>
      <div id="sePalette" class="palette"></div>
      <h2>Transform</h2>
      <div class="btn-grid">
        <button id="seFlipH" title="Flip left-right">⇋ flip</button>
        <button id="seFlipV" title="Flip top-bottom">⇵ flip</button>
        <button id="seRot" title="Turn 90° clockwise (square sprites)">↻ 90°</button>
        <button id="seShL" title="Shift left, wrapping">←</button>
        <button id="seShR" title="Shift right, wrapping">→</button>
        <button id="seShU" title="Shift up, wrapping">↑</button>
        <button id="seShD" title="Shift down, wrapping">↓</button>
        <button id="seOutline" title="Outline the shape in colour 1 (around non-transparent pixels)">outline</button>
        <button id="seClear" class="danger" title="Clear to transparent">clear</button>
      </div>
      <label class="check"><input type="checkbox" id="seAll"> apply to all frames</label>
    </aside>
    <section class="se-center">
      <div class="viewbar">
        <button id="seZoomOut">-</button><span id="seZoom"></span><button id="seZoomIn">+</button>
        <label><input type="checkbox" id="seGrid"> grid</label>
        <label><input type="checkbox" id="seOnion"> onion skin</label>
        <span class="grow"></span>
        <span id="sePos" class="status"></span>
      </div>
      <div class="se-canvas-wrap"><canvas id="seCanvas" tabindex="0"></canvas></div>
    </section>
    <aside class="se-right">
      <h2>Preview</h2>
      <div id="sePreview" class="se-preview"></div>
      <label class="check"><input type="checkbox" id="seTile"> tile 3x3 (map tiles)</label>
      <div id="seAnimBox">
        <label class="check"><input type="checkbox" id="sePlay"> play</label>
        <label class="check">fps <input type="number" id="seFps" min="1" max="60"></label>
      </div>
      <div id="seFramesBox">
        <h2>Frames <span class="hint">SPR_X[0..n-1]</span></h2>
        <div id="seFrames" class="se-frames"></div>
        <div class="btn-grid">
          <button id="seAddFrame" title="New empty frame after this one">+ new</button>
          <button id="seDupFrame" title="Copy of this frame after it">+ copy</button>
          <button id="seDelFrame" class="danger">delete</button>
          <button id="seFrameL" title="Move this frame left">◀ move</button>
          <button id="seFrameR" title="Move this frame right">move ▶</button>
        </div>
      </div>
      <div id="seR4Box"><h2>Turns <span class="hint">SPR_X[0..3]</span></h2><div id="seTurns" class="se-preview"></div></div>
      <p class="note" id="seHelp"></p>
    </aside>
  </div>
  <input type="file" id="seFile" accept="image/*" hidden>`;
  wire();
}

// ------------------------------------------------------------------ drawing
let cv, c2;
const rgb = (i) => project.paletteRGB[i];
const css = (i) => (i === T ? null : `rgb(${rgb(i).join(",")})`);

function fitZoom() {
  const wrap = root.querySelector(".se-canvas-wrap");
  const z = Math.floor(Math.min((wrap.clientWidth - 30) / ed.w, (wrap.clientHeight - 30) / ed.h));
  setZoom(Math.max(2, Math.min(48, z || 16)));
}

function setZoom(z) {
  ed.zoom = Math.max(1, Math.min(64, z));
  $("seZoom").textContent = ed.zoom + "x";
  draw();
}

function frameImage(f, w = ed.w, h = ed.h) {
  const img = new ImageData(w, h);
  for (let i = 0; i < f.length; i++) {
    if (f[i] === T) continue;
    const c = rgb(f[i]);
    img.data[i * 4] = c[0]; img.data[i * 4 + 1] = c[1]; img.data[i * 4 + 2] = c[2]; img.data[i * 4 + 3] = 255;
  }
  return img;
}

function toCanvas(f, w = ed.w, h = ed.h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d").putImageData(frameImage(f, w, h), 0, 0);
  return c;
}

function draw() {
  if (!ed) return;
  cv = $("seCanvas");
  c2 = cv.getContext("2d");
  const z = ed.zoom, w = ed.w, h = ed.h;
  cv.width = w * z; cv.height = h * z;
  c2.imageSmoothingEnabled = false;
  const cs = Math.max(4, Math.floor(z / 2));
  for (let y = 0; y < h * z; y += cs)
    for (let x = 0; x < w * z; x += cs) {
      c2.fillStyle = ((x + y) / cs) % 2 ? "#3a3a44" : "#2c2c34";
      c2.fillRect(x, y, cs, cs);
    }
  if (ed.onion && ed.kind === "frames" && ed.frames.length > 1) {
    c2.globalAlpha = 0.25;
    c2.drawImage(toCanvas(ed.frames[(ed.cur - 1 + ed.frames.length) % ed.frames.length]), 0, 0, w * z, h * z);
    c2.globalAlpha = 1;
  }
  c2.drawImage(toCanvas(frame()), 0, 0, w * z, h * z);
  if (ed.grid && z >= 6) {
    c2.strokeStyle = "rgba(255,255,255,0.08)";
    c2.beginPath();
    for (let x = 1; x < w; x++) { c2.moveTo(x * z + 0.5, 0); c2.lineTo(x * z + 0.5, h * z); }
    for (let y = 1; y < h; y++) { c2.moveTo(0, y * z + 0.5); c2.lineTo(w * z, y * z + 0.5); }
    c2.stroke();
    // every 8 px a stronger line, and the centre lines
    c2.strokeStyle = "rgba(255,204,34,0.25)";
    c2.beginPath();
    for (let x = 8; x < w; x += 8) { c2.moveTo(x * z + 0.5, 0); c2.lineTo(x * z + 0.5, h * z); }
    for (let y = 8; y < h; y += 8) { c2.moveTo(0, y * z + 0.5); c2.lineTo(w * z, y * z + 0.5); }
    c2.stroke();
  }
  if (ed.hover && !ed.drag) {
    c2.strokeStyle = "rgba(255,255,255,0.9)";
    c2.strokeRect(ed.hover.x * z + 0.5, ed.hover.y * z + 0.5, z - 1, z - 1);
    if (ed.mirrorX) c2.strokeRect((w - 1 - ed.hover.x) * z + 0.5, ed.hover.y * z + 0.5, z - 1, z - 1);
    if (ed.mirrorY) c2.strokeRect(ed.hover.x * z + 0.5, (h - 1 - ed.hover.y) * z + 0.5, z - 1, z - 1);
  }
  if (ed.mirrorX || ed.mirrorY) {
    c2.strokeStyle = "rgba(102,238,255,0.6)";
    c2.beginPath();
    if (ed.mirrorX) { c2.moveTo(w * z / 2, 0); c2.lineTo(w * z / 2, h * z); }
    if (ed.mirrorY) { c2.moveTo(0, h * z / 2); c2.lineTo(w * z, h * z / 2); }
    c2.stroke();
  }
  drawPreview();
}

function previewCanvas(f, scale, tile) {
  const n = tile ? 3 : 1;
  const c = document.createElement("canvas");
  c.className = "thumb";
  c.width = ed.w * n; c.height = ed.h * n;
  const g = c.getContext("2d");
  const src = toCanvas(f);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) g.drawImage(src, i * ed.w, j * ed.h);
  c.style.width = c.width * scale + "px";
  c.style.height = c.height * scale + "px";
  return c;
}

function drawPreview() {
  const box = $("sePreview");
  box.innerHTML = "";
  const f = ed.kind === "frames" && ed.play && ed.frames.length > 1 ? ed.frames[ed.anim % ed.frames.length] : frame();
  for (const s of [1, 2, 4]) if (ed.w * s * (ed.tile ? 3 : 1) <= 260) box.appendChild(previewCanvas(f, s, ed.tile));
  if (ed.kind === "r4") {
    const turns = $("seTurns");
    turns.innerHTML = "";
    let t = frame();
    for (let r = 0; r < 4; r++) {
      const d = document.createElement("div");
      d.className = "se-turn";
      d.appendChild(previewCanvas(t, 2, false));
      const l = document.createElement("span");
      l.textContent = `[${r}] ${r * 90}°`;
      d.appendChild(l);
      turns.appendChild(d);
      if (ed.w === ed.h) t = rotate(t, ed.w);
    }
  }
}

let animTimer = null;
function startAnim() {
  clearInterval(animTimer);
  animTimer = setInterval(() => {
    if (!ed || ed.kind !== "frames" || !ed.play || ed.frames.length < 2) return;
    ed.anim++;
    drawPreview();
  }, 1000 / (ed?.fps || 6));
}

function renderFrames() {
  const box = $("seFrames");
  box.innerHTML = "";
  ed.frames.forEach((f, i) => {
    const d = document.createElement("div");
    d.className = "se-frame" + (i === ed.cur ? " active" : "");
    d.appendChild(previewCanvas(f, Math.max(1, Math.floor(32 / Math.max(ed.w, ed.h))), false));
    const l = document.createElement("span");
    l.textContent = i;
    d.appendChild(l);
    d.onclick = () => { ed.cur = i; refresh(); };
    box.appendChild(d);
  });
}

function renderPalette() {
  const box = $("sePalette");
  box.innerHTML = "";
  project.palette.forEach((hex, i) => {
    const b = document.createElement("button");
    b.className = "swatch" + (i === ed.primary ? " active" : "") + (i === ed.secondary ? " active2" : "") + (i === T ? " none" : "");
    if (i !== T) b.style.background = "#" + hex;
    b.textContent = i;
    b.title = i === T ? "15: transparent" : `${i}  #${hex}`;
    b.onclick = () => { ed.primary = i; renderPalette(); };
    b.oncontextmenu = (e) => { e.preventDefault(); ed.secondary = i; renderPalette(); };
    box.appendChild(b);
  });
  for (const [id, i] of [["sePrimary", ed.primary], ["seSecondary", ed.secondary]]) {
    const el = $(id);
    el.className = "swatch" + (i === T ? " none" : "");
    el.style.background = i === T ? "" : css(i);
    el.title = id === "sePrimary" ? "colour 1 (left button)" : "colour 2 (right button)";
  }
  $("seColInfo").textContent = `${ed.primary} / ${ed.secondary === T ? "transparent" : ed.secondary}`;
}

function refresh() {
  if (!ed) return;
  $("seW").value = ed.w; $("seH").value = ed.h;
  $("seKind").value = ed.kind;
  for (const b of root.querySelectorAll("#seTools button")) b.classList.toggle("active", b.dataset.tool === ed.tool);
  for (const [id, k] of [["seMirrorX", "mirrorX"], ["seMirrorY", "mirrorY"], ["seGrid", "grid"], ["seOnion", "onion"], ["seTile", "tile"], ["sePlay", "play"], ["seAll", "allFrames"]])
    $(id).checked = ed[k];
  $("seFps").value = ed.fps;
  $("seFramesBox").hidden = ed.kind !== "frames";
  $("seAnimBox").hidden = ed.kind !== "frames";
  $("seR4Box").hidden = ed.kind !== "r4";
  $("seRot").disabled = ed.w !== ed.h;
  const name = spriteCName({ name: ed.name }, file);
  const ref = ed.kind === "frames" && ed.frames.length > 1 ? `${name}[${ed.frames.length}]` : ed.kind === "r4" ? `${name}[4]` : name;
  const cfg = project.spritesCfg || {};
  const h = headerFor({ file, group: ed.group, cname: name }, cfg);
  $("seCName").textContent = `${ref}  ${ed.w}x${ed.h}  →  ${h.error ? h.error : h.header}`;
  $("seCName").title = cfg.output ? `${cfg.output}/${h.header || ""}` : "No headers are written: set [sprites] output in chgame.ini";
  const g = $("seGroup");
  if (document.activeElement !== g) g.value = ed.group ?? "";
  g.placeholder = groupOf({ file, group: null }, cfg.dir || "") || "(main header)";
  g.disabled = (cfg.layout || "groups") !== "groups";
  $("seHelp").textContent = {
    single: "One bitmap: gfx_blit(" + name + ", x, y, " + name + "_W, " + name + "_H, SPRITE_TRANSPARENT).",
    frames: `${ed.frames.length} frame${ed.frames.length === 1 ? "" : "s"}: pick one with ${name}[frame], ${name}_FRAMES of them.`,
    r4: "Draw one direction; the header holds it turned 90, 180 and 270° clockwise too. Needs a square sprite.",
  }[ed.kind];
  if (!docError) showMsg(ed.warning, "warn");
  if (ed.pending && !ed.drag) commit();
  renderPalette();
  renderFrames();
  draw();
}

function showMsg(text, kind = "info") {
  const m = $("seMsg");
  m.hidden = !text;
  m.textContent = text || "";
  m.className = "banner " + kind;
}

// ------------------------------------------------------------------ pixel ops
function rotate(f, n) { // square, clockwise
  const o = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) o[y * n + x] = f[(n - 1 - x) * n + y];
  return o;
}

function flipH(f) {
  const o = new Uint8Array(f.length);
  for (let y = 0; y < ed.h; y++) for (let x = 0; x < ed.w; x++) o[y * ed.w + x] = f[y * ed.w + ed.w - 1 - x];
  return o;
}

function flipV(f) {
  const o = new Uint8Array(f.length);
  for (let y = 0; y < ed.h; y++) o.set(f.subarray((ed.h - 1 - y) * ed.w, (ed.h - y) * ed.w), y * ed.w);
  return o;
}

function shift(f, dx, dy) {
  const o = new Uint8Array(f.length), w = ed.w, h = ed.h;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) o[y * w + x] = f[(((y - dy) % h + h) % h) * w + (((x - dx) % w) + w) % w];
  return o;
}

function outline(f, c) {
  const o = f.slice(), w = ed.w, h = ed.h;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (f[y * w + x] !== T) continue;
      const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
        const nx = x + dx, ny = y + dy;
        return nx >= 0 && ny >= 0 && nx < w && ny < h && f[ny * w + nx] !== T;
      });
      if (near) o[y * w + x] = c;
    }
  return o;
}

// Runs op(frame) on the current frame, or on all with "apply to all frames".
function transform(op) {
  pushUndo();
  if (ed.allFrames) ed.frames = ed.frames.map(op);
  else ed.frames[ed.cur] = op(frame());
  refresh();
}

function setPx(f, x, y, c) {
  const pts = [[x, y]];
  if (ed.mirrorX) pts.push([ed.w - 1 - x, y]);
  if (ed.mirrorY) pts.push([x, ed.h - 1 - y]);
  if (ed.mirrorX && ed.mirrorY) pts.push([ed.w - 1 - x, ed.h - 1 - y]);
  for (const [px, py] of pts) if (px >= 0 && py >= 0 && px < ed.w && py < ed.h) f[py * ed.w + px] = c;
}

function linePts(x0, y0, x1, y1) {
  const pts = [], dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  for (;;) {
    pts.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = err * 2;
    if (e2 > -dy) { err -= dy; x0 += sx; }
    if (e2 < dx) { err += dx; y0 += sy; }
  }
  return pts;
}

function flood(f, x, y, c) {
  const w = ed.w, h = ed.h, from = f[y * w + x];
  if (from === c) return;
  const stack = [[x, y]];
  while (stack.length) {
    const [px, py] = stack.pop();
    if (px < 0 || py < 0 || px >= w || py >= h || f[py * w + px] !== from) continue;
    f[py * w + px] = c;
    stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
  }
}

// ------------------------------------------------------------------ mouse
function pixelAt(e) {
  const r = cv.getBoundingClientRect();
  return {
    x: Math.floor((e.clientX - r.left) * (cv.width / r.width) / ed.zoom),
    y: Math.floor((e.clientY - r.top) * (cv.height / r.height) / ed.zoom),
  };
}

function onDown(e) {
  if (!ed || (e.button !== 0 && e.button !== 2)) return;
  e.preventDefault();
  $("seCanvas").focus();
  const p = pixelAt(e);
  const inside = p.x >= 0 && p.y >= 0 && p.x < ed.w && p.y < ed.h;
  let tool = ed.tool;
  if (e.altKey) tool = "picker";
  const color = tool === "eraser" ? T : e.button === 2 ? ed.secondary : ed.primary;
  if (tool === "picker") {
    if (!inside) return;
    const v = frame()[p.y * ed.w + p.x];
    if (e.button === 2) ed.secondary = v; else ed.primary = v;
    renderPalette();
    return;
  }
  if (tool === "fill") {
    if (!inside) return;
    pushUndo();
    flood(frame(), p.x, p.y, color);
    refresh();
    return;
  }
  pushUndo();
  ed.drag = { tool, color, start: p, last: p, base: frame().slice() };
  if (tool === "pencil" || tool === "eraser") setPx(frame(), p.x, p.y, color);
  draw();
}

function onMove(e) {
  if (!ed) return;
  const p = pixelAt(e);
  const inside = p.x >= 0 && p.y >= 0 && p.x < ed.w && p.y < ed.h;
  $("sePos").textContent = inside ? `x ${p.x}  y ${p.y}  ·  ${frame()[p.y * ed.w + p.x] === T ? "transparent" : "colour " + frame()[p.y * ed.w + p.x]}` : "";
  const d = ed.drag;
  if (!d) {
    const h = inside && e.target === cv ? p : null;
    if (h?.x !== ed.hover?.x || h?.y !== ed.hover?.y) { ed.hover = h; draw(); }
    return;
  }
  const f = frame();
  if (d.tool === "pencil" || d.tool === "eraser") {
    for (const [x, y] of linePts(d.last.x, d.last.y, p.x, p.y)) setPx(f, x, y, d.color);
  } else if (d.tool === "move") {
    ed.frames[ed.cur] = shift(d.base, p.x - d.start.x, p.y - d.start.y);
  } else {
    f.set(d.base);
    let { x: x0, y: y0 } = d.start, x1 = p.x, y1 = p.y;
    if (e.shiftKey && d.tool === "line") { if (Math.abs(x1 - x0) > Math.abs(y1 - y0)) y1 = y0; else x1 = x0; }
    if (d.tool === "line") for (const [x, y] of linePts(x0, y0, x1, y1)) setPx(f, x, y, d.color);
    else {
      const xa = Math.min(x0, x1), xb = Math.max(x0, x1), ya = Math.min(y0, y1), yb = Math.max(y0, y1);
      for (let y = ya; y <= yb; y++)
        for (let x = xa; x <= xb; x++)
          if (d.tool === "frect" || x === xa || x === xb || y === ya || y === yb) setPx(f, x, y, d.color);
    }
  }
  d.last = p;
  draw();
}

function onUp() {
  if (!ed || !ed.drag) return;
  ed.drag = null;
  refresh();
}

// ------------------------------------------------------------------ structure
async function setKind(kind) {
  if (kind === "r4" && ed.w !== ed.h) {
    notify(`4 turns need a square sprite; this one is ${ed.w}x${ed.h}. Resize it first.`, "warning");
    $("seKind").value = ed.kind;
    return;
  }
  if (kind !== "frames" && ed.frames.length > 1 &&
      (await ask(`Keep only frame ${ed.cur} of ${ed.frames.length}?`, ["Keep it"])) !== "Keep it") { $("seKind").value = ed.kind; return; }
  pushUndo();
  if (kind !== "frames") { ed.frames = [frame()]; ed.cur = 0; }
  ed.kind = kind;
  refresh();
}

function resize(w, h, anchor) {
  w = Math.max(1, Math.min(MAX_FRAME, w | 0));
  h = Math.max(1, Math.min(MAX_FRAME, h | 0));
  if (w === ed.w && h === ed.h) return;
  if (ed.kind === "r4" && w !== h) { notify("4 turns need a square sprite.", "warning"); refresh(); return; }
  pushUndo();
  const ox = anchor === "c" ? Math.floor((w - ed.w) / 2) : 0, oy = anchor === "c" ? Math.floor((h - ed.h) / 2) : 0;
  ed.frames = ed.frames.map((f) => {
    const o = blank(w, h);
    for (let y = 0; y < ed.h; y++)
      for (let x = 0; x < ed.w; x++) {
        const nx = x + ox, ny = y + oy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) o[ny * w + nx] = f[y * ed.w + x];
      }
    return o;
  });
  ed.w = w; ed.h = h;
  fitZoom();
  refresh();
}

function frameOp(op) {
  pushUndo();
  const fr = ed.frames, i = ed.cur;
  if (op === "add" && fr.length < MAX_FRAMES) { fr.splice(i + 1, 0, blank(ed.w, ed.h)); ed.cur++; }
  if (op === "dup" && fr.length < MAX_FRAMES) { fr.splice(i + 1, 0, frame().slice()); ed.cur++; }
  if (op === "del" && fr.length > 1) { fr.splice(i, 1); ed.cur = Math.min(i, fr.length - 1); }
  if (op === "left" && i > 0) { [fr[i - 1], fr[i]] = [fr[i], fr[i - 1]]; ed.cur--; }
  if (op === "right" && i < fr.length - 1) { [fr[i + 1], fr[i]] = [fr[i], fr[i + 1]]; ed.cur++; }
  refresh();
}

// Nearest palette colour; alpha below 128 is transparent (as png2h.py).
function importImage(blob) {
  const img = new Image();
  img.onload = async () => {
    const iw = img.naturalWidth, ih = img.naturalHeight;
    const c = document.createElement("canvas");
    c.width = iw; c.height = ih;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, iw, ih).data;
    const pal = project.paletteRGB;
    const px = new Uint8Array(iw * ih);
    let off = 0;
    for (let i = 0; i < iw * ih; i++) {
      if (d[i * 4 + 3] < 128) { px[i] = T; continue; }
      let best = 0, bd = Infinity;
      for (let k = 0; k < 16; k++) {
        if (k === T) continue;
        const e = (pal[k][0] - d[i * 4]) ** 2 + (pal[k][1] - d[i * 4 + 1]) ** 2 + (pal[k][2] - d[i * 4 + 2]) ** 2;
        if (e < bd) { bd = e; best = k; }
      }
      if (bd) off++;
      px[i] = best;
    }
    // A strip that splits into frames of the current size becomes an animation.
    let fw = iw, n = 1;
    if (ih === ed.h && iw > ed.w && iw % ed.w === 0 && iw / ed.w <= MAX_FRAMES &&
        (await ask(`Split the ${iw}x${ih} image into ${iw / ed.w} frames of ${ed.w}x${ed.h}?`, ["Split", "One image"])) === "Split") { fw = ed.w; n = iw / ed.w; }
    if (fw > MAX_FRAME || ih > MAX_FRAME) { notify(`Too big: ${MAX_FRAME}x${MAX_FRAME} at most per frame.`, "warning"); return; }
    pushUndo();
    ed.frames = [];
    for (let k = 0; k < n; k++) {
      const f = new Uint8Array(fw * ih);
      for (let y = 0; y < ih; y++) for (let x = 0; x < fw; x++) f[y * fw + x] = px[y * iw + k * fw + x];
      ed.frames.push(f);
    }
    ed.w = fw; ed.h = ih; ed.cur = 0;
    if (n > 1) ed.kind = "frames";
    else if (ed.kind === "frames") ed.kind = "single";
    if (ed.kind === "r4" && fw !== ih) ed.kind = "single";
    ed.warning = off ? `${off} pixels were not palette colours and now use the nearest one.` : null;
    fitZoom();
    refresh();
  };
  img.src = URL.createObjectURL(blob);
}

// ------------------------------------------------------------------ wiring
function wire() {
  for (const b of root.querySelectorAll("#seTools button")) b.onclick = () => { ed.tool = b.dataset.tool; refresh(); };
  const cvs = $("seCanvas");
  cvs.addEventListener("mousedown", onDown);
  cvs.addEventListener("contextmenu", (e) => e.preventDefault());
  cvs.addEventListener("mouseleave", () => { if (ed) { ed.hover = null; draw(); } });
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
  cvs.addEventListener("wheel", (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setZoom(ed.zoom + (e.deltaY < 0 ? 1 : -1) * Math.max(1, Math.floor(ed.zoom / 8)));
  }, { passive: false });

  const flags = [["seMirrorX", "mirrorX"], ["seMirrorY", "mirrorY"], ["seGrid", "grid"], ["seOnion", "onion"], ["seTile", "tile"], ["sePlay", "play"], ["seAll", "allFrames"]];
  for (const [id, k] of flags) $(id).onchange = () => { ed[k] = $(id).checked; draw(); };
  $("seFps").oninput = () => { ed.fps = Math.max(1, Math.min(60, +$("seFps").value || 6)); startAnim(); };
  $("seZoomIn").onclick = () => setZoom(ed.zoom + Math.max(1, Math.floor(ed.zoom / 8)));
  $("seZoomOut").onclick = () => setZoom(ed.zoom - Math.max(1, Math.floor(ed.zoom / 8)));
  $("seGroup").onchange = () => {
    const v = $("seGroup").value.trim();
    pushUndo();
    ed.group = v || null;
    refresh();
  };
  $("seRename").onclick = () => post({ type: "rename" });
  $("seKind").onchange = () => setKind($("seKind").value);
  $("seResize").onclick = () => resize(+$("seW").value, +$("seH").value, $("seAnchor").value);
  for (const id of ["seW", "seH"]) $(id).onkeydown = (e) => { if (e.key === "Enter") $("seResize").click(); };
  $("seFlipH").onclick = () => transform(flipH);
  $("seFlipV").onclick = () => transform(flipV);
  $("seRot").onclick = () => transform((f) => rotate(f, ed.w));
  $("seShL").onclick = () => transform((f) => shift(f, -1, 0));
  $("seShR").onclick = () => transform((f) => shift(f, 1, 0));
  $("seShU").onclick = () => transform((f) => shift(f, 0, -1));
  $("seShD").onclick = () => transform((f) => shift(f, 0, 1));
  $("seOutline").onclick = () => transform((f) => outline(f, ed.primary === T ? 0 : ed.primary));
  $("seClear").onclick = () => transform((f) => blank(ed.w, ed.h));
  $("seAddFrame").onclick = () => frameOp("add");
  $("seDupFrame").onclick = () => frameOp("dup");
  $("seDelFrame").onclick = () => frameOp("del");
  $("seFrameL").onclick = () => frameOp("left");
  $("seFrameR").onclick = () => frameOp("right");
  $("seImport").onclick = () => $("seFile").click();
  $("seFile").onchange = () => { const f = $("seFile").files[0]; if (f) importImage(f); $("seFile").value = ""; };

  document.addEventListener("keydown", (e) => {
    if (!ed) return;
    const t = e.target;
    const typing = t && ((t.tagName === "INPUT" && t.type !== "checkbox") || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (e.key === "Escape" && typing) { t.blur(); return; }
    if (typing) return;
    if (mod || e.altKey) return; // undo, redo and save: VS Code's keys
    const tools = { b: "pencil", e: "eraser", g: "fill", i: "picker", l: "line", m: "move" };
    if (key === "r") { ed.tool = e.shiftKey ? "frect" : "rect"; refresh(); return; }
    if (tools[key]) { ed.tool = tools[key]; refresh(); return; }
    if (key === "x") { [ed.primary, ed.secondary] = [ed.secondary, ed.primary]; renderPalette(); return; }
    if (e.key === "," || e.key === "<") { ed.cur = (ed.cur - 1 + ed.frames.length) % ed.frames.length; refresh(); return; }
    if (e.key === "." || e.key === ">") { ed.cur = (ed.cur + 1) % ed.frames.length; refresh(); return; }
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[e.key]) { e.preventDefault(); transform((f) => shift(f, ...arrows[e.key])); }
  }, true);
  document.addEventListener("paste", (e) => {
    if (!ed) return;
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
    if (item) { e.preventDefault(); e.stopImmediatePropagation(); importImage(item.getAsFile()); }
  }, true);
  window.addEventListener("resize", () => { if (ed) draw(); });
}

// ------------------------------------------------------------------ host messages
const VIEW_PREFS = ["grid", "onion", "tile", "play", "fps", "mirrorX", "mirrorY"];

function setProject(p) {
  project = p;
  project.paletteRGB = p.palette.map((h) => [0, 2, 4].map((i) => parseInt(h.substr(i, 2), 16)));
}

on("init", (m) => {
  setPrefs(m.prefs);
  file = m.file;
  $("seTitle").textContent = m.file.split("/").pop();
  $("seTitle").title = m.file;
  setProject(m.project);
  setDocument(m.text);
  if (ed) for (const k of VIEW_PREFS) if (prefs[k] !== undefined) ed[k] = prefs[k];
  refresh();
  startAnim();
  $("seCanvas").focus();
  post({ type: "initialized" });
});

on("doc", (m) => {
  if (ed) ed.drag = null;
  setDocument(m.text);
});

on("project", (m) => {
  setProject(m.project);
  if (m.file) {
    file = m.file;
    $("seTitle").textContent = m.file.split("/").pop();
    $("seTitle").title = m.file;
  }
  refresh();
});

build();
// view settings (grid, onion skin, ...) are kept for the next sprite
for (const id of ["seGrid", "seOnion", "seTile", "sePlay", "seFps", "seMirrorX", "seMirrorY"])
  $(id).addEventListener("change", () => {
    for (const k of VIEW_PREFS) prefs[k] = ed[k];
    savePrefs();
  });
post({ type: "ready" });

// render.js - draws a scene into a 4 bpp "framebuffer" the way CHGfx does on the device.
// The algorithms follow CHGfx_draw.cpp / CHGfx_extras.cpp / CHGfx_textfx.cpp, so what
// you see in the editor is what gfx_* calls will draw. Index 255 = nothing drawn.

export const EMPTY = 255;

export class Gfx {
  constructor(w, h, project) {
    this.w = w;
    this.h = h;
    this.fb = new Uint8Array(w * h).fill(EMPTY);
    this.project = project;
    this.font = null;           // null = built-in 5x7
    this.track = null;          // when set: {x0,y0,x1,y1} grown by every pixel drawn
  }

  clear(c) { this.fb.fill(c & 15); }

  pixel(x, y, c) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) {
      if (this.track) this._grow(x, y);
      return;
    }
    this.fb[y * this.w + x] = c & 15;
    if (this.track) this._grow(x, y);
  }

  _grow(x, y) {
    const t = this.track;
    if (x < t.x0) t.x0 = x;
    if (y < t.y0) t.y0 = y;
    if (x + 1 > t.x1) t.x1 = x + 1;
    if (y + 1 > t.y1) t.y1 = y + 1;
  }

  hline(x, y, w, c) { for (let i = 0; i < w; i++) this.pixel(x + i, y, c); }
  vline(x, y, h, c) { for (let i = 0; i < h; i++) this.pixel(x, y + i, c); }

  fillRect(x, y, w, h, c) {
    if (w <= 0 || h <= 0) return;
    for (let j = 0; j < h; j++) this.hline(x, y + j, w, c);
  }

  rect(x, y, w, h, c) {
    if (w <= 0 || h <= 0) return;
    this.hline(x, y, w, c);
    this.hline(x, y + h - 1, w, c);
    this.vline(x, y, h, c);
    this.vline(x + w - 1, y, h, c);
  }

  line(x0, y0, x1, y1, c) {
    if (y0 === y1) { this.hline(Math.min(x0, x1), y0, Math.abs(x1 - x0) + 1, c); return; }
    if (x0 === x1) { this.vline(x0, Math.min(y0, y1), Math.abs(y1 - y0) + 1, c); return; }
    const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    for (;;) {
      this.pixel(x0, y0, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = err * 2;
      if (e2 > -dy) { err -= dy; x0 += sx; }
      if (e2 < dx) { err += dx; y0 += sy; }
    }
  }

  circle(cx, cy, r, c) {
    let x = 0, y = r, d = 3 - 2 * r;
    while (x <= y) {
      this.pixel(cx + x, cy + y, c); this.pixel(cx - x, cy + y, c);
      this.pixel(cx + x, cy - y, c); this.pixel(cx - x, cy - y, c);
      this.pixel(cx + y, cy + x, c); this.pixel(cx - y, cy + x, c);
      this.pixel(cx + y, cy - x, c); this.pixel(cx - y, cy - x, c);
      if (d < 0) d += 4 * x + 6;
      else d += 4 * (x - y--) + 10;
      x++;
    }
  }

  fillCircle(cx, cy, r, c) {
    let x = 0, y = r, d = 3 - 2 * r;
    while (x <= y) {
      this.hline(cx - x, cy + y, 2 * x + 1, c);
      this.hline(cx - x, cy - y, 2 * x + 1, c);
      this.hline(cx - y, cy + x, 2 * y + 1, c);
      this.hline(cx - y, cy - x, 2 * y + 1, c);
      if (d < 0) d += 4 * x + 6;
      else d += 4 * (x - y--) + 10;
      x++;
    }
  }

  _insets(r, w, h) {
    const m = Math.floor(Math.min(w, h) / 2);
    r = Math.max(0, Math.min(r, m));
    const cap = Math.floor((w - 1) / 2), ins = [];
    for (let i = 0; i < r; i++) {
      const v = r - Math.floor(Math.sqrt(r * r - (r - i) * (r - i)));
      ins.push(v > cap ? cap : v);
    }
    return [r, ins];
  }

  fillRoundRect(x, y, w, h, r, c) {
    if (w <= 0 || h <= 0) return;
    const [rr, ins] = this._insets(r, w, h);
    for (let i = 0; i < rr; i++) {
      this.hline(x + ins[i], y + i, w - 2 * ins[i], c);
      this.hline(x + ins[i], y + h - 1 - i, w - 2 * ins[i], c);
    }
    this.fillRect(x, y + rr, w, h - 2 * rr, c);
  }

  roundRect(x, y, w, h, r, c) {
    if (w <= 0 || h <= 0) return;
    const [rr, ins] = this._insets(r, w, h);
    if (!rr) { this.rect(x, y, w, h, c); return; }
    this.hline(x + ins[0], y, w - 2 * ins[0], c);
    this.hline(x + ins[0], y + h - 1, w - 2 * ins[0], c);
    for (let i = 1; i < rr; i++) {
      const len = Math.max(1, ins[i - 1] - ins[i]);
      this.hline(x + ins[i], y + i, len, c);
      this.hline(x + w - ins[i] - len, y + i, len, c);
      this.hline(x + ins[i], y + h - 1 - i, len, c);
      this.hline(x + w - ins[i] - len, y + h - 1 - i, len, c);
    }
    this.vline(x, y + rr, h - 2 * rr, c);
    this.vline(x + w - 1, y + rr, h - 2 * rr, c);
  }

  // gfx_ellipse / gfx_fillEllipse (CHGfx_extras.cpp): rows found by stepping the half-width down.
  _ellipseRows(rx, ry) {
    const e = { rx2: rx * rx, ry2: ry * ry, ry, x: rx, dy: -1 };
    e.next = () => {
      e.dy++;
      if (!e.ry) return e.x;
      const lim = e.rx2 * (e.ry2 - e.dy * e.dy + (e.ry >> 1));
      while (e.x && e.x * e.x * e.ry2 > lim) e.x--;
      return e.x;
    };
    return e;
  }

  fillEllipse(cx, cy, rx, ry, c) {
    if (rx < 0 || ry < 0) return;
    rx = Math.min(rx, 255); ry = Math.min(ry, 255);
    const e = this._ellipseRows(rx, ry);
    for (let dy = 0; dy <= ry; dy++) {
      const hw = e.next();
      this.hline(cx - hw, cy + dy, 2 * hw + 1, c);
      if (dy) this.hline(cx - hw, cy - dy, 2 * hw + 1, c);
    }
  }

  ellipse(cx, cy, rx, ry, c) {
    if (rx < 0 || ry < 0) return;
    rx = Math.min(rx, 255); ry = Math.min(ry, 255);
    const e = this._ellipseRows(rx, ry);
    let hw = e.next();
    for (let dy = 0; dy <= ry; dy++) {
      if (dy === ry) {
        this.hline(cx - hw, cy + dy, 2 * hw + 1, c);
        if (dy) this.hline(cx - hw, cy - dy, 2 * hw + 1, c);
        break;
      }
      const below = e.next();
      const a = Math.min(below + 1, hw);
      const len = hw - a + 1;
      this.hline(cx + a, cy + dy, len, c);
      this.hline(cx - hw, cy + dy, len, c);
      if (dy) {
        this.hline(cx + a, cy - dy, len, c);
        this.hline(cx - hw, cy - dy, len, c);
      }
      hw = below;
    }
  }

  // gfx_dither: a 50% checkerboard, pixels where x + y + phase is even (screen coordinates).
  dither(x, y, w, h, c, phase) {
    for (let yy = y; yy < y + h; yy++)
      for (let xx = x; xx < x + w; xx++)
        if (((xx + yy + phase) & 1) === 0) this.pixel(xx, yy, c);
  }

  // spr: hex digit string, w*h palette indices; transparent: index or -1
  blit(spr, x, y, w, h, transparent) {
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const v = parseInt(spr[j * w + i], 16);
        if (v === transparent) continue;
        this.pixel(x + i, y + j, v);
      }
    }
  }

  // ---------------------------------------------------------------- text
  setFont(font) { this.font = font || null; }

  fontBaseline(font = this.font) {
    if (!font) return 0;
    if (font._ascent === undefined) {
      let minYo = 0;
      for (const g of font.glyphs) if (g[2] && g[5] < minYo) minYo = g[5];
      font._ascent = -minYo;
    }
    return font._ascent;
  }

  fontLineHeight(font = this.font) { return font ? font.yAdvance : 8; }

  _glyph(f, ch) {
    if (ch < f.first || ch > f.last) {
      const q = 63; // '?'
      if (q < f.first || q > f.last) return null;
      ch = q;
    }
    return f.glyphs[ch - f.first];
  }

  // Calls put(px, py, scale) for every lit font pixel of the string.
  _eachTextPixel(x, y, s, scale, put) {
    scale = Math.max(1, scale | 0);
    const f = this.font, x0 = x;
    if (!f) {
      const cols = this.project.builtin;
      for (const chr of s) {
        let ch = chr.charCodeAt(0);
        if (chr === "\n") { x = x0; y += 8 * scale; continue; }
        if (chr === "\r") continue;
        if (!cols) { x += 6 * scale; continue; }
        if (ch < 32 || ch > 126) ch = 63;
        const g = (ch - 32) * 5;
        for (let col = 0; col < 5; col++) {
          const bits = cols[g + col] & 0x7f;
          for (let row = 0; row < 7; row++) if (bits & (1 << row)) put(x + col * scale, y + row * scale, scale);
        }
        x += 6 * scale;
      }
      return;
    }
    for (const chr of s) {
      if (chr === "\n") { x = x0; y += f.yAdvance * scale; continue; }
      if (chr === "\r") continue;
      const g = this._glyph(f, chr.charCodeAt(0));
      if (!g) continue;
      const [off, gw, gh, adv, xo, yo] = g;
      let bit = 0;
      for (let r = 0; r < gh; r++) {
        for (let col = 0; col < gw; col++, bit++) {
          const byte = f.bitmap[off + (bit >> 3)];
          if (byte & (0x80 >> (bit & 7))) put(x + (xo + col) * scale, y + (yo + r) * scale, scale);
        }
      }
      x += adv * scale;
    }
  }

  text(x, y, s, c, scale = 1) {
    this._eachTextPixel(x, y, s, scale, (px, py, k) => this.fillRect(px, py, k, k, c));
  }

  textWidth(s, scale = 1) {
    scale = Math.max(1, scale | 0);
    let w = 0, widest = 0;
    for (const chr of s) {
      if (chr === "\n") { widest = Math.max(widest, w); w = 0; continue; }
      if (chr === "\r") continue;
      if (!this.font) w += 6 * scale;
      else {
        const g = this._glyph(this.font, chr.charCodeAt(0));
        if (g) w += g[3] * scale;
      }
    }
    return Math.max(w, widest);
  }

  // gfx_textFx: shadow (outlined shape, 1 px down-right), then outline, then fill.
  textFx(x, y, s, scale, fill, outline, shadow) {
    const key = (px, py) => px + "," + py;
    const unkey = (k) => k.split(",").map(Number);
    const mask = new Set();
    this._eachTextPixel(x, y, s, scale, (px, py, k) => {
      for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) mask.add(key(px + i, py + j));
    });
    const pts = [...mask].map(unkey);
    let grown = pts;
    if (outline >= 0) {
      const g = new Set();
      for (const [px, py] of pts)
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) g.add(key(px + dx, py + dy));
      grown = [...g].map(unkey);
    }
    if (shadow >= 0) for (const [px, py] of grown) this.pixel(px + 1, py + 1, shadow);
    if (outline >= 0) for (const [px, py] of grown) this.pixel(px, py, outline);
    for (const [px, py] of pts) this.pixel(px, py, fill);
  }
}

// ------------------------------------------------------------------ scene
export function findFont(project, name) {
  if (!name) return null;
  return project.fonts.find((f) => f.name === name) || null;
}

export function findSprite(project, name) {
  return project.spriteMap[name] || null;
}

// x of a text element after alignment (x is the anchor: left edge, centre or right edge).
export function alignedX(gfx, el) {
  const w = gfx.textWidth(el.text || "", el.scale || 1);
  if (el.align === "center") return el.x - Math.floor(w / 2);
  if (el.align === "right") return el.x - w;
  return el.x;
}

// Draws one element; returns its bounding box {x,y,w,h} in screen pixels.
export function drawElement(gfx, el) {
  const p = gfx.project;
  gfx.track = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  let box = null;
  switch (el.type) {
    case "sprite": {
      const s = findSprite(p, el.sprite);
      if (!s) { box = { x: el.x, y: el.y, w: 8, h: 8, missing: true }; break; }
      const fr = s.frames[Math.min(el.frame || 0, s.frames.length - 1)];
      gfx.blit(fr, el.x, el.y, s.w, s.h, el.transparent ? p.transparent : -1);
      box = { x: el.x, y: el.y, w: s.w, h: s.h };
      break;
    }
    case "text": {
      gfx.setFont(findFont(p, el.font));
      const x = alignedX(gfx, el), sc = el.scale || 1;
      const outline = el.outline ?? -1, shadow = el.shadow ?? -1;
      if (outline >= 0 || shadow >= 0) gfx.textFx(x, el.y, el.text || "", sc, el.color, outline, shadow);
      else gfx.text(x, el.y, el.text || "", el.color, sc);
      // the advance box: from the top of the line to the line height
      const top = el.y - gfx.fontBaseline() * sc;
      const lines = (el.text || "").split("\n").length;
      const adv = { x, y: top, w: Math.max(1, gfx.textWidth(el.text || "", sc)), h: gfx.fontLineHeight() * sc * lines };
      if (!gfx.font) adv.h = 8 * sc * lines - sc;
      box = adv;
      break;
    }
    case "rect": {
      const r = el.radius || 0;
      if (el.fill) r ? gfx.fillRoundRect(el.x, el.y, el.w, el.h, r, el.color) : gfx.fillRect(el.x, el.y, el.w, el.h, el.color);
      else r ? gfx.roundRect(el.x, el.y, el.w, el.h, r, el.color) : gfx.rect(el.x, el.y, el.w, el.h, el.color);
      box = { x: el.x, y: el.y, w: el.w, h: el.h };
      break;
    }
    case "line":
      gfx.line(el.x, el.y, el.x2, el.y2, el.color);
      box = { x: Math.min(el.x, el.x2), y: Math.min(el.y, el.y2), w: Math.abs(el.x2 - el.x) + 1, h: Math.abs(el.y2 - el.y) + 1 };
      break;
    case "circle":
      el.fill ? gfx.fillCircle(el.x, el.y, el.r, el.color) : gfx.circle(el.x, el.y, el.r, el.color);
      box = { x: el.x - el.r, y: el.y - el.r, w: el.r * 2 + 1, h: el.r * 2 + 1 };
      break;
    case "ellipse":
      el.fill ? gfx.fillEllipse(el.x, el.y, el.rx, el.ry, el.color) : gfx.ellipse(el.x, el.y, el.rx, el.ry, el.color);
      box = { x: el.x - el.rx, y: el.y - el.ry, w: el.rx * 2 + 1, h: el.ry * 2 + 1 };
      break;
    case "dither":
      gfx.dither(el.x, el.y, el.w, el.h, el.color, el.phase || 0);
      box = { x: el.x, y: el.y, w: el.w, h: el.h };
      break;
    case "pixels": {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [px, py] of el.points) {
        gfx.pixel(el.x + px, el.y + py, el.color);
        x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py);
      }
      box = el.points.length ? { x: el.x + x0, y: el.y + y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } : { x: el.x, y: el.y, w: 1, h: 1 };
      break;
    }
  }
  gfx.track = null;
  return box;
}

// Renders scene elements in order. Returns boxes by element id.
export function renderScene(gfx, scene, { skipHidden = true } = {}) {
  const boxes = {};
  if (scene.clear !== null && scene.clear !== undefined && scene.clear >= 0) gfx.clear(scene.clear);
  gfx.setFont(findFont(gfx.project, scene.defaultFont));
  for (const el of scene.elements) {
    if (skipHidden && el.hidden) continue;
    boxes[el.id] = drawElement(gfx, el);
  }
  return boxes;
}

// Paints a framebuffer onto a 2D context at 1:1 (index 255 left transparent).
export function fbToImageData(gfx, paletteRGB) {
  const img = new ImageData(gfx.w, gfx.h);
  const d = img.data;
  for (let i = 0; i < gfx.fb.length; i++) {
    const v = gfx.fb[i];
    if (v === EMPTY) continue;
    const c = paletteRGB[v];
    d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255;
  }
  return img;
}

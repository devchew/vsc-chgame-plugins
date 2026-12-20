// template.js - the scene editor's page (from ui-designer/index.html).
export const TEMPLATE = `
<header>
  <strong id="sceneName" class="logo"></strong>
  <button id="btnUndo" title="Undo (Ctrl+Z)">Undo</button>
  <button id="btnRedo" title="Redo (Ctrl+Shift+Z)">Redo</button>
  <span class="sep"></span>
  <button id="btnCut" title="Cut the selection (Ctrl+X)">Cut</button>
  <button id="btnCopyEl" title="Copy the selection (Ctrl+C)">Copy</button>
  <button id="btnPaste" title="Paste (Ctrl+V): in this scene shifted by 4 px, in another scene in place">Paste</button>
  <span class="grow"></span>
  <span id="saveStatus" class="status"></span>
</header>
<div id="errors" class="banner error" hidden></div>

<main>
  <aside id="left">
    <section>
      <h2>Tools</h2>
      <div id="tools" class="tools">
        <button data-tool="select" title="Click to select, drag over empty space to select several, Shift+click to add or remove (V)">Select <kbd>V</kbd></button>
        <button data-tool="text" title="Click to place text (T)">Text <kbd>T</kbd></button>
        <button data-tool="pixel" title="Draw pixels: gfx_pixel / gfx_hline. Right button erases (P)">Pixel <kbd>P</kbd></button>
        <button data-tool="line" title="Drag a line; Shift: horizontal or vertical (L)">Line <kbd>L</kbd></button>
        <button data-tool="rect" title="Drag a rectangle; Shift: square (R)">Rect <kbd>R</kbd></button>
        <button data-tool="roundrect" title="Drag a rectangle with rounded corners (O)">Round rect <kbd>O</kbd></button>
        <button data-tool="circle" title="Drag from the centre (C)">Circle <kbd>C</kbd></button>
        <button data-tool="ellipse" title="Drag from the centre; Shift: circle (E)">Ellipse <kbd>E</kbd></button>
        <button data-tool="dither" title="Drag a 50% checkerboard: shadows, darkened backdrops (D)">Dither <kbd>D</kbd></button>
      </div>
      <label class="check"><input type="checkbox" id="fillShapes"> filled shapes <kbd>F</kbd></label>
    </section>
    <section>
      <h2>Palette <span class="hint">click: colour for new shapes and the selection</span></h2>
      <div id="palette" class="palette"></div>
    </section>
    <section class="fill">
      <h2 class="with-btn">Sprites <span class="hint">click to add, drag onto the screen, ✎ to edit</span>
        <button id="btnNewSprite" title="Draw a new sprite (a new .chgspr file)">+ New</button></h2>
      <input id="spriteSearch" type="search" placeholder="Filter sprites">
      <div id="spriteList" class="sprite-list"></div>
    </section>
  </aside>

  <section id="center">
    <div class="viewbar">
      <button id="zoomOut" title="Zoom out (Ctrl+wheel)">-</button>
      <span id="zoomLabel"></span>
      <button id="zoomIn" title="Zoom in (Ctrl+wheel)">+</button>
      <label><input type="checkbox" id="showPixelGrid" checked> pixel grid</label>
      <label><input type="checkbox" id="showTileGrid"> 16 px grid</label>
      <label>snap <select id="snap"><option>1</option><option>2</option><option>4</option><option>8</option><option>16</option></select></label>
      <label><input type="checkbox" id="showBackground" checked> background</label>
      <label><input type="checkbox" id="showSelection" checked> outlines</label>
      <span class="grow"></span>
      <span id="cursorPos" class="status"></span>
    </div>
    <div id="canvasWrap"><canvas id="screen"></canvas></div>
    <div class="help">Drag over empty space to select several · Shift+click adds or removes · Ctrl+A selects all · Alt+drag drags a copy ·
      arrows move (Shift: 8 px) · Del removes · Ctrl+D duplicates · Ctrl+X / C / V cut, copy, paste ·
      [ and ] change the layer order · paste an image to make it the background</div>
  </section>

  <aside id="right">
    <nav class="tabs">
      <button data-tab="props" class="active">Element</button>
      <button data-tab="scene">Scene</button>
      <button data-tab="code">Code</button>
    </nav>
    <div id="tab-props" class="tab active">
      <div id="props"></div>
      <h2>Layers <span class="hint">top first</span></h2>
      <div id="layers" class="layers"></div>
    </div>
    <div id="tab-scene" class="tab">
      <div id="sceneProps"></div>
    </div>
    <div id="tab-code" class="tab">
      <div class="row">
        <button id="btnCopy">Copy</button>
        <button id="btnExport"></button>
      </div>
      <div id="exportStatus" class="status"></div>
      <pre id="code"></pre>
    </div>
  </aside>
</main>
<input type="file" id="bgFile" accept="image/*" hidden>
`;

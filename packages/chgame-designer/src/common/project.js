// project.js - what the editors and the code generator know about the project:
//   { screen: {w, h}, palette: ["rrggbb" x16], transparent: 15,
//     sprites: [{ name, file, header, group, w, h, kind, frames: [hex digits] }],
//     fonts: [{ name, label, include, ... }], errors: [string],
//     spritesInclude: "../sprites/" (from the scene header to the sprite headers) }
// prepareProject() adds the lookups render.js and codegen.js use.

export function prepareProject(p) {
  p.spriteMap = {};
  for (const s of p.sprites) if (!p.spriteMap[s.name]) p.spriteMap[s.name] = s;
  p.paletteRGB = p.palette.map((h) => [0, 2, 4].map((i) => parseInt(h.substr(i, 2), 16)));
  const builtin = p.fonts.find((f) => f.name === null);
  p.builtin = builtin ? builtin.columns : null;
  return p;
}

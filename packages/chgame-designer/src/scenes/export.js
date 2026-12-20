// export.js - a scene's header: <output>/<scene>.h with its drawing function.
import path from "node:path";
import { generate } from "../common/codegen.js";
import { prepareProject } from "../common/project.js";

const rel = (from, to) => {
  const r = path.posix.relative(from || ".", to || ".");
  return r;
};

/**
 * The project as seen from a scene header in exportDir: #include paths relative to it.
 * Paths are relative to the workspace root, with "/".
 * @param {any} project  see common/project.js
 * @param {{ exportDir: string, spritesOut: string | null }} where
 */
export function projectForExport(project, { exportDir, spritesOut }) {
  const inc = spritesOut === null || spritesOut === undefined ? "" : rel(exportDir, spritesOut);
  return prepareProject({
    ...project,
    spritesInclude: inc ? inc + "/" : "",
    fonts: project.fonts.map((f) => (f.projectPath ? { ...f, include: `"${rel(exportDir, f.projectPath)}"` } : f)),
  });
}

/**
 * @param {any} project  as projectForExport() made it
 * @param {any} scene  normalized, with name (the file's stem) and file (shown in the comment)
 */
export function sceneHeader(project, scene) {
  return generate(project, scene).code;
}

/** Where a scene's header goes: [scenes] output, else next to the .chgscr. */
export function exportPath(sceneFile, output) {
  const dir = output ? output.replace(/\\/g, "/").replace(/\/+$/, "") : path.posix.dirname(sceneFile);
  const stem = path.posix.basename(sceneFile).replace(/\.chgscr$/i, "");
  return { dir: dir === "." ? "" : dir, file: path.posix.join(dir || ".", `${stem}.h`) };
}

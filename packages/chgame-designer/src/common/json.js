// json.js - JSON for .chgscr / .chgspr files that reads well in a diff: objects and
// long arrays one item a line, short arrays of numbers (points, [x, y]) on one line.

const INLINE_MAX = 100;

function inline(v) {
  return JSON.stringify(v);
}

// Arrays of numbers, and arrays of arrays of numbers, stay on one line while short.
function isFlat(v) {
  if (!Array.isArray(v)) return false;
  return v.every((x) => typeof x === "number" || (Array.isArray(x) && x.every((y) => typeof y === "number")));
}

function write(v, indent, out) {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  const pad = "  ".repeat(indent + 1), end = "  ".repeat(indent);
  if (Array.isArray(v)) {
    if (!v.length) return "[]";
    if (isFlat(v)) {
      const one = inline(v);
      if (one.length <= INLINE_MAX) return one;
      // a long list of points: a few a line
      if (v.every(Array.isArray)) {
        const lines = [];
        for (let i = 0; i < v.length; i += 8) lines.push(v.slice(i, i + 8).map(inline).join(", "));
        return "[\n" + lines.map((l) => pad + l).join(",\n") + "\n" + end + "]";
      }
      return one;
    }
    return "[\n" + v.map((x) => pad + write(x, indent + 1, out)).join(",\n") + "\n" + end + "]";
  }
  const keys = Object.keys(v).filter((k) => v[k] !== undefined);
  if (!keys.length) return "{}";
  return "{\n" + keys.map((k) => pad + JSON.stringify(k) + ": " + write(v[k], indent + 1, out)).join(",\n") + "\n" + end + "}";
}

export function stringify(value) {
  return write(value, 0) + "\n";
}

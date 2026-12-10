// Guards the base layer: themes/base/base.css.
//
//   node themes/tests/base.test.mjs
//
// The base layer is layer two of three, loaded under every palette. That only
// works if it carries no colour of its own, so the central rule here is that a
// colour literal anywhere in the file - hex, rgb(), rgba(), hsl(), or a CSS
// colour name - is a failure, not a warning. A brass value typed into a base
// rule is correct under Ink & Brass and wrong under True Black, and nobody
// notices until the second palette is applied.
//
// The rest is the same set of parse-safety checks the generated sheets get,
// because this file is concatenated into the live sheet too.

import { readFileSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const themeDir = join(here, "..");
const repoRoot = join(themeDir, "..");
const basePath = join(themeDir, "base", "base.css");

let checks = 0;
let failures = 0;

function ok(label, condition, detail) {
  checks++;
  if (condition) return;
  failures++;
  console.log(`  FAIL ${label}${detail ? `\n       ${detail}` : ""}`);
}

if (!existsSync(basePath)) {
  console.log(`  FAIL themes/base/base.css is missing`);
  process.exit(1);
}

const bytes = readFileSync(basePath);
const text = bytes.toString("utf8");
const sheet = text.replace(/\/\*[\s\S]*?\*\//g, "");

ok("exists", true);

// GTK reads a BOM as part of the first selector and drops the sheet.
ok("no UTF-8 BOM", !(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf));

// The rest of the theme tooling reads these files as UTF-8, but a stray non-ASCII
// character in a sheet has broken older tooling on this repo before.
const nonAscii = [...text].filter((character) => character.codePointAt(0) > 127);
ok("ASCII only", nonAscii.length === 0, `${nonAscii.length} non-ASCII characters`);

let depth = 0;
let line = 1;
let firstBadLine = 0;
for (const character of text) {
  if (character === "\n") line++;
  else if (character === "{") depth++;
  else if (character === "}") {
    depth--;
    if (depth < 0 && !firstBadLine) firstBadLine = line;
  }
}
ok("braces balance", depth === 0 && !firstBadLine, firstBadLine ? `extra } at line ${firstBadLine}` : `${depth} unclosed`);

/* ----- the rule this file exists for ----- */

const COLOUR_NAMES = [
  "aliceblue", "antiquewhite", "aqua", "aquamarine", "azure", "beige", "bisque",
  "black", "blanchedalmond", "blue", "blueviolet", "brown", "burlywood",
  "cadetblue", "chartreuse", "chocolate", "coral", "cornflowerblue", "cornsilk",
  "crimson", "cyan", "darkblue", "darkcyan", "darkgoldenrod", "darkgray",
  "darkgreen", "darkgrey", "darkkhaki", "darkmagenta", "darkolivegreen",
  "darkorange", "darkorchid", "darkred", "darksalmon", "darkseagreen",
  "darkslateblue", "darkslategray", "darkslategrey", "darkturquoise",
  "darkviolet", "deeppink", "deepskyblue", "dimgray", "dimgrey", "dodgerblue",
  "firebrick", "floralwhite", "forestgreen", "fuchsia", "gainsboro",
  "ghostwhite", "gold", "goldenrod", "gray", "green", "greenyellow", "grey",
  "honeydew", "hotpink", "indianred", "indigo", "ivory", "khaki", "lavender",
  "lavenderblush", "lawngreen", "lemonchiffon", "lightblue", "lightcoral",
  "lightcyan", "lightgoldenrodyellow", "lightgray", "lightgreen", "lightgrey",
  "lightpink", "lightsalmon", "lightseagreen", "lightskyblue",
  "lightslategray", "lightslategrey", "lightsteelblue", "lightyellow", "lime",
  "limegreen", "linen", "magenta", "maroon", "mediumaquamarine", "mediumblue",
  "mediumorchid", "mediumpurple", "mediumseagreen", "mediumslateblue",
  "mediumspringgreen", "mediumturquoise", "mediumvioletred", "midnightblue",
  "mintcream", "mistyrose", "moccasin", "navajowhite", "navy", "oldlace",
  "olive", "olivedrab", "orange", "orangered", "orchid", "palegoldenrod",
  "palegreen", "paleturquoise", "palevioletred", "papayawhip", "peachpuff",
  "peru", "pink", "plum", "powderblue", "purple", "rebeccapurple", "red",
  "rosybrown", "royalblue", "saddlebrown", "salmon", "sandybrown", "seagreen",
  "seashell", "sienna", "silver", "skyblue", "slateblue", "slategray",
  "slategrey", "snow", "springgreen", "steelblue", "tan", "teal", "thistle",
  "tomato", "transparent", "turquoise", "violet", "wheat", "white",
  "whitesmoke", "yellow", "yellowgreen",
];

// Every declaration's value is scanned, not just the ones whose property name
// looks colour-like. The exemption used to skip anything starting with
// `border-`, which let `border-left: 1px solid white` through while the same
// line written as a hex was caught - a rule about how the colour was spelled
// rather than about whether there was one. Properties that cannot hold a colour
// cannot contain a colour name either, so the property-name filter protected
// nothing and hid a hole.
const COLOUR_KEYWORD_EXCEPTIONS = new Set(["transparent", "currentcolor", "inherit", "initial", "unset", "none"]);

const offenders = [];
let scanLine = 1;
for (const rawLine of sheet.split("\n")) {
  const code = rawLine.trim();
  const where = `base/base.css:${scanLine}`;
  if (code && !code.startsWith("/*")) {
    if (/#[0-9a-fA-F]{3,8}\b/.test(code)) offenders.push(`${where}: hex literal`);
    if (/\b(rgba?|hsla?)\(/i.test(code)) offenders.push(`${where}: ${code.match(/\b(rgba?|hsla?)\(/i)[0]} literal`);
    const declaration = code.match(/^([a-z-]+)\s*:/);
    if (declaration) {
      const value = code.slice(declaration[0].length);
      for (const name of COLOUR_NAMES) {
        if (COLOUR_KEYWORD_EXCEPTIONS.has(name)) continue;
        if (new RegExp(`(^|[\\s,])${name}\\b`, "i").test(value)) {
          offenders.push(`${where}: colour name "${name}"`);
          break;
        }
      }
    }
  }
  scanLine++;
}
ok("no colour literal", offenders.length === 0, offenders.join("\n       "));

// A base rule is loaded under every palette, so it must not pin a dimension that
// only fits one window size. The generated sheets are held to the same rule.
const fixed = [...sheet.matchAll(/(^|[\s;{])(width|height)\s*:\s*([^;}]+)/g)];
ok("no fixed width or height", fixed.length === 0, fixed.map((m) => `${m[2]}: ${m[3].trim()}`).join(", "));

/* ----- it is actually wired in ----- */

const apply = readFileSync(join(themeDir, "apply.ps1"), "utf8");
ok("apply.ps1 reads the base layer", apply.includes('"base\\base.css"'));

// Read order in the script is not layer order: the file can be loaded before or
// after the palette and still be written second. What matters is the order of
// the pieces in the joined sheet, which is what these three markers delimit.
const stockMark = apply.indexOf("/* layer 1: stock stylesheet");
const baseMark = apply.indexOf("/* layer 2: base layer");
const themeMark = apply.indexOf("/* layer 3: palette");
ok("apply.ps1 lays out stock, then base, then palette",
  stockMark >= 0 && baseMark > stockMark && themeMark > baseMark,
  `stock at ${stockMark}, base at ${baseMark}, palette at ${themeMark}`);

/* ----- no dead base rule ----- */

// The base layer is written second and the palette third, so any property the
// base layer sets on a selector the palette also sets is silently replaced.
// That is not a style preference, it is a rule that cannot be observed: it
// looks correct in the file and never reaches the screen.
function declarations(text) {
  const stripped = text.replace(/\/\*[\s\S]*?\*\//g, "");
  const found = new Map();
  for (const block of stripped.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = block[1].split(",").map((part) => part.trim().replace(/\s+/g, " ")).filter(Boolean);
    const properties = [...block[2].matchAll(/(^|;)\s*([a-z-]+)\s*:/g)].map((m) => m[2]);
    for (const selector of selectors) {
      if (!found.has(selector)) found.set(selector, new Set());
      for (const property of properties) found.get(selector).add(property);
    }
  }
  return found;
}

const baseRules = declarations(sheet);
const shadows = [];
for (const palette of readdirSync(themeDir).filter((name) => name.endsWith(".css") && name !== "base.css")) {
  const paletteRules = declarations(readFileSync(join(themeDir, palette), "utf8"));
  for (const [selector, properties] of baseRules) {
    const later = paletteRules.get(selector);
    if (!later) continue;
    for (const property of properties) {
      if (later.has(property)) shadows.push(`${palette}: ${selector} { ${property} }`);
    }
  }
}
ok("no base rule is replaced by a palette", shadows.length === 0, [...new Set(shadows)].join("\n       "));

console.log(`\nchecks: ${checks}   failures: ${failures}`);
process.exit(failures ? 1 : 0);

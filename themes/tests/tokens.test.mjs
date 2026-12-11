// Guards the shared-number block at the top of themes/build.mjs.
//
//   node themes/tests/tokens.test.mjs
//
// GTK3 has no var(), and the installed sheet is concatenated text, so a value
// cannot be given a name inside the CSS. The generator is the only place a name
// can live. This suite holds the generator to that: every token is defined once,
// every token is read by the templates, and the number a token defines does not
// appear literally in the property it governs.
//
// The last check is the one that matters. A rule that says
// `transition-duration: 130ms` while `motion.fade` is also 130 is not a bug the
// eye catches - it is a value with two owners, and the day one of them changes
// the other stops matching.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const themeDir = join(here, "..");
const source = readFileSync(join(themeDir, "build.mjs"), "utf8");

let checks = 0;
let failures = 0;

function ok(label, condition, detail) {
  checks++;
  if (condition) return;
  failures++;
  console.log(`  FAIL ${label}${detail ? `\n       ${detail}` : ""}`);
}

function note(text) {
  console.log(`  note ${text}`);
}

/* ----- the blocks ----- */

const RESERVED = new Map([
  // Wired in step 2 (motion plumbing) and step 6 (transitions through the
  // values). Declared now so the sequence has one place to change its mind.
  ["motion.panel", "panel and collapse motion lands in step 6"],
]);

const blocks = ["motion", "radius", "space", "type"];
const tokens = new Map();

for (const block of blocks) {
  const open = source.indexOf(`const ${block} = {`);
  ok(`${block} block exists`, open >= 0);
  if (open < 0) continue;

  const close = source.indexOf("\n};", open);
  ok(`${block} block closes`, close > open);
  if (close < 0) continue;

  const body = source.slice(open, close);
  const entries = [...body.matchAll(/^  ([a-zA-Z_][\w]*):\s*("[^"]*"|\d+(?:\.\d+)?),/gm)];
  ok(`${block} block declares at least one token`, entries.length > 0);

  for (const entry of entries) {
    const name = `${block}.${entry[1]}`;
    ok(`${name} is defined once`, !tokens.has(name), `also defined at ${tokens.get(name)}`);
    tokens.set(name, entry[2]);
  }
}

note(`${tokens.size} tokens across ${blocks.length} blocks`);

/* ----- each one is read by a template ----- */

const unused = [];
for (const name of tokens.keys()) {
  if (source.includes(`\${${name}}`)) continue;
  if (RESERVED.has(name)) continue;
  unused.push(name);
}
ok("every token is used or explicitly reserved", unused.length === 0, unused.join(", "));

// A reserved token still has to be a token rather than a promise in a comment.
for (const [name] of RESERVED) {
  ok(`${name} is declared while reserved`, tokens.has(name));
}

/* ----- no literal survives in the property its token governs ----- */

const spacing = new Set([
  "padding", "margin", "padding-left", "padding-right", "padding-top",
  "padding-bottom", "margin-left", "margin-right", "margin-top",
  "margin-bottom", "gap",
]);

const numbers_of = (block) => {
  const values = new Set();
  for (const [name, value] of tokens) {
    if (name.startsWith(`${block}.`) && !value.startsWith('"')) values.add(Number(value));
  }
  return values;
};

const radius_values = numbers_of("radius");
const space_values = numbers_of("space");
const type_values = numbers_of("type");

// Declarations only: strip comments first, then walk the two template literals
// the same way the sheets are assembled. Interpolations are replaced with a
// neutral marker before anything is split, because `${...}` contains a brace and
// splitting on one would cut a declaration in half.
const bare = source
  .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, " "))
  .replace(/\$\{[^}]*\}/g, "X");
const offenders = [];
let line = 1;
const lineStarts = [];
for (let index = 0; index < bare.length; index += 1) {
  if (bare[index] === "\n") lineStarts.push(index + 1);
}
const lineOf = (offset) => {
  let low = 0;
  let high = lineStarts.length - 1;
  let found = 0;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (lineStarts[middle] <= offset) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found + 1;
};

for (const declaration of bare.matchAll(/([a-z-]+)\s*:\s*([^;{}]+);/g)) {
  const property = declaration[1];
  const value = declaration[2];
  const where = `build.mjs:${lineOf(declaration.index)}`;

  if (property === "transition-duration") {
    if (/\d+ms/.test(value)) offenders.push(`${where}: transition-duration literal "${value.trim()}"`);
    continue;
  }
  if (property === "border-radius") {
    for (const match of value.matchAll(/\b(\d+)px/g)) {
      if (radius_values.has(Number(match[1]))) {
        offenders.push(`${where}: border-radius ${match[1]}px is a token`);
      }
    }
    continue;
  }
  if (spacing.has(property)) {
    for (const match of value.matchAll(/\b(\d+)px/g)) {
      if (space_values.has(Number(match[1]))) {
        offenders.push(`${where}: ${property} ${match[1]}px is a token`);
      }
    }
    continue;
  }
  if (property === "font-size") {
    for (const match of value.matchAll(/\b(\d+)px/g)) {
      if (type_values.has(Number(match[1]))) {
        offenders.push(`${where}: font-size ${match[1]}px is a token`);
      }
    }
  }
}
ok("no token value is typed literally", offenders.length === 0, offenders.slice(0, 12).join("\n       "));

/* ----- a colour literal lives in the palette map and nowhere else ----- */

// The eight palettes are the only place a hex value is allowed to exist. Anywhere
// else in the generator it is a colour with no palette behind it: it ships the
// same in all eight themes, no contrast pair can name it, and the day someone
// opens the file for a look it is invisible among the template's role reads.
// This is the check the Adwaita close-button red failed for months - a literal
// in a rule, not in a palette, so nothing measured it. Comments are excluded by
// stripping them first, because naming a colour that used to be there is not
// the same as shipping it.
const mapStart = source.indexOf("const THEMES = {");
const mapEnd = source.indexOf("\n};", mapStart);
const outside = source.slice(0, mapStart) + source.slice(mapEnd);
const uncommented = outside.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\n)\s*\/\/[^\n]*/g, "$1");
const stray = [...uncommented.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => {
  const line = uncommented.slice(0, m.index).split("\n").length;
  return `${m[0]} at build.mjs:${line}`;
});
ok("no colour literal outside the palette map", stray.length === 0, stray.slice(0, 12).join(", "));

note(`${stray.length} stray literals, ${(uncommented.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).length} hex left outside the palettes`);

/* ----- text on a tinted fill is gated ----- */

// A rule that paints a label on an rgba() wash is scoring a colour that neither
// the label role nor the surface role is: it is the two blended. The contrast
// table couldn't see those pairs, which is how a near-black label sat on a 35%
// accent wash at 1.9:1 and passed. Every such rule has to name a pair in
// .redesign/tools/contrast.mjs, and that file is read here rather than listed.
//
// The scan used to split the generator on "}" and call each piece a rule. That
// is not a rule boundary in this file: every declaration whose value interpolates
// a role ends in "${...}", and the closing brace of the interpolation is the
// first "}" the split found. The walk therefore cut each declaration in half -
// 101 label lines in the source, 0 matches, and both this check and the focus
// check below stayed green for the whole of step 1.5. Order 5 proved it by
// planting a 90% wash: 39 checks, 0 failures.
//
// So the CSS is read properly: template literals only (the JavaScript around
// them is not CSS), ${...} consumed as one opaque token by brace depth, and only
// the braces left over delimit rules. Comments are stripped before that, because
// a rule's comment is not its selector.
function cssBodies(text) {
  const bodies = [];
  let buffer = "";
  let inTemplate = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (!inTemplate) {
      if (c === "`") inTemplate = true;
      continue;
    }
    if (c === "\\") {
      buffer += c + (text[i + 1] ?? "");
      i++;
      continue;
    }
    if (c === "`") {
      inTemplate = false;
      bodies.push(buffer);
      buffer = "";
      continue;
    }
    if (c === "$" && text[i + 1] === "{") {
      let depth = 0;
      let j = i + 1;
      for (; j < text.length; j++) {
        if (text[j] === "{") depth++;
        else if (text[j] === "}" && --depth === 0) break;
      }
      buffer += text.slice(i, j + 1);
      i = j;
      continue;
    }
    buffer += c;
  }
  return bodies;
}

function cssRules(text) {
  const rules = [];
  for (const raw of cssBodies(text)) {
    const body = raw.replace(/\/\*[\s\S]*?\*\//g, "");
    let selector = "";
    let chunk = "";
    let depth = 0;
    for (const c of body) {
      if (depth === 0) {
        if (c === "{") {
          depth = 1;
          chunk = "";
        } else {
          selector += c;
        }
        continue;
      }
      if (c === "{") {
        depth++;
        chunk += c;
        continue;
      }
      if (c === "}") {
        depth--;
        if (depth > 0) chunk += c;
        else {
          const lines = selector.split("\n").map((s) => s.trim()).filter(Boolean);
          rules.push({ selector: lines.slice(-1)[0] ?? "", body: chunk });
          selector = "";
          chunk = "";
        }
        continue;
      }
      chunk += c;
    }
  }
  return rules;
}

const contrast = readFileSync(join(themeDir, "..", ".redesign", "tools", "contrast.mjs"), "utf8");
const washed = new Set(
  [...contrast.matchAll(/push_washed\("text", "[^"]*", "([A-Za-z]+)", "([A-Za-z]+)", ([0-9.]+),/g)].map(
    (m) => `${m[1]} on ${m[2]}@${m[3]}`,
  ),
);

const rules = cssRules(source);
ok("the scanner finds the sheet's rules", rules.length > 100, `${rules.length} rules parsed`);

const unpaired = [];
for (const rule of rules) {
  const label = rule.body.match(/(?:^|;)\s*color:\s*\$\{p\.([A-Za-z]+)\};/);
  if (!label) continue;
  const backgrounds =
    rule.body.match(/background(?:-color|-image)?:\s*[^;]*?tint\(p\.([A-Za-z]+), "([0-9.]+)"\)[^;]*;/g) ?? [];
  for (const declaration of backgrounds) {
    for (const [, role, alpha] of declaration.matchAll(/tint\(p\.([A-Za-z]+), "([0-9.]+)"\)/g)) {
      const key = `${label[1]} on ${role}@${alpha}`;
      if (!washed.has(key)) unpaired.push(`${rule.selector} -> ${key}`);
    }
  }
}
ok("every label on a tinted fill is a gated composite pair", unpaired.length === 0, [...new Set(unpaired)].join(", "));

note(`${washed.size} composite tints named in contrast.mjs, ${rules.length} rules walked`);

/* ----- a focus indicator is a colour, not a wash ----- */

// The focus rings were 22% and 45% accent washes: measured against the surface
// they are drawn on they come to 1.35-3.19, and the table's accent-ring row was
// green because it scores solid accent. A ring is the one place an interface
// says "here" without words, so it is a solid colour from the palette, and no
// :focus block may paint its indicator with tint(). The composer's caret edge
// was the last one: a 55% accent border at 2.42 on slate, found by Order 5
// because the same broken split meant this guard had never seen it either.
const washed_rings = [];
for (const rule of rules) {
  if (!/:focus/.test(rule.selector)) continue;
  const ring = rule.body.match(
    /\b(?:box-shadow|outline|outline-color|border|border-(?:top|right|bottom|left|color|width|style)):\s*[^;]*tint\(/,
  );
  if (ring) washed_rings.push(`${rule.selector} -> ${ring[0].split(":").slice(0, 2).join(":").trim()}`);
}
ok("no focus indicator is a tinted wash", washed_rings.length === 0, washed_rings.join(", "));

/* ----- a duration always arrives with its curve ----- */

// GTK falls back to `ease` when only the duration is given, which is a curve
// nobody chose. Every block that animates names both.
const blocks_with_duration = bare.split("}").filter((block) => /transition-duration\s*:/.test(block));
const missing_easing = blocks_with_duration.filter((block) => !/transition-timing-function\s*:/.test(block));
ok("every animated block names a curve", missing_easing.length === 0, `${missing_easing.length} of ${blocks_with_duration.length} blocks`);

note(`${blocks_with_duration.length} animated blocks all carry a timing function`);

console.log(`\nchecks: ${checks}   failures: ${failures}`);
process.exit(failures ? 1 : 0);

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

/* ----- text on a tinted fill is gated ----- */

// A rule that paints a label on an rgba() wash is scoring a colour that neither
// the label role nor the surface role is: it is the two blended. The contrast
// table couldn't see those pairs, which is how a near-black label sat on a 35%
// accent wash at 1.9:1 and passed. Every such rule has to name a pair in
// .redesign/tools/contrast.mjs, and that file is read here rather than listed.
const templateAt = source.indexOf("`/*");
const template = templateAt < 0 ? "" : source.slice(templateAt, source.indexOf("\n`;", templateAt));

const contrast = readFileSync(join(themeDir, "..", ".redesign", "tools", "contrast.mjs"), "utf8");
const washed = new Set(
  [...contrast.matchAll(/push_washed\("text", "[^"]*", "([A-Za-z]+)", "([A-Za-z]+)", ([0-9.]+),/g)].map(
    (m) => `${m[1]} on ${m[2]}@${m[3]}`,
  ),
);

const unpaired = [];
for (const block of template.split("}")) {
  const wash = block.match(/background-color:\s*\$\{tint\(p\.([A-Za-z]+), "([0-9.]+)"\)\}/);
  if (!wash) continue;
  const label = block.match(/^\s*color:\s*\$\{p\.([A-Za-z]+)\};/m);
  if (!label) continue;
  const key = `${label[1]} on ${wash[1]}@${wash[2]}`;
  if (!washed.has(key)) unpaired.push(key);
}
ok("every label on a tinted fill is a gated composite pair", unpaired.length === 0, [...new Set(unpaired)].join(", "));

note(`${washed.size} composite tints named in contrast.mjs`);

/* ----- a duration always arrives with its curve ----- */

// GTK falls back to `ease` when only the duration is given, which is a curve
// nobody chose. Every block that animates names both.
const blocks_with_duration = bare.split("}").filter((block) => /transition-duration\s*:/.test(block));
const missing_easing = blocks_with_duration.filter((block) => !/transition-timing-function\s*:/.test(block));
ok("every animated block names a curve", missing_easing.length === 0, `${missing_easing.length} of ${blocks_with_duration.length} blocks`);

note(`${blocks_with_duration.length} animated blocks all carry a timing function`);

console.log(`\nchecks: ${checks}   failures: ${failures}`);
process.exit(failures ? 1 : 0);

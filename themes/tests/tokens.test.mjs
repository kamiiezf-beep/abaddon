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

/* ----- the sheet that ships is the sheet that gets read ----- */

// Two instruments, both wrong, both for the same reason: they read a program as
// if it were text. Step 1.5 split the generator on "}" and read nothing at all.
// Order 5 replaced it with a template-literal walker and a brace counter, and
// Order 6 broke that too - a rule whose declaration is assembled inside ${...}
// never appears as a rule, a label whose wash sits on a descendant selector is
// never paired with it, `border-left-color` was outside the ring regex, and one
// backtick in a JavaScript comment unbalanced the whole walk.
//
// None of those are properties of the sheet. They are properties of trying to
// parse a generator. So the guard reads the eight generated .css files instead:
// they are committed, they are what installs, a colour in them is a hex or an
// rgba with a known alpha, and there is no interpolation left to lose. The
// contrast table stays the authority on what a pair is measured against; the
// sheet is the authority on what exists.
//
// What this cannot see, said plainly: a wash with no colour in its own subtree
// (the 2.5% message-hover tint inherits body text from the window) is not paired
// by any rule, and is held by contrast.mjs alone.
const contrast = readFileSync(join(themeDir, "..", ".redesign", "tools", "contrast.mjs"), "utf8");

const gates = new Map([...contrast.matchAll(/const (gate_[a-z]+) = ([0-9.]+);/g)].map((m) => [m[1], Number(m[2])]));
const pairs = new Map();
for (const m of contrast.matchAll(
  /push_washed\("text", "([^"]*)", "([A-Za-z]+)", "([A-Za-z]+)", ([0-9.]+), "([A-Za-z]+)", ([\w.]+),/g,
)) {
  pairs.set(`${m[2]} on ${m[3]}@${Number(m[4])}`, {
    blurb: m[1],
    surface: m[5],
    need: gates.get(m[6]) ?? Number(m[6]),
  });
}

/* ----- palette roles, so a literal can be named ----- */

const themeMapStart = source.indexOf("const THEMES = {");
const themeMapEnd = source.indexOf("\n};", themeMapStart);
const palettes = new Map();
for (const line of source.slice(themeMapStart, themeMapEnd).split("\n")) {
  const opened = line.match(/^ {2}([A-Za-z_]\w*): \{/);
  if (opened) {
    palettes.set(opened[1], new Map());
    continue;
  }
  const current = [...palettes.values()].at(-1);
  if (!current) continue;
  for (const role of line.matchAll(/([A-Za-z_]\w*): "(#[0-9a-fA-F]{3,6})"/g)) current.set(role[1], role[2]);
}
ok("every palette is read out of the generator", palettes.size === 8, [...palettes.keys()].join(", "));

/* ----- colour arithmetic, the same arithmetic the table does ----- */

const hexToRgb = (hex) => {
  const digits = hex.slice(1);
  const wide = digits.length === 3 ? digits.replace(/./g, (d) => d + d) : digits;
  return [0, 2, 4].map((i) => parseInt(wide.slice(i, i + 2), 16));
};
const linear = (value) => {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
const contrastRatio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const blend = (fg, alpha, bg) => fg.map((c, i) => Math.round(c * alpha + bg[i] * (1 - alpha)));
const hexOf = ([r, g, b]) => `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;

/* ----- the sheets, read as sheets ----- */

function sheetRules(text) {
  const rules = [];
  // At-rules are consumed first. `@define-color name #hex;` has no braces, so
  // left in place it would glue itself to the front of the next rule's selector
  // and the first rule in every sheet would be skipped as "starts with @".
  const body = text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^[ \t]*@[^;{}]*;/gm, "");
  for (const m of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1].trim().replace(/\s+/g, " ");
    if (selector.startsWith("@")) continue;
    const declarations = m[2]
      .split(";")
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => {
        const at = d.indexOf(":");
        return at < 0 ? null : { property: d.slice(0, at).trim(), value: d.slice(at + 1).trim() };
      })
      .filter(Boolean);
    rules.push({ selector, declarations });
  }
  return rules;
}

// The selector a reader would call this one if the state were not in it:
// `button.destructive-action:hover` and `button.destructive-action` are the same
// box in two states, and a wash painted in one is behind the text in the other.
const chainOf = (selector) =>
  selector
    .replace(/::?[a-zA-Z-]+(\([^)]*\))?/g, "")
    .replace(/\*/g, "")
    .replace(/\s+/g, " ")
    .trim();

const rgbaIn = (value) => [...value.matchAll(/rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([0-9.]+)\s*\)/g)];
const backgroundsOf = (rule) =>
  rule.declarations
    .filter((d) => /^background(-color|-image)?$/.test(d.property))
    .flatMap((d) => rgbaIn(d.value).map((m) => ({ alpha: Number(m[4]), rgb: [+m[1], +m[2], +m[3]] })))
    .filter((tint) => tint.alpha < 1);

const sheets = ["ink", "slate", "nord", "abyss", "gruvbox", "mocha", "onyx", "ink_black"];
const unpaired = [];
const strayLabels = [];
const washedRings = [];
let relations = 0;

for (const name of sheets) {
  const palette = palettes.get(name);
  if (!palette) {
    unpaired.push(`${name}.css has no palette in the generator`);
    continue;
  }
  const roleOf = new Map();
  for (const [role, hex] of palette) {
    const key = hex.toLowerCase();
    roleOf.set(key, [...(roleOf.get(key) ?? []), role]);
  }
  const rules = sheetRules(readFileSync(join(themeDir, `${name}.css`), "utf8"));
  ok(`${name}.css parses into more than a hundred rules`, rules.length > 100, `${rules.length} rules`);

  const tinted = [];
  for (const rule of rules) {
    for (const tint of backgroundsOf(rule)) {
      // Two roles can hold the same hex - abyss's accent and online are both
      // #35d0ba - so a colour resolves to a set of names, not one name, and a
      // wash is gated if any of those names has a pair.
      const sourceRoles = roleOf.get(hexOf(tint.rgb));
      if (!sourceRoles) {
        unpaired.push(`${name}.css: ${rule.selector} paints a wash of ${hexOf(tint.rgb)}, which is no role`);
        continue;
      }
      tinted.push({
        selector: rule.selector,
        chain: chainOf(rule.selector),
        roles: sourceRoles,
        alpha: tint.alpha,
        rgb: tint.rgb,
      });
    }
  }

  for (const rule of rules) {
    const chain = chainOf(rule.selector);

    // Every label is a palette role. A label that is a literal is a colour with
    // no pair behind it and no name to print when it fails. The four keywords
    // that mean "not a colour here" are not literals: they take the colour from
    // whatever the widget sits in, and the rule that names it is the one that
    // gets measured.
    const notAColour = new Set(["inherit", "initial", "unset", "transparent", "currentcolor"]);
    const label = rule.declarations.find((d) => d.property === "color");
    const labelRoles = label && !notAColour.has(label.value.toLowerCase()) ? roleOf.get(label.value.toLowerCase()) : null;
    if (label && !notAColour.has(label.value.toLowerCase()) && !labelRoles) {
      strayLabels.push(`${name}.css: ${rule.selector} labels with ${label.value}, which is no role`);
    } else if (labelRoles) {
      // The wash can be on this rule, in an ancestor rule, or in the same box
      // in another state. All three put it behind this text.
      for (const wash of tinted) {
        if (!(chain === wash.chain || chain.startsWith(`${wash.chain} `))) continue;
        relations++;
        const gated = [];
        for (const labelRole of labelRoles) {
          for (const sourceRole of wash.roles) {
            const key = `${labelRole} on ${sourceRole}@${wash.alpha}`;
            const pair = pairs.get(key);
            if (pair) gated.push({ key, pair, labelRole });
          }
        }
        if (gated.length === 0) {
          unpaired.push(`${name}.css: ${rule.selector} -> ${labelRoles[0]} on ${wash.roles[0]}@${wash.alpha}`);
          continue;
        }
        for (const { key, pair, labelRole } of gated) {
          const surface = palette.get(pair.surface);
          if (!surface) {
            unpaired.push(`${name}.css: ${rule.selector} -> surface ${pair.surface} is not a role`);
            continue;
          }
          const behind = blend(wash.rgb, wash.alpha, hexToRgb(surface));
          const measured = contrastRatio(hexToRgb(palette.get(labelRole)), behind);
          if (measured < pair.need) {
            unpaired.push(`${name}.css: ${rule.selector} -> ${measured.toFixed(2)} on ${key}, needs ${pair.need}`);
          }
        }
      }
    }

    // A focus indicator is a colour, not a wash. The rings were 22% and 45%
    // accent washes measuring 1.35-3.19; the table's ring row was green because
    // it scores solid accent. Every edge property is read here, including the
    // four-value shorthand and the per-side colours Order 6 slipped past.
    if (/:focus/.test(rule.selector)) {
      for (const d of rule.declarations) {
        if (!/^(border|border-|outline|outline-|box-shadow)/.test(d.property)) continue;
        if (!/rgba\(/.test(d.value)) continue;
        washedRings.push(`${name}.css: ${rule.selector} -> ${d.property}: ${d.value}`);
      }
    }
  }
}

ok("every label is a palette role", strayLabels.length === 0, [...new Set(strayLabels)].slice(0, 8).join(", "));
ok(
  "every label on a tinted fill is a gated composite pair that measures up",
  unpaired.length === 0,
  [...new Set(unpaired)].slice(0, 8).join("\n       "),
);
ok("no focus indicator is a tinted wash", washedRings.length === 0, washedRings.slice(0, 8).join(", "));

note(`${pairs.size} composite pairs in contrast.mjs, ${relations} label-on-wash relations measured across ${sheets.length} sheets`);

/* ----- the names the renderer asks for ----- */

// The channel list draws its marks in Cairo, so it cannot be styled by selector.
// It asks the sheet for a colour by name (StyleContext::lookup_color) and paints
// with whatever comes back. That means two things can fail silently: a name the
// sheet never defines (lookup returns false and the caller falls back to a colour
// the sheet did not choose), and a name the sheet defines that no code ever looks
// up (a role printed into eight files for nothing).
//
// Both directions are checked against the source, not against a list here. The
// names are read out of the C++ and out of the sheets, and the two sets have to
// be the same set.
const renderer = readFileSync(
  join(themeDir, "..", "src", "components", "channellist", "cellrendererchannels.cpp"),
  "utf8",
);
const asked = new Set([...renderer.matchAll(/LookupIconColour\(\w+, "(abaddon_\w+)"\)/g)].map((m) => m[1]));
const askedForPip = new Set([...renderer.matchAll(/lookup_color\(\w+, "(abaddon_\w+)"/g)].map((m) => m[1]));
for (const name of askedForPip) asked.add(name);
ok("the renderer asks the sheet for at least one colour by name", asked.size > 0, [...asked].join(", "));

const definedPerSheet = new Map();
for (const name of sheets) {
  const text = readFileSync(join(themeDir, `${name}.css`), "utf8");
  const defined = new Map(
    [...text.matchAll(/@define-color\s+(abaddon_\w+)\s+(#[0-9a-fA-F]{3,6})\s*;/g)].map((m) => [
      m[1],
      m[2].toLowerCase(),
    ]),
  );
  definedPerSheet.set(name, defined);

  const palette = palettes.get(name);
  const roleOf = new Set(palette ? [...palette.values()].map((hex) => hex.toLowerCase()) : []);

  const missing = [...asked].filter((name) => !defined.has(name));
  if (missing.length) {
    strayLabels.push(`${name}.css: the renderer asks for ${missing.join(", ")} and the sheet does not define it`);
  }
  const stray = [...defined].filter(([, hex]) => !roleOf.has(hex));
  if (stray.length) {
    strayLabels.push(`${name}.css: ${stray.map(([n, hex]) => `${n} is ${hex}`).join(", ")}, which is no role`);
  }
  const unasked = [...defined.keys()].filter((name) => !asked.has(name));
  if (unasked.length) {
    strayLabels.push(`${name}.css: ${unasked.join(", ")} is defined and nothing looks it up`);
  }
}
ok(
  "every colour name the renderer asks for is defined in every sheet, names a palette role, and is asked for",
  ![...definedPerSheet.values()].some((defined) => [...defined.keys()].some((n) => !asked.has(n))) &&
    sheets.every((name) => [...asked].every((want) => definedPerSheet.get(name).has(want))) &&
    strayLabels.length === 0,
  [...new Set(strayLabels)].slice(0, 6).join("\n       "),
);
note(`${asked.size} renderer colour names defined in ${sheets.length} sheets`);

/* ----- the parser's own refusals ----- */

// GTK3's CSS parser knows a fixed set of property names, and a declaration it
// does not recognise is not ignored quietly: the reload in src/abaddon.cpp treats
// any parse error as "this sheet is broken" and leaves the window on the last
// clean sheet, so one bad line costs every colour in the theme. That is not
// hypothetical - a single `line-height` in the base layer turned the whole of
// Ink & Brass off, and nothing in this suite noticed, because the sheet was valid
// CSS and invalid GTK CSS.
//
// Every name below was measured against the parser, not guessed: a sheet
// declaring all of them plus four valid controls was loaded by the client, and
// the log named exactly these and none of the controls. The controls that passed
// are the ones it is easy to assume are unsupported - letter-spacing, box-shadow
// and font-feature-settings are all fine in GTK3 3.24 - so nothing is added to
// this list without the same one-minute measurement.
const NOT_GTK3 = [
  "line-height", "gap", "row-gap", "column-gap",
  "flex", "flex-basis", "flex-grow", "flex-shrink", "flex-wrap",
  "grid-template-columns", "text-transform", "word-spacing",
  "filter", "backdrop-filter", "box-sizing", "object-fit", "text-overflow",
  "margin-inline-start", "border-inline-start", "inset", "overflow-x",
];
const baseSource = readFileSync(join(themeDir, "base", "base.css"), "utf8");
const everySheet = ["base"].concat(sheets).map((name) => [
  name,
  name === "base" ? baseSource : readFileSync(join(themeDir, `${name}.css`), "utf8"),
]);
const refused = [];
for (const [name, text] of everySheet) {
  const stripped = text.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const property of NOT_GTK3) {
    const pattern = new RegExp(`(^|[{;\\s])${property}\\s*:`, "m");
    if (pattern.test(stripped)) refused.push(`${name}: ${property}`);
  }
}
ok(
  "no sheet declares a property GTK3's parser refuses",
  refused.length === 0,
  refused.slice(0, 6).join(", ") + " - a refused declaration rejects the whole sheet",
);
note(`${NOT_GTK3.length} measured-invalid property names checked in ${everySheet.length} sheets`);

/* ----- a duration always arrives with its curve ----- */

// GTK falls back to `ease` when only the duration is given, which is a curve
// nobody chose. Every block that animates names both.
const blocks_with_duration = bare.split("}").filter((block) => /transition-duration\s*:/.test(block));
const missing_easing = blocks_with_duration.filter((block) => !/transition-timing-function\s*:/.test(block));
ok("every animated block names a curve", missing_easing.length === 0, `${missing_easing.length} of ${blocks_with_duration.length} blocks`);

note(`${blocks_with_duration.length} animated blocks all carry a timing function`);

console.log(`\nchecks: ${checks}   failures: ${failures}`);
process.exit(failures ? 1 : 0);

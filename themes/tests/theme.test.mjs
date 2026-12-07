// Checks every Abaddon theme in this folder against the client source.
//
//   node themes/tests/theme.test.mjs
//
// Three things are proven here:
//   1. every `.{class}` selector exists in a `add_class("...")` call in src/,
//   2. the sheets are ASCII, BOM-free and brace-balanced, so GTK can parse them,
//   3. the generated files still match build.mjs, so a hand edit cannot drift in.
//
// The class list is read from src/*.cpp at run time. Nothing is hardcoded, so a
// theme that invents a selector fails immediately.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const themeDir = join(here, "..");
const repoRoot = join(themeDir, "..");
const srcDir = join(repoRoot, "src");

let checks = 0;
let failures = 0;

function ok(label, condition, detail) {
  checks++;
  if (condition) return;
  failures++;
  console.log(`  FAIL ${label}${detail ? `\n       ${detail}` : ""}`);
}

function note(text) {
  console.log(`  ok   ${text}`);
}

/* ----- collect the class names the client applies ----- */

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const info = statSync(full);
    if (info.isDirectory()) walk(full, out);
    else if (/\.(cpp|hpp)$/.test(entry)) out.push(full);
  }
  return out;
}

const sources = walk(srcDir);
ok("the Abaddon source is present", sources.length > 100, `found ${sources.length} files`);
note(`${sources.length} source files`);

const applied = new Set();
for (const file of sources) {
  const text = readFileSync(file, "utf8");
  const matches = text.matchAll(/add_class\("([^"]+)"\)/g);
  for (const match of matches) applied.add(match[1]);
}

// GTK itself applies these, so they never appear in an add_class() call.
// titlebar      - GtkHeaderBar
// view          - GtkTreeView / GtkViewport content
// suggested-action, destructive-action - GtkButton style classes Adwaita defines
// Classes GTK itself puts on widgets. `vertical` and `horizontal` are the
// orientation style classes on scrollbars, which the theme has to target
// directly: stock scopes its slider rules to `.guild-list-scroll` and
// `.message-input`, and a bare element selector cannot outrank those.
const GTK_PROVIDED = new Set([
  "titlebar",
  "view",
  "suggested-action",
  "destructive-action",
  "vertical",
  "horizontal",
  // GTK's own, not the app's: `title` is the class GtkHeaderBar puts on its
  // title label, `csd` is the class GTK puts on a window that draws its own
  // decorations, and `titlebutton` plus `close` / `minimize` / `maximize` are
  // the classes GtkHeaderBar puts on its window buttons. All of them exist in
  // gtkheaderbar.c and gtkwindow.c, so a sheet can target them even though no
  // line of Abaddon mentions them.
  "title",
  "csd",
  "titlebutton",
  "close",
  "minimize",
  "maximize",
]);
ok("class names were found in the source", applied.size > 50, `found ${applied.size}`);
note(`${applied.size} class names applied by the client`);

/* ----- the themes ----- */

const files = readdirSync(themeDir).filter((name) => name.endsWith(".css")).sort();
ok("there is at least one theme", files.length > 0);
note(`themes: ${files.join(", ")}`);

const palettesSeen = new Map();

for (const file of files) {
  const path = join(themeDir, file);
  const bytes = readFileSync(path);
  const text = bytes.toString("utf8");

  console.log(`\n=== ${file} ===`);

  // BOM: GTK reads it as part of the first selector and drops the whole sheet.
  ok("no UTF-8 BOM", !(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf));

  // Non-ASCII in a CSS comment is harmless but has historically broken tooling
  // that reads the sheet as ANSI.
  const nonAscii = [...text].filter((character) => character.codePointAt(0) > 127);
  ok("ASCII only", nonAscii.length === 0, `${nonAscii.length} non-ASCII characters`);

  // Brace balance, with the line number of the first offence.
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

  // Selectors: take every text run before a {, split on commas, and pull out the
  // .class tokens. Pseudo-classes and descendant combinators are stripped.
  //
  // Comments are removed from the whole sheet first, not per block. A comment
  // that illustrates a CSS snippet contains braces, which end a `[^{}]+` run
  // early and leave the comment text being parsed as a selector - that is how
  // a path like themes/tests/cascade.test.mjs turned into the classes `test`
  // and `mjs`.
  const unknown = new Set();
  const sheet = text.replace(/\/\*[\s\S]*?\*\//g, "");
  const selectorBlocks = sheet.matchAll(/([^{}]+)\{/g);
  let selectorCount = 0;
  for (const block of selectorBlocks) {
    const raw = block[1].trim();
    if (!raw || raw.startsWith("@")) continue;
    for (const part of raw.split(",")) {
      selectorCount++;
      const classes = part.match(/\.([A-Za-z][\w-]*)/g) || [];
      for (const token of classes) {
        const name = token.slice(1);
        if (!applied.has(name) && !GTK_PROVIDED.has(name)) unknown.add(name);
      }
    }
  }
  ok(
    "every class selector exists in the client source",
    unknown.size === 0,
    unknown.size ? `invented or renamed: ${[...unknown].join(", ")}` : "",
  );
  note(`${selectorCount} selectors, ${applied.size} class names available`);

  // GTK3 draws a check menu item's indicator as a CSS gadget named `check` and
  // sizes the item from that gadget's preferred width. With no rule for the
  // node the box is 0x0, the item reserves no space for it, and View > Channels
  // and View > Members - both switched on - looked exactly like plain commands.
  ok(
    "check menu items have an indicator",
    /menuitem check,\s*\nmenuitem radio \{/.test(text) && /menuitem check:checked/.test(text),
    "an invisible toggle is a broken toggle",
  );

  // -gtk-icon-source: builtin is a legal value and draws nothing on a check
  // gadget here: framed, the box was solid champagne with no glyph. Only the
  // icontheme lookup produces the tick, even though it logs a miss.
  ok(
    "the check glyph is an icon, not builtin",
    /-gtk-icon-source: -gtk-icontheme\("object-select-symbolic"\)/.test(text),
    "builtin was tried and framed: no glyph at all",
  );

  // A GtkListBoxRow hands its child the row's full allocation and GtkBin does
  // not subtract padding before allocating its own child, so padding-left on the
  // DM button's event box parsed, matched and moved nothing - measured, the glyph
  // stayed at x 71..102 with a 10px padding-left and with a 30px margin-left.
  // The offset has to sit on the image, where it is honoured: 76..107, the same
  // centre as the guild icons in the rows below it.
  ok(
    "the rail's DM glyph is offset to line up with the guild icons",
    /\.classic-guild-list-dm image \{\s*margin-left: 10px;/.test(text),
    "a five-pixel stagger down a 48px column, on the first two things in the rail",
  );

  // Adwaita's focus outline is near-white, which on a black sheet reads as a
  // light leak, and the token dialog's buttons had no ring at all - tabbing
  // through it gave no sign of where the keyboard was.
  ok(
    "keyboard focus draws a champagne ring",
    /button:focus \{\s*outline: 2px solid #/.test(text),
    "a focus state that draws nothing is a broken keyboard path",
  );

  // Framed: tabbing onto Set Token drew a champagne ring on a champagne fill -
  // no ring at all. The accent-filled buttons ring in their own ink colour.
  ok(
    "accent-filled buttons ring in ink, not accent",
    /button\.suggested-action:focus,\s*button\.destructive-action:focus \{\s*outline-color: #/.test(text),
    "a ring the same colour as the fill is not a ring",
  );

  // Check and radio are CSS gadgets and a gadget is never asked to draw an
  // outline, so "checkbutton:focus check { outline }" parsed, matched, and drew
  // nothing - framed, the checkbox took focus with no visible sign. The ring is
  // a shadow on the gadget instead, which does render.
  ok(
    "check and radio focus ring hugs the gadget",
    /checkbutton:focus check,\s*radiobutton:focus radio \{\s*border-color: #[0-9a-f]{6};\s*box-shadow: 0 0 0 2px/.test(text),
    "outline on a gadget is silently dropped",
  );

  // A GtkSeparatorMenuItem is a bare `separator` node with no class, so the
  // generic separator rule draws it edge to edge. Adwaita supplies the inset;
  // this sheet is the whole theme, so the line ran into the rounded corners of
  // File > Quit's menu like a table border.
  ok(
    "menu separators are inset",
    /menu separator \{[\s\S]{0,160}margin:/.test(text),
    "a full-bleed rule inside a rounded menu reads as a table edge",
  );

  // borderSoft on onyx is #141417 over a #050506 menu panel: fifteen levels
  // above the background, which is a line that exists and cannot be seen. Framed
  // the File menu and measured the row: peak channel 23 against a floor of 6.
  // Structure gets drawn at a fraction of the text colour, not at a fraction of
  // the border colour.
  ok(
    "menu separators are visible against the panel",
    /menu separator \{[\s\S]{0,200}background-color: rgba\(/.test(text),
    "a hairline fifteen levels above black is not a divider, it is a rumour",
  );

  // The selected channel's accent used to be `box-shadow: inset 2px 0 0`, and a
  // box-shadow is clipped by the border radius. On a 7px-radius row that renders
  // the strip as a crescent - framed at 5x, the accent was a parenthesis hanging
  // off the left edge of the pill. The obvious fix, a gradient with a
  // background-size to inset it, is not available: GTK3 drops the whole
  // declaration for background-size, background-position and background-repeat.
  // So the accent is a wash and accent text, which has no geometry to get wrong.
  ok(
    "the selected channel is a wash, not a bar clipped by the radius",
    /\.channel-list row:selected \{[^}]*background-color: rgba\([^}]*color:/.test(text) &&
      !/\.channel-list row:selected \{[^}]*inset \d+px 0 0/.test(text),
    "an inset strip on a rounded row renders as a crescent",
  );

  // Discord > Connect, Disconnect and Set Status are insensitive while signed
  // out and all three drew in the same white as Set Token. Measured on the
  // window: 190 peak luminance for every row, enabled or not.
  ok(
    "insensitive menu items are dimmed",
    /menuitem:disabled \{[\s\S]{0,120}color:/.test(text),
    "a menu of five items where three do nothing should not look like five commands",
  );

  // A disabled control that keeps its live colours is a lie: the token dialog's
  // Set Token button sat in full accent over an empty field. GTK does paint
  // :disabled, but every rule here sets background-color explicitly, which
  // overrides whatever Adwaita would have done with it.
  ok(
    "disabled buttons are dimmed",
    /button:disabled/.test(text) && /button\.suggested-action:disabled/.test(text) && /entry:disabled/.test(text),
    "an insensitive button that wears the accent reads as the thing to press",
  );

  // GTK3's selector grammar is smaller than the web's, and an unsupported
  // pseudo-class does not merely fail to match - it fails the WHOLE rule. So a
  // selector list like
  //
  //     entry:focus, entry:focus-within { ... }
  //
  // loses the `:focus` half as well, and the rule does nothing at all. That is
  // exactly how the composer's accent focus ring disappeared: `:focus-within`
  // is GTK4, not GTK3, and it took the working selector down with it.
  //
  // Source: docs.gtk.org/gtk3/css-overview.html, the "Selectors" table.
  const GTK3_PSEUDO = new Set([
    "nth-child", "nth-last-child", "first-child", "last-child", "only-child",
    "link", "visited",
    "active", "hover", "focus", "prelight", "focused",
    "disabled", "insensitive", "checked", "indeterminate", "inconsistent",
    "backdrop", "selected",
    "not", "dir", "drop",
  ]);

  const badPseudo = new Set();
  for (const block of sheet.matchAll(/([^{}]+)\{/g)) {
    const raw = block[1].trim();
    if (!raw || raw.startsWith("@")) continue;
    for (const part of raw.split(",")) {
      for (const match of part.matchAll(/(::?)([A-Za-z][\w-]*)/g)) {
        const [, colons, name] = match;
        if (colons === "::") {
          badPseudo.add(`::${name}`);
        } else if (!GTK3_PSEUDO.has(name)) {
          badPseudo.add(`:${name}`);
        }
      }
    }
  }
  ok(
    "every pseudo-class exists in GTK3",
    badPseudo.size === 0,
    badPseudo.size ? `GTK3 has no ${[...badPseudo].join(", ")} - the whole rule is dropped` : "",
  );

  const attributes = [...sheet.matchAll(/\[[^\]]*\]/g)];
  ok(
    "no attribute selectors",
    attributes.length === 0,
    `${attributes.length} found - GTK3 does not support them`,
  );

  // GTK ignores a property it does not know: no warning, and the rule still
  // applies its other declarations. A typo is therefore invisible - the sheet
  // parses, every selector check above passes, and the rounded corners simply
  // never appear. Wrap-proof the thing the look is actually made of.
  //
  // Source: docs.gtk.org/gtk3/css-properties.html, plus the shorthands GTK
  // accepts. Anything starting with a dash is a custom property, which GTK
  // passes through for theme authors to define and reuse.
  const GTK3_PROPERTIES = new Set([
    "background", "background-color", "background-image",
    "color", "caret-color", "-gtk-secondary-caret-color",
    "border", "border-color", "border-style", "border-width",
    "border-top", "border-right", "border-bottom", "border-left",
    "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
    "border-top-style", "border-right-style", "border-bottom-style", "border-left-style",
    "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
    "border-radius",
    "border-top-left-radius", "border-top-right-radius",
    "border-bottom-right-radius", "border-bottom-left-radius",
    "border-spacing",
    "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
    "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
    "min-width", "min-height",
    "opacity",
    "outline", "outline-color", "outline-style", "outline-width", "outline-offset",
    "box-shadow", "text-shadow", "icon-shadow",
    "-gtk-icon-source", "-gtk-icon-transform", "-gtk-icon-filter", "-gtk-icon-style",
    "font", "font-family", "font-size", "font-style", "font-weight", "font-variant",
    "text-decoration-line", "text-decoration-color", "text-decoration-style",
    "transition", "transition-property", "transition-duration",
    "transition-timing-function", "transition-delay",
    "animation", "animation-name", "animation-duration", "animation-timing-function",
    "animation-iteration-count", "animation-direction", "animation-fill-mode",
    "animation-delay", "animation-play-state",
  ]);

  const badProps = new Set();
  const properties = new Set();
  for (const block of sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const raw = block[1].trim();
    if (!raw || raw.startsWith("@")) continue;
    for (const declaration of block[2].split(";")) {
      const colon = declaration.indexOf(":");
      if (colon === -1) continue;
      const prop = declaration.slice(0, colon).trim().toLowerCase();
      if (!prop) continue;
      properties.add(prop);
      if (GTK3_PROPERTIES.has(prop) || prop.startsWith("-")) continue;
      badProps.add(prop);
    }
  }
  ok(
    "every property exists in GTK3",
    badProps.size === 0,
    badProps.size ? `GTK3 ignores ${[...badProps].join(", ")} silently - the whole declaration is dead` : "",
  );
  note(`${properties.size} distinct properties`);

  // Two value shapes that GTK3 rejects without saying so. A percentage radius
  // and a unitless duration both parse, both do nothing, and both are the
  // easiest thing to write by accident when the sheet looks like ordinary CSS.
  const percentRadius = [...sheet.matchAll(/border-radius\s*:\s*([^;}]+)/g)].filter((m) =>
    m[1].includes("%"),
  );
  ok(
    "border-radius uses lengths, not percentages",
    percentRadius.length === 0,
    `${percentRadius.length} use % - GTK3 wants px`,
  );

  const unitlessDuration = [...sheet.matchAll(/transition-duration\s*:\s*([^;}]+)/g)].filter(
    (m) => !/\d+(\.\d+)?m?s\b/.test(m[1]),
  );
  ok(
    "transition durations carry a time unit",
    unitlessDuration.length === 0,
    `${unitlessDuration.length} have no s/ms suffix - GTK3 rejects them`,
  );

  // The brief has two hard promises: never hide an essential control, never
  // break the core layout. Both failures look exactly like "a style that did not
  // apply" - a dimmed control still parses, a container with a fixed height
  // still renders, just wrongly.
  //
  // `display: none` is not checked because GTK3 has no such property; the
  // allowlist above rejects it already. The hiding vector GTK3 does have is
  // -gtk-icon-source, where `none` removes an icon a button needs to be
  // recognisable.
  const iconless = [...sheet.matchAll(/-gtk-icon-source\s*:\s*([^;}]+)/g)].filter((m) =>
    /none/.test(m[1]),
  );
  ok(
    "no icon is removed",
    iconless.length === 0,
    `${iconless.length} set -gtk-icon-source: none, which leaves a blank button`,
  );

  // 0.55 on a timestamp that returns to 1 on hover is a design choice. Zero is
  // an invisible control, and an invisible control is a missing one.
  const invisible = [...sheet.matchAll(/opacity\s*:\s*([^;}]+)/g)].filter(
    (m) => Number(m[1].trim()) === 0,
  );
  ok("opacity never reaches zero", invisible.length === 0, `${invisible.length} invisible widget(s)`);

  // min-width and min-height are hints the box can grow past. width and height
  // fight the size GTK computed, which is how a channel list ends up pinned to
  // 200px on a window twice that wide.
  const fixed = [...sheet.matchAll(/(^|[\s;{])(width|height)\s*:\s*([^;}]+)/g)];
  ok(
    "no fixed width or height",
    fixed.length === 0,
    fixed.length ? `${fixed.length} fixed size(s): ${fixed.slice(0, 4).map((m) => `${m[2]}: ${m[3].trim()}`).join(", ")}` : "",
  );

  // A theme that forgot to override status is broken silently; keep the accent
  // and the border present as a cheap smell test.
  ok("has an accent colour", /#[0-9a-f]{6}/.test(text));
  const colours = new Set(text.match(/#[0-9a-f]{6}/g) || []);
  ok("uses more than a handful of colours", colours.size >= 8, `${colours.size} distinct`);
  note(`${colours.size} distinct colours`);

  // Two themes sharing a palette would mean a copy-paste mistake.
  const fingerprint = [...colours].sort().join("");
  ok("this palette is unique", !palettesSeen.has(fingerprint), `same palette as ${palettesSeen.get(fingerprint)}`);
  palettesSeen.set(fingerprint, file);

  // Generated files must match the generator, or the next build silently
  // reverts whatever was hand-edited.
  const before = text;
  execFileSync(process.execPath, [join(themeDir, "build.mjs")], { stdio: "pipe" });
  const after = readFileSync(path, "utf8");
  ok("matches build.mjs", before === after, "the committed sheet and the generator disagree");
}

console.log(`\nchecks: ${checks}   failures: ${failures}`);
process.exit(failures ? 1 : 0);

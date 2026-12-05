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

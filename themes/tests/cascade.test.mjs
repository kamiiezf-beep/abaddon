// Proves that every theme override actually wins.
//
//   node themes/tests/cascade.test.mjs
//
// theme.test.mjs checks that the selectors exist in the source. It does not
// check that they are reachable: a GTK stylesheet is a cascade, and a theme is
// appended after res/css/main.css. Appended only wins at EQUAL specificity.
// Where the stock sheet says
//
//     .messages .message-container { padding: 10px }
//
// and the theme says
//
//     .message-container { padding: 3px 10px }
//
// the theme loses - stock has (0,2,0) against (0,1,0) - and the rule is dead.
// Nothing about that is visible in the generated file. It just silently does
// nothing at runtime, which is the worst kind of bug to ship.
//
// So this file parses both sheets, computes specificity the way GTK does, and
// reports any theme declaration that a stock declaration outranks while both
// can apply to the same widget.
//
// A finding here is a real dead rule, not a style opinion.

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const themeDir = join(here, "..");
const repoRoot = join(themeDir, "..");
const stockPath = join(repoRoot, "res", "css", "main.css");

let checks = 0;
const findings = [];

function ok(label, condition, detail) {
  checks++;
  if (condition) {
    console.log(`  ok   ${label}`);
    return;
  }
  findings.push({ label, detail });
  console.log(`  FAIL ${label}${detail ? `\n       ${detail}` : ""}`);
}

/* ----- a small CSS reader, enough for these sheets ----- */

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

// Splits on a separator that is not inside parentheses or brackets.
function splitTopLevel(text, separator) {
  const parts = [];
  let depth = 0;
  let current = "";
  for (const ch of text) {
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    if (ch === separator && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current);
  return parts.map((p) => p.trim()).filter(Boolean);
}

function parseRules(css) {
  const text = stripComments(css);
  const rules = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf("{", i);
    if (open === -1) break;
    const selectorText = text.slice(i, open).trim();
    // @-rules have a nested block; this stylesheet set has none, but skip safely.
    let depth = 0;
    let j = open;
    for (; j < text.length; j++) {
      if (text[j] === "{") depth++;
      else if (text[j] === "}") {
        depth--;
        if (depth === 0) break;
      }
    }
    const body = text.slice(open + 1, j);
    if (selectorText && !selectorText.startsWith("@")) {
      const declarations = body
        .split(";")
        .map((d) => d.trim())
        .filter(Boolean)
        .map((d) => {
          const colon = d.indexOf(":");
          if (colon === -1) return null;
          return { prop: d.slice(0, colon).trim().toLowerCase(), value: d.slice(colon + 1).trim() };
        })
        .filter(Boolean);
      for (const selector of splitTopLevel(selectorText, ",")) {
        rules.push({ selector, declarations });
      }
    }
    i = j + 1;
  }
  return rules;
}

const ELEMENTS = new Set([
  "box", "row", "grid", "stack", "label", "image", "button", "entry", "textview",
  "text", "scrollbar", "slider", "trough", "menu", "menuitem", "menubar",
  "popover", "list", "listbox", "tooltip", "spinbutton", "combobox", "dropdown",
  "separator", "frame", "expander", "notebook", "tabs", "tab", "paned", "window",
  "headerbar", "switch", "check", "radio", "progressbar", "levelbar", "scale",
  "treview", "treeview", "cellview", "viewport", "overlay", "revealer", "flowbox",
  "iconview", "colorchooser", "filechooser",
]);

// Splits a complex selector into compounds, respecting parentheses.
function compounds(selector) {
  const out = [];
  let current = "";
  let depth = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === "(" || ch === "[") depth++;
    if (ch === ")" || ch === "]") depth--;
    const isCombinator =
      depth === 0 && (ch === " " || ch === ">" || ch === "+" || ch === "~");
    if (isCombinator) {
      if (current.trim()) out.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

// Returns { a, b, c } the way CSS counts: ids, then classes/attributes/pseudo
// classes, then element names and pseudo elements.
function specificity(selector) {
  let a = 0;
  let b = 0;
  let c = 0;
  for (const compound of compounds(selector)) {
    const withoutParens = compound.replace(/\([^)]*\)/g, "()");
    // ids
    a += (withoutParens.match(/#[\w-]+/g) || []).length;
    // classes and attributes
    b += (withoutParens.match(/\.[\w-]+/g) || []).length;
    b += (withoutParens.match(/\[[^\]]*\]/g) || []).length;
    // pseudo elements count as elements
    c += (withoutParens.match(/::[\w-]+/g) || []).length;
    // single-colon pseudo classes
    b += (withoutParens.match(/(?<!:):[\w-]+/g) || []).length;
    // element names: an identifier that is not a class, id or pseudo
    const rest = withoutParens
      .replace(/#[\w-]+/g, " ")
      .replace(/\.[\w-]+/g, " ")
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/:{1,2}[\w-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (rest && ELEMENTS.has(rest)) c += 1;
  }
  return { a, b, c };
}

function cmp(x, y) {
  if (x.a !== y.a) return x.a - y.a;
  if (x.b !== y.b) return x.b - y.b;
  return x.c - y.c;
}

// The subject is the last compound: what the rule actually styles.
function subject(selector) {
  const last = compounds(selector).pop() || "";
  const classes = new Set((last.match(/\.[\w-]+/g) || []).map((s) => s.slice(1)));
  const pseudos = new Set((last.match(/(?<!:):[\w-]+/g) || []).map((s) => s.slice(1)));
  const tag = (last.match(/(^|\s)([a-z][\w-]*)/) || [])[2] || null;
  return { tag, classes, pseudos };
}

// A theme declaration is dead only when stock styles the SAME subject with a
// higher specificity. Same subject means: same tag, same class set on the last
// compound. Then the two rules apply to exactly the same widgets, stock wins the
// cascade, and the theme line does nothing.
//
// Anything else is ordinary layering, not a dead rule:
//
//   theme `menuitem` vs stock `.status-indicator.dnd`
//       different widgets unless a menuitem carries those classes, which it
//       does not. The theme rule styles every other menuitem and works fine.
//
//   theme `.reaction-box:hover` vs stock `.reaction-box.reacted`
//       stock targets a subset (reacted boxes), the theme targets a state
//       (hovered ones). Neither contains the other, and on a reacted box being
//       hovered both are (0,2,0) so append order decides - the theme wins.
//
// Two earlier versions of this function treated an empty class set as a subset
// of everything, in both directions, and produced 2874 and then 2064 findings
// that all meant nothing. The empty set is only a subset of itself here.
function outranks(stockSel, themeSel) {
  const s = subject(stockSel);
  const t = subject(themeSel);

  if (s.tag !== t.tag) return false;

  if (s.classes.size !== t.classes.size) return false;
  for (const c of s.classes) {
    if (!t.classes.has(c)) return false;
  }

  // stock must not require a state the theme does not
  for (const p of s.pseudos) {
    if (!t.pseudos.has(p)) return false;
  }

  return cmp(specificity(stockSel), specificity(themeSel)) > 0;
}

/* ----- run ----- */

const stockRules = parseRules(readFileSync(stockPath, "utf8"));
const themeFiles = readdirSync(themeDir).filter((f) => f.endsWith(".css")).sort();

console.log(`\nstock sheet: ${stockRules.length} rules`);
console.log(`themes: ${themeFiles.length}`);

ok("the stock sheet parsed", stockRules.length > 30, `${stockRules.length} rules`);

// A declaration whose value already matches what stock applies is not a
// conflict: whoever wins the cascade, the computed value is the same.
function normalise(value) {
  return value.toLowerCase().replace(/\s+/g, " ").replace(/\s*,\s*/g, ",").trim();
}

// A theme rule "covers" a stock rule when it targets the same subject at the
// same or deeper specificity, in the same or a narrower state. That is the
// legitimate way to answer a scoped stock rule: restate it at the same
// specificity rather than hoping the bare element selector wins.
function covers(themeRules, stockRule, prop) {
  const s = subject(stockRule.selector);
  const stockSpec = specificity(stockRule.selector);

  for (const candidate of themeRules) {
    if (!candidate.declarations.some((d) => d.prop === prop)) continue;

    const t = subject(candidate.selector);
    if (s.tag !== t.tag) continue;
    if (s.classes.size !== t.classes.size) continue;
    if (![...s.classes].every((c) => t.classes.has(c))) continue;

    // the theme must apply in every state stock does, and possibly more
    if (![...s.pseudos].every((p) => t.pseudos.has(p))) continue;

    if (cmp(specificity(candidate.selector), stockSpec) >= 0) return true;
  }
  return false;
}

let dead = 0;

for (const file of themeFiles) {
  const themeRules = parseRules(readFileSync(join(themeDir, file), "utf8"));

  for (const themeRule of themeRules) {
    for (const declaration of themeRule.declarations) {
      for (const stockRule of stockRules) {
        for (const stockDeclaration of stockRule.declarations) {
          if (stockDeclaration.prop !== declaration.prop) continue;
          if (normalise(stockDeclaration.value) === normalise(declaration.value)) continue;
          if (!outranks(stockRule.selector, themeRule.selector)) continue;

          // someone else in the sheet already restates this at stock's depth
          if (covers(themeRules, stockRule, declaration.prop)) continue;

          dead++;
          console.log(
            `  dead ${file}\n` +
              `       theme  ${themeRule.selector}  { ${declaration.prop}: ${declaration.value} }\n` +
              `       stock  ${stockRule.selector}  { ${stockDeclaration.prop}: ${stockDeclaration.value} }`,
          );
        }
      }
    }
  }
}

console.log("");
ok("no theme rule is outranked by the stock sheet", dead === 0, `${dead} dead declaration(s)`);

// Sanity: the checker must be able to see a known-bad pair, or a clean result
// means nothing.
const bad = outranks(".messages .message-container", ".message-container");
ok("the checker detects a real outranking", bad === true, "it cannot find a case it was built for");

const fine = outranks(".message-container", ".message-container");
ok("equal specificity is not reported", fine === false, "appended order wins at equal specificity");

const stateful = outranks(".message-container:hover", ".message-container");
ok("a stock state the theme lacks is not reported", stateful === false);

console.log(`\nchecks: ${checks}   failures: ${findings.length}`);
process.exit(findings.length ? 1 : 0);

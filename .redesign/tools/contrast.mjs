// WCAG 2.1 contrast table for every palette in themes/build.mjs.
//
//   node .redesign/tools/contrast.mjs
//   node .redesign/tools/contrast.mjs --theme onyx
//
// themes/build.mjs is read as text and the THEMES map is lifted out of it. It is
// not imported: that module's last statement writes six .css files, so an import
// would rewrite generated source as a side effect of measuring it.
//
// No dependencies. Node 18+, ESM.

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo_root = resolve(here, "..", "..");
const theme_source = join(repo_root, "themes", "build.mjs");

/* ----- gates ----- */

// WCAG 2.1: 1.4.3 normal text 4.5:1, 1.4.3 large text 3.0:1, 1.4.11 non-text
// UI and focus indicators 3.0:1. The palette map carries no size per role, so
// every text pair is held to the stricter 4.5 rather than guessed at 3.0.
const gate_text = 4.5;
const gate_ui = 3.0;

// The palette defines no danger or success role. The sheet paints failure with
// dnd (build.mjs: ".message-text.failed { color: ${p.dnd} }" and
// ".message-input.bad-input { border-top: 1px solid ${p.dnd} }") and uses the
// online green wherever a success state is called for. The order names danger
// and success, so they are scored through the roles that actually carry them.
const role_alias = { danger: "dnd", success: "online" };

// Held to 4.5. Every one of these is drawn as running text somewhere in the
// generated sheet; accent is text on the rail, mentions and links.
const text_roles = ["text", "body", "muted", "dim", "accent"];
const text_surfaces = ["bg", "panel", "raised", "hover"];

// Status colour is text too: the presence label, the failed message, the rate
// limit. Only the two surfaces it actually sits on are scored.
const status_roles = ["danger", "success", "online", "idle", "dnd"];
const status_surfaces = ["bg", "panel"];

// Held to 3.0: a control edge and a focus ring both have to be findable without
// being told where they are.
const ui_surfaces = ["bg", "panel", "raised", "hover"];
const scroll_surfaces = ["bg", "panel"];

// Printed with their ratio but not gated. WCAG 1.4.11 covers boundaries that
// are required to identify a control; a hairline divider and a hover-thickened
// scroll thumb are decoration, and failing the build on them would train the
// reader to ignore a red row. See README.md.
const info_pairs = [
  ["borderSoft", "bg"],
  ["borderSoft", "panel"],
  ["scrollHover", "bg"],
  ["scrollHover", "panel"],
];

/* ----- palette extraction ----- */

function strip_comments(text) {
  let out = "";
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (quote) {
      out += ch;
      if (ch === "\\") {
        out += next ?? "";
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") {
        out += " ";
        i += 1;
      }
      out += "\n";
      continue;
    }
    if (ch === "/" && next === "*") {
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
        out += text[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      out += "  ";
      i += 1;
      continue;
    }
    out += ch;
  }
  return out;
}

function scan_object(text, open_index) {
  let depth = 0;
  let quote = null;
  for (let i = open_index; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return { body: text.slice(open_index + 1, i), end: i };
      }
    }
  }
  throw new Error("balanced braces are missing around the THEMES map");
}

function match_string(body, key) {
  const found = body.match(new RegExp(`\\b${key}\\s*:\\s*"([^"]*)"`));
  return found ? found[1] : null;
}

function parse_roles(body) {
  const roles = {};
  const pair = /([A-Za-z][A-Za-z0-9_]*)\s*:\s*"([^"]*)"/g;
  let found = pair.exec(body);
  while (found !== null) {
    roles[found[1]] = found[2];
    found = pair.exec(body);
  }
  return roles;
}

function parse_theme(body) {
  const roles_at = body.search(/\broles\s*:/);
  if (roles_at < 0) {
    throw new Error("theme block has no roles map");
  }
  const open = body.indexOf("{", roles_at);
  const roles = parse_roles(scan_object(body, open).body);
  return roles;
}

function read_palettes() {
  const raw = readFileSync(theme_source, "utf8");
  const anchor = raw.search(/\bconst\s+THEMES\s*=\s*\{/);
  if (anchor < 0) {
    throw new Error(`no "const THEMES = {" in ${theme_source}`);
  }
  const open = raw.indexOf("{", anchor);
  const clean = strip_comments(scan_object(raw, open).body);

  const themes = [];
  // Leading comma: entries are separated by one, and the cursor lands on it.
  const entry = /\s*,?\s*([A-Za-z0-9_]+)\s*:\s*\{/y;
  let cursor = 0;
  while (cursor < clean.length) {
    entry.lastIndex = cursor;
    const head = entry.exec(clean);
    if (head === null) {
      break;
    }
    const body_open = clean.lastIndexOf("{", entry.lastIndex - 1);
    const block = scan_object(clean, body_open);
    themes.push({
      name: head[1],
      title: match_string(block.body, "title") ?? head[1],
      blurb: match_string(block.body, "blurb") ?? "",
      roles: parse_theme(block.body),
    });
    cursor = block.end + 1;
  }
  return themes;
}

/* ----- colour maths ----- */

function parse_hex(value, role) {
  const hex = String(value).trim();
  if (!/^#[0-9a-fA-F]{3}$|^#[0-9a-fA-F]{6}$/.test(hex)) {
    throw new Error(`role "${role}" is "${hex}", which is not a 3 or 6 digit hex colour`);
  }
  const digits = hex.slice(1);
  const wide = digits.length === 3 ? digits.replace(/./g, (d) => d + d) : digits;
  return [
    parseInt(wide.slice(0, 2), 16),
    parseInt(wide.slice(2, 4), 16),
    parseInt(wide.slice(4, 6), 16),
  ];
}

// WCAG 2.1 relative luminance: sRGB channel to linear, then 0.2126 R + 0.7152 G
// + 0.0722 B. The 0.03928 knee is the value 2.1 uses.
function relative_luminance([r, g, b]) {
  const linear = (channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast_ratio(foreground, background) {
  const a = relative_luminance(foreground);
  const b = relative_luminance(background);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

/* ----- pair list ----- */

function role_value(roles, role) {
  const key = role_alias[role] ?? role;
  const value = roles[key];
  if (typeof value !== "string") {
    throw new Error(`role "${role}" is missing from the palette (looked up "${key}")`);
  }
  return { key, value };
}

function role_label(role) {
  const key = role_alias[role] ?? role;
  return key === role ? role : `${role} (= ${key})`;
}

// The value a `rgba(role, alpha)` tint actually draws: the source role blended
// over the surface beneath it, in sRGB. GTK composites an rgba() fill over what
// is already there, and the theme uses that for selection washes, reacted
// chips and destructive buttons - so the colour the eye receives is neither the
// role nor the surface, and a table that scores the role alone is measuring a
// pixel that is never painted.
function blend_over(source, alpha, base) {
  const [sr, sg, sb] = parse_hex(source, "tint source");
  const [br, bg_, bb] = parse_hex(base, "tint base");
  const mix = (s, b) => Math.round(s * alpha + b * (1 - alpha));
  return [mix(sr, br), mix(sg, bg_), mix(sb, bb)];
}

function to_hex(rgb) {
  return `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function build_pairs(roles) {
  const pairs = [];
  const push = (kind, label, fg_role, bg_role, need, gated) => {
    const fg = role_value(roles, fg_role);
    const bg = role_value(roles, bg_role);
    pairs.push({
      kind,
      label,
      fg: fg.value,
      bg: bg.value,
      need,
      gated,
      ratio: contrast_ratio(parse_hex(fg.value, fg.key), parse_hex(bg.value, bg.key)),
    });
  };

  // A pair whose background is a tint rather than a role. The tint source is
  // named so a lifted role moves the composite with it.
  const push_washed = (kind, label, fg_role, source_role, alpha, surface, need, gated) => {
    const fg = role_value(roles, fg_role);
    const source = role_value(roles, source_role);
    const base = role_value(roles, surface);
    const wash = blend_over(source.value, alpha, base.value);
    pairs.push({
      kind,
      label,
      fg: fg.value,
      bg: to_hex(wash),
      need,
      gated,
      ratio: contrast_ratio(parse_hex(fg.value, fg.key), wash),
    });
  };

  for (const role of text_roles) {
    for (const surface of text_surfaces) {
      push("text", `${role_label(role)} on ${surface}`, role, surface, gate_text, true);
    }
  }
  for (const role of status_roles) {
    for (const surface of status_surfaces) {
      push("text", `${role_label(role)} on ${surface}`, role, surface, gate_text, true);
    }
  }
  push("text", "onAccent on accent", "onAccent", "accent", gate_text, true);
  push("text", "onAccent on accentHover", "onAccent", "accentHover", gate_text, true);
  // The destructive button is a solid red fill with the label colour on it, not
  // a red edge around body text: a boundary nobody measured was the version that
  // looked safe. Filled at rest, so both pairs are solid colours.
  push("text", "onAccent on dnd", "onAccent", "dnd", gate_text, true);
  push("ui", "danger fill on raised", "dnd", "raised", gate_ui, true);

  // Text drawn on a tinted fill. These are the pairs that a role-against-role
  // table cannot see, and the only reason a near-black label could sit on a 35%
  // accent wash at 1.9:1 and score green. The alphas are the ones the template
  // actually passes to tint(); themes/tests/tokens.test.mjs fails if a new
  // tint() call appears without a pair here.
  push_washed("text", "selection text on accent wash, panel", "accentSoft", "accent", 0.14, "panel", gate_text, true);
  push_washed("text", "selection text on accent wash, hover", "accentSoft", "accent", 0.14, "hover", gate_text, true);
  push_washed("text", "reaction text on accent wash", "accentSoft", "accent", 0.16, "raised", gate_text, true);
  push_washed("text", "mention text on accent wash", "accentSoft", "accent", 0.16, "bg", gate_text, true);
  // Hover and press on the destructive button are a wash of the text colour
  // over the red fill, drawn as a gradient - the fill lightens under the
  // pointer instead of darkening toward its own label. Scored against the fill,
  // because that is what the gradient sits on. A wash of the label itself was
  // the first attempt and lost 0.5 on gruvbox, where onAccent on dnd is only
  // 5.05 to begin with.
  push_washed("text", "destructive text on text wash, hover", "onAccent", "text", 0.10, "dnd", gate_text, true);
  push_washed("text", "destructive text on text wash, active", "onAccent", "text", 0.14, "dnd", gate_text, true);
  // Washes whose label is drawn by a child rule rather than in the same block:
  // message text sits inside .message-container, the drag icon inside the drop
  // indicator. The block scan cannot see those, so they are named here.
  push_washed("text", "body text on message hover", "text", "text", 0.025, "bg", gate_text, true);
  push_washed("text", "drag icon on accent wash", "accentSoft", "accent", 0.18, "bg", gate_text, true);

  for (const surface of ui_surfaces) {
    push("ui", `accent ring on ${surface}`, "accent", surface, gate_ui, true);
    push("ui", `border on ${surface}`, "border", surface, gate_ui, true);
  }
  for (const surface of scroll_surfaces) {
    push("ui", `scroll on ${surface}`, "scroll", surface, gate_ui, true);
  }
  for (const [fg_role, bg_role] of info_pairs) {
    push("info", `${fg_role} on ${bg_role}`, fg_role, bg_role, null, false);
  }
  return pairs;
}

/* ----- output ----- */

function pad(text, width) {
  const value = String(text);
  return value.length >= width ? value : value + " ".repeat(width - value.length);
}

function print_theme(theme, pairs) {
  process.stdout.write(`\n${theme.name} - ${theme.title}, ${theme.blurb}\n`);
  process.stdout.write(
    `  ${pad("kind", 5)}${pad("pair", 30)}${pad("fg", 9)}${pad("bg", 9)}${pad("need", 6)}${pad("ratio", 7)}verdict\n`,
  );
  let failed = 0;
  for (const pair of pairs) {
    const ratio = pair.ratio.toFixed(2);
    const need = pair.gated ? pair.need.toFixed(1) : "-";
    let verdict;
    if (!pair.gated) {
      verdict = "info";
    } else if (pair.ratio + 1e-9 >= pair.need) {
      verdict = "PASS";
    } else {
      verdict = "FAIL";
      failed += 1;
    }
    process.stdout.write(
      `  ${pad(pair.kind, 5)}${pad(pair.label, 30)}${pad(pair.fg, 9)}${pad(pair.bg, 9)}${pad(need, 6)}${pad(ratio, 7)}${verdict}\n`,
    );
  }
  const gated = pairs.filter((pair) => pair.gated).length;
  process.stdout.write(`  -> ${gated} gated pairs, ${failed} failed\n`);
  return failed;
}

function parse_args(argv) {
  const options = { theme: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      process.stdout.write("usage: node .redesign/tools/contrast.mjs [--theme <name>]\n");
      process.exit(0);
    } else if (arg === "--theme") {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) {
        process.stderr.write("contrast: --theme needs a theme name\n");
        process.exit(2);
      }
      options.theme = value;
      i += 1;
    } else if (arg.startsWith("--theme=")) {
      options.theme = arg.slice("--theme=".length);
    } else {
      process.stderr.write(`contrast: unknown argument "${arg}"\n`);
      process.exit(2);
    }
  }
  return options;
}

function main() {
  const options = parse_args(process.argv.slice(2));

  let themes;
  try {
    themes = read_palettes();
  } catch (error) {
    process.stderr.write(`contrast: ${error.message}\n`);
    process.exit(2);
  }
  if (themes.length === 0) {
    process.stderr.write("contrast: no palettes found in themes/build.mjs\n");
    process.exit(2);
  }

  const names = themes.map((theme) => theme.name);
  const selected = options.theme === null ? themes : themes.filter((theme) => theme.name === options.theme);
  if (selected.length === 0) {
    process.stderr.write(`contrast: no theme named "${options.theme}"; the palettes are: ${names.join(", ")}\n`);
    process.exit(2);
  }

  let failed_total = 0;
  let pair_total = 0;
  for (const theme of selected) {
    let pairs;
    try {
      pairs = build_pairs(theme.roles);
    } catch (error) {
      process.stderr.write(`contrast: ${theme.name}: ${error.message}\n`);
      process.exit(2);
    }
    pair_total += pairs.filter((pair) => pair.gated).length;
    failed_total += print_theme(theme, pairs);
  }

  const scope =
    options.theme === null
      ? `${selected.length} theme${selected.length === 1 ? "" : "s"}`
      : `theme ${options.theme}`;
  process.stdout.write(`\n${scope}, ${pair_total} gated pairs, ${failed_total} failed\n`);
  process.exit(failed_total > 0 ? 1 : 0);
}

main();

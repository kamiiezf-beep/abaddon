// REQ-STATES-1: the three states exist for every list.
//
//   node tests/states.test.mjs
//
// The channel list, the message list and the member list each have an empty
// state, a loading state and a connection-error state, and each is reachable
// from the code rather than only from a mock.
//
// The suite is deliberately blind to how a state is built. It asks two questions
// and nothing else: does each list name all three kinds, and does every state
// class that exists anywhere in the source have a rule in every generated sheet.
//
// The second question is the one that fails quietly in a real build. A class with
// no rule is a state that renders as bare text on the pane background, which looks
// like nothing is wrong at all - the reader sees a sentence with no hierarchy and
// assumes that is what was designed.

import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

let checks = 0;
let failures = 0;

function ok(label, condition, detail = "") {
    checks++;
    if (condition) {
        console.log(`  ok   ${label}`);
        return;
    }
    failures++;
    console.log(`  FAIL ${label}${detail ? `  ${detail}` : ""}`);
}

const read = (path) => readFileSync(join(root, path), "utf8");
const has = (path) => existsSync(join(root, path));

/* ----- the three states are named by every list ----- */

// Each list is a pair of files. The list has to name all three kinds somewhere
// between them: a list that can only be empty has no loading state, and that is
// the exact gap F-01 opened this requirement for.
const lists = [
    {
        name: "channel list",
        files: ["src/components/channellist/channellist.cpp", "src/components/channellist/channellist.hpp"],
    },
    {
        name: "message list",
        files: ["src/components/chatwindow.cpp", "src/components/chatwindow.hpp"],
    },
    {
        name: "member list",
        files: ["src/components/memberlist.cpp", "src/components/memberlist.hpp"],
    },
];

const kinds = ["Empty", "Loading", "Error"];

for (const list of lists) {
    const present = list.files.filter(has);
    ok(`${list.name}: its source exists`, present.length === list.files.length, `missing ${list.files.filter((f) => !has(f)).join(", ")}`);
    if (present.length !== list.files.length) continue;

    const text = present.map(read).join("\n");
    for (const kind of kinds) {
        // Either the enum directly (the two panes that use PaneState) or the
        // style class (the chat column, which owns its own widget already).
        const named =
            text.includes(`PaneStateKind::${kind}`) ||
            text.includes(`pane-state-${kind.toLowerCase()}`) ||
            text.includes(`"pane-state-${kind.toLowerCase()}"`);
        ok(`${list.name}: has a ${kind.toLowerCase()} state`, named, `no PaneStateKind::${kind} or pane-state-${kind.toLowerCase()}`);
    }
}

/* ----- every state class has a rule, in every sheet ----- */

const sheets = ["ink", "slate", "nord", "abyss", "gruvbox", "mocha", "onyx", "ink_black"];

// Read the classes out of the source rather than listing them here, so a fourth
// kind added later is covered without this file being touched.
const source = [
    "src/components/panestate.cpp",
    "src/components/panestate.hpp",
    "src/components/chatwindow.cpp",
    "src/components/memberlist.cpp",
    "src/components/channellist/channellist.cpp",
]
    .filter(has)
    .map(read)
    .join("\n");

const declared = new Set([...source.matchAll(/"?(pane-state(?:-[a-z]+)?)"?/g)].map((m) => m[1]));
ok("the source declares the state classes", declared.size >= 5, [...declared].join(", "));

const missing = [];
for (const name of sheets) {
    const path = `themes/${name}.css`;
    if (!has(path)) {
        missing.push(`${path} does not exist`);
        continue;
    }
    const sheet = read(path).replace(/\/\*[\s\S]*?\*\//g, "");
    // A rule is a selector list followed by a body; the class has to appear in a
    // selector that actually has declarations.
    const selectors = [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter(([, , body]) => body.trim().length > 0)
        .map(([, selector]) => selector);
    for (const cls of declared) {
        const styled = selectors.some((selector) => new RegExp(`\\.${cls}(?![a-zA-Z0-9_-])`).test(selector));
        if (!styled) missing.push(`${name}.css has no rule for .${cls}`);
    }
}

ok(
    "every state class has a rule in every sheet",
    missing.length === 0,
    [...new Set(missing)].slice(0, 8).join("\n       "),
);

/* ----- the state is not a second implementation of the placeholder ----- */

// The chat column keeps its own widget because it has an action button and a
// lead variant the panes do not need. Both wear the same class names, through the
// one function that spells them - a second copy of the three strings is exactly
// how one of them gets renamed and the other does not.
const chatSource = read("src/components/chatwindow.cpp");
ok(
    "the chat column wears the shared state classes",
    /ApplyPaneStateClass\(ctx, kind\)/.test(chatSource) && /#include "panestate\.hpp"/.test(chatSource),
    "chatwindow.cpp does not go through ApplyPaneStateClass",
);

ok(
    "the state names are spelled in exactly one file",
    [
        "src/components/chatwindow.cpp",
        "src/components/memberlist.cpp",
        "src/components/channellist/channellist.cpp",
    ].every((file) => !/"pane-state-(empty|loading|error)"/.test(read(file))) &&
        /add_class\("pane-state-empty"\)/.test(read("src/components/panestate.cpp")),
    "a pane spells a state class itself instead of going through panestate.cpp",
);

ok(
    "the shared widget is one widget, not one per pane",
    has("src/components/panestate.hpp") && has("src/components/panestate.cpp"),
    "src/components/panestate.{hpp,cpp} is missing",
);

console.log(`\nchecks: ${checks}   failures: ${failures}`);
process.exit(failures ? 1 : 0);

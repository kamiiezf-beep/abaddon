// Builds the Abaddon themes in this folder from one template and a palette map.
//
//   node themes/build.mjs
//
// The generated .css files are committed, so nothing at install time needs Node.
// The point of the generator is coverage: every theme styles the same selectors,
// and theme.test.mjs checks each of those selectors against the class names the
// Abaddon source actually applies.
//
// The palette is the third of three layers. themes/apply.ps1 writes the stock
// sheet, then themes/base/base.css, then one of the generated files below. This
// generator emits colour only; anything structural belongs in the base layer.

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/* ----- shared numbers ----- */

// GTK3 has no var(), and the installed sheet is concatenated text, so nothing
// inside the CSS can be given a name. This block is the name. A number that
// appears in more than one rule is typed here once and interpolated into the
// template below; a second literal is a value with two owners, and two owners
// eventually means two values.
//
// Checked by themes/tests/tokens.test.mjs: every token is defined once, appears
// only through interpolation in the templates, and is actually used.

// The brief's motion tokens. Animations are wired in step 2; the numbers are
// already the ones that setting will choose between, so the plumbing has
// nothing left to guess.
const motion = {
  hover: 100,   // hover and press. Feedback the eye reads as immediate.
  fade: 160,    // selection, fades, anything with a start and an end.
  panel: 220,   // panel and collapse.
  easing: "cubic-bezier(0.2, 0, 0, 1)",
};

// Radii. The brief asks for 4-6px on rows and controls; the shared values are
// named at what the sheets use today, and the component steps retune by editing
// one line here rather than hunting literals. `knob` is half an 18px slider, and
// `tile` is a 48px server icon with corners, not a circle.
const radius = {
  tight: 4,
  small: 6,
  medium: 8,
  rounded: 10,
  card: 12,
  tile: 16,
  knob: 9,
};

// Spacing on the 4px grid, with a 2px and a 3px for optical alignment inside a
// row - the only places the grid is allowed to bend.
const space = {
  hair: 2,
  line: 3,
  tight: 4,
  snug: 6,
  base: 8,
  room: 10,
};

// Sizes with more than one caller. A size used once is left literal on purpose:
// a name with a single caller is a comment, not a token.
const type = {
  micro: 11,
  small: 13,
  strong: 17,
};

/* ----- palettes ----- */

const THEMES = {
  slate: {
    title: "Slate",
    blurb: "dark graphite theme with a violet accent",
    roles: {
      bg: "#0e1014", panel: "#12151b", raised: "#171b23", hover: "#1d222c",
      border: "#666d7b", borderSoft: "#1e242e",
      text: "#e7eaf0", body: "#d3d8e2", muted: "#8b94a7", dim: "#7f899e",
      accent: "#8e72ff", accentHover: "#987cff", accentSoft: "#a78bfa", onAccent: "#14121a",
      online: "#35d0ba", idle: "#f5a524", dnd: "#ff6161",
      scroll: "#5b6473", scrollHover: "#646e80",
    },
  },
  abyss: {
    title: "Abyss",
    blurb: "true-black theme for OLED panels",
    roles: {
      bg: "#000000", panel: "#06080b", raised: "#080b10", hover: "#0f141b",
      border: "#5b636f", borderSoft: "#141a22",
      text: "#dfe4ec", body: "#c3cad6", muted: "#808a9c", dim: "#768091",
      accent: "#35d0ba", accentHover: "#4ce4ce", accentSoft: "#6ff0dd", onAccent: "#04120f",
      online: "#35d0ba", idle: "#f5a524", dnd: "#ff5c5c",
      scroll: "#555e6c", scrollHover: "#5d6878",
    },
  },
  nord: {
    title: "Nord",
    blurb: "arctic blue-grey theme with a frost accent",
    roles: {
      bg: "#2e3440", panel: "#3b4252", raised: "#434c5e", hover: "#4c566a",
      border: "#9ca7be", borderSoft: "#3b4252",
      text: "#eceff4", body: "#dde3ef", muted: "#ccd9eb", dim: "#bfcde8",
      accent: "#a8cefc", accentHover: "#b8dafc", accentSoft: "#b5eeff", onAccent: "#14121a",
      online: "#a3be8c", idle: "#ebcb8b", dnd: "#f6929a",
      scroll: "#848fa5", scrollHover: "#8d9ab1",
    },
  },
  mocha: {
    title: "Mocha",
    blurb: "Catppuccin Mocha with a mauve accent",
    roles: {
      bg: "#1e1e2e", panel: "#181825", raised: "#313244", hover: "#45475a",
      border: "#9295aa", borderSoft: "#313244",
      text: "#d0d9f7", body: "#c5ceea", muted: "#bbc2de", dim: "#b1b7d0",
      accent: "#cda8f9", accentHover: "#d7b8ff", accentSoft: "#c4cfff", onAccent: "#1e1e2e",
      online: "#a6e3a1", idle: "#f9e2af", dnd: "#f38ba8",
      scroll: "#66697f", scrollHover: "#6f7389",
    },
  },
  gruvbox: {
    title: "Gruvbox",
    blurb: "warm retro theme with an amber accent",
    roles: {
      bg: "#282828", panel: "#1d2021", raised: "#32302f", hover: "#3c3836",
      border: "#89827d", borderSoft: "#32302f",
      text: "#ebdbb2", body: "#d5c4a1", muted: "#baab96", dim: "#afa090",
      accent: "#d79921", accentHover: "#fabd2f", accentSoft: "#ffc840", onAccent: "#1d2021",
      online: "#b8bb26", idle: "#fabd2f", dnd: "#ff503b",
      scroll: "#78706c", scrollHover: "#847a72",
    },
  },
  onyx: {
    title: "Onyx",
    blurb: "true-black OLED with a champagne accent, the premium sheet",
    roles: {
      bg: "#000000", panel: "#050506", raised: "#0b0b0d", hover: "#121216",
      border: "#626267", borderSoft: "#141417",
      text: "#f2f2f5", body: "#c9c9d1", muted: "#8a8a94", dim: "#7d7d87",
      accent: "#e8c87a", accentHover: "#f4d794", accentSoft: "#f8e4b1", onAccent: "#14100a",
      online: "#4ade80", idle: "#fbbf24", dnd: "#f87171",
      scroll: "#5c5c63", scrollHover: "#66666f",
    },
  },
  // Ink & Brass: warm graphite in tonal layers, one muted brass accent used
  // sparingly. Starting values from the redesign brief, not a tint of onyx -
  // onyx is black and champagne, this is charcoal and aged brass.
  ink: {
    title: "Ink & Brass",
    blurb: "warm graphite, hairline dividers, one muted brass accent",
    roles: {
      bg: "#0e0d0c", panel: "#131211", raised: "#171615", hover: "#1f1d1b",
      // border is a control edge and is gated at 3:1; borderSoft is the
      // decorative hairline and is not. Keeping them distinct means the divider
      // can stay quiet without dragging every control edge down with it.
      border: "#7a7062", borderSoft: "#211f1c",
      text: "#ece7df", body: "#d8d2c8", muted: "#b3aca1", dim: "#9c9386",
      accent: "#c9a45c", accentHover: "#d8b672", accentSoft: "#e2c98d", onAccent: "#14100a",
      online: "#6fb58a", idle: "#d9a441", dnd: "#e5675b",
      scroll: "#857a6a", scrollHover: "#9c9386",
    },
  },
  // True Black: the same roles, the surfaces pulled to zero so an OLED panel
  // stops lighting pixels it does not have to. The brief asks for it as a token
  // override, not a second design - so every hue is Ink & Brass, and the
  // separator lift is the only value that moves much, because a 1.6:1 edge on
  // pure black is not an edge.
  //
  // The key is an identifier, not the display name: the contrast tool lifts the
  // palette map with a bare-identifier scanner, so a hyphenated key would be
  // invisible to the one tool that has to score this palette.
  ink_black: {
    title: "True Black",
    blurb: "Ink & Brass in true black, for OLED",
    roles: {
      bg: "#000000", panel: "#050504", raised: "#0b0a09", hover: "#131210",
      border: "#7a7062", borderSoft: "#171512",
      text: "#f4efe6", body: "#ddd7cc", muted: "#b6afa3", dim: "#9c9488",
      accent: "#c9a45c", accentHover: "#d8b672", accentSoft: "#e2c98d", onAccent: "#14100a",
      online: "#6fb58a", idle: "#d9a441", dnd: "#e5675b",
      scroll: "#70665a", scrollHover: "#857a6a",
    },
  },
};

/* ----- helpers ----- */

function rgb(hex) {
  const clean = hex.replace("#", "");
  const value = parseInt(clean, 16);
  return `${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}`;
}

function tint(hex, alpha) {
  return `rgba(${rgb(hex)}, ${alpha})`;
}

/* ----- the sheet ----- */

function sheet(name, theme) {
  const p = theme.roles;
  return `/*
 * ${theme.title} - ${theme.blurb} for Abaddon
 *
 * Overrides only. Loaded last, after res/css/main.css and themes/base/base.css,
 * so every layout rule from the stock sheet and every structural value from the
 * base layer survives and only colour, shape and spacing change. Apply with
 * themes/apply.ps1, which concatenates the three files into css/main.css.
 *
 * Generated by build.mjs, checked by tests/theme.test.mjs. Every selector below
 * exists in the Abaddon source; the class list is read from the tree at test
 * time, not trusted from this comment.
 */

/* ---- colours the C++ renderer asks for by name ----
 *
 * The channel list draws its icons, its chevron and its unread pill in Cairo,
 * not in CSS, so the sheet cannot colour them with a selector. What it can do is
 * publish the roles under names, and Gtk::StyleContext::lookup_color resolves
 * them at paint time - which means a redrawn mark takes the same palette as the
 * text beside it and moves when the palette moves.
 *
 * These are the only places a role is repeated below. Each one is the role the
 * surrounding row already uses, so an icon can never be a colour the row it sits
 * in is not: a glyph is muted like an idle channel, an unread glyph and an unread
 * pill are the accent that marks unread everywhere else, and a selected glyph is
 * the same champagne the selected label is painted.
 */
@define-color abaddon_glyph ${p.muted};
@define-color abaddon_glyph_unread ${p.text};
@define-color abaddon_glyph_selected ${p.accentSoft};
@define-color abaddon_unread ${p.accent};

/* ---- base surfaces ---- */

.app-window {
    background-color: ${p.bg};
    color: ${p.text};
}

.app-popup {
    background-color: ${p.panel};
    border: 1px solid ${p.border};
}

/* Unscoped on purpose. Scoping these to .app-window left every dialog built
   on Gtk::Dialog - the message dialogs, the file chooser, the confirmation
   boxes - with Adwaita's light headerbar sitting on top of a dark body. A
   headerbar is a headerbar wherever it appears.

   background-image: none is not optional. Adwaita paints these with a linear
   gradient in background-image, and background-image always draws over
   background-color, so setting only the colour silently does nothing. */
headerbar,
.titlebar {
    background-color: ${p.panel};
    background-image: none;
    border-bottom: 1px solid ${p.borderSoft};
    color: ${p.text};
    box-shadow: none;
}

headerbar:backdrop,
.titlebar:backdrop {
    background-color: ${p.panel};
    background-image: none;
    color: ${p.dim};
}

/* The CSD shadow ring. GTK3 draws window borders through this node, and on a
   dark sheet Adwaita's default leaves a pale 1px edge around every window. */
decoration {
    background-color: ${p.panel};
    background-image: none;
    border: 1px solid ${p.borderSoft};
    box-shadow: none;
}

/* ---- lists and sidebars ---- */

.channel-list {
    background-color: ${p.panel};
    border-right: 1px solid ${p.borderSoft};
}

.channel-list row,
.channel-list list,
.channel-list listview {
    background-color: transparent;
    color: ${p.muted};
    border-radius: ${radius.small}px;
}

.channel-list row:hover {
    background-color: ${p.raised};
    color: ${p.text};
}

/* The selected row is a tinted pill with champagne text, not a bar.
   A bar was the first attempt and it cannot be drawn here: an inset box-shadow
   is clipped by the border radius, so a 2px strip on a 7px-radius row renders as
   a crescent - framed at 5x, the accent on the selected channel was a
   parenthesis hanging off the left edge of the pill. A background gradient with
   a background-size to inset it vertically would be the fix, except GTK3 drops
   the whole declaration for background-size, background-position and
   background-repeat, so the strip stays full height and gets the same taper.
   A wash plus accent text has no geometry to get wrong, and it is unmistakable
   against hover, which is a plain raised grey. */
.channel-list .view:selected,
.channel-list row:selected {
    background-color: ${tint(p.accent, "0.14")};
    background-image: none;
    color: ${p.accentSoft};
    box-shadow: none;
}

.channel-topic {
    color: ${p.dim};
}

.channel-tab-switcher {
    background-color: ${p.panel};
}

.channel-browser-pane,
.friends-list,
.member-list {
    background-color: ${p.panel};
    color: ${p.body};
}

.guild-list-scroll,
.classic-guild-list {
    background-color: ${p.bg};
}

.classic-guild-list > row {
    background: none;
    color: ${p.muted};
}

/* The unread marker is a dot on the item's left edge, and stock draws it with
   its centre on that edge - a circle positioned at left has half of itself
   outside the widget, so what shows is a three-pixel sliver rather than a dot.
   Moving the centre in by its own radius keeps the whole circle on the item;
   the 10px the item already pads its icon by is the room it lives in. */
.classic-guild-list-guild.has-unread,
.classic-guild-list-folder.has-unread stack {
    background: radial-gradient(6px circle at 6px 50%, ${p.accent} 55%, transparent 55%);
}

/* ---- messages ---- */

.messages,
.messages list,
.messages scrolledwindow,
.messages viewport {
    background-color: ${p.bg};
}

.messages row {
    background-color: transparent;
}

.message-container {
    padding: ${space.hair}px ${space.base}px ${space.hair}px ${space.base}px;
    border-radius: ${radius.small}px;
}

.message-container:hover {
    background-color: ${tint(p.text, "0.025")};
}

.message-container-author {
    color: ${p.text};
    font-weight: 600;
}

.message-container-timestamp {
    color: ${p.dim};
}

.message-container-extra {
    color: ${p.muted};
    background-color: ${p.hover};
    border-radius: ${radius.tight}px;
    padding: 0 ${space.tight}px 0 ${space.tight}px;
}

.message-text,
.message-text text {
    color: ${p.body};
    background: inherit;
}

/* Pending text is quieter than sent text, but it is still text. The old rule
   painted it as body at 45% opacity: an alpha channel is a colour the contrast
   table cannot see, so the pair that measured 4.5 was drawn at roughly 2.2.
   "muted" is a real palette value, so the table and the screen agree. */
.message-text.pending {
    color: ${p.muted};
}

.message-text.failed {
    color: ${p.dnd};
}

/* Was muted at 0.85 opacity - the same defect as the timestamp below: the pair
   that passes on paper is drawn ten percent dimmer, and "muted" was never the
   role the brief chose for quoted text in the first place. */
.message-reply {
    border-left: 2px solid ${p.accent};
    color: ${p.muted};
}

.editing {
    border-left: 2px solid ${p.idle};
}

.message-progress {
    color: ${p.accentSoft};
}

.typing-indicator {
    color: ${p.muted};
    font-size: ${type.micro}px;
}

/* ---- embeds, attachments, reactions ---- */

.embed {
    background-color: ${p.raised};
    border: 1px solid ${p.border};
    border-left: 3px solid ${p.accent};
    border-radius: ${radius.medium}px;
}

.embed-author {
    color: ${p.muted};
}

.embed-title {
    color: ${p.text};
    font-weight: 600;
}

.embed-description {
    color: ${p.body};
}

.embed-footer {
    color: ${p.dim};
}

.embed-field-title {
    color: ${p.text};
    font-weight: 600;
}

.embed-field-value {
    color: ${p.body};
}

.message-attachment-box,
.attachment-container {
    border: 1px solid ${p.border};
    border-radius: ${radius.small}px;
    background-color: ${p.raised};
    color: ${p.body};
}

.attachment-item {
    color: ${p.muted};
}

.reaction-box {
    border: 1px solid ${p.border};
    background-color: ${p.raised};
    color: ${p.muted};
    border-radius: ${radius.medium}px;
}

.reaction-box:hover {
    border-color: ${p.scrollHover};
}

.reaction-box.reacted {
    border: 1px solid ${p.accent};
    background-color: ${tint(p.accent, "0.16")};
    color: ${p.accentSoft};
}

.reaction-count {
    color: inherit;
}

/* ---- composer ---- */

.message-input {
    background-color: ${p.panel};
    border-top: 1px solid ${p.borderSoft};
    border-radius: 0;
}

.message-input textview,
.message-input textview text {
    background-color: ${p.raised};
    color: ${p.text};
    border-radius: ${radius.medium}px;
}

.message-input.replying {
    border-top: 1px solid ${p.accent};
}

.message-input-browse-icon,
.with-browse-icon image {
    color: ${p.muted};
}

.message-input.bad-input {
    border-top: 1px solid ${p.dnd};
}

.completer {
    background-color: ${p.panel};
    border: 1px solid ${p.border};
    border-radius: ${radius.medium}px;
}

.completer-entry {
    background-color: transparent;
    color: ${p.body};
}

.completer-entry:hover,
.completer-entry:selected {
    background-color: ${p.hover};
    color: ${p.text};
}

.completer-entry-label {
    color: inherit;
}

.completer-entry-image {
    color: ${p.muted};
}

/* ---- profiles ---- */

.profile-main-container,
.profile-info-pane {
    background-color: ${p.panel};
}

.profile-username {
    color: ${p.text};
    font-weight: 600;
}

.profile-username-nondisplay,
.profile-notes-label,
.profile-connections,
.profile-info-created {
    color: ${p.muted};
}

.profile-notes-text {
    color: ${p.body};
}

.profile-connection {
    border: 1px solid ${p.border};
    background-color: ${p.raised};
    border-radius: ${radius.medium}px;
}

.profile-connection-label,
.profile-connection-image {
    color: ${p.body};
}

.profile-connection-check {
    color: ${p.accentSoft};
}

.profile-badge {
    color: ${p.accentSoft};
}

.mutual-friend-item,
.mutual-guild-item {
    background-color: ${p.raised};
    border-radius: ${radius.medium}px;
}

.mutual-friend-item-name,
.mutual-guild-item-name {
    color: ${p.text};
}

.mutual-friend-item-avatar,
.mutual-guild-item-icon {
    color: ${p.muted};
}

.mutual-guild-item-nick {
    color: ${p.dim};
}

/* ---- mentions ---- */

/* A mention is a highlight, not a fill: near-black on a 35% accent wash scored
   1.6:1 to 2.0:1, which is text nobody can read. Same wash and same label as a
   selected channel row, so the two highlights read as one family and pass as
   one pair. */
.classic-mention-overlay:selected {
    color: ${p.accentSoft};
    background-color: ${tint(p.accent, "0.16")};
}

/* ---- dialogs, entries, buttons ---- */

dialog,
.guild-settings-window,
.user-profile-window,
.pinned-messages-window,
.threads-window,
.set-status-dialog {
    background-color: ${p.panel};
    color: ${p.text};
}

.guild-members-pane-list,
.guild-roles-pane-list,
.guild-members-pane-info {
    background-color: ${p.panel};
    color: ${p.body};
}

/* Dialog copy: a heading, one sentence of explanation and the field label. The
   stock dialog has no such distinction, so a title, a paragraph and a label all
   arrive at the same weight and the reader has to work out which is which. */
.dialog-title {
    color: ${p.text};
    font-size: ${type.strong}px;
    font-weight: 700;
}

.dialog-description {
    color: ${p.muted};
    font-size: ${type.small}px;
}

.dialog-label {
    color: ${p.text};
    font-size: 12px;
    font-weight: 600;
}

entry,
spinbutton,
combobox,
dropdown {
    background-color: ${p.raised};
    color: ${p.text};
    border: 1px solid ${p.border};
    border-radius: ${radius.medium}px;
    box-shadow: none;
}

entry:focus {
    border-color: ${p.accent};
    box-shadow: none;
}

button {
    background-image: none;
    background-color: ${p.raised};
    color: ${p.text};
    border: 1px solid ${p.border};
    border-radius: ${radius.medium}px;
    box-shadow: none;
    text-shadow: none;
}

button:hover {
    background-color: ${p.hover};
    border-color: ${p.scrollHover};
}

button:active,
button:checked {
    background-color: ${p.hover};
    border-color: ${p.accent};
}

/* A flat button is the toolbar shape: no fill and no edge at rest, so a row of
   them reads as glyphs instead of a row of pills. The client puts the class on
   the composer's entry and on the per-message buttons. Without a rule of its
   own it fell through to the plain button above and drew the same raised pill,
   which made "Flat" on the stylebook page a second Default. */
button.flat {
    background-color: transparent;
    background-image: none;
    border-color: transparent;
    box-shadow: none;
}

button.flat:hover {
    background-color: ${p.hover};
    border-color: transparent;
}

button.flat:active,
button.flat:checked {
    background-color: ${p.raised};
    border-color: transparent;
}

/* The composer entry is the one entry with no frame: it sits inside a bordered
   bar, so a second border inside the first reads as a box in a box. */
entry.flat {
    background-color: transparent;
    border-color: transparent;
    box-shadow: none;
}

entry.flat:focus {
    background-color: transparent;
    border-color: transparent;
}

button.suggested-action {
    background-image: none;
    background-color: ${p.accent};
    border-color: ${p.accent};
    color: ${p.onAccent};
}

button.suggested-action:hover {
    background-color: ${p.accentHover};
    border-color: ${p.accentHover};
}

/* Destructive is a red button, not a grey button wearing a red edge. The red
   label this rule started with was unreadable on a wash of itself; the red 40%
   edge that replaced it measured 1.69-2.07 against the surface, so the button
   read as safe - two designs, two ways of not saying the word. Solid dnd fill
   with the onAccent label is the honest one: onAccent on dnd is 5.05:1 at its
   worst of eight palettes, and the fill against the raised surface is 3.90:1 at
   its worst. Hover and press lay a wash of the label colour over the fill, so
   the button darkens under the pointer instead of changing what it means. */
button.destructive-action {
    background-image: none;
    background-color: ${p.dnd};
    border-color: ${p.dnd};
    color: ${p.onAccent};
}

button.destructive-action:hover {
    background-color: ${p.dnd};
    background-image: linear-gradient(${tint(p.text, "0.10")}, ${tint(p.text, "0.10")});
    border-color: ${p.dnd};
    color: ${p.onAccent};
}

button.destructive-action:active {
    background-color: ${p.dnd};
    background-image: linear-gradient(${tint(p.text, "0.14")}, ${tint(p.text, "0.14")});
    border-color: ${p.dnd};
    color: ${p.onAccent};
}

/* Nothing in the client was ever insensitive before the token dialog's empty
   field, so no rule existed and an insensitive button kept its live colours -
   Set Token sat there in full champagne looking like the thing to press. */
button:disabled,
button.suggested-action:disabled,
button.destructive-action:disabled {
    background-image: none;
    background-color: ${p.raised};
    border-color: ${p.border};
    color: ${p.muted};
    box-shadow: none;
    text-shadow: none;
}

entry:disabled,
spinbutton:disabled {
    background-color: ${p.panel};
    border-color: ${p.border};
    color: ${p.muted};
}

checkbutton:disabled label {
    color: ${p.muted};
}

.ratelimit-indicator {
    color: ${p.idle};
}

/* ---- the empty chat area ---- */

/* A window with no channel open used to be a black rectangle with a composer
   at the bottom. Quiet, centred, and the same word whether the client is
   connected or not, because both states mean the same thing to the reader.

   It was too quiet. The headline was 16px in muted grey - the colour reserved
   for timestamps - and the only sentence on the page was 12px in dim, which is
   the lowest-contrast text the sheet defines. On a fresh install that is the
   entire first impression: a black window with fine print in the middle of it.
   The headline is text-coloured now, the hint is one step up in size and colour,
   and the signed-out state gets a larger headline than the routine one, because
   it is the only state with an action and the only one a new reader has seen. */

.chat-placeholder {
    background-color: transparent;
}

.chat-placeholder-title {
    font-size: 18px;
    font-weight: 600;
    color: ${p.text};
}

.chat-placeholder-lead .chat-placeholder-title {
    font-size: 24px;
}

.chat-placeholder-hint {
    font-size: ${type.small}px;
    color: ${p.muted};
}

/* The one action in an empty window gets room around it rather than the 4px of
   a toolbar button, because there is nothing else on the page competing for the
   eye. */
.chat-placeholder button {
    padding: ${space.base}px 22px ${space.base}px 22px;
    margin-top: ${space.room}px;
}

/* ---- the three list states ----
 *
 * The channel list, the message list and the member list each go empty, each wait
 * for data, and each can fail to get it. Before this only the message column said
 * so; the other two were bare rectangles that looked the same whether the pane had
 * nothing in it or had not loaded.
 *
 * One family of class names for all three - the chat column wears these too - so a
 * state reads the same wherever it appears, and so there is one place to change
 * what "waiting" looks like.
 *
 * The title is the state's whole voice; the hint is one sentence of why. An error
 * is the only one that raises its voice, and it raises it to dnd, which is the
 * colour the rest of the interface already uses for a thing that did not work.
 * Loading stays muted rather than accent: a spinner that is not a spinner should
 * not draw the eye the way the accent does. */

.pane-state {
    background-color: transparent;
}

.pane-state-title {
    color: ${p.text};
    font-size: ${type.strong}px;
    font-weight: 600;
}

.pane-state-hint {
    color: ${p.dim};
    font-size: ${type.small}px;
}

/* Empty is the quiet one: the title states the reader's own situation plainly and
   the hint is one step down from it. Written before the two that overrule it, so
   loading and error win without either of them having to undo this. */
.pane-state-empty .pane-state-title {
    color: ${p.text};
}

.pane-state-empty .pane-state-hint {
    color: ${p.dim};
}

.pane-state-loading .pane-state-title {
    color: ${p.muted};
}

.pane-state-error .pane-state-title {
    color: ${p.dnd};
}

.pane-state-error .pane-state-hint {
    color: ${p.muted};
}

/* The action is a button, and a button in a state is the same button the rest of
   the interface draws. It keeps suggested-action's fill; this only says it sits
   under the sentence rather than beside it. */
.pane-state-action {
    padding: ${space.snug}px 18px ${space.snug}px 18px;
}

/* ---- voice ---- */

.voice-info {
    background-color: ${p.panel};
    color: ${p.body};
}

.voice-info-status,
.voice-info-location {
    color: ${p.muted};
}

.voice-info-disconnect-image {
    color: ${p.dnd};
}

.voice-state-server {
    color: ${p.muted};
}

/* ---- drag and drop ---- */

.drag-hover-top,
.drag-hover-bottom {
    background-color: ${tint(p.accent, "0.18")};
}

.drag-icon {
    color: ${p.accentSoft};
}

/* ---- scrollbars ---- */

scrollbar {
    background-color: transparent;
    border: none;
}

scrollbar slider {
    background-color: ${p.scroll};
    border-radius: ${radius.medium}px;
    border: none;
    min-width: 6px;
    min-height: 6px;
}

scrollbar slider:hover {
    background-color: ${p.scrollHover};
}

/* ---- misc ---- */

tooltip {
    background-color: ${p.hover};
    color: ${p.text};
    border: 1px solid ${p.border};
    border-radius: ${radius.small}px;
}

separator {
    background-color: ${p.borderSoft};
}

selection,
*:selected {
    background-color: ${p.accent};
    color: ${p.onAccent};
}

${premium(p)}`;
}

/* ----- the premium layer ----- */

// Appended to every palette. Colour alone still reads like a Linux app; shape
// and motion are what make it look paid for. Nothing here changes a widget's
// size class, reorders anything, or hides a control - only corner radii, the
// padding inside boxes that already exist, transition timing, and the opacity
// of text that is not clickable. Every rule sits on top of the stock sheet, so
// a layout rule that is not mentioned here is untouched.
function premium(p) {
  return `/* ---- premium layer: shape, motion, density ---- */

.app-window,
.app-popup {
    background-image: none;
}

.app-popup {
    border-radius: ${radius.rounded}px;
    box-shadow: 0 8px 24px 0 rgba(0, 0, 0, 0.45);
}

/* ---- the title strip ---- */

/* The main window trades the DWM caption bar for a GtkHeaderBar: Windows paints
   natively-captioned windows in the system colour, which is a grey band on a
   black app and unreachable from CSS. The radius matches the decoration node so
   the header's square corners do not paint over the window's rounded top edge. */
headerbar {
    min-height: 40px;
    padding: 0 ${space.snug}px 0 ${space.snug}px;
    border-radius: ${radius.medium}px ${radius.medium}px 0 0;
}

headerbar .title {
    font-size: ${type.small}px;
    font-weight: 600;
    color: ${p.text};
}

/* Adwaita draws every title button as an outlined pill even at rest, which on a
   black strip reads as three boxes floating in the corner. Rest is transparent;
   the shape only appears under the pointer, and close gets the red that every
   Windows user already reads as close. */
headerbar button.titlebutton {
    min-width: 20px;
    min-height: 20px;
    padding: 0;
    margin: 0 1px;
    border: 1px solid transparent;
    border-radius: ${radius.small}px;
    background-color: transparent;
    background-image: none;
    box-shadow: none;
    color: ${p.muted};
    transition-property: background-color, border-color, color;
    transition-duration: ${motion.hover}ms;
    transition-timing-function: ${motion.easing};
}

headerbar button.titlebutton:hover {
    background-color: ${p.raised};
    border-color: ${p.borderSoft};
    color: ${p.text};
}

headerbar button.titlebutton:active {
    background-color: ${p.hover};
}

/* The close button used to hardcode Adwaita's Windows red and a white label -
   readable, but a colour outside every palette, invisible to the contrast table,
   and the same red in all eight themes. It is the destructive role now, so it
   inherits the palette's red and the label that passes on it. */
headerbar button.titlebutton.close:hover {
    background-color: ${p.dnd};
    border-color: ${p.dnd};
    color: ${p.onAccent};
}

headerbar button.titlebutton.close:active {
    background-color: ${p.dnd};
    background-image: linear-gradient(${tint(p.text, "0.14")}, ${tint(p.text, "0.14")});
    border-color: ${p.dnd};
    color: ${p.onAccent};
}

headerbar menubar {
    background-color: transparent;
    background-image: none;
    border: none;
    box-shadow: none;
    padding: 0;
}

headerbar menubar > menuitem {
    padding: ${space.hair}px 9px ${space.hair}px 9px;
    border-radius: ${radius.small}px;
    transition-property: background-color, color;
    transition-duration: ${motion.hover}ms;
    transition-timing-function: ${motion.easing};
}

headerbar menubar > menuitem:hover {
    background-color: ${p.raised};
    color: ${p.text};
}

/* The window frame. box-shadow is already killed by the base layer, so the
   radius here is only about the corner pixels; Adwaita's default radius is
   smaller and leaves a visible square edge on a near-black window. */
window.csd decoration,
decoration {
    border-radius: ${radius.medium}px;
}

/* ---- channel list: tighter rows, rounded selection ---- */

.channel-list {
    padding: ${space.tight}px ${space.snug}px ${space.tight}px ${space.snug}px;
}

.channel-list row {
    padding: ${space.hair}px ${space.snug}px ${space.hair}px ${space.snug}px;
    border-radius: ${radius.small}px;
    transition-property: background-color, color, border-color, box-shadow;
    transition-duration: ${motion.fade}ms;
    transition-timing-function: ${motion.easing};
}

.channel-list row:hover {
    background-color: ${p.raised};
    color: ${p.text};
}

.channel-list .view:selected,
.channel-list row:selected {
    background-color: ${tint(p.accent, "0.14")};
    background-image: none;
    color: ${p.accentSoft};
    box-shadow: none;
}

.channel-topic {
    font-size: ${type.micro}px;
}

.channel-tab-switcher {
    border-bottom: 1px solid ${p.borderSoft};
}

/* ---- messages: minimal, more air, quiet metadata ---- */

.message-container {
    padding: ${space.line}px ${space.room}px ${space.line}px ${space.room}px;
    border-radius: ${radius.medium}px;
    transition-property: background-color;
    transition-duration: ${motion.hover}ms;
    transition-timing-function: ${motion.easing};
}

.message-container-author {
    font-weight: 700;
}

/* The timestamp is 11px and it is the one piece of text a reader scans for. At
   opacity 0.55 over "dim" it was 1.58:1 drawn on onyx - the contrast table said
   2.85 because opacity is not a colour and the tool scores the map. It carries
   "dim" at full opacity now, so the value the table proves is the value GTK
   paints, and hover no longer changes how legible it is. */
.message-container-timestamp {
    font-size: ${type.micro}px;
    transition-property: color;
    transition-duration: ${motion.hover}ms;
    transition-timing-function: ${motion.easing};
}

.message-container-extra {
    font-size: 10px;
    padding: 0 5px 0 5px;
    border-radius: ${radius.tight}px;
}

.message-reply {
    padding-left: ${space.base}px;
    border-radius: ${radius.tight}px;
}

.message-text,
.message-text text {
    border-radius: 0;
}

.typing-indicator {
    padding-left: ${space.room}px;
}

/* ---- embeds, attachments, reactions ---- */

.embed {
    padding: ${space.base}px ${space.room}px ${space.base}px ${space.room}px;
    border-radius: ${radius.rounded}px;
}

.message-attachment-box,
.attachment-container {
    border-radius: ${radius.rounded}px;
    padding: ${space.hair}px;
}

.reaction-box {
    padding: 1px ${space.base}px 1px ${space.base}px;
    border-radius: ${radius.card}px;
    transition-property: background-color, border-color, color;
    transition-duration: ${motion.fade}ms;
    transition-timing-function: ${motion.easing};
}

.reaction-box:hover {
    border-color: ${p.accent};
    color: ${p.text};
}

/* ---- composer ---- */

.message-input {
    padding: ${space.snug}px ${space.room}px ${space.base}px ${space.room}px;
}

.message-input textview,
.message-input textview text {
    border-radius: ${radius.card}px;
    padding: ${space.snug}px ${space.room}px ${space.snug}px ${space.room}px;
}

.message-input textview:focus {
    /* Solid accent, not a 55% wash. The wash measured 2.42 on slate, 2.94 on
       gruvbox and 2.77 on nord against the surface behind it, which is the
       requirement's own threshold missing by a mile - the table scored solid
       accent and the sheet drew something else. One pixel of border plus one of
       shadow is 2px of the colour the table proves. */
    border: 1px solid ${p.accent};
    box-shadow: 0 0 0 1px ${p.accent};
}

.message-input-browse-icon,
.with-browse-icon image {
    padding: ${space.tight}px;
    border-radius: ${radius.small}px;
    transition-property: background-color, color;
    transition-duration: ${motion.fade}ms;
    transition-timing-function: ${motion.easing};
}

/* ---- controls ---- */

button {
    padding: ${space.tight}px ${space.room}px ${space.tight}px ${space.room}px;
    border-radius: ${radius.medium}px;
    transition-property: background-color, color, border-color, box-shadow;
    transition-duration: ${motion.fade}ms;
    transition-timing-function: ${motion.easing};
}

entry,
spinbutton,
combobox,
dropdown {
    padding: ${space.line}px ${space.base}px ${space.line}px ${space.base}px;
    border-radius: ${radius.medium}px;
    transition-property: background-color, color, border-color, box-shadow;
    transition-duration: ${motion.fade}ms;
    transition-timing-function: ${motion.easing};
}

/* The halo used to be a 22% accent wash, which is a colour that passes 3:1 in
   the table (accent against four surfaces) and 1.35-1.62 on screen, because the
   screen shows the wash. A focus indicator that cannot be measured against the
   thing behind it is decoration pretending to be a signal. Solid accent, 2px,
   is the ring the table actually proves - and this is the one place loud is
   correct: the reader put the keyboard down and needs to see where it went. */
entry:focus {
    box-shadow: 0 0 0 2px ${p.accent};
}

/* ---- keyboard focus ----
   Adwaita draws focus as a 2px near-white outline. On a black sheet that reads
   as a light leak along the widget edge, and the buttons had no ring at all:
   tabbing through the token dialog gave no sign of where the keyboard was. The
   ring is champagne and inset by its own width, so it never widens a control or
   moves its neighbours.

   Buttons get an outline; check and radio get a shadow on their gadget. An
   inset box-shadow was tried on the buttons first and framed: GTK3 painted it
   as a filled square behind the rounded pill, corners and all. An outline is
   the only thing that comes out as a line. Check and radio are gadgets, and a
   gadget is never asked to draw an outline, so those two carry the ring as a
   shadow on the check/radio node itself - framed, it hugs the little box.

   Entries are not listed - they already carry the halo above, and a ring on top
   of it doubles the border. */

button:focus {
    outline: 2px solid ${p.accent};
    outline-offset: -2px;
}

/* A champagne ring on a champagne fill is no ring at all: the two accent-filled
   buttons need the ink colour their label already uses. */
button.suggested-action:focus,
button.destructive-action:focus {
    outline-color: ${p.onAccent};
}

button:focus:hover {
    outline-color: ${p.accentHover};
}

button.suggested-action:focus:hover,
button.destructive-action:focus:hover {
    outline-color: ${p.onAccent};
}

checkbutton:focus check,
radiobutton:focus radio {
    border-color: ${p.accent};
    box-shadow: 0 0 0 2px ${p.accent};
}

.completer {
    border-radius: ${radius.rounded}px;
    padding: ${space.tight}px;
}

.completer-entry {
    border-radius: ${radius.small}px;
    padding: ${space.hair}px ${space.snug}px ${space.hair}px ${space.snug}px;
    transition-property: background-color, color;
    transition-duration: ${motion.hover}ms;
    transition-timing-function: ${motion.easing};
}

/* ---- profiles ---- */

.profile-connection {
    border-radius: ${radius.rounded}px;
    padding: ${space.snug}px ${space.base}px ${space.snug}px ${space.base}px;
}

.mutual-friend-item,
.mutual-guild-item {
    border-radius: ${radius.rounded}px;
    padding: ${space.tight}px ${space.snug}px ${space.tight}px ${space.snug}px;
    transition-property: background-color;
    transition-duration: ${motion.fade}ms;
    transition-timing-function: ${motion.easing};
}

/* ---- voice ---- */

.voice-info {
    border-top: 1px solid ${p.borderSoft};
    padding: ${space.tight}px ${space.room}px ${space.tight}px ${space.room}px;
}

.voice-info-disconnect-image {
    padding: ${space.tight}px;
    border-radius: ${radius.small}px;
    transition-property: background-color, color;
    transition-duration: ${motion.fade}ms;
    transition-timing-function: ${motion.easing};
}

/* ---- paned dividers ---- */

/* Adwaita paints the drag handle as a striped gradient a few pixels wide, which
   on a black window reads as a second, accidental scrollbar running the height
   of the window. Here it is the window background with a single hairline down
   the middle: the same divider the headerbar uses, and still wide enough to
   grab. Only the vertical case exists in this window. */
paned > separator {
    min-width: 6px;
    min-height: 6px;
    background-color: ${p.bg};
    background-image: none;
    border: none;
    box-shadow: inset 1px 0 0 ${p.borderSoft};
}

paned > separator:hover {
    box-shadow: inset 1px 0 0 ${p.border};
}

/* ---- scrollbars: thin, rounded, quiet until hovered ---- */

/* The trough is drawn as a full-height rounded tube, and an empty message list
   scrolls nothing, so on a fresh window it reads as a grey rod down the middle
   of a black pane. Nothing but the slider here: no trough, no steppers, and a
   slider that floats a pixel off the edge instead of filling its lane. */
scrollbar {
    background-color: transparent;
    background-image: none;
    border: none;
}

scrollbar trough {
    background-color: transparent;
    background-image: none;
    border: none;
}

scrollbar button {
    min-width: 0;
    min-height: 0;
    padding: 0;
    margin: 0;
    border: none;
    background-color: transparent;
    background-image: none;
    box-shadow: none;
    color: transparent;
}

scrollbar slider {
    border-radius: ${radius.tight}px;
    min-width: 4px;
    min-height: 28px;
    margin: ${space.line}px;
    background-color: ${p.scroll};
    transition-property: background-color;
    transition-duration: ${motion.hover}ms;
    transition-timing-function: ${motion.easing};
}

scrollbar slider:hover {
    background-color: ${p.scrollHover};
}

/* Stock scopes its sliders to the guild list and the composer:
 *
 *     .guild-list-scroll > scrollbar slider      { min-width: 0px; min-height: 0px }
 *     .message-input scrollbar.vertical slider   { min-height: 0px }
 *
 * Those are (0,1,2) and (0,2,1). The bare "scrollbar slider" above is (0,0,2),
 * so it loses inside both of those containers and the guild list keeps a
 * zero-minimum slider that collapses to a sliver. Restating the rule at the
 * same specificity is what makes the thin slider actually reach them -
 * appended sheets win ties, they do not win on specificity.
 *
 * themes/tests/cascade.test.mjs fails if this ever stops being true. */
.guild-list-scroll > scrollbar slider,
.message-input scrollbar.vertical slider {
    border: none;
    min-width: 4px;
    min-height: 28px;
    margin: ${space.line}px;
}

.guild-list-scroll > scrollbar {
    border: none;
}

/* horizontal scrollbars are rare here, but a 28px min-height would make one
   as thick as it is long. */
scrollbar.horizontal slider {
    min-width: 28px;
    min-height: 4px;
}

/* ---- tooltips ---- */

tooltip {
    border-radius: ${radius.medium}px;
    padding: ${space.tight}px ${space.base}px ${space.tight}px ${space.base}px;
    box-shadow: 0 4px 14px 0 rgba(0, 0, 0, 0.45);
}

/* ---- menus and popovers: GTK internals, styled by element ---- */

menu,
popover {
    background-color: ${p.panel};
    border: 1px solid ${p.border};
    border-radius: ${radius.rounded}px;
    padding: ${space.tight}px;
    box-shadow: 0 8px 24px 0 rgba(0, 0, 0, 0.45);
}

menubar {
    background-color: ${p.panel};
    border-bottom: 1px solid ${p.borderSoft};
    color: ${p.text};
}

/* In the main window the menubar lives inside the title strip, where the
   headerbar already draws the divider and the background - a second border
   under the menu items reads as a double line. */
.titlebar menubar {
    background-color: transparent;
    background-image: none;
    border: none;
}

menuitem {
    border-radius: ${radius.small}px;
    padding: ${space.line}px ${space.room}px ${space.line}px ${space.room}px;
    color: ${p.body};
    transition-property: background-color, color;
    transition-duration: ${motion.hover}ms;
    transition-timing-function: ${motion.easing};
}

menuitem:hover {
    background-color: ${p.hover};
    color: ${p.text};
}

/* Discord > Connect, Disconnect and Set Status are all insensitive while signed
   out, and all three drew in the same white as Set Token - a menu of five items
   where three of them did nothing. */
menuitem:disabled {
    color: ${p.dim};
}

menuitem:disabled:hover {
    background-color: transparent;
    color: ${p.dim};
}

/* View > Channels and View > Members are GtkCheckMenuItems, both switched on,
   and neither drew a thing. GTK3 draws the indicator as a CSS gadget named
   check and sizes the menu item from that gadget's preferred width - so with
   no rule for the node the box is 0x0, the item reserves no space for it, and
   the state is invisible. Adwaita normally supplies the size, frame and glyph;
   this sheet is the whole GTK theme here, not an override, so nothing did. */
menuitem check,
menuitem radio {
    min-width: 15px;
    min-height: 15px;
    margin-right: ${space.base}px;
    border: 1px solid ${p.border};
    border-radius: 3px;
    background-color: transparent;
    color: ${p.accent};
}

menuitem check:checked,
menuitem radio:checked {
    background-color: ${p.accent};
    border-color: ${p.accent};
    color: ${p.onAccent};
    /* -gtk-icontheme, not builtin: the builtin value is legal and draws nothing
       here. The lookup resolves against the bundled Adwaita, which carries
       symbolic/actions/object-select-symbolic.svg. It only resolves when the
       gdk-pixbuf SVG loader loaded - a missing loaders.cache turns this box into
       a solid champagne square with no glyph, which is what it looked like
       before that was found. */
    -gtk-icon-source: -gtk-icontheme("object-select-symbolic");
}

/* The shortcut column had no rule at all, and a long accelerator sat flush
   against its label - "Mark Server as ReadShift+Escape". GTK draws the shortcut
   inside the item's own GtkAccelLabel, so there is no separate node to pad; the
   menu itself has to be wide enough that the right-aligned shortcut clears the
   text. */
menu {
    min-width: 250px;
}

/* A separator menu item is a bare separator node with no class of its own, so
   the generic rule above draws it - edge to edge, because this sheet is the
   whole theme and nothing supplies the inset Adwaita normally adds. Full width
   it collides with the menu's rounded corners and reads as a table border.

   borderSoft is too quiet for this. On onyx it sits fifteen levels above the
   menu panel - a hairline that exists and cannot be seen. Measured off a frame
   of the File menu: the row was there, max channel 23 against a floor of 6, and
   at one-to-one it read as nothing at all. A divider is structure, not
   decoration, so it is drawn at a fraction of the text colour instead and reads
   on every palette. */
menu separator {
    margin: ${space.tight}px ${space.base}px ${space.tight}px ${space.base}px;
    min-height: 1px;
    background-color: ${tint(p.text, "0.18")};
}

popover > list,
popover > box {
    background-color: transparent;
}

/* ---- member list rows and the composer entry ---- */

/* Members are drawn as plain labels with no padding, so four names stack like a
   paragraph. The composer is one rounded field holding a text entry, and a
   second border inside it reads as a box in a box. */
.member-list row {
    padding: ${space.line}px ${space.base}px ${space.line}px ${space.base}px;
    border-radius: ${radius.small}px;
    transition-property: background-color, color;
    transition-duration: ${motion.fade}ms;
    transition-timing-function: ${motion.easing};
}

.member-list row:hover {
    background-color: ${p.raised};
    color: ${p.text};
}

.message-input entry,
.message-input entry:focus {
    background-color: transparent;
    background-image: none;
    border: none;
    box-shadow: none;
    padding: ${space.tight}px ${space.hair}px ${space.tight}px ${space.hair}px;
}

/* ---- controls: switch, check, radio ---- */

/* The stock sheet never styled these because the client has none, so they fell
   back to Adwaita's light-on-dark drawings - a switch read as a grey dot with a
   shadow, and a checkbox as a white box. The stylebook is the first place they
   are visible at all. */
switch {
    background-color: ${p.raised};
    border: 1px solid ${p.border};
    border-radius: ${radius.card}px;
    min-width: 40px;
    min-height: 22px;
    padding: 0;
    color: transparent;
    transition-property: background-color, border-color;
    transition-duration: ${motion.fade}ms;
    transition-timing-function: ${motion.easing};
}

switch:checked {
    background-color: ${p.accent};
    border-color: ${p.accent};
}

switch slider {
    background-color: ${p.dim};
    border: none;
    border-radius: ${radius.knob}px;
    min-width: 18px;
    min-height: 18px;
    margin: 1px;
    box-shadow: none;
    transition-property: background-color;
    transition-duration: ${motion.fade}ms;
    transition-timing-function: ${motion.easing};
}

switch:checked slider {
    background-color: ${p.onAccent};
}

checkbutton check,
radiobutton radio {
    background-color: ${p.raised};
    /* Not p.border. On onyx a border edge is a box that disappears into the
       black behind it - framed, "Show token" looked like a bare label. A quarter
       of the text colour is the weakest value that still reads as a box. */
    border: 1px solid ${tint(p.text, "0.26")};
    color: ${p.text};
    min-width: 15px;
    min-height: 15px;
    margin-right: 7px;
    transition-property: background-color, border-color;
    transition-duration: ${motion.fade}ms;
    transition-timing-function: ${motion.easing};
}

checkbutton check {
    border-radius: ${radius.tight}px;
}

radiobutton radio {
    border-radius: ${radius.medium}px;
}

checkbutton:hover check,
radiobutton:hover radio {
    border-color: ${p.muted};
}

checkbutton check:checked {
    background-color: ${p.accent};
    border-color: ${p.accent};
    color: ${p.onAccent};
}

radiobutton radio:checked {
    background-color: ${p.accent};
    border-color: ${p.accent};
    color: ${p.onAccent};
}

checkbutton check:disabled,
radiobutton radio:disabled {
    background-color: ${p.panel};
    border-color: ${p.borderSoft};
}

/* ---- sliders ---- */

/* A GtkScale had no rule in this sheet at all, so it took Adwaita's, and
   Adwaita draws its trough a shade off the window colour with a handle the
   same. Measured on onyx: every slider in the voice window was there, sized,
   focusable and clickable, and painted within four grey levels of the black
   behind it. The label and the number showed and the control between them did
   not, which is exactly what "there is no bitrate slider" looks like.

   Descendant selectors, not child ones: GTK3 changed scale's node nesting
   between 3.18 and 3.20 and this theme ships against the bundled 3.24, where
   the knob is trough > slider and the fill is trough > highlight. */
scale {
    min-height: 24px;
    min-width: 90px;
    color: ${p.muted};
}

scale trough {
    min-height: 6px;
    min-width: 6px;
    padding: 0;
    border: 1px solid ${p.border};
    border-radius: ${radius.tight}px;
    background-color: ${p.raised};
    background-image: none;
    box-shadow: none;
}

/* The filled part is the one that reads at a glance: at rest a slider is a
   champagne line ending in a bright handle, so its position is legible from
   across the room rather than by comparing two greys. */
scale trough highlight {
    border-radius: ${radius.tight}px;
    background-color: ${p.accent};
    background-image: none;
    box-shadow: none;
}

scale slider {
    min-width: 16px;
    min-height: 16px;
    margin: -${space.snug}px;
    border: 1px solid ${p.accentHover};
    border-radius: ${radius.knob}px;
    background-color: ${p.accentSoft};
    background-image: none;
    box-shadow: none;
    transition-property: background-color, border-color;
    transition-duration: ${motion.hover}ms;
    transition-timing-function: ${motion.easing};
}

scale slider:hover {
    background-color: ${p.accentHover};
    border-color: ${p.accent};
}

scale slider:active {
    background-color: ${p.accent};
    border-color: ${p.accentSoft};
}

scale:disabled trough {
    border-color: ${p.borderSoft};
    background-color: ${p.panel};
}

scale:disabled trough highlight {
    background-color: ${p.dim};
}

scale:disabled slider {
    background-color: ${p.dim};
    border-color: ${p.border};
}

scale value {
    color: ${p.text};
    font-size: ${type.micro}px;
    font-weight: 600;
}

scale marks {
    color: ${p.dim};
}

/* The bitrate handle is the one control that has to be found without being
   told where it is, so it is drawn larger than the rest. */
.bitrate-scale {
    min-height: 32px;
}

.bitrate-scale slider {
    min-width: 20px;
    min-height: 20px;
    border-radius: 11px;
}

/* ---- stylebook: the theme page, opened with --stylebook ---- */

.stylebook {
    background-color: ${p.bg};
}

.stylebook-section {
    color: ${p.muted};
    font-size: ${type.micro}px;
    font-weight: 700;
}

.stylebook-display {
    font-size: 26px;
    font-weight: 700;
    color: ${p.text};
}

.stylebook-heading {
    font-size: ${type.strong}px;
    font-weight: 600;
    color: ${p.text};
}

.stylebook-body {
    font-size: 14px;
    color: ${p.body};
}

.stylebook-muted {
    font-size: ${type.small}px;
    color: ${p.muted};
}

.stylebook-caption {
    font-size: ${type.micro}px;
    font-weight: 600;
    color: ${p.muted};
    padding: ${space.base}px ${space.tight}px ${space.snug}px ${space.tight}px;
}

.stylebook-avatar {
    background-color: ${p.raised};
    border: 1px solid ${p.border};
    border-radius: 19px;
    min-width: 36px;
    min-height: 36px;
}

.stylebook-avatar-initial {
    color: ${p.accent};
    font-size: 15px;
    font-weight: 700;
}

.stylebook-rail-disc {
    background-color: ${p.raised};
    border: 1px solid ${p.border};
    border-radius: ${radius.tile}px;
    min-width: 46px;
    min-height: 46px;
}

.stylebook-rail-initial {
    color: ${p.body};
    font-size: 16px;
    font-weight: 700;
}

/* The DM button the real rail opens with. It carries a theme icon instead of an
   avatar, and until it had a class it could not be aligned with the guild items
   under it: each of those pads its own box 10px off the item's left edge, so its
   icon is centred five pixels right of the row, while this glyph was centred on
   the row itself. Five pixels, on the first two things in the rail.

   The offset is on the image, not on the event box. Padding and margin on the
   box both parsed, matched and did nothing - measured, the glyph stayed at x
   71..102 with a 10px padding-left and with a 30px margin-left, because
   GtkListBoxRow hands its child the row's full allocation and GtkBin does not
   subtract padding before allocating its own child. A margin on the image is
   honoured, and lands the glyph at 76..107, dead centre under the tiles. */
.classic-guild-list-dm {
    margin: ${space.line}px 0 ${space.line}px 0;
    color: ${p.muted};
    border-radius: ${radius.tile}px;
    transition-property: background-color, color;
    transition-duration: ${motion.fade}ms;
    transition-timing-function: ${motion.easing};
}

.classic-guild-list-dm image {
    margin-left: ${space.room}px;
}

.classic-guild-list-dm:hover {
    background-color: ${p.hover};
    color: ${p.text};
}

/* Guild items sat flush against each other, so a column of 48px tiles with a
   16px radius read as one continuous blob rather than as separate servers. */
.classic-guild-list-guild,
.classic-guild-list-folder {
    margin: ${space.line}px 0 ${space.line}px 0;
}
`;
}

/* ----- write ----- */

// LF, not CRLF. .gitattributes stores *.css as LF, so a CRLF generator makes
// every regeneration dirty while the bytes on disk are identical to the commit -
// and it made theme.test.mjs red on the first run in a clean checkout and green
// on the second. GTK reads either; the repository reads one.
for (const [name, theme] of Object.entries(THEMES)) {
  const text = sheet(name, theme);
  writeFileSync(join(here, `${name}.css`), text, "utf8");
  console.log(`${name.padEnd(9)} ${Buffer.byteLength(text)} bytes  ${(text.match(/\{/g) || []).length} rules`);
}

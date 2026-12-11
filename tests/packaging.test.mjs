// The failures that cost the most time, turned into checks.
//
//   node tests/packaging.test.mjs
//
// Every one of these is a bug that shipped or nearly shipped, and each was found
// by looking at a screen or at an artifact rather than by reading code:
//
//   1. a `/*` inside a CSS comment, which closes the comment early and turns the
//      rest of it into selectors GTK silently drops,
//   2. a bundle whose `res/` was the outer repository folder, so emojis.db sat in
//      `res/res/` and the app logged a parse warning on every start,
//   3. a CMake self-shim that a second configure adopted as the real submodule,
//   4. an exe linked as a console binary, so a black window sat behind the app,
//   5. batch files that were supposed to be CRLF and were not, because the tool
//      that converted them was behind a `command -v` guard and not installed,
//   6. a test suite that exists and never runs, because run-all.ps1 does not
//      name it.
//
// Nothing here needs a compiler, GTK, or a network. Where a claim is about the
// built bundle, the bundle is inspected if it is present and skipped if it is
// not, because `dist/` is generated.

import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const read = (rel) => readFileSync(join(root, rel), "utf8");
const has = (rel) => existsSync(join(root, rel));

let checks = 0;
let failures = 0;

function ok(label, condition, detail) {
  checks++;
  if (condition) {
    console.log(`  ok   ${label}`);
    return;
  }
  failures++;
  console.log(`  FAIL ${label}${detail ? `\n       ${detail}` : ""}`);
}

function section(name) {
  console.log("");
  console.log(`  == ${name}`);
}

/* -------------------------------------------------------------------------- */
/* stylesheets                                                                */
/* -------------------------------------------------------------------------- */

section("the stylesheets are parseable");

// CSS has block comments and no nesting: the first `*/` closes whatever opened
// first. A `/*` written inside a comment is therefore not a nested comment, it is
// four literal characters - and the first inner `*/` ends the comment, leaving
// the prose that followed to be parsed as selectors.
function commentFaults(text) {
  const faults = [];
  let depth = 0;
  let line = 1;
  let openLine = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\n") line++;
    if (text.startsWith("/*", i) && depth > 0) {
      faults.push(`line ${line}: a second /* inside the comment opened on line ${openLine}`);
      i++;
      continue;
    }
    if (text.startsWith("/*", i)) {
      depth = 1;
      openLine = line;
      i++;
      continue;
    }
    if (text.startsWith("*/", i)) {
      if (depth === 0) faults.push(`line ${line}: */ with no comment open`);
      depth = 0;
      i++;
      continue;
    }
  }
  if (depth > 0) faults.push(`the comment opened on line ${openLine} is never closed`);
  return faults;
}

const sheets = readdirSync(join(root, "themes")).filter((f) => f.endsWith(".css")).sort();

// The palette list is read from the generator rather than pinned to a count.
// Pinning it meant every new palette needed this line edited too, so the test
// said "six" while the truth was "whatever build.mjs emits". The invariant that
// actually matters is that the two agree.
const generator = readFileSync(join(root, "themes", "build.mjs"), "utf8");
const paletteBlock = generator.slice(generator.indexOf("const THEMES = {"));
// The key may be written bare or quoted, and an identifier may hold a hyphen or
// an underscore. A quoted key is legal in the map and produces a normal sheet,
// so a scanner that only accepts bare keys reports a palette as missing from a
// list it is in.
const palettes = [
  ...paletteBlock
    .slice(0, paletteBlock.indexOf("\n};"))
    .matchAll(/^\s{2}"?([A-Za-z0-9_-]+)"?\s*:\s*\{/gm),
].map((m) => `${m[1]}.css`);

ok("every palette in build.mjs has a sheet", palettes.every((name) => sheets.includes(name)), `palettes: ${palettes.join(", ")}`);
ok("no theme sheet lacks a palette", sheets.every((name) => palettes.includes(name)), `sheets: ${sheets.join(", ")}`);
ok("there is more than one palette", palettes.length > 1, `${palettes.length} palettes`);

// The base layer is not a palette: it has no colour and is not generated, so it
// must not appear as themes/<name>.css. themes/tests/theme.test.mjs holds it to
// the no-colour rule instead.
const base = join(root, "themes", "base", "base.css");
ok("the base layer exists outside the palette list", existsSync(base) && !sheets.includes("base.css"));

for (const sheet of sheets) {
  const faults = commentFaults(readFileSync(join(root, "themes", sheet), "utf8"));
  ok(`${sheet} has no nested or unclosed comment`, faults.length === 0, faults.join("\n       "));
}

// The generator writes the same sheets, and a comment fault in the template
// string reaches every palette at once. Checking the sheet covers it.

/* -------------------------------------------------------------------------- */
/* resources                                                                  */
/* -------------------------------------------------------------------------- */

section("the resources are flattened");

const bundler = read("ci/make-msys2-release.sh");

// The repository has res/ (fonts, sound, the theme source) and res/res/ (what
// upstream installs next to css/). Only the inner one is the app's resource root.
ok(
  "the bundler copies the inner res",
  bundler.includes('cp -r "$ROOT/res/res/." "$OUT/res/"'),
  "expected: cp -r \"$ROOT/res/res/.\" \"$OUT/res/\""
);
ok(
  "the bundler does not copy the outer res",
  !/cp\s+-r\s+"\$ROOT\/res\/\.?"\s+"\$OUT\/res/.test(bundler),
  "the outer res/ carries fonts/, sound/ and res/res/, none of which belong in res/"
);
ok(
  "fonts land at the bundle root, not under res",
  bundler.includes('cp -r "$ROOT/res/fonts" "$OUT/fonts"'),
  "the app builds its fontconfig from ./fonts"
);

if (has("dist/Abaddon")) {
  const resDir = join(root, "dist", "Abaddon", "res");
  ok("the bundle has a res folder", existsSync(resDir));
  ok("emojis.db is directly in res", existsSync(join(resDir, "emojis.db")), "this is the file the app opens");
  ok("there is no res/res in the bundle", !existsSync(join(resDir, "res")), "a nested res means the outer folder was copied");
  ok("fonts are at the bundle root", existsSync(join(root, "dist", "Abaddon", "fonts")));
} else {
  console.log("  --   dist/Abaddon is absent; the bundle checks are static");
}

/* -------------------------------------------------------------------------- */
/* the mlspp shim                                                             */
/* -------------------------------------------------------------------------- */

section("the submodule shim cannot outlive itself");

const cmake = read("CMakeLists.txt");

// mlspp is a submodule with no config package. CMakeLists writes a one-line shim
// into the build directory and finds that. CMake caches MLSPP_DIR on the first
// configure, so the second configure skips the fallback, finds the shim, and
// records the shim as the real dependency. Every later build then links against
// a directory that the build itself owns.
ok("the guard looks at the cache", /if\s*\(DEFINED MLSPP_DIR AND MLSPP_DIR MATCHES "\^\$\{CMAKE_BINARY_DIR\}"\)/.test(cmake), "expected a DEFINED + MATCHES test against CMAKE_BINARY_DIR");
ok("the guard unsets MLSPP_DIR", /unset\(MLSPP_DIR CACHE\)/.test(cmake));
ok("the guard unsets MLSPP_FOUND", /unset\(MLSPP_FOUND CACHE\)/.test(cmake));
ok(
  "the guard runs before find_package(mlspp)",
  cmake.indexOf("unset(MLSPP_FOUND CACHE)") < cmake.indexOf("if (NOT MLSPP_FOUND)"),
  "unsetting after the find has no effect"
);

/* -------------------------------------------------------------------------- */
/* no console                                                                 */
/* -------------------------------------------------------------------------- */

section("the exe opens no console");

ok("the target is declared WIN32", /add_executable\(\s*abaddon\s+WIN32\b/.test(cmake), "expected add_executable(abaddon WIN32 ...)");

// The subsystem field is 68 bytes into the optional header for both PE32 and
// PE32+, which is the only reliable way to tell a GUI binary from a console one.
function peSubsystem(path) {
  const buf = readFileSync(path);
  if (buf.length < 0x40 || buf.readUInt16LE(0) !== 0x5a4d) return null;
  const pe = buf.readUInt32LE(0x3c);
  if (buf.toString("latin1", pe, pe + 4) !== "PE\0\0") return null;
  const optional = pe + 4 + 20;
  const magic = buf.readUInt16LE(optional);
  if (magic !== 0x10b && magic !== 0x20b) return null;
  return buf.readUInt16LE(optional + 68);
}

const exe = join(root, "dist", "Abaddon", "abaddon.exe");
if (existsSync(exe)) {
  const subsystem = peSubsystem(exe);
  ok("the bundled exe reports subsystem 2 (Windows GUI)", subsystem === 2, `read ${subsystem}`);
} else {
  console.log("  --   dist/Abaddon/abaddon.exe is absent; the subsystem is unchecked");
}

/* -------------------------------------------------------------------------- */
/* dialogs                                                                    */
/* -------------------------------------------------------------------------- */

section("dialogs are drawn by the app");

// Gtk::MessageDialog with header bars enabled draws no title strip at all: the
// message floats in an unlabelled box with a full-width OK pill under it, next
// to windows that have a caption above a body. Every message that has a window
// to be modal to goes through ConfirmDialog::ShowMessage instead. The three
// that are left fire before the main window exists and pass no parent on
// purpose, so they are the only ones allowed to stay.
const sourceFiles = [];
for (const dir of ["src", "src/components", "src/dialogs", "src/windows", "src/discord", "src/audio"]) {
  if (!has(dir)) continue;
  for (const name of readdirSync(join(root, dir))) {
    if (/\.(cpp|hpp)$/.test(name)) sourceFiles.push(join(root, dir, name));
  }
}

const parented = [];
for (const file of sourceFiles) {
  const text = readFileSync(file, "utf8");
  for (const line of text.split("\n")) {
    if (/Gtk::MessageDialog dlg\(\*/.test(line)) parented.push(`${file.slice(root.length + 1)}: ${line.trim()}`);
  }
}
ok("no message dialog is given a parent window", parented.length === 0, parented.join("\n       "));

const confirmHeader = read("src/dialogs/confirm.hpp");
const confirmBody = read("src/dialogs/confirm.cpp");
ok("ShowMessage is declared", /static void ShowMessage\(Gtk::Window &parent, const Glib::ustring &title, const Glib::ustring &text\)/.test(confirmHeader));
ok("ShowMessage exists", /void ConfirmDialog::ShowMessage\(/.test(confirmBody));
ok("ShowMessage sets the caption", /dlg\.set_title\(title\)/.test(confirmBody), "a dialog with no title has no caption strip");
ok("ShowMessage is single-button", /dlg\.SetAcceptOnly\(true\)/.test(confirmBody));

// ShowMessage is the shape every error and notice in the client uses - a rejected
// token, a lost connection, a stylesheet that will not parse - so it is the dialog
// a reader is most likely to meet first. Its single button carried no class at all
// and drew in the same raised grey as Cancel does in the two-button shape, which
// left the only control in the window as the least salient thing in it.
ok(
  "the one-button message dialog colours its only action",
  /SetAcceptOnly\(bool accept_only\)[\s\S]{0,1200}?add_class\("suggested-action"\)/.test(confirmBody) &&
    /else \{[\s\S]{0,200}?remove_class\("suggested-action"\)/.test(confirmBody),
  "the two-button confirm keeps both plain: OK there can mean leaving a group DM"
);

// The token dialog is the first thing a fresh install shows and the only way in.
// It used to be a 300x50 box holding an unlabelled password field with two
// buttons packed to the left, which says neither what it wants nor what to do
// with it.
const tokenBody = read("src/dialogs/token.cpp");
const tokenHeader = read("src/dialogs/token.hpp");
const abaddonSource = read("src/abaddon.cpp");

ok("the token dialog explains itself", /dialog-description/.test(tokenBody));
ok("the token dialog labels its field", /dialog-label/.test(tokenBody));
ok(
  "the token dialog uses the action area",
  /add_button\("Cancel", Gtk::RESPONSE_CANCEL\)/.test(tokenBody) && /add_button\("Set Token", Gtk::RESPONSE_OK\)/.test(tokenBody),
  "a hand-packed box sits at the left edge under an entry that ends at the right one"
);
ok("the token dialog cannot submit nothing", /set->set_sensitive\(false\)/.test(tokenBody) && /signal_changed\(\)/.test(tokenBody));
ok("the token can be revealed", /set_visibility\(/.test(tokenHeader) === false && /set_visibility\(m_reveal\.get_active\(\)\)/.test(tokenBody));
ok("the token is trimmed", /m_token = trim\(m_entry\.get_text\(\)\)/.test(tokenBody));

// The dialog is the only place in the client that explains what happens to the
// credential, so the one thing it cannot do is be wrong about it. The default
// build keeps the token in the platform credential store and deletes
// discord/token from the ini on startup, so copy naming the settings file sends
// the reader to a key that is deliberately absent - and reads as "it was never
// saved". The text is chosen from the setting rather than fixed, because with
// keychain off the token really is an ordinary setting, in clear, and the reader
// is entitled to know that before pasting.
ok(
  "the token dialog says where the token actually goes",
  /DescribeStorage\(\)/.test(tokenBody) &&
    /GetSettings\(\)\.UseKeychain/.test(tokenBody) &&
    /not in the settings file/.test(tokenBody) &&
    !/It is stored in the settings file on this machine and used for every launch/.test(tokenBody),
  "the default build keeps the token in the credential store, not the ini"
);

ok(
  "connect asks for a token when there is none",
  /if \(m_discord_token\.empty\(\)\) \{\s*ActionSetToken\(\);\s*return;/.test(abaddonSource),
  "starting the gateway with no token is a guaranteed rejection followed by a modal"
);
ok(
  "setting a token connects with it",
  /GetSettings\(\)\.DiscordToken = m_discord_token;[\s\S]{0,400}?ActionConnect\(\);/.test(abaddonSource),
  "without this the window answers a typed token with 'Not signed in - Connect to Discord', a second control for the thing just asked for"
);
ok(
  "a rejected token stops the client",
  /AuthenticationFailed[\s\S]{0,700}StopDiscord\(\)/.test(abaddonSource),
  "the client still reports itself as started, which disables Set Token, QR login and Connect - Disconnect is the only way out and nothing says so"
);
ok(
  "the rejection is recorded before the window is redrawn",
  /m_token_rejected = close_code == GatewayCloseCode::AuthenticationFailed;[\s\S]{0,300}?ShowDisconnectedState\(\)/.test(abaddonSource),
  "the empty column is drawn again when the client stops, and it has to know why"
);
ok(
  "a new connection attempt clears the rejection",
  /void Abaddon::ActionConnect\(\) \{[\s\S]{0,300}?m_token_rejected = false;/.test(abaddonSource),
  "otherwise the window says rejected while it is connecting"
);

// QR login is the second way in and the only one that needs no token, so it is
// reachable from the Discord menu on a fresh install. Checked by opening it: the
// code rendered, and under it was one status line, two grey buttons and no
// statement of what to do with a QR code.
const qrBody = read("src/remoteauth/remoteauthdialog.cpp");
const qrHeader = read("src/remoteauth/remoteauthdialog.hpp");
const qrClient = read("src/remoteauth/remoteauthclient.cpp");

ok(
  "the QR dialog says what to do with the code",
  /dialog-description/.test(qrBody) && /open Settings, then Scan QR Code/.test(qrBody),
  "a picture and a progress line are not an instruction"
);
ok(
  "the QR dialog carries no button that cannot do its job",
  /add_button\("Cancel", Gtk::RESPONSE_CANCEL\)/.test(qrBody) && !/add_button\("OK"/.test(qrBody) && !/m_ok\b/.test(qrBody) && !/m_bbox/.test(qrHeader),
  "OK was live from the first frame; its one effect was to close the dialog and open the token dialog with the QR session discarded"
);
ok(
  "QR login does not take an empty token",
  /const auto token = dlg\.GetToken\(\);[\s\S]{0,240}?!token\.empty\(\)/.test(abaddonSource),
  "an empty token is a connection attempt that can only fail"
);
ok(
  "a QR connection failure is written for a reader",
  /Couldn't reach Discord's login service/.test(qrClient) && !/m_signal_error\.emit\("Error\./.test(qrClient),
  'the stock text was a socket code and an empty pair of parentheses: "Error. Websocket closed (local): 0 ()"'
);

// The stylesheet is the whole look of the window. The stock reload removed the old
// provider first and loaded second, so a half-saved file, a typo or a sheet deleted
// by a theme switch left the window with no application stylesheet at all - and the
// dialog reporting the failure was drawn unstyled too, because the failure had
// removed the sheet that dialog uses.
ok(
  "a bad stylesheet leaves the window wearing the last good one",
  /auto provider = Gtk::CssProvider::create\(\);/.test(abaddonSource) &&
    /m_css_provider = provider;/.test(abaddonSource) &&
    /if \(!parse_errors\.empty\(\)\) \{[\s\S]{0,400}?ReportCSSFailure\(detail\);\s*return;/.test(abaddonSource),
  "remove-then-load turns every typo into an unthemed window"
);
// One unsupported property rejects the whole sheet, and the loader that reports
// only the first one turns that into one launch per property: a single
// `line-height` in the base layer hid a second bad declaration behind it, and
// every colour in the theme was gone in the meantime.
ok(
  "every stylesheet parse error is reported, not just the first",
  /std::vector<std::string> parse_errors;/.test(abaddonSource) &&
    /for \(const auto &message : parse_errors\) \{\s*spdlog::get\("ui"\)->error\("stylesheet \{\} parse error/.test(abaddonSource),
  "the sheet is all-or-nothing, so the error list is the whole list"
);
ok(
  "a stylesheet failure uses the client's own dialog",
  /void Abaddon::ReportCSSFailure/.test(abaddonSource) &&
    /ConfirmDialog::ShowMessage\(\*m_main_window, "Stylesheet"/.test(abaddonSource) &&
    !/css failed parsing/.test(abaddonSource),
  'the stock box was a parentless Gtk::MessageDialog titled "css failed parsing (...)": lowercase machine words, stock colours, and no statement about what happened to the window'
);
// One save is not one event. The monitor reports the reads the reload performs, so
// reloading on every event turned a single saved typo into three failed loads and,
// before the dialog learned to count itself, a stack of identical modals.
ok(
  "the stylesheet monitor does not reload on its own reads",
  /CSSStamp\(path\)/.test(abaddonSource) &&
    /if \(!stamp\.empty\(\) && stamp == m_css_stamp\) return;/.test(abaddonSource) &&
    /ActionReloadCSSFromMonitor\(\);/.test(abaddonSource),
  "an editor that saves atomically produces a create, a delete and a move; the stock handler reloaded on each and reported a problem for a save that succeeded"
);
ok(
  "one stylesheet dialog at a time",
  /if \(m_css_reporting\) return;/.test(abaddonSource) &&
    /m_css_reporting = true;[\s\S]{0,200}?ConfirmDialog::ShowMessage[\s\S]{0,400}?m_css_reporting = false;/.test(abaddonSource),
  "ShowMessage runs a nested main loop, so a file event during it opened a second identical dialog on top of the first"
);
// A load that runs before the window is shown has nothing to parent a modal to,
// so it arrived in the top-left corner of the desktop ahead of the app it was
// about, and blocked the app from ever appearing until it was dismissed.
ok(
  "a startup stylesheet failure does not raise a modal",
  /if \(!m_main_window->get_visible\(\)\) return;/.test(abaddonSource) &&
    /spdlog::get\("ui"\)->error\("stylesheet \{\} not applied: \{\}", name, detail\);/.test(abaddonSource),
  "framed by pointing css at a sheet that does not exist: one Stylesheet box at 78,78 over a desktop with no Abaddon behind it"
);

// GKeyFile takes the whole file or none of it, so one line it cannot read cost
// every setting in the file - window size, chosen sheet, the lot - behind a
// dialog that said only "The settings file could not be opened!". Framed by
// adding "this is not a key value pair" to a real ini: the window opened at the
// default size with the default theme and no explanation of either.
const settingsRepairSource = read("src/settings.cpp");
const settingsRepairHeader = read("src/settings.hpp");
ok(
  "one unreadable settings line does not cost the rest",
  /bool SettingsManager::RepairFile\(\)/.test(settingsRepairSource) &&
    /m_ok = RepairFile\(\);/.test(settingsRepairSource) &&
    /load_from_data\(rebuilt, Glib::KEY_FILE_KEEP_COMMENTS\)/.test(settingsRepairSource) &&
    /const bool structural = blank \|\| lead == '#' \|\| lead == ';' \|\| lead == '\[';/.test(settingsRepairSource) &&
    /const bool assignment = equals != std::string::npos/.test(settingsRepairSource),
  "GKeyFile rejects the whole file for one bad line; the repair keeps groups, comments, blanks and key=value and drops the rest"
);
ok(
  "the settings repair says which lines it dropped",
  /GetIgnoredLines\(\) const/.test(settingsRepairHeader) &&
    /std::vector<std::string> m_ignored_lines;/.test(settingsRepairHeader) &&
    /"line " \+ std::to_string\(number\) \+ ": " \+ line/.test(settingsRepairSource) &&
    /m_settings\.GetIgnoredLines\(\)/.test(abaddonSource),
  "a silent repair would leave the reader wondering why their line is gone"
);

// The motion switch, end to end. Each link is a separate way for the feature to
// be a row in a file that changes nothing:
//   - no migration, and every existing user with animations=false gets motion back;
//   - no platform read, and Follow is a word with no answer behind it;
//   - no GTK write, and the CSS runs its durations whatever the setting says;
//   - no focus re-read, and a user who turns motion off in Windows keeps it until restart.
// The executed proof of the three migration answers is .redesign/check-settings.ps1;
// this is the cheap static guard that the links exist in the source at all.
const motionPlatformSource = read("src/platform.cpp");
ok(
  "the old animations bool migrates into the motion switch, and an explicit choice wins",
  /void SettingsManager::MigrateMotionPreference\(\)/.test(settingsRepairSource) &&
    /if \(m_file\.has_key\("gui", "motion"\)\) return;/.test(settingsRepairSource) &&
    /if \(!m_file\.has_key\("gui", "animations"\)\) return;/.test(settingsRepairSource) &&
    /m_settings\.MotionMode = m_file\.get_boolean\("gui", "animations"\)/.test(settingsRepairSource) &&
    /MigrateMotionPreference\(\);/.test(settingsRepairSource),
  "a new switch that forgets the old one loses a choice the user already made"
);
ok(
  "Follow system asks the desktop, and a platform without the notion says yes",
  /bool Platform::SystemPrefersMotion\(\)/.test(motionPlatformSource) &&
    /SPI_GETCLIENTAREAANIMATION/.test(motionPlatformSource) &&
    /case MotionOn:\s*\r?\n\s*return true;/.test(settingsRepairSource) &&
    /return Platform::SystemPrefersMotion\(\);/.test(settingsRepairSource),
  "Follow system with no query behind it is a third state that means nothing"
);
ok(
  "the resolved answer reaches GTK, and is re-read when the window is focused",
  /g_object_set\(settings, "gtk-enable-animations", m_settings\.ResolveMotion\(\), nullptr\)/.test(abaddonSource) &&
    /ApplyMotionPreference\(\);/.test(abaddonSource) &&
    /signal_focus_in_event\(\)\.connect/.test(abaddonSource),
  "GTK consults gtk-enable-animations for every transition; a CSS-only switch cannot stop them"
);
ok(
  "an unchanged settings file is not rewritten on exit",
  /bool changed = m_file_dirty;/.test(settingsRepairSource) &&
    /if \(!changed\) return;/.test(settingsRepairSource),
  "save_to_file rewrites the whole file, so an unconditional save edits a file nobody edited"
);
ok(
  "the settings notice counts in words, not in line(s)",
  /ignored\.size\(\) == 1 \? "1 line"/.test(abaddonSource) &&
    !/line\(s\) this build could not read/.test(abaddonSource),
  'the commonest case is one stray line, and "1 line(s)" reads like an unfinished placeholder'
);

// File > Clear file cache deleted files and then said nothing: not a count, not
// an error, not a difference between clearing forty images and finding an empty
// folder. And the clear itself walked the folder with a throwing iterator, from a
// GTK signal handler, in a folder the OS is free to delete underneath it.
const fileCacheSource = read("src/filecache.cpp");
const imageManagerSource = read("src/imgmanager.cpp");
const fileMenuSource = read("src/windows/mainwindow.cpp");
ok(
  "clearing the file cache reports what it did",
  /struct ClearResult/.test(read("src/filecache.hpp")) &&
    /Cache::ClearResult Cache::ClearCache\(\)/.test(fileCacheSource) &&
    /\+{2}result\.Removed;/.test(fileCacheSource) &&
    /\+{2}result\.Failed;/.test(fileCacheSource) &&
    /ClearCacheReported\(\)/.test(imageManagerSource) &&
    /ConfirmDialog::ShowMessage\(\*this, "File cache"/.test(fileMenuSource) &&
    /"Cleared " \+ std::to_string\(result\.Removed\)/.test(fileMenuSource) &&
    /"The file cache was already empty\."/.test(fileMenuSource),
  "the menu item was silent for both outcomes, so a reader could not tell a clear from a no-op"
);
ok(
  "clearing the file cache cannot throw out of a signal handler",
  /std::filesystem::create_directories\(m_tmp_path, ec\);/.test(fileCacheSource) &&
    /std::filesystem::directory_iterator it\(m_tmp_path, ec\);/.test(fileCacheSource) &&
    /if \(ec\) \{/.test(fileCacheSource) &&
    !/for \(const auto &path : std::filesystem::directory_iterator\(m_tmp_path\)\)/.test(fileCacheSource),
  "directory_iterator throws on a root that Disk Cleanup, a cleaner, or a hand has already removed, and this runs from a GTK signal handler"
);
ok(
  "freed bytes are measured, not rounded into nothing",
  /setprecision\(value < 10\.0 \? 1 : 0\)/.test(read("src/util.cpp")),
  '6000 bytes is 6.0KB and 2500 is 2.5KB; the stock integer division said 6KB and 2KB'
);

// File > Dump ready message was a checkbox any reader could tick, next to Quit,
// with a label that means nothing outside gateway debugging - and no visible
// effect, because the one thing it wired is checked when the READY event arrives,
// which has already happened if you ticked it while connected. It wrote
// "./payload_ready-<time>.json", the program folder, and said nothing whether it
// worked, failed, or wrote half a file.
const dumpDiscordSource = read("src/discord/discord.cpp");
const dumpDiscordHeader = read("src/discord/discord.hpp");
const dumpSettingsSource = read("src/settings.cpp");
const dumpSettingsHeader = read("src/settings.hpp");
const dumpMenuSource = read("src/windows/mainwindow.cpp");
const dumpAppSource = read("src/abaddon.cpp");
ok(
  "the gateway dump is a config key, not a checkbox among the user's menu items",
  !/m_menu_file_dump_ready/.test(read("src/windows/mainwindow.hpp")) &&
    !/m_menu_file_dump_ready/.test(dumpMenuSource) &&
    /AddSetting\("discord", "dump_ready", false, &Settings::DumpReady\)/.test(dumpSettingsSource) &&
    /\bbool\s+DumpReady\s*;/.test(dumpSettingsHeader),
  "the file menu is what a signed-out reader opens first; a developer switch sitting next to Quit is not a setting they can interpret"
);
ok(
  "the dump is applied at startup, before anything can connect",
  /m_discord\.SetDumpReady\(GetSettings\(\)\.DumpReady, UserDataDirectory\(\) \+ "\/gateway"\)/.test(dumpAppSource),
  "wiring it from a menu toggle is what made ticking it after connecting do nothing at all"
);
ok(
  "the dump goes where a normal user can write and find it",
  /std::string UserDataDirectory\(\)/.test(dumpAppSource) &&
    /LOCALAPPDATA[\s\S]{0,200}?"\/abaddon"/.test(dumpAppSource) &&
    /void DiscordClient::SetDumpReady\(bool dump, std::string directory\)/.test(dumpDiscordSource) &&
    !/".\/payload_ready-"/.test(dumpDiscordSource),
  'the old destination was "./", the program folder, which is read-only under Program Files'
);
ok(
  "a payload that did not finish writing never wears a .json name",
  /const auto partial = base \+ "\.json\.part";/.test(dumpDiscordSource) &&
    /std::filesystem::rename\(partial, file, ec\)/.test(dumpDiscordSource) &&
    /ready payload written to \{\} \(\{\} bytes\)/.test(dumpDiscordSource) &&
    /could not write the ready payload to \{\}: \{\}/.test(dumpDiscordSource),
  "the old body fwrote and fclosed and never looked at the result, so a failed or short write was indistinguishable from a good one"
);

// View > Go Back and Go Forward were the only two items in any menu that nothing
// ever disabled. Signed out, with no channel and no history, they rendered at the
// same brightness as Channels and did nothing when activated. The menu asked no
// question about them at all.
const historySwitcherSource = read("src/components/channeltabswitcherhandy.cpp");
const historySwitcherHeader = read("src/components/channeltabswitcherhandy.hpp");
const historyChatSource = read("src/components/chatwindow.cpp");
const historyChatHeader = read("src/components/chatwindow.hpp");
const historyMenuSource = read("src/windows/mainwindow.cpp");
ok(
  "the history items are asked about when the menu opens, not when the client last changed state",
  /m_menu_view_go_back\.set_sensitive\(m_chat\.CanGoBack\(\)\)/.test(historyMenuSource) &&
    /m_menu_view_go_forward\.set_sensitive\(m_chat\.CanGoForward\(\)\)/.test(historyMenuSource) &&
    /m_menu_view_sub\.signal_show\(\)\.connect/.test(historyMenuSource),
  "moving around inside one tab changes the history without touching gateway state, so UpdateMenus alone is not the moment to ask"
);
ok(
  "the answer comes from the tab's own history",
  /\[\[nodiscard\]\] bool CanGoBackOnCurrent\(\) const;/.test(historySwitcherHeader) &&
    /return history->second\.CurrentVisitedIndex > 0;/.test(historySwitcherSource) &&
    /return history->second\.CurrentVisitedIndex \+ 1 < history->second\.Visited\.size\(\);/.test(historySwitcherSource),
  "a menu item that looks available and does nothing is worse than a dim one"
);
ok(
  "the chat column forwards the question instead of guessing",
  /\[\[nodiscard\]\] bool CanGoBack\(\) const;/.test(historyChatHeader) &&
    /return m_tab_switcher->CanGoBackOnCurrent\(\);/.test(historyChatSource) &&
    /return m_tab_switcher->CanGoForwardOnCurrent\(\);/.test(historyChatSource)
);
ok(
  "the history step is signed, so going back does not rely on a wrapped size_t",
  /void AdvanceOnCurrent\(int by\);/.test(historySwitcherHeader) &&
    !/void AdvanceOnCurrent\(size_t by\);/.test(historySwitcherHeader) &&
    /static_cast<std::ptrdiff_t>\(history->second\.CurrentVisitedIndex\) \+ by/.test(historySwitcherSource),
  "the old code passed SIZE_MAX and the range check held only because the addition wrapped"
);
ok(
  "the tab's history is not dereferenced after the emit that can drop it",
  /m_signal_channel_switched_to\.emit\(to_id\);[\s\S]{0,400}?if \(auto after = m_page_history\.find\(current\); after != m_page_history\.end\(\)\) \{[\s\S]{0,200}?after->second\.CurrentVisitedIndex = static_cast<size_t>\(target\);/.test(historySwitcherSource),
  "the old code re-found the iterator, checked it, and then dereferenced it on the next line regardless"
);

// View > Channels and View > Members were the only menu checkmarks that carried no
// memory: set_active(true) at setup every time, and the activate handlers called the
// visibility updater and wrote the choice down nowhere, so Ctrl+L and Ctrl+M lasted
// until the client closed.
const paneMenuSource = read("src/windows/mainwindow.cpp");
const paneSettingsSource = read("src/settings.cpp");
const paneSettingsHeader = read("src/settings.hpp");
ok(
  "the pane toggles open on the answer from last launch, not on true",
  !/m_menu_view_channels\.set_active\(true\)/.test(paneMenuSource) &&
    !/m_menu_view_members\.set_active\(true\)/.test(paneMenuSource) &&
    /m_menu_view_channels\.set_active\(Abaddon::Get\(\)\.GetSettings\(\)\.ShowChannelPane\)/.test(paneMenuSource) &&
    /m_menu_view_members\.set_active\(Abaddon::Get\(\)\.GetSettings\(\)\.ShowMemberPane\)/.test(paneMenuSource),
  "a view toggle that silently forgets is not a preference, it is a lie that resets"
);
ok(
  "the toggle writes the setting the next launch reads",
  /Abaddon::Get\(\)\.GetSettings\(\)\.ShowChannelPane = m_menu_view_channels\.get_active\(\);/.test(paneMenuSource) &&
    /Abaddon::Get\(\)\.GetSettings\(\)\.ShowMemberPane = m_menu_view_members\.get_active\(\);/.test(paneMenuSource) &&
    /AddSetting\("gui", "show_channel_pane", true, &Settings::ShowChannelPane\)/.test(paneSettingsSource) &&
    /AddSetting\("gui", "show_member_pane", true, &Settings::ShowMemberPane\)/.test(paneSettingsSource) &&
    /\bbool\s+ShowChannelPane\s*;/.test(paneSettingsHeader) &&
    /\bbool\s+ShowMemberPane\s*;/.test(paneSettingsHeader)
);

// The window remembered how big it was and forgot where it was: every launch put it
// back at the spot GTK chose, so a window dragged somewhere useful came back at
// 182,62. There was no setting for it and RestoreGeometry only ever read a size.
const positionMenuSource = read("src/windows/mainwindow.cpp");
const positionMenuHeader = read("src/windows/mainwindow.hpp");
const positionSettingsSource = read("src/settings.cpp");
const positionSettingsHeader = read("src/settings.hpp");
const positionPlatformSource = read("src/platform.cpp");
const positionPlatformHeader = read("src/platform.hpp");
ok(
  "the window's place is a setting, and its default asks the window manager to choose",
  /AddSetting\("gui", "window_x", -1, &Settings::WindowX\)/.test(positionSettingsSource) &&
    /AddSetting\("gui", "window_y", -1, &Settings::WindowY\)/.test(positionSettingsSource) &&
    /\bint\s+WindowX\s*;/.test(positionSettingsHeader) &&
    /\bint\s+WindowY\s*;/.test(positionSettingsHeader) &&
    /\bint\s+m_geometry_x\s*=\s*-1;/.test(positionMenuHeader),
  "-1 is the only value that means 'never placed': 0,0 is a place, and it is this one"
);
ok(
  "a saved place is only restored where a monitor can actually hold it",
  /PointIsReachable\(settings\.WindowX, settings\.WindowY\)/.test(positionMenuSource) &&
    /screen->get_monitor_geometry\(i, rect\)/.test(positionMenuSource) &&
    !/move\(m_geometry_x, m_geometry_y\)/.test(positionMenuSource),
  "a spot saved on a monitor that is gone would open the window off the edge of the desktop"
);
ok(
  "the place is applied once the window exists, and only once",
  /signal_map\(\)\.connect/.test(positionMenuSource) &&
    /m_geometry_position_pending/.test(positionMenuSource) &&
    /Platform::SetWindowPosition\(\*this, m_geometry_x, m_geometry_y\)/.test(positionMenuSource) &&
    /m_geometry_position_pending = !settings\.WindowMaximized;/.test(positionMenuSource),
  "an unmapped window's position is a request the window manager can ignore, and a maximize owns the place"
);
ok(
  "a maximized window never overwrites the free place it came from",
  /if \(!get_mapped\(\) \|\| is_maximized\(\) \|\| m_geometry_maximized\) return;/.test(positionMenuSource) &&
    /if \(!m_geometry_maximized && m_geometry_x >= 0 && m_geometry_y >= 0 &&[\s\S]{0,120}?Platform::SetWindowPosition\(\*this, m_geometry_x, m_geometry_y\);/.test(positionMenuSource),
  "the maximized rectangle is the window manager's furniture, and GTK restores its own rectangle on the way out"
);
ok(
  "the saved rectangle is the one the OS moves, not the one GTK reports",
  /bool GetWindowRectangle\(Gtk::Window &window, int &x, int &y, int &width, int &height\);/.test(positionPlatformHeader) &&
    /GetWindowRect\(handle, &rect\)/.test(positionPlatformSource) &&
    /SetWindowPos\(handle, nullptr, x, y, 0, 0, SWP_NOSIZE \| SWP_NOZORDER \| SWP_NOACTIVATE\)/.test(positionPlatformSource),
  "gtk_window_get_position reads a couple of pixels inside the frame while gtk_window_move applies a title strip above it, so the two do not round trip"
);
ok(
  "a move is invisible to every signal this backend offers, so the place is polled",
  /Glib::signal_timeout\(\)\.connect\(\[this\]\(\) \{[\s\S]{0,120}?TrackWindowPosition\(\);[\s\S]{0,120}?\}, 1000\);/.test(positionMenuSource) &&
    /if \(x == m_geometry_x && y == m_geometry_y\) return;/.test(positionMenuSource),
  "asking once a second and comparing costs one GetWindowRect and writes nothing when nothing moved"
);
ok(
  "the place is read once more on the way out, not remembered from the last poll",
  /signal_delete_event\(\)\.connect\(\[this\]\(GdkEventAny \*\) \{\r?\n\s*TrackWindowPosition\(\);/.test(positionMenuSource) &&
    /if \(m_geometry_timer\.connected\(\)\) m_geometry_timer\.disconnect\(\);\r?\n\s*SaveGeometry\(\);/.test(positionMenuSource),
  "a window dragged somewhere and closed straight after is never asked by a one second poll, so the save would remember where it used to be"
);

// Nothing stopped a second copy of the client before this: two processes opened the
// same abaddon.ini, the same cache directory and the same recordings folder, and the
// one that exited last decided what the settings said. The claim is a named mutex,
// which means the only record of it is a handle - a crash, a kill and a clean exit
// all drop it at the same instant, so nothing has to be cleaned up and the next
// launch is never refused because the last one died badly.
ok(
  "the claim is a named mutex, and its handle is the whole record of it",
  /ClaimSingleInstance\(const wchar_t \*name = L"Local\\\\abaddon-single-instance"\)/.test(positionPlatformHeader) &&
    /CreateMutexW\(nullptr, FALSE, name\)/.test(positionPlatformSource) &&
    /if \(GetLastError\(\) == ERROR_ALREADY_EXISTS\) \{\s*CloseHandle\(mutex\);\s*return false;\s*\}/.test(positionPlatformSource) &&
    /g_single_instance = mutex;/.test(positionPlatformSource) &&
    !/CloseHandle\(g_single_instance\)/.test(positionPlatformSource),
  "a lock file is state that outlives the process that wrote it, which is the exact bug a crashed copy would leave behind"
);
// The stylebook is a developer surface that opens without a connection and holds
// nothing the client holds open, so sharing the client's claim only meant the
// theme could not be looked at while the client was running.
ok(
  "the stylebook claims a name of its own",
  /const wchar_t \*instance_claim = g_stylebook[\s\S]{0,120}?abaddon-stylebook-single-instance[\s\S]{0,60}?abaddon-single-instance/.test(abaddonSource),
  "one claim for both meant closing the client to look at a page of widgets"
);
ok(
  "a copy that loses the claim leaves before GTK is started",
  (() => {
    const claim = abaddonSource.indexOf("Platform::ClaimSingleInstance(instance_claim)");
    const gtk = abaddonSource.indexOf("Gtk::Main::init_gtkmm_internals");
    if (claim < 0 || gtk < 0 || claim > gtk) return false;
    const between = abaddonSource.slice(claim, gtk);
    return /return 0;/.test(between) && /Platform::ActivateExistingInstance\(\)/.test(between);
  })(),
  "a second copy that reaches StartGTK has already opened the settings file and the cache the first copy is writing"
);
ok(
  "the copy that wins is found by its image, not by its title",
  /QueryFullProcessImageNameW\(process, 0, theirs, &theirs_len\)/.test(positionPlatformSource) &&
    /_wcsicmp\(ours, theirs\) == 0/.test(positionPlatformSource) &&
    /GetWindow\(hwnd, GW_OWNER\) != nullptr/.test(positionPlatformSource),
  "raising a stranger's window because it happens to be called Abaddon is worse than doing nothing, and GTK's menus are owned top level windows too"
);
ok(
  "a platform without the notion still opens the client",
  /#else\r?\nbool Platform::ClaimSingleInstance\(const wchar_t \*\) \{\r?\n    return true;\r?\n\}[\s\S]{0,80}?bool Platform::ActivateExistingInstance\(\) \{\r?\n    return false;\r?\n\}/.test(positionPlatformSource),
  "failing closed on a platform with no lock would be a client that never opens"
);

// The settings listing is the only documentation this client has, and it had drifted
// in both directions: it documented gui/member_list_discriminator, which is not a
// setting anywhere in the code, and it never mentioned gui/folder_icon_only, which
// the classic folder item reads on every draw. It also had the wrong default for
// gui/stock_emojis (true, while the code ships false).
const settingsReadme = read("README.md");
const settingsTableSource = read("src/settings.cpp");
const documented = [];
{
  let section = null;
  for (const line of settingsReadme.split(/\r?\n/)) {
    const heading = line.match(/^#### ([a-z]+)/);
    if (heading) {
      section = heading[1];
      continue;
    }
    if (/^##/.test(line)) {
      section = null;
      continue;
    }
    const row = section && line.match(/^\|\s*`([a-z0-9_]+)`\s*\|\s*([a-z]+)\s*\|\s*([^|]*?)\s*\|/);
    if (row) documented.push({ section, name: row[1], type: row[2], def: row[3], width: line.length, pipes: (line.match(/\|/g) || []).length });
  }
}
const registered = [];
const declaredDefaults = new Map();
for (const call of settingsTableSource.matchAll(/AddSetting\("([a-z]+)", "([a-z0-9_]+)"/g)) {
  const key = `${call[1]}/${call[2]}`;
  if (!registered.includes(key)) registered.push(key);
}
// The default is the third argument, and it is only compared when it is a bare
// literal: a string can hold commas, quotes and escapes, and guessing where it ends
// with a regex is how a test starts failing on a colour value.
for (const m of settingsTableSource.matchAll(/AddSetting\("([a-z]+)", "([a-z0-9_]+)", (true|false),/g)) {
  declaredDefaults.set(`${m[1]}/${m[2]}`, { kind: "boolean", value: m[3] });
}
for (const m of settingsTableSource.matchAll(/AddSetting\("([a-z]+)", "([a-z0-9_]+)", (-?\d+),/g)) {
  declaredDefaults.set(`${m[1]}/${m[2]}`, { kind: "int", value: m[3] });
}
for (const m of settingsTableSource.matchAll(/AddSetting\("([a-z]+)", "([a-z0-9_]+)", (-?\d+\.\d+),/g)) {
  declaredDefaults.set(`${m[1]}/${m[2]}`, { kind: "double", value: m[3] });
}
for (const m of settingsTableSource.matchAll(/AddSetting\("([a-z]+)", "([a-z0-9_]+)", "(?:[^"\\]|\\.)*"s?,/g)) {
  declaredDefaults.set(`${m[1]}/${m[2]}`, { kind: "string", value: "" });
}
const documentedKeys = [...new Set(documented.map(d => `${d.section}/${d.name}`))];
ok(
  "every setting is in the listing, and nothing in the listing is not a setting",
  registered.every(k => documentedKeys.includes(k)) && documentedKeys.every(k => registered.includes(k)),
  "a setting nobody can find, and a documented key that does nothing, are the same lie from two sides"
);
ok(
  "a documented default is the default the code ships",
  documented.every(row => {
    const declared = declaredDefaults.get(`${row.section}/${row.name}`);
    if (declared === undefined) return true;
    if (row.type !== declared.kind) return false;
    // The [style] table has no Default column, and some cells are prose - "true (if
    // not on Windows)", "empty", "rnnoise if enabled, gate otherwise" - so a value
    // is compared by the part that is a value: the leading word, or nothing when the
    // cell is prose. A numeric cell left empty is still empty in the code's eyes.
    if (row.pipes < 5) return true;
    const word = row.def.match(/^(true|false)\b/);
    const number = row.def.match(/^(-?\d+(?:\.\d+)?)\b/);
    if (declared.kind === "boolean") return word !== null && word[1] === declared.value;
    if (declared.kind === "string") return row.def === "" || row.def === "empty" || !/^-?\d/.test(row.def);
    return number !== null && Number(number[1]) === Number(declared.value);
  }),
  "gui/stock_emojis read true in the listing and false in the code, and gui/font_scale read empty and ships -1"
);
ok(
  "a settings table is one table, not rows of three different widths",
  ["discord", "gui", "http", "style"].every(section => {
    const widths = documented.filter(d => d.section === section).map(d => d.width);
    return widths.length > 1 && new Set(widths).size === 1;
  }),
  "three rows pasted in from another table is what a listing looks like when nobody reads it"
);

// The empty column said "Nothing open" from the click to the rejection, and told
// a signed-out reader to "pick a conversation from the list" over an empty list.
const chatHeader = read("src/components/chatwindow.hpp");
const chatSource = read("src/components/chatwindow.cpp");
ok(
  "the empty column knows which situation it is in",
  /UpdatePlaceholder\(bool discord_started, bool discord_ready, bool has_token, bool token_rejected\)/.test(chatHeader) &&
    /void ChatWindow::UpdatePlaceholder\(bool discord_started, bool discord_ready, bool has_token, bool token_rejected\)/.test(chatSource)
);
ok(
  "a rejected token has its own words and the action that fixes it",
  /m_placeholder_title->set_text\("Token rejected"\)/.test(chatSource) &&
    /m_placeholder_action_wants_token = true;/.test(chatSource) &&
    /m_signal_action_set_token\.emit\(\)/.test(chatSource),
  '"Your token is saved. Connect to load your conversations." one line under "Discord rejected your token" is the opposite instruction, and Connect reproduces the refusal'
);
ok(
  "signed out has its own words and its own button",
  /m_placeholder_title->set_text\("Not signed in"\)/.test(chatSource) &&
    /m_placeholder_action->set_label\("Set Token"\)/.test(chatSource),
  "\"Pick a conversation from the list\" over an empty list is the kind of small lie that makes a window feel broken"
);

// A saved token is the sign-in. This state - token on disk, gateway down, which
// is what a second launch looks like whenever autoconnect is off - used to say
// "Not signed in" over a hint that repeated the button's own label word for word,
// so the everyday first screen both lied and explained nothing.
ok(
  "a saved token that is not connected says so, and its hint is not the button again",
  /set_text\("Not connected"\)/.test(chatSource) &&
    /set_text\("Your token is saved\. Connect to load your conversations\."\)/.test(chatSource) &&
    /set_label\("Connect"\)/.test(chatSource),
  "a hint that echoes the control under it is decoration, not information"
);
ok(
  "connecting says so",
  /set_text\("Connecting to Discord"\)/.test(chatSource),
  "the gateway takes seconds and returns nothing until it does"
);
ok(
  "readiness is Discord accepting the identify, not the socket opening",
  /m_discord_ready = true;/.test(abaddonSource) && /bool IsDiscordReady\(\) const;/.test(read("src/abaddon.hpp")),
  "the gateway HELLO arrives before the token is checked, so a rejected token would count as connected"
);
ok(
  "the window tells the empty column on every connection change",
  /m_chat\.UpdatePlaceholder\(discord_active, Abaddon::Get\(\)\.IsDiscordReady\(\)/.test(read("src/windows/mainwindow.cpp"))
);

// Started is a socket; ready is a client with guilds in it. The channel pane was
// shown on started, so any slow or hung connection - captive portal, VPN not up,
// a TCP timeout - put a 200px column headed "Direct Messages" with an empty box
// under it next to a column saying "Connecting to Discord", and left it there for
// as long as the timeout ran. The menu's own switch is part of the answer too, or
// the toggle is an instruction that the next connection event overwrites.
const mainWindowBody = read("src/windows/mainwindow.cpp");

const buildSrc = read("themes/build.mjs");

// The empty state is the whole of a fresh install: a black window with one
// sentence in it. It was 16px in muted grey - the colour used for timestamps -
// over 12px of dim, the lowest-contrast text in the sheet, and the sentence was
// long enough to wrap into a full line and a three-word orphan under a centred
// headline. It is a headline now, and the signed-out state - the only one with
// an action - is larger than the routine one.
ok(
  "the empty headline is text-coloured, not muted",
  /\.chat-placeholder-title \{[\s\S]{0,160}?color: \$\{p\.text\}/.test(buildSrc),
  "a grey headline reads as a disabled control, and on a fresh install it is the only thing on screen",
);
ok(
  "the signed-out state is larger than the routine one",
  (() => {
    const lead = Number((/\.chat-placeholder-lead \.chat-placeholder-title \{[\s\S]{0,80}?font-size: (\d+)px/.exec(buildSrc) || [])[1] || 0);
    const base = Number((/\.chat-placeholder-title \{[\s\S]{0,160}?font-size: (\d+)px/.exec(buildSrc) || [])[1] || 0);
    return lead > 0 && base > 0 && lead > base;
  })(),
  "the one state with an action should not be the same size as the one without",
);
ok(
  "every empty-state hint fits the measure it is given",
  (() => {
    const measure = Number((/set_max_width_chars\((\d+)\)/.exec(chatSource) || [])[1] || 0);
    if (!measure) return false;
    const hints = [...chatSource.matchAll(/m_placeholder_hint->set_text\("([^"]+)"\)/g)].map(m => m[1]);
    return hints.length >= 4 && hints.every(h => h.length <= measure);
  })(),
  "a hint longer than the measure wraps into a full line and an orphan under a centred headline",
);

// A token is a bearer credential: whoever reads it is the account until it is
// revoked. The app writes no log file - every logger is a stdout_color sink - so
// in the shipped configuration nothing lands on disk. But stdout is not a safe
// sink either: run the client from a terminal, or redirect it, or set
// SPDLOG_LEVEL, and the line is a file. Two frames carry the account token and
// both are now kept out of the frame printer, and the voice token - a credential
// for the RTC connection, valid for one call - is printed as a length.
const srcFiles = [];
(function walk(dir) {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) walk(rel);
    else if (/\.(cpp|hpp)$/.test(entry.name)) srcFiles.push(rel);
  }
})("src");

const logLines = srcFiles.flatMap((rel) =>
  read(rel)
    .split("\n")
    .map((line, i) => ({ rel, n: i + 1, line }))
    .filter((l) => /spdlog::.*->(trace|debug|info|warn|error|critical)\(/.test(l.line)),
);

// The check is on the arguments, not the prose. "Keychain error setting token"
// and "Voice token: <redacted>" are both fine - the word appears in a string
// literal. What is not fine is a token *value* reaching the call, so the literals
// and the trailing comment come out first, and a length() of the token is allowed
// because a length is not a credential. `authorization` is in the pattern too:
// the HTTP layer holds the same bearer credential under m_authorization, so the
// variable name is not something the check can afford to trust.
const codeOnly = (line) =>
  line
    .replace(/\/\/.*$/, "")
    .replace(/"(\\.|[^"\\])*"/g, '""');

const leaky = logLines.filter((l) => /\b(?:token|authorization)\b(?!\.(?:size|length)\(\))/i.test(codeOnly(l.line)));
ok(
  "no log line prints a token",
  leaky.length === 0,
  leaky.length ? `credential in a log line: ${leaky.map((l) => `${l.rel}:${l.n}`).join(", ")}` : "",
);

const tokenFrames = [...read("src/discord/discord.cpp").matchAll(/void DiscordClient::(SendIdentify|SendResume)\(\)\s*\{[\s\S]*?\n\}/g)];
ok(
  "both frames that carry the account token are kept out of the frame printer",
  tokenFrames.length === 2 &&
    tokenFrames.every((m) => /SetPrintMessages\(false\)/.test(m[0]) && /SetPrintMessages\(b\)/.test(m[0])),
  "Websocket::Send prints at trace, and trace is one environment variable away",
);

// The rail is 200px of nothing while signed out, and the placeholder centres
// itself in the remainder - so "Not signed in" sat right of the window's middle
// with a divider running past it for no reason. The same is true from the moment
// a socket opens until Discord answers: started is not a client, and a hung
// connection left a 200px column headed "Direct Messages" with an empty box under
// it next to a column saying "Connecting to Discord", for as long as the timeout
// ran. Ready is the only state with something to list, and the View switch is
// part of the answer - set straight from the menu it is an instruction that the
// next connection event overwrites.
ok(
  "the rail is only there when there is a client to list, and the View switch still decides",
  /m_left_pane\.set_visible\(have_client && m_menu_view_channels\.get_active\(\)\)/.test(mainWindowBody) &&
    /const bool have_client = Abaddon::Get\(\)\.IsDiscordActive\(\) && Abaddon::Get\(\)\.IsDiscordReady\(\);/.test(mainWindowBody) &&
    /m_menu_view_channels\.signal_activate\(\)\.connect\(\[this\]\(\) \{[\s\S]{0,600}?UpdateChannelPaneVisibility\(\);/.test(mainWindowBody),
  "a column with nothing in it is a divider, not a channel list"
);
ok(
  "the rail is restored on every connection change",
  (read("src/windows/mainwindow.cpp").match(/UpdateChannelPaneVisibility\(\);/g) || []).length >= 2,
  "hiding it at construction and never asking again leaves it hidden after a successful login"
);

// Stop() closes the socket without going through DiscordOnDisconnect, so a
// rejected token used to leave "Connecting to Discord" and the rail on screen
// for the life of the process - observed, not theorised.
ok(
  "stopping the client refreshes the window",
  /void Abaddon::StopDiscord\(\) \{[\s\S]{0,400}m_discord\.Stop\(\);[\s\S]{0,600}UpdateComponents\(\);/.test(read("src/abaddon.cpp")),
  "nothing else tells the empty column that the client is gone"
);

/* -------------------------------------------------------------------------- */
/* window frame                                                               */
/* -------------------------------------------------------------------------- */

section("the window remembers and can be resized");

const settingsHeader = read("src/settings.hpp");
const settingsBody = read("src/settings.cpp");
const menuSource = read("src/windows/mainwindow.cpp");
const mainWindowHeader = read("src/windows/mainwindow.hpp");
const appSource = read("src/abaddon.cpp");

// Every one of these was a real failure first: the settings existed and were
// never written because Close() compared against the values loaded at startup,
// the size was read from a configure event that the system sizing loop never
// delivered, and the frame had no resize border at all because the theme paints
// no shadow for GTK to measure.
ok("geometry has three settings", (settingsBody.match(/AddSetting\("gui", "window_(width|height|maximized)"/g) || []).length === 3);
ok("geometry settings have fields", /int WindowWidth;/.test(settingsHeader) && /int WindowHeight;/.test(settingsHeader) && /bool WindowMaximized;/.test(settingsHeader));
ok(
  "a successful save snapshots what was written",
  /m_read_settings = m_settings;/.test(settingsBody),
  "without the snapshot, a value toggled and toggled back is never written at all"
);
ok("the size is recorded from the allocation", /m_main_box\.signal_size_allocate\(\)\.connect/.test(menuSource), "a window resized by the system reports no configure event here");
ok(
  "the recorded size is content, not window",
  !/^\s*signal_size_allocate\(\)\.connect/m.test(menuSource),
  "set_default_size sizes the content and GTK adds the title strip on top of it, so saving the window's own height makes every launch one titlebar taller"
);
ok("a maximized size is never stored as the restored size", /if \(is_maximized\(\) \|\| m_geometry_maximized\) return;/.test(menuSource));
ok("the restored size is clamped to the screen", /std::min\(height, screen->get_height\(\) - kChrome\)/.test(menuSource), "a saved content size has to leave room for the title strip and the border");

ok("the frame has resize borders", /begin_resize_drag\(edge/.test(menuSource));
ok("there are six of them", /Gtk::EventBox m_resize_borders\[6\];/.test(mainWindowHeader));
ok("the top edge is hit-tested on the header", /m_header_bar\.signal_button_press_event\(\)[\s\S]{0,900}Gdk::WINDOW_EDGE_NORTH/.test(menuSource), "a titlebar is not part of the content area, so the overlay strips cannot reach its top edge");
ok("the header bar is the titlebar itself", /set_titlebar\(m_header_bar\)/.test(menuSource), "wrapping it in an overlay stops GtkWindow telling it it is the titlebar: no title, and a maximize button that never updates");
ok(
  "corners are added after the edges",
  menuSource.indexOf("Gdk::WINDOW_EDGE_SOUTH_WEST") > menuSource.indexOf("Gdk::WINDOW_EDGE_SOUTH,"),
  "an overlay child added later sits above an earlier one, so a corner added first loses its overlap to the edge"
);
ok("a resize is refused while maximized", /if \(is_maximized\(\)\) return false;/.test(menuSource));

/* -------------------------------------------------------------------------- */
/* quitting                                                                   */
/* -------------------------------------------------------------------------- */

section("the app can be closed without a tray icon");

// The File menu is the one menu a signed-out user opens, and it held three
// diagnostics and no exit. Quitting meant the tray icon, and the tray is only
// created when [gui] hide_to_tray is on - so a fresh install had no quit path at
// all beyond the window's own close button.
ok("File has a Quit item", /m_menu_file_quit\.set_label\("Quit"\)/.test(menuSource));ok(
  "Quit carries Ctrl+Q",
  /m_menu_file_quit\.add_accelerator\("activate", m_accels, GDK_KEY_q, Gdk::CONTROL_MASK, Gtk::ACCEL_VISIBLE\)/.test(menuSource),
  "an exit with no visible shortcut is the one command a user hunts for"
);
ok(
  "Quit is set apart from the diagnostics",
  menuSource.indexOf("m_menu_file_sub.append(m_menu_file_sep_quit)") > menuSource.indexOf("m_menu_file_sub.append(m_menu_file_dump_ready)") &&
    menuSource.indexOf("m_menu_file_sub.append(m_menu_file_quit)") > menuSource.indexOf("m_menu_file_sub.append(m_menu_file_sep_quit)"),
  "Reload CSS, Clear file cache and Dump ready message are the author's diagnostics, not the user's commands"
);
ok("Quit reaches the application", /void Abaddon::ActionQuit\(\) \{[\s\S]{0,200}m_gtk_app->quit\(\);/.test(appSource), "Application::quit runs signal_shutdown, which is where settings and geometry are written");

// File had one separator and the other two menus had none, so Discord was five
// commands in a column and View was eight - four of them dead while signed out -
// with nothing saying which was which. Framed all three.
ok(
  "the Discord menu groups session, credentials and status",
  menuSource.indexOf("append(m_menu_discord_sep_session)") > menuSource.indexOf("append(m_menu_discord_disconnect)") &&
    menuSource.indexOf("append(m_menu_discord_sep_session)") < menuSource.indexOf("append(m_menu_discord_set_token)") &&
    menuSource.indexOf("append(m_menu_discord_sep_status)") > menuSource.indexOf("append(m_menu_discord_add_recipient)") &&
    menuSource.indexOf("append(m_menu_discord_sep_status)") < menuSource.indexOf("append(m_menu_discord_set_status)"),
  "Connect, Disconnect, Set Token, Login with QR and Set Status read as five peers"
);
ok(
  "the View menu groups places, panes and history",
  menuSource.indexOf("append(m_menu_view_sep_places)") > menuSource.indexOf("append(m_menu_view_mark_guild_as_read)") &&
    menuSource.indexOf("append(m_menu_view_sep_places)") < menuSource.indexOf("append(m_menu_view_channels)") &&
    menuSource.indexOf("append(m_menu_view_sep_history)") > menuSource.indexOf("append(m_menu_view_members)") &&
    menuSource.indexOf("append(m_menu_view_sep_history)") < menuSource.indexOf("append(m_menu_view_go_back)"),
  "a toggle sitting in the same column as a jump reads as the same kind of thing"
);
ok(
  "the history separator is inside the same guard as the items it introduces",
  /#ifdef WITH_LIBHANDY\s*\n\s*m_menu_view_sub\.append\(m_menu_view_sep_history\);/.test(menuSource),
  "without libhandy the menu ends on a separator with nothing under it"
);


/* -------------------------------------------------------------------------- */
/* stylebook                                                                  */
/* -------------------------------------------------------------------------- */

section("the theme can be looked at without an account");

const abaddonBody = read("src/abaddon.cpp");
const stylebookBody = read("src/windows/stylebook.cpp");
const stylebookHeader = read("src/windows/stylebook.hpp");
const themeScript = read("themes/build.mjs");

// With no token the client is one empty state, so a channel row, a member row,
// a message and an embed are all unreachable - and all four carry theme rules.
ok("--stylebook is parsed", /arg == "--stylebook"/.test(abaddonBody));
ok(
  "the stylebook is a separate application id",
  /g_stylebook \? "io\.github\.uowuo\.abaddon\.stylebook" : "io\.github\.uowuo\.abaddon"/.test(abaddonBody),
  "GtkApplication refuses a second process with the same id and only activates the first window, so the page and the client would lock each other out"
);
ok(
  "the client is not the window that is run",
  /if \(g_stylebook\) return m_gtk_app->run\(\*m_stylebook_window\);/.test(abaddonBody),
  "Gtk::Application::run shows the window it is given, so passing the client puts the empty state on top of the page"
);
ok("the stylebook skips the first-run scrape", /if \(!g_stylebook\) RunFirstTimeDiscordStartup\(\);/.test(abaddonBody));
ok("only one window is shown at a time", /if \(g_stylebook\) \{[\s\S]{0,160}\} else \{/.test(abaddonBody));

// The point of the page is that it is made of the real classes: a mock-up built
// from its own class names proves nothing about what the client draws.
for (const cls of ["channel-list", "member-list", "message-container", "embed", "message-input", "reaction-box", "chat-placeholder"]) {
  ok(`the page uses the real .${cls}`, stylebookBody.includes(`"${cls}"`));
}
ok("the page is built once, in the constructor", (stylebookBody.match(/Build[A-Z][a-zA-Z]+\(\);/g) || []).length >= 7);
ok("the pages' children are actually shown", /show_all_children\(\);/.test(stylebookBody), "a label packed into an already-shown box stays hidden until something shows it");

// The empty chat is the largest type in the app and the only thing a new install
// shows, so it belongs on the page that exists to show every surface - and both
// sizes belong on it, because the difference between them is the design decision.
ok(
  "the page shows both empty-chat treatments",
  /"chat-placeholder-lead"/.test(stylebookBody) && /BuildPlaceholder\(\)/.test(stylebookBody) && /void BuildPlaceholder\(\);/.test(stylebookHeader),
  "a surface the page does not build is a surface nobody reviews",
);

ok("every sheet carries the stylebook rules", /\.stylebook-section \{/.test(themeScript) && /\.stylebook-avatar \{/.test(themeScript));
ok("the theme styles the controls the client never showed", /switch:checked slider \{/.test(themeScript) && /radiobutton radio \{/.test(themeScript));

/* -------------------------------------------------------------------------- */
/* line endings                                                               */
/* -------------------------------------------------------------------------- */

section("the launchers are CRLF");

ok(
  "the bundler does not depend on unix2dos",
  !/command -v unix2dos/.test(bundler),
  "unix2dos is the optional dos2unix package; a guarded call ships LF when it is missing"
);
ok("the bundler converts with sed", /sed -i 's\/\$\/\\r\/'/.test(bundler), "expected sed -i 's/$/\\r/'");
ok("the bundler verifies the conversion", /crs=\$\(grep -c \$'\\r'/.test(bundler), "the conversion has to fail the build, not warn");

function lineEndings(path) {
  const bytes = readFileSync(path);
  let crlf = 0;
  let loneLf = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] !== 10) continue;
    if (i > 0 && bytes[i - 1] === 13) crlf++;
    else loneLf++;
  }
  return { crlf, loneLf };
}

for (const name of ["run.bat", "run-console.bat", "stylebook.bat"]) {
  const path = join(root, "dist", "Abaddon", name);
  if (!existsSync(path)) {
    console.log(`  --   dist/Abaddon/${name} is absent; not checked`);
    continue;
  }
  const { crlf, loneLf } = lineEndings(path);
  ok(`${name} is entirely CRLF`, loneLf === 0 && crlf > 0, `${crlf} CRLF, ${loneLf} bare LF`);
}

/* -------------------------------------------------------------------------- */
/* the bundle carries a stock sheet to go back to                             */
/* -------------------------------------------------------------------------- */

section("the stock sheet ships beside the themed one");

const release = read("ci/make-msys2-release.sh");

// The stylebook is behind a flag, and a flag nobody can find is a page nobody
// looks at. It ships as a launcher beside run.bat - deliberately a file and not a
// menu entry, because a developer page does not belong in a permanent menu.
ok(
  "the bundle carries a launcher for the stylebook",
  /cat > "\$OUT\/stylebook\.bat"/.test(release) &&
    /--stylebook/.test(release) &&
    /for bat in "\$OUT\/run\.bat" "\$OUT\/run-console\.bat" "\$OUT\/stylebook\.bat"/.test(release),
  "a flag with no launcher is a page only its author has seen",
);
ok(
  "the release script copies the stock sheet to css/main.stock.css",
  /cp\s+"\$STOCK"\s+"\$OUT\/css\/main\.stock\.css"/.test(release),
  "a rebuilt bundle with no base sheet cannot revert or re-apply cleanly",
);

const applyScript = read("themes/apply.ps1");
const stockCandidate = applyScript.indexOf("css\\main.stock.css");
const themedCandidate = applyScript.indexOf('"css\\main.css"');
ok(
  "apply.ps1 prefers the stock copy over the themed sheet",
  stockCandidate > -1 && themedCandidate > -1 && stockCandidate < themedCandidate,
  "using css/main.css as the base doubles the whole sheet on every run",
);

// Observed once: the bundler sat at 70 dlls for minutes with no output and no
// error, because one ldd never returned. A timeout turns that into a reported
// missing dependency instead of a build that looks busy forever.
ok(
  "the bundler puts a timeout on ldd",
  /\$\(timeout 60 ldd "\$current"/.test(release),
  "a hung ldd stalls the whole bundle silently",
);

/* -------------------------------------------------------------------------- */
/* the exe carries an icon                                                    */
/* -------------------------------------------------------------------------- */

section("the exe carries an icon");

const icoPath = join(root, "res", "desktop", "icon.ico");
ok("res/desktop/icon.ico exists", existsSync(icoPath), "run res/desktop/make-ico.ps1");

if (existsSync(icoPath)) {
  const ico = readFileSync(icoPath);
  const count = ico.readUInt16LE(4);
  ok(
    "the icon file is a real ICO",
    ico.readUInt16LE(0) === 0 && ico.readUInt16LE(2) === 1 && count >= 5,
    `reserved/type/count = ${ico.readUInt16LE(0)}/${ico.readUInt16LE(2)}/${count}`,
  );

  const sizes = [];
  let inBounds = true;
  for (let i = 0; i < count; i++) {
    const at = 6 + 16 * i;
    sizes.push(ico[at] === 0 ? 256 : ico[at]);
    const length = ico.readUInt32LE(at + 8);
    const offset = ico.readUInt32LE(at + 12);
    if (offset + length > ico.length) inBounds = false;
  }

  ok("the icon carries a 256px frame", sizes.includes(256), `sizes: ${sizes.join(", ")}`);
  ok("the icon carries a 32px frame", sizes.includes(32), `sizes: ${sizes.join(", ")}`);
  ok("every icon frame lies inside the file", inBounds, "a short frame draws as noise");
}

const rc = "res/desktop/abaddon.rc";
ok(`${rc} exists`, has(rc), "without it the taskbar shows the generic glyph");
if (has(rc)) {
  ok("the resource script points at icon.ico", /ICON\s+"icon\.ico"/.test(read(rc)), "no ICON statement");
}

ok(
  "CMake compiles the resource script",
  /target_sources\(abaddon PRIVATE res\/desktop\/abaddon\.rc\)/.test(cmake),
  "the .rc is never built",
);
ok(
  "CMake puts the icon on windres' include path",
  /-I\$\{PROJECT_SOURCE_DIR\}\/res\/desktop/.test(cmake),
  "windres resolves ICON paths against -I, not the .rc directory",
);

// The .rc existing proves nothing; windres has to have run. A linked exe with
// resources carries a .rsrc section, so its absence means the icon never made it
// into the binary even though every source file looks right.
const distExe = join(root, "dist", "Abaddon", "abaddon.exe");
if (existsSync(distExe)) {
  const pe = readFileSync(distExe);
  const lfanew = pe.readUInt32LE(0x3c);
  const sectionCount = pe.readUInt16LE(lfanew + 6);
  const optionalSize = pe.readUInt16LE(lfanew + 20);
  const names = [];
  for (let i = 0, at = lfanew + 24 + optionalSize; i < sectionCount; i++, at += 40) {
    names.push(pe.subarray(at, at + 8).toString("ascii").replace(/\0+$/, ""));
  }
  ok("the built exe has a resource section", names.includes(".rsrc"), `sections: ${names.join(", ")}`);
} else {
  console.log("  --   dist/Abaddon/abaddon.exe is absent; resource section not checked");
}

/* -------------------------------------------------------------------------- */
/* the tray icon is a real image, not a theme lookup                          */
/* -------------------------------------------------------------------------- */

section("the tray icon resolves");

const trayPng = "res/desktop/icon-64.png";
ok(`${trayPng} exists`, has(trayPng), "run res/desktop/make-ico.ps1");
ok(
  "make-ico.ps1 writes the tray png",
  /icon-\$traySize\.png/.test(read("res/desktop/make-ico.ps1")),
  "the png is what the tray loads at runtime",
);
ok(
  "the release script ships the tray png as res/icon.png",
  /cp\s+"\$ROOT\/res\/desktop\/icon-64\.png"\s+"\$OUT\/res\/icon\.png"/.test(release),
  "without it res/icon.png is missing and the tray falls back to a blank cell",
);

const abaddonSrc = read("src/abaddon.cpp");
ok(
  "the tray loads res/icon.png",
  /m_tray = Gtk::StatusIcon::create_from_file\(tray_png\)/.test(abaddonSrc) &&
    /const auto tray_png = Platform::FindResourceFolder\(\) \+ "\/res\/icon\.png"/.test(abaddonSrc),
  "asking the icon theme for \"discord\" draws nothing in this bundle",
);
ok(
  "the tray still falls back to the theme name",
  /m_tray = Gtk::StatusIcon::create\("discord"\)/.test(abaddonSrc) && /util::IsFile\(tray_png\)/.test(abaddonSrc),
  "create_from_file never returns null, so the existence check is the branch",
);

// The token dialog's title strip carried a stock globe from the icon theme.
// Every window inherits the default icon unless it sets its own, and none of
// them do, so one call covers the dialogs, the profile window and the stylebook.
ok(
  "windows and dialogs inherit the app icon",
  /const auto window_icon = Platform::FindResourceFolder\(\) \+ "\/res\/icon\.png"/.test(abaddonSrc) &&
    /Gtk::Window::set_default_icon_from_file\(window_icon\)/.test(abaddonSrc),
  "without it GTK draws a themed stock icon in every headerbar",
);

// The bundle ships share/icons/Adwaita and nothing named it. An unset
// gtk-icon-theme-name resolves to hicolor, which holds nothing on Windows, so
// every stock glyph the client asks for - the DM button, the folder chevron, the
// mic and deafen markers, the send glyph, the check on a checked menu item -
// drew as blank space and said nothing about it.
ok(
  "the bundled icon theme is named at startup",
  /set_property\("gtk-icon-theme-name", Glib::ustring\("Adwaita"\)\)/.test(abaddonSrc),
  "unset means hicolor, and hicolor is empty on a Windows machine",
);
ok(
  "the bundled icon directory is on the theme search path",
  /gtk_icon_theme_append_search_path\(gtk_icon_theme_get_default\(\), icons_dir\.c_str\(\)\)/.test(abaddonSrc),
  "a copied bundle is not under the prefix GTK derives for itself",
);
ok(
  "the icon theme is only set when the icons shipped",
  /util::IsFolder\(icons_dir \+ "\/Adwaita"\)/.test(abaddonSrc),
  "a source tree without share/icons keeps whatever the system provides",
);
ok(
  "the release script ships share/icons/Adwaita",
  /cp -r "\$MINGW\/share\/icons\/Adwaita" "\$OUT\/share\/icons\/Adwaita"/.test(release),
  "naming a theme that is not in the bundle changes nothing",
);

// The rail's first button is a named theme icon, not an avatar, so it is the one
// glyph in the client that a missing icon theme turns into an empty square.
// user-available-symbolic was a solid speech bubble with no interior - a grey
// lump at 16px - so it is system-users-symbolic now, which has to be in the
// bundle or the button goes blank.
const guildListSrc = read("src/components/channellist/classic/guildlist.cpp");
ok(
  "the DM button names a theme icon",
  /property_icon_name\(\) = "system-users-symbolic"/.test(guildListSrc),
  "the rail opens with a solid grey blob instead of an icon",
);
ok(
  "the release script ships the icon the rail asks for",
  /share\/icons\/Adwaita\/symbolic\/legacy\/system-users-symbolic\.svg/.test(release) ||
    /cp -r "\$MINGW\/share\/icons\/Adwaita"/.test(release),
  "a named icon that is not shipped draws nothing and says nothing",
);

// libcurl resolves its default CA bundle from the prefix it was built against,
// and a copied folder is not that prefix. Measured with the bundled libcurl:
// https://discord.com/app exits 77 (CURLE_SSL_CACERT_BADFILE) with no CA env and
// 200 with --cacert pointed at the file the bundle already ships. Everything the
// client fetches goes through http::request - the connection-details scrape,
// every avatar, every custom emoji - so on a shortcut launch all of it failed.
const httpSrc = read("src/http.cpp");
ok(
  "every request points at the bundled CA file",
  /curl_easy_setopt\(m_curl, CURLOPT_CAINFO, ca\.c_str\(\)\)/.test(httpSrc),
  "a copied bundle has no CA store libcurl can find on its own",
);
ok(
  "the CA path falls back to the bundle",
  /Platform::FindResourceFolder\(\) \+ "\/etc\/ssl\/certs\/ca-bundle\.crt"/.test(httpSrc),
  "the file is shipped and nothing points at it",
);
ok(
  "an explicit CURL_CA_BUNDLE still wins",
  /getenv\("CURL_CA_BUNDLE"\)/.test(httpSrc),
  "a machine with its own store cannot override the bundle",
);
ok(
  "the release script ships the CA bundle",
  /cp -f "\$MINGW\/etc\/ssl\/certs\/ca-bundle\.crt"/.test(release),
  "pointing at a file that is not in the bundle changes nothing",
);

// Every symbolic icon in the theme is an SVG, so the pixbuf SVG loader has to
// load for any of them to draw. gdk-pixbuf finds its loaders through a cache
// file, and there are two places it looks: the one run.bat exports, and the
// default path under the installation prefix. Only the first existed, so a
// launch from a shortcut - or a double-click on the exe, which is what anyone
// does first - silently lost every stock glyph in the client.
ok(
  "the loaders cache is written where run.bat points",
  /gdk-pixbuf-query-loaders\.exe \$loaders > lib\/gdk-pixbuf-2\.0\/loaders\.cache/.test(release),
  "without it no loader module is registered at all",
);
ok(
  "the loaders cache is also written at the default lookup path",
  /cp -f "\$OUT\/lib\/gdk-pixbuf-2\.0\/loaders\.cache" "\$OUT\/lib\/gdk-pixbuf-2\.0\/\$PIXBUF_VERSION\/loaders\.cache"/.test(release),
  "a launch without GDK_PIXBUF_MODULE_FILE finds nothing otherwise",
);
ok(
  "the release script rejects absolute paths in the cache",
  /grep -qE '"\[A-Za-z\]:\[\\\\\/\]/.test(release),
  "absolute paths stop working the moment the folder is copied elsewhere",
);

/* -------------------------------------------------------------------------- */
/* no suite goes unregistered                                                 */
/* -------------------------------------------------------------------------- */

section("every suite is registered");

const runner = read("tests/run-all.ps1");
const suites = [
  ...readdirSync(join(root, "tests")).filter((f) => /\.test\.(mjs|ps1)$/.test(f)).map((f) => `tests/${f}`),
  ...readdirSync(join(root, "themes", "tests")).filter((f) => /\.test\.(mjs|ps1)$/.test(f)).map((f) => `themes/tests/${f}`),
].sort();

ok("suites were found", suites.length >= 8, `found ${suites.length}`);
for (const suite of suites) {
  // run-all.ps1 names each file by path, sometimes with a Join-Path and a folder,
  // so the basename is what is matched rather than the literal string.
  ok(`${suite} runs`, runner.includes(basename(suite)), "add it to tests/run-all.ps1");
}

console.log("");
console.log(`  checks: ${checks}   failures: ${failures}`);
process.exit(failures === 0 ? 0 : 1);

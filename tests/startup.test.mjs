// Static proof that startup does not stop at a dialog.
//
//   node tests/startup.test.mjs
//
// Upstream fetched Discord's cloudflare cookies and client build number from a
// modal dialog that ran before the window was usable. When the fetch failed -
// which is everything a proxy, a firewall or a changed page causes - two more
// modals followed. Three OK buttons, every launch, before anything could be
// typed.
//
// What is proven here:
//   1. both values are settings, so they survive a restart,
//   2. the cached values are applied before anything touches the network,
//   3. the fetch is a plain function on a worker thread, not a dialog,
//   4. the only thing that can still reach the user is gated on a flag that is
//      written once,
//   5. the files involved still have balanced braces.
//
// Not proven: that the scrape still parses Discord's page. That needs a network
// and a login, and when it breaks it breaks by returning nothing, which is the
// path these checks are about.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const read = (rel) => readFileSync(join(root, rel), "utf8");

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

const settingsHpp = read("src/settings.hpp");
const settingsCpp = read("src/settings.cpp");
const startupHpp = read("src/startup.hpp");
const startupCpp = read("src/startup.cpp");
const abaddonCpp = read("src/abaddon.cpp");

function balanced(text) {
  const open = (text.match(/\{/g) ?? []).length;
  const close = (text.match(/\}/g) ?? []).length;
  return open === close;
}

function bodyOf(source, signature) {
  const start = source.indexOf(signature);
  if (start === -1) return "";
  const open = source.indexOf("{", start);
  if (open === -1) return "";
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    if (source[i] === "}") {
      depth--;
      if (depth === 0) return source.slice(open, i + 1);
    }
  }
  return "";
}

console.log("\nthe cache is a setting");

ok(
  "Settings has a Cookie field",
  /\bstd::string\s+Cookie\s*;/.test(settingsHpp),
  "no `std::string Cookie;` in src/settings.hpp"
);
ok(
  "Settings has a BuildNumber field",
  /\bint\s+BuildNumber\s*;/.test(settingsHpp),
  "no `int BuildNumber;` in src/settings.hpp"
);
ok(
  "Settings has a SetupWarned field",
  /\bbool\s+SetupWarned\s*;/.test(settingsHpp),
  "no `bool SetupWarned;` in src/settings.hpp"
);
ok(
  "all three sit in the discord section",
  /\/\/ \[discord\][\s\S]*?\bstd::string\s+Cookie\s*;[\s\S]*?\bbool\s+SetupWarned\s*;[\s\S]*?\/\/ \[gui\]/.test(
    settingsHpp
  ),
  "the new fields are not inside the [discord] block"
);
ok(
  "they are registered with defaults",
  /AddSetting\("discord",\s*"cookie"/.test(settingsCpp) &&
    /AddSetting\("discord",\s*"build_number"/.test(settingsCpp) &&
    /AddSetting\("discord",\s*"setup_warned"/.test(settingsCpp),
  "a field exists but has no AddSetting line, so it never loads or saves"
);
ok(
  "the build number default is not a real build",
  /AddSetting\("discord",\s*"build_number",\s*0\s*,/.test(settingsCpp),
  "a non-zero default would be indistinguishable from a cached value"
);

console.log("\nthe fetch is a function, not a dialog");

ok(
  "startup.hpp declares FetchConnectionInfo",
  /\bConnectionInfo\s+FetchConnectionInfo\s*\(\s*\)\s*;/.test(startupHpp),
  "no declaration"
);
ok(
  "startup.hpp does not include gtkmm",
  !/#include\s*<gtkmm/.test(startupHpp),
  "the header pulls GTK in, so the fetch cannot be used off the UI thread"
);
ok(
  "startup.cpp defines it",
  /\bConnectionInfo\s+FetchConnectionInfo\s*\(\s*\)\s*\{/.test(startupCpp),
  "no definition"
);
ok(
  "it returns the cookie",
  /info\.Cookie\s*=/.test(startupCpp),
  "the cookie is never put in the result"
);
ok(
  "it returns the build number",
  /info\.BuildNumber\s*=/.test(startupCpp),
  "the build number is never put in the result"
);
ok(
  "no startup dialog class survives",
  !/DiscordStartupDialog/.test(startupHpp) && !/DiscordStartupDialog/.test(startupCpp),
  "the modal class is still there"
);

// Discord stopped setting __dcfduid and __sdcfduid, so the cookie gate was
// closed on every machine: the build number was never scraped at all, and the
// client went to the gateway with a stale one or none. The page is what carries
// the script tag, so the page is enough.
ok(
  "the page is kept when the cookies are missing",
  /return\s*\{\s*std::nullopt,\s*res\.text\s*\}/.test(startupCpp),
  "the body is thrown away with the cookies, and the build number with it"
);
ok(
  "the build number is scraped without a cookie",
  /info\.BuildNumber\s*=\s*GetBuildNumberFromJSURL\(\*js_url,\s*info\.Cookie\.value_or\(""\)\)/.test(startupCpp),
  "the scrape is still gated on a cookie Discord no longer sets"
);
ok(
  "the scrape is gated on the page, not on the cookie",
  /if\s*\(app_page\.empty\(\)\)\s*return\s+info;/.test(startupCpp),
  "an empty page would be parsed and fail silently"
);

// A closed socket is not a running client. Stop() is deferred to a zero timeout
// because the disconnect callback runs inside the client's own dispatch with its
// lock held, so between the close and the stop the window has to be told the
// truth outright - otherwise the rail and the "Connecting to Discord" copy stay
// up over a connection that no longer exists.
console.log("\nthe disconnect path");

const mainWindowCpp = read("src/windows/mainwindow.cpp");
const onDisconnect = bodyOf(abaddonCpp, "void Abaddon::DiscordOnDisconnect(");

ok("the disconnect handler exists", onDisconnect !== "", "could not find the function body");
ok(
  "a closed socket hides the rail immediately",
  /m_main_window->ShowDisconnectedState\(\)/.test(onDisconnect),
  "the window keeps a 200px Direct Messages rail over a dead connection"
);
ok(
  "the state is shown before any dialog is raised",
  onDisconnect.indexOf("ShowDisconnectedState()") < onDisconnect.indexOf("ConfirmDialog"),
  "the dialog reads over a window that still claims to be connecting"
);
ok(
  "the state hides the rail, clears the column and rewrites the copy",
  /void MainWindow::ShowDisconnectedState\(\)\s*\{[^}]*m_left_pane\.set_visible\(false\);[^}]*m_chat\.Clear\(\);[^}]*m_chat\.UpdatePlaceholder\(false, false,[^}]*\);[^}]*m_members\.Clear\(\);/s.test(
    mainWindowCpp
  ),
  "one of the three surfaces is left reading the old state"
);
ok(
  "the stop is still deferred, not called from the callback",
  /Glib::signal_timeout\(\)\.connect_once/.test(onDisconnect) &&
    !/m_discord\.Stop\(\)/.test(onDisconnect),
  "stopping the socket inside its own dispatch callback is a deadlock"
);

console.log("\nthe startup path");

const startup = bodyOf(abaddonCpp, "void Abaddon::RunFirstTimeDiscordStartup()");

ok("the startup routine exists", startup !== "", "could not find the function body");
ok(
  "it constructs no GTK dialog",
  !/Gtk::(Message|FileChooser|Dialog)/.test(startup) && !/DiscordStartupDialog/.test(startup),
  "a dialog is still constructed before the window is usable"
);
ok(
  "the cached cookie is applied",
  /SetCookie\(settings\.Cookie\)/.test(startup),
  "the cached cookie is never handed to the client"
);
ok(
  "the cached build number is applied",
  /SetBuildNumber\(static_cast<std::uint32_t>\(settings\.BuildNumber\)\)/.test(startup),
  "the cached build number is never handed to the client"
);
ok(
  "autoconnect happens without waiting for the fetch",
  /had_cache\s*&&\s*settings\.Autoconnect[\s\S]{0,80}?ActionConnect\(\)/.test(startup),
  "a cached launch still waits on the network before connecting"
);
ok(
  "the fetch runs on a worker",
  /std::async\(std::launch::async/.test(startup),
  "the network work happens on the UI thread"
);
ok(
  "a failure is written back as a flag",
  /settings\.SetupWarned\s*=\s*true/.test(startup),
  "nothing records that the machine has been here before"
);
ok(
  "the flag still gates the log line",
  /had_cache\s*\|\|\s*settings\.SetupWarned\)\s*return;/.test(startup),
  "the flag is not read, so the line repeats every launch"
);
ok(
  "the flag is persisted immediately",
  /m_settings\.Close\(\)/.test(startup),
  "the flag is only saved at exit, so a kill loses it"
);
ok(
  "a failed scrape does not raise a modal",
  !/ConfirmDialog/.test(startup) && !/\.run\(\)/.test(startup),
  "a dead-end dialog over the empty state is the first thing a new install says"
);
ok(
  "a failed scrape is logged instead",
  /spdlog::get\("discord"\)->warn\(/.test(startup),
  "the condition is neither shown nor recorded"
);

console.log("\nthe files still parse");

ok("startup.cpp has balanced braces", balanced(startupCpp), "a brace is missing");
ok("startup.hpp has balanced braces", balanced(startupHpp), "a brace is missing");

console.log("");
console.log(`checks: ${checks}   failures: ${failures}`);
process.exit(failures === 0 ? 0 : 1);

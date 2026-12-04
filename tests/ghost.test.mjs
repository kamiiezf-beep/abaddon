// Static proof that ghost mode is wired end to end.
//
//   node tests/ghost.test.mjs
//
// This machine has no GTK4 development libraries and no C++ compiler, so the
// fork cannot be built here. That is exactly why these checks exist: they are
// the parts of "it works" that can be verified without a compiler.
//
// What is proven:
//   1. the setting is declared in the struct, defined with a default, and read
//      with a getter type that matches,
//   2. the one and only `speaking` message the client sends is gated on it,
//   3. no other code path sends a speaking flag behind the setting's back,
//   4. the flagged value is a real enumerator and not a magic number,
//   5. every file touched still has balanced braces, so a truncated edit shows
//      up here instead of in a linker error three minutes later.
//
// Not proven, and not claimable from here: that it compiles, and that the ring
// actually stays dark on the far end. Both need a build and a voice call.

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
const voiceHpp = read("src/discord/voiceclient.hpp");
const voiceCpp = read("src/discord/voiceclient.cpp");

console.log("\nsetting declaration");

ok(
  "Settings has a GhostMode field",
  /\bbool\s+GhostMode\s*;/.test(settingsHpp),
  "no `bool GhostMode;` in src/settings.hpp"
);
ok(
  "GhostMode sits in the voice section",
  /\/\/ \[voice\][\s\S]{0,400}?\bbool\s+GhostMode\s*;/.test(settingsHpp),
  "GhostMode is not under the [voice] comment block"
);
ok(
  "it is registered with a default",
  /AddSetting\(\s*"voice"\s*,\s*"ghost_mode"\s*,\s*false\s*,\s*&Settings::GhostMode\s*\)/.test(settingsCpp),
  "no AddSetting(\"voice\", \"ghost_mode\", false, &Settings::GhostMode) in src/settings.cpp"
);
ok(
  "the default is off",
  /AddSetting\(\s*"voice"\s*,\s*"ghost_mode"\s*,\s*false\s*,/.test(settingsCpp),
  "ghost mode must ship off; changing this changes behaviour for every existing config"
);
ok(
  "registered exactly once",
  (settingsCpp.match(/"ghost_mode"/g) || []).length === 1,
  "ghost_mode appears more than once in settings.cpp; AddSetting keys must be unique"
);

console.log("\nenum");

ok(
  "VoiceSpeakingType has a None enumerator",
  /enum class VoiceSpeakingType \{[\s\S]*?\bNone\s*=\s*0\s*,/.test(voiceHpp),
  "no `None = 0,` enumerator in VoiceSpeakingType"
);
ok(
  "None is zero",
  /enum class VoiceSpeakingType \{[\s\S]*?\bNone\s*=\s*0\s*,/.test(voiceHpp),
  "None must be 0; any other value is a speaking flag, not its absence"
);
ok(
  "Microphone is still bit 0",
  /\bMicrophone\s*=\s*1\s*<<\s*0\s*,/.test(voiceHpp),
  "the enum's existing values must not move; other code and the wire format depend on them"
);

console.log("\nthe wire");

const msgBlocks = voiceCpp.match(/VoiceSpeakingMessage\s+msg\s*;/g) || [];
ok(
  "there is exactly one speaking message built",
  msgBlocks.length === 1,
  `${msgBlocks.length} constructions of VoiceSpeakingMessage; the gate can only cover the ones it wraps`
);

ok(
  "the flag is gated on the setting",
  /msg\.Speaking\s*=\s*Abaddon::Get\(\)\.GetSettings\(\)\.GhostMode[\s\S]{0,120}?VoiceSpeakingType::None[\s\S]{0,120}?VoiceSpeakingType::Microphone/.test(
    voiceCpp
  ),
  "msg.Speaking is not a GhostMode ? None : Microphone ternary"
);
ok(
  "the song-and-dance is not inverted",
  !/GhostMode[\s\S]{0,60}?VoiceSpeakingType::Microphone[\s\S]{0,60}?VoiceSpeakingType::None/.test(voiceCpp),
  "Microphone appears on the true branch: ghost mode would ANNOUNCE speaking"
);
ok(
  "no raw 1 is written into the speaking field",
  !/msg\.Speaking\s*=\s*(?:1|static_cast<[^>]*>\(\s*1\s*\))\s*;/.test(voiceCpp),
  "a literal 1 bypasses the enum and the gate"
);
ok(
  "the message is still sent",
  /msg\.Speaking\s*=[\s\S]{0,300}?m_ws\.Send\(\s*msg\s*\)/.test(voiceCpp),
  "the ternary lands but nothing is sent afterwards"
);

console.log("\nno second path");

// Every `speaking` write on the wire has to be visible. If a future refactor
// adds `j["d"]["speaking"] = ...` somewhere else, this catches it.
const speakingWrites = voiceCpp.match(/"speaking"\]\s*=/g) || [];
ok(
  "exactly one place serialises the speaking field",
  speakingWrites.length === 1,
  `${speakingWrites.length} writes to ["speaking"]; each one needs the gate`
);
ok(
  "it serialises the struct field, not a constant",
  /j\[\s*"d"\s*\]\[\s*"speaking"\s*\]\s*=\s*m\.Speaking\s*;/.test(voiceCpp),
  'the only ["speaking"] write should be `= m.Speaking;`'
);

console.log("\nstructure");

for (const [name, text] of [
  ["src/settings.hpp", settingsHpp],
  ["src/settings.cpp", settingsCpp],
  ["src/discord/voiceclient.hpp", voiceHpp],
  ["src/discord/voiceclient.cpp", voiceCpp],
]) {
  const open = (text.match(/\{/g) || []).length;
  const close = (text.match(/\}/g) || []).length;
  ok(`${name} braces balance`, open === close, `${open} open, ${close} close`);
}

console.log(`\nchecks: ${checks}   failures: ${failures}`);
process.exit(failures ? 1 : 0);

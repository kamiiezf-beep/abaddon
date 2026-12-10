// Static proof that call recording is wired end to end.
//
//   node tests/recording.test.mjs
//
// Same reason as ghost.test.mjs: no C++ compiler and no GTK on this machine, so
// "it works" has to be proven in layers that a compiler is not needed for.
//
// What is proven:
//   1. the setting exists, ships off, and is registered exactly once,
//   2. the recorder is a real unit with a canonical 44-byte WAV header at the
//      documented offsets,
//   3. the audio callback only ever calls Push, and Push is allocation-free,
//      lock-free and does not touch the file,
//   4. the disk work happens on the writer thread, which is joined before the
//      header is patched,
//   5. the tap is on the mixed playback stream, so the file is the call,
//   6. start and stop hang off the voice connection, not the audio device.
//
// Not proven, and not claimable from here: that it compiles, and that a real
// call produces a listenable file. Both need a build and a voice call.

import { readFileSync, existsSync } from "node:fs";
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

// Prose cannot take a lock, allocate, or open a file, so the realtime checks
// look at code with the comments removed. Without this a comment that merely
// mentions a mutex fails a test about taking one.
function code(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^\s*\/\/.*$/gm, " ")
    .replace(/\s\/\/.*$/gm, " ");
}

const settingsHpp = read("src/settings.hpp");
const settingsCpp = read("src/settings.cpp");
const managerHpp = read("src/audio/manager.hpp");
const managerCpp = read("src/audio/manager.cpp");
const abaddonCpp = read("src/abaddon.cpp");

console.log("\nfiles");

ok("src/audio/recorder.hpp exists", existsSync(join(root, "src/audio/recorder.hpp")));
ok("src/audio/recorder.cpp exists", existsSync(join(root, "src/audio/recorder.cpp")));

const recorderHpp = read("src/audio/recorder.hpp");
const recorderCpp = read("src/audio/recorder.cpp");

ok(
  "the recorder is guarded by WITH_VOICE",
  /#pragma once\s*\n#ifdef WITH_VOICE/.test(recorderHpp) &&
    /#ifdef WITH_VOICE/.test(recorderCpp),
  "a build without voice support must not compile the recorder at all",
);

console.log("\nsetting");

ok(
  "Settings has a RecordVoice field",
  /\bbool\s+RecordVoice\s*;/.test(settingsHpp),
  "no `bool RecordVoice;` in src/settings.hpp",
);
ok(
  "Settings has a RecordingsDir field",
  /\bstd::string\s+RecordingsDir\s*;/.test(settingsHpp),
  "no `std::string RecordingsDir;` in src/settings.hpp",
);
ok(
  "both sit in the voice section",
  /\/\/ \[voice\][\s\S]{0,400}?\bbool\s+RecordVoice\s*;/.test(settingsHpp) &&
    /\/\/ \[voice\][\s\S]{0,400}?\bstd::string\s+RecordingsDir\s*;/.test(settingsHpp),
  "the new keys are not under the [voice] comment block",
);
ok(
  "RecordVoice is registered with a default of false",
  /AddSetting\(\s*"voice"\s*,\s*"record"\s*,\s*false\s*,\s*&Settings::RecordVoice\s*\)/.test(settingsCpp),
  "no AddSetting(\"voice\", \"record\", false, &Settings::RecordVoice)",
);
ok(
  "RecordingsDir is registered with an empty default",
  /AddSetting\(\s*"voice"\s*,\s*"recordings_dir"\s*,\s*""s\s*,\s*&Settings::RecordingsDir\s*\)/.test(settingsCpp),
  "no AddSetting(\"voice\", \"recordings_dir\", \"\"s, &Settings::RecordingsDir)",
);
ok(
  "recording ships off",
  /AddSetting\(\s*"voice"\s*,\s*"record"\s*,\s*false\s*,/.test(settingsCpp),
  "recording must default to off; a config that never asks for it must not write files",
);
ok(
  "the record key is registered exactly once",
  (settingsCpp.match(/"record"/g) || []).length === 1,
  "AddSetting keys must be unique",
);

console.log("\nwav format");

ok(
  "48 kHz",
  /static constexpr int SampleRate = 48000;/.test(recorderHpp),
  "the decoders are created at 48000; anything else means a resample",
);
ok(
  "stereo",
  /static constexpr int Channels = 2;/.test(recorderHpp),
  "Opus is decoded to stereo in AudioManager",
);
ok(
  "16-bit",
  /static constexpr int Bits = 16;/.test(recorderHpp),
  "PCM 16 is what the WAV header declares",
);
ok(
  "44-byte header",
  /static constexpr int HeaderBytes = 44;/.test(recorderHpp),
  "canonical PCM WAV header is 44 bytes",
);

// Every field of the canonical header, at the offset the format puts it.
const headerFields = [
  ['RIFF', '"RIFF"'],
  ['RIFF size at 4', "PutU32(header + 4, 36 + data_bytes)"],
  ['WAVE', '"WAVE"'],
  ['fmt ', '"fmt "'],
  ['fmt size at 16', "PutU32(header + 16, 16)"],
  ['PCM tag at 20', "PutU16(header + 20, 1)"],
  ['channels at 22', "PutU16(header + 22, channels)"],
  ['sample rate at 24', "PutU32(header + 24, sample_rate)"],
  ['byte rate at 28', "PutU32(header + 28, byte_rate)"],
  ['block align at 32', "PutU16(header + 32, block_align)"],
  ['bits at 34', "PutU16(header + 34, bits)"],
  ['data', '"data"'],
  ['data size at 40', "PutU32(header + 40, data_bytes)"],
];

for (const [label, fragment] of headerFields) {
  ok(`${label} is written`, recorderCpp.includes(fragment), `missing: ${fragment}`);
}

ok(
  "byte_rate is sample_rate * block_align",
  /byte_rate = sample_rate \* block_align;/.test(recorderCpp) ||
    /constexpr uint32_t byte_rate = sample_rate \* block_align;/.test(recorderCpp),
  "a wrong byte rate makes players guess the duration",
);
ok(
  "block_align is channels * (bits / 8)",
  /block_align = channels \* \(bits \/ 8\)/.test(recorderCpp),
  "block align must be derived, not hardcoded",
);
ok(
  "the header is written twice",
  (recorderCpp.match(/BuildWavHeader\(/g) || []).length === 3,
  "one definition + two calls (reserve with 0, patch with the real length)",
);
ok(
  "the header is patched by seeking to 0",
  /seekp\(\s*0\s*,\s*std::ios::beg\s*\)/.test(recorderCpp),
  "without the seek the patch lands at the end of the file",
);

console.log("\nthe audio callback stays clean");

const callback = managerCpp.match(
  /void data_callback\([^)]*\)\s*\{[\s\S]*?\n\}/,
);
ok("data_callback was found", Boolean(callback), "the playback callback moved or was renamed");

if (callback) {
  const body = code(callback[0]);
  ok(
    "the mixer calls Push",
    /m_recorder\.Push\(pOutputF32, frameCount\)/.test(body),
    "the recording tap is not on the mixed playback buffer",
  );
  ok(
    "the tap is a no-op when idle",
    /m_recorder\.IsRecording\(\)/.test(body),
    "Push must be gated on an atomic, not run the conversion unconditionally",
  );
  ok(
    "the tap is the mix that was just computed",
    /for \(auto &\[ssrc, pair\] : mgr->m_sources\)[\s\S]*?m_recorder\.Push/.test(body),
    "Push must come after the mixing loop, not before it",
  );
  ok(
    "no file call in the callback",
    !/\bm_file\b|\bfwrite\b|\.write\(/.test(body),
    "the audio callback must never touch the file",
  );
  ok(
    "no lock taken in the callback beyond the existing mixer lock",
    (body.match(/lock_guard|unique_lock/g) || []).length === 1,
    "only the pre-existing mixer lock may appear here",
  );
  ok(
    "no allocation in the callback",
    !/\bnew\b|push_back|resize\(|assign\(/.test(body),
    "allocating on the audio thread is how you get a dropout",
  );
}

console.log("\npush is realtime-safe");

const pushBody = recorderCpp.match(/void VoiceRecorder::Push\([\s\S]*?\n\}/);
ok("Push was found", Boolean(pushBody), "Push moved or was renamed");

if (pushBody) {
  const body = code(pushBody[0]);
  ok("no lock", !/mutex|lock_guard|unique_lock/.test(body), "Push must not lock");
  ok("no allocation", !/\bnew\b|push_back|resize\(|assign\(/.test(body), "Push must not allocate");
  ok("no disk", !/\bm_file\b|\bfwrite\b|\.write\(/.test(body), "Push must not write");
  ok("clamps instead of wrapping", /left > 1\.0f/.test(body) && /right > 1\.0f/.test(body.toString()), "several voices can sum past unity");
  ok("counts what it could not take", /m_dropped\.fetch_add/.test(body), "dropped frames must be visible, not silent");
}

console.log("\nring buffer");

ok(
  "capacity is a power of two",
  /RingFrames = 1 << \d+/.test(recorderHpp),
  "the mask indexing only works with a power of two",
);
ok(
  "a mask is used for indexing",
  /RingMask = RingFrames - 1/.test(recorderHpp) && /& RingMask/.test(recorderCpp),
  "modulo is slower and the mask is what makes the ring lock-free",
);
ok(
  "head and tail are atomic",
  /std::atomic<uint64_t>\s+m_head/.test(recorderHpp) &&
    /std::atomic<uint64_t>\s+m_tail/.test(recorderHpp),
  "the ring is shared between the audio thread and the writer thread",
);
ok(
  "the producer publishes with a release store",
  /m_head\.store\(head \+ take, std::memory_order_release\)/.test(recorderCpp),
  "frames must be visible before the length that includes them",
);
ok(
  "the consumer reads with an acquire load",
  /m_tail\.load\(std::memory_order_acquire\)/.test(recorderCpp),
  "Push needs an acquire tail before it decides there is room",
);

console.log("\nthreading contract");

ok(
  "a writer thread exists",
  /std::thread m_writer;/.test(recorderHpp) && /m_writer = std::thread/.test(recorderCpp),
  "no writer thread: the disk would be in the audio callback",
);
ok(
  "Start resets the ring before the thread runs",
  /m_head\.store\(0[\s\S]{0,200}?m_writer = std::thread/.test(recorderCpp),
  "a stale head from a previous call would replay the old ring",
);
ok(
  "Stop joins the writer",
  /void VoiceRecorder::Stop\(\)[\s\S]{0,400}?m_writer\.join\(\)/.test(recorderCpp),
  "joining is what makes the header patch safe",
);
ok(
  "the header is patched only after the join",
  /m_writer\.join\(\)[\s\S]{0,120}?PatchHeader\(\)/.test(recorderCpp),
  "patching before the drain would under-report the length",
);
ok(
  "Stop is idempotent",
  /if \(!m_active\.exchange\(false/.test(recorderCpp),
  "disconnect and shutdown can both call Stop",
);
ok(
  "the destructor stops",
  /VoiceRecorder::~VoiceRecorder\(\)[\s\S]{0,60}?Stop\(\);/.test(recorderCpp),
  "a recorder outliving its thread is a crash on exit",
);
ok(
  "the 4 GiB RIFF limit is respected",
  /MaxDataBytes = 0xFFFFFFFFull - HeaderBytes/.test(recorderHpp) &&
    /m_data_bytes \+ incoming > MaxDataBytes/.test(recorderCpp),
  "writing past the limit produces a file no player can trust",
);
ok(
  "a failed write marks the file full instead of throwing",
  /m_full\.store\(true/.test(recorderCpp),
  "fail closed: stop appending, keep the file valid",
);

// The RIFF chunk size is 36 + data. If the guard used 0xFFFFFFFF as the data
// ceiling that sum would wrap and the file would claim a tiny length.
ok(
  "the ceiling leaves room for the 36-byte RIFF prefix",
  (() => {
    const guard = recorderHpp.match(/MaxDataBytes = 0xFFFFFFFFull - (\w+)/);
    const header = recorderHpp.match(/HeaderBytes = (\d+)/);
    if (!guard || !header || guard[1] !== "HeaderBytes") return false;
    return 36 + (0xffffffff - Number(header[1])) <= 0xffffffff;
  })(),
  "36 + MaxDataBytes must stay inside uint32",
);
ok(
  "frames discarded at the ceiling are counted, not just dropped",
  /m_full\.store\(true[\s\S]{0,200}?m_dropped\.fetch_add/.test(recorderCpp),
  "written + dropped has to equal pushed even at the limit",
);

const patchBody = recorderCpp.match(/void VoiceRecorder::PatchHeader\([\s\S]*?\n\}/);
ok("PatchHeader was found", Boolean(patchBody), "PatchHeader moved or was renamed");
if (patchBody) {
  ok(
    "the ring is not freed while a callback may still hold it",
    !/m_ring\.clear\(\)|m_ring\.shrink_to_fit\(\)/.test(code(patchBody[0])),
    "Push runs in the audio callback and is not synchronised with Stop",
  );
  ok(
    "the patched length is clamped by the same constant as the guard",
    /m_data_bytes > MaxDataBytes \? MaxDataBytes : m_data_bytes/.test(patchBody[0]),
    "a header longer than the guard allowed is a corrupt file",
  );
}

console.log("\nwiring");

ok(
  "AudioManager owns a recorder",
  /VoiceRecorder m_recorder;/.test(managerHpp),
  "no recorder member in AudioManager",
);
ok(
  "AudioManager exposes it",
  /VoiceRecorder &GetRecorder\(\)/.test(managerHpp) && /VoiceRecorder &AudioManager::GetRecorder\(\)/.test(managerCpp),
  "Abaddon cannot reach the recorder without the accessor",
);
ok(
  "the recorder header is included",
  /#include "recorder.hpp"/.test(managerHpp),
  "manager.cpp would not know the type",
);
ok(
  "recording starts when voice connects",
  /void Abaddon::OnVoiceConnected\(\)[\s\S]{0,600}?GetRecorder\(\)\.Start\(/.test(abaddonCpp),
  "nothing starts the recorder on connect",
);
ok(
  "it only starts when the config asks",
  /GetSettings\(\)\.RecordVoice/.test(abaddonCpp),
  "an unconditional start would write a file for every call",
);
ok(
  "the label is the voice channel",
  /GetVoiceChannelID\(\)/.test(abaddonCpp),
  "the file name should say which channel was recorded",
);
ok(
  "recording stops when voice disconnects",
  /void Abaddon::OnVoiceDisconnected\(\)[\s\S]{0,300}?GetRecorder\(\)\.Stop\(\)/.test(abaddonCpp),
  "a recorder left running would keep the handle open after the call",
);
ok(
  "stop happens before the sources are torn down",
  /GetRecorder\(\)\.Stop\(\)[\s\S]{0,200}?RemoveAllSSRCs\(\)/.test(abaddonCpp),
  "draining after the decoders are gone would write a truncated tail",
);
ok(
  "on Windows the default folder is under %LOCALAPPDATA%",
  /_WIN32[\s\S]{0,300}?LOCALAPPDATA[\s\S]{0,300}?"\/abaddon"/.test(code(abaddonCpp)) &&
    /"\/recordings"/.test(code(abaddonCpp)),
  "FindStateCacheFolder() returns \".\" on Windows, which is the program folder",
);
ok(
  "the state folder is the fallback, not the Windows default",
  /LOCALAPPDATA[\s\S]{0,400}?FindStateCacheFolder\(\) \+ "\/abaddon"/.test(code(abaddonCpp)),
  "the Linux/macOS path must come after the Windows branch, never before it",
);

console.log("\nstructure");

for (const [name, text] of [
  ["src/settings.hpp", settingsHpp],
  ["src/settings.cpp", settingsCpp],
  ["src/audio/manager.hpp", managerHpp],
  ["src/audio/manager.cpp", managerCpp],
  ["src/audio/recorder.hpp", recorderHpp],
  ["src/audio/recorder.cpp", recorderCpp],
  ["src/abaddon.cpp", abaddonCpp],
]) {
  const open = (text.match(/\{/g) || []).length;
  const close = (text.match(/\}/g) || []).length;
  ok(`${name} braces balance`, open === close, `${open} open, ${close} close`);
}

console.log(`\nchecks: ${checks}   failures: ${failures}`);
process.exit(failures ? 1 : 0);

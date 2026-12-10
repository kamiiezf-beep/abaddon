// Static proof that the voice path is wired the way the defects were described.
//
//   node tests/voice.test.mjs
//
// Four things were reported from a live call: no stereo, no way to raise the
// bitrate, no way to get an unfiltered capture, and deafen that did not stop the
// microphone. Each of those is a specific line, and each of these checks is that
// line still being there.
//
// What is proven: the options are applied to every encoder this class builds, the
// defaults are the values that were asked for, and the deafen path reaches the
// capture device instead of only the playback device.
//
// Not proven, and not claimable from here: that the far end hears two channels,
// and that a deafened client is silent to it. Both need a second participant in
// the voice channel.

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

const managerHpp = read("src/audio/manager.hpp");
const managerCpp = read("src/audio/manager.cpp");
const settingsHpp = read("src/settings.hpp");
const settingsCpp = read("src/settings.cpp");
const abaddonCpp = read("src/abaddon.cpp");
const abaddonHpp = read("src/abaddon.hpp");
const discordCpp = read("src/discord/discord.cpp");
const voiceWindowCpp = read("src/windows/voicesettingswindow.cpp");
const mainWindowCpp = read("src/windows/mainwindow.cpp");
const mainWindowHpp = read("src/windows/mainwindow.hpp");
const fileCacheCpp = read("src/filecache.cpp");
const httpHpp = read("src/http.hpp");

/* -------------------------------------------------------------------------- */
/* stereo                                                                     */
/* -------------------------------------------------------------------------- */

console.log("\nstereo");

// The encoder was created with 2 channels and fed 2 channels, but Opus only sends
// two when it is told it must: left to itself in a speech mode it downmixes to
// mono at these bitrates. Nothing in the client could see the downmix happen.
const encoderOptions = managerCpp.match(/void AudioManager::ApplyEncoderOptions\(\) \{[\s\S]*?\n\}/);
ok(
  "the encoder is told to keep two channels",
  encoderOptions !== null && /OPUS_SET_FORCE_CHANNELS\(2\)/.test(encoderOptions[0]),
  "force_channels unset is the whole of the mono defect"
);
ok(
  "the two-channel setting is read back, not assumed",
  encoderOptions !== null && /OPUS_GET_FORCE_CHANNELS\(&channels\)/.test(encoderOptions[0]),
  "a setter that returns OPUS_OK has still not been asked what it did"
);

// There are two opus_encoder_create calls - construction and a coding-mode change.
// A fix in one of them is how the defect comes back the first time somebody opens
// the voice settings window.
const createSites = managerCpp.match(/opus_encoder_create\(48000, 2,/g) ?? [];
const applyCalls = managerCpp.match(/ApplyEncoderOptions\(\);/g) ?? [];
ok(
  "both encoder creation sites re-apply the options",
  createSites.length === 2 && applyCalls.length === 2,
  `creates=${createSites.length} applies=${applyCalls.length}; a re-created encoder starts with defaults`
);

// Averaging the two channels before encoding is exactly what stereo is not.
ok(
  "mono mixing is off unless it is asked for",
  /\bstd::atomic<bool> m_mix_mono = false;/.test(managerHpp) &&
    /AddSetting\("voice", "mix_mono", false,/.test(settingsCpp),
  "the capture device hands over two channels and only the mixer takes them away"
);

/* -------------------------------------------------------------------------- */
/* bitrate                                                                    */
/* -------------------------------------------------------------------------- */

console.log("\nbitrate");

ok(
  "the default bitrate is the 512 kbps ceiling",
  /AddSetting\("voice", "bitrate", 512000,/.test(settingsCpp),
  "48 kHz stereo in 20 ms frames tops out at 512 kbps, and the default was 64"
);
ok(
  "the setting is applied at startup",
  /m_audio\.SetBitrate\(GetSettings\(\)\.Bitrate\)/.test(abaddonCpp),
  "a documented key that nothing reads is a key that does nothing"
);
ok(
  "the slider can reach it",
  /MAX_BITRATE = 512000\.0;/.test(voiceWindowCpp),
  "the slider stopped at 128000, so the UI could not ask for what the encoder allows"
);
ok(
  "the encoder bitrate survives a coding-mode change",
  /\bm_bitrate\b/.test(managerHpp) && /OPUS_SET_BITRATE\(m_bitrate\.load\(\)\)/.test(managerCpp),
  "reading the old bitrate back out of a destroyed encoder was the previous attempt"
);

/* -------------------------------------------------------------------------- */
/* filtering                                                                  */
/* -------------------------------------------------------------------------- */

console.log("\nfiltering");

ok(
  "there is a filterless VAD method",
  /enum class VADMethod \{[\s\S]{0,300}?\bNone,/.test(managerHpp),
  "with only Gate and RNNoise the client could not be asked to pass everything"
);
ok(
  "none is what the client starts with",
  /VADMethod m_vad_method = VADMethod::None;/.test(managerHpp),
  "an uninitialized enum is not a default, it is whatever was on the stack"
);
ok(
  "the frame path handles it",
  /case VADMethod::None:\s*\r?\n\s*break;/.test(managerCpp),
  "a method with no case falls through to dropping frames"
);
ok(
  "the default setting is none",
  /AddSetting\("voice", "vad", "none"s,/.test(settingsCpp),
  "gate and rnnoise both drop whole frames, and a dropped frame is missing speech"
);
ok(
  "none can be selected by name",
  /method == "none"/.test(managerCpp),
  "the parser only knew gate and rnnoise"
);
ok(
  "the denoiser has its own switch and it is off",
  /AddSetting\("voice", "noise_suppression", false,/.test(settingsCpp) &&
    /m_audio\.SetSuppressNoise\(GetSettings\(\)\.NoiseSuppression\)/.test(abaddonCpp),
  "noise suppression used to follow the VAD method around with no separate way to turn it off"
);

// The voice window built its own choice list and did not know the word "none",
// so set_active_id failed, fell through to rnnoise, and the signal that failure
// fired wrote rnnoise back into the settings file - one open of the window undid
// the filterless default.
const voiceWindowSrc = read("src/windows/voice/voicewindow.cpp");
ok(
  "the voice window offers none and selects it",
  /m_vad_combo\.append\("none", "None"\)/.test(voiceWindowSrc) &&
    /m_vad_combo\.set_active_id\("none"\)/.test(voiceWindowSrc),
  "a combo without the saved id falls back to whatever it lists last"
);
ok(
  "the voice window handles none in both switches",
  (voiceWindowSrc.match(/case AudioManager::VADMethod::None:/g) ?? []).length === 3,
  "three switches read the VAD method: the tick, the meter and the threshold"
);
ok(
  "the mix and denoise boxes are settings, not session state",
  /settings\.MixMono = m_mix_mono\.get_active\(\)/.test(voiceWindowSrc) &&
    /settings\.NoiseSuppression = m_noise_suppression\.get_active\(\)/.test(voiceWindowSrc),
  "a checkbox that forgets on the next launch is indistinguishable from one that does nothing"
);

/* -------------------------------------------------------------------------- */
/* deafen                                                                     */
/* -------------------------------------------------------------------------- */

console.log("\ndeafen");

// Deafen switched playback and nothing else, so the microphone kept sending the
// room while the client reported itself deafened.
const captureState = abaddonCpp.match(/void Abaddon::ApplyVoiceCaptureState\(\) \{[\s\S]*?\n\}/);
ok(
  "deafen closes the microphone as well as the speakers",
  captureState !== null && /SetCapture\(!m_voice_muted && !m_voice_deafened\)/.test(captureState[0]),
  "playback was the only half that was ever switched"
);
ok(
  "the deafen handler reaches it",
  /signal_deafen\(\)\.connect\(\[this\]\(bool is_deaf\) \{[\s\S]{0,600}?ApplyVoiceCaptureState\(\);/.test(abaddonCpp),
  "a helper nothing calls is not a fix"
);
ok(
  "the mute handler reaches it too",
  /signal_mute\(\)\.connect\(\[this\]\(bool is_mute\) \{[\s\S]{0,300}?ApplyVoiceCaptureState\(\);/.test(abaddonCpp),
  "unmuting while deafened would otherwise reopen the microphone"
);
ok(
  "both switches are held outside the window",
  /\bbool m_voice_muted = false;/.test(abaddonHpp) && /\bbool m_voice_deafened = false;/.test(abaddonHpp),
  "the voice window is destroyed on every disconnect and would forget them"
);
ok(
  "the gateway payload says deafen means muted",
  /msg\.SelfMute = m_mute_requested \|\| m_deaf_requested;/.test(discordCpp),
  "self_deaf with self_mute false tells the other end the microphone is still open"
);
ok(
  "a fresh connection re-applies the state",
  /StartCaptureDevice\(\);[\s\S]{0,200}?ApplyVoiceCaptureState\(\);/.test(abaddonCpp),
  "reconnecting while muted must not open the capture device"
);

/* -------------------------------------------------------------------------- */
/* ghost mode                                                                 */
/* -------------------------------------------------------------------------- */

console.log("\nghost mode");

ok(
  "ghost mode has a menu item",
  /Gtk::CheckMenuItem m_menu_discord_ghost_mode;/.test(mainWindowHpp) && /m_menu_discord_ghost_mode\.set_label\(/.test(mainWindowCpp),
  "the setting existed and the only way in was editing the ini by hand"
);
ok(
  "the menu item starts from the setting",
  /m_menu_discord_ghost_mode\.set_active\(Abaddon::Get\(\)\.GetSettings\(\)\.GhostMode\)/.test(mainWindowCpp),
  "a checkbox that shows the wrong state is worse than no checkbox"
);
ok(
  "toggling it writes through",
  /m_menu_discord_ghost_mode\.signal_toggled\(\)\.connect[\s\S]{0,400}?Abaddon::Get\(\)\.SaveSettings\(\);/.test(mainWindowCpp),
  "a switch that only lives until the next launch is not a switch"
);

/* -------------------------------------------------------------------------- */
/* icons                                                                      */
/* -------------------------------------------------------------------------- */

console.log("\nicons");

// The cache builds its own CURL handles. Without the CA bundle they verified
// against a prefix that does not exist on a copied install, every download failed
// the handshake, and the empty file was then renamed into place and treated as a
// cache hit - 76 files, 0 bytes, every avatar a placeholder.
ok(
  "the image cache points at the bundled CA file",
  /http::CABundlePath\(\)/.test(fileCacheCpp) && /CURLOPT_CAINFO/.test(fileCacheCpp),
  "http::request set it and the cache never did"
);
ok(
  "the CA path is reachable from outside http.cpp",
  /const std::string &CABundlePath\(\);/.test(httpHpp),
  "an anonymous-namespace helper cannot be used by the file cache"
);
ok(
  "a failed download is not dressed up as a cache hit",
  /msg->data\.result/.test(fileCacheCpp) && /image download failed/.test(fileCacheCpp),
  "renaming a half-written file into place poisons the cache for the rest of the session"
);
ok(
  "the write callback is named explicitly",
  /CURLOPT_WRITEFUNCTION, fwrite/.test(fileCacheCpp),
  "the implicit default is a behaviour nobody wrote down"
);

/* -------------------------------------------------------------------------- */
/* the edits stayed edits                                                     */
/* -------------------------------------------------------------------------- */

console.log("\nedit integrity");

for (const [name, source] of [
  ["src/audio/manager.cpp", managerCpp],
  ["src/audio/manager.hpp", managerHpp],
  ["src/abaddon.cpp", abaddonCpp],
  ["src/filecache.cpp", fileCacheCpp],
  ["src/windows/mainwindow.cpp", mainWindowCpp],
  ["src/settings.cpp", settingsCpp],
]) {
  const open = (source.match(/\{/g) ?? []).length;
  const close = (source.match(/\}/g) ?? []).length;
  ok(`${name} has balanced braces`, open === close, `open=${open} close=${close}`);
}

console.log("");
console.log(`  checks: ${checks}   failures: ${failures}`);
process.exit(failures === 0 ? 0 : 1);

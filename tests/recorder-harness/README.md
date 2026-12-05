# Recorder harness

Compiles the real `src/audio/recorder.cpp` and parses the WAV files it writes.

```powershell
pwsh tests/recorder-harness/build.ps1
```

```
compiler   ...\VC\bin
includes   4 dirs
libs       2 dirs
filesystem std::experimental (shim generated)

== compile
  ok   compiled clean at /W4 /permissive-, zero warnings

== run
== verify (python stdlib wave module)
...
  checks: 71   failures: 0
```

## Why this exists

`tests/recording.test.mjs` reads the source and checks the wiring. It cannot
check whether the bytes on disk are a WAV file, because it never runs anything.
This harness closes that gap: it builds the recorder and hands the output to
Python's `wave` module, which shares no code with the C++ that produced it.

## What it actually proves

| Claim | How it is measured |
| --- | --- |
| the header is a canonical 44-byte PCM WAV | all 13 fields read back at their offsets |
| 48 kHz, stereo, 16-bit | the `wave` module agrees, and the byte rate is 192000 |
| the length fields are patched on stop | `RIFF size == file - 8` and `data size == frames * 4` |
| the drain is complete | 100 callbacks of 480 frames produce exactly 48000 frames |
| the destructor stops cleanly | a file left by a scope exit is still valid |
| clipping clamps, never wraps | 16 frames at 2.5 read back as 32767, not as noise |
| the signal is not mangled | left/right reproduce the input tone within 1 LSB |
| a path in the label is not a path | `../../etc/passwd` becomes `-------etc-passwd--` |
| two calls in one second do not collide | the second gets a `-1` suffix |
| an unusable folder leaves recording off | `Start` returns false and nothing is created |
| an empty recording is still valid | a header-only file with `riff size 36` |
| every frame is accounted for | `written + dropped == pushed` over 30 s of audio |

## What it does not prove

- **That Abaddon builds.** This harness compiles one translation unit against
  the STL. GTK, miniaudio, opus and libdave are not involved. Abaddon still
  needs MSYS2 or a full VS C++ workload.
- **That a real call sounds right.** The tones here are generated in the
  harness. Nothing touched Discord.
- **That the disk-drop path runs.** On this machine the writer kept up with
  30 seconds of audio pushed as fast as possible, so zero frames were dropped.
  The invariant `written + dropped == pushed` is what gets checked instead; the
  drop path itself only executes when a disk actually stalls.

## Requirements

A C++ compiler that can find the STL, and Python. Nothing else. The script
locates `cl.exe` by scanning the usual install roots and probing for
`<vector>` — a VS install can have `cl.exe` on disk with the C++ workload
missing, and the probe is what catches that instead of a link error later.

Two headers the repository cannot supply are generated into a throwaway folder:

- `spdlog/spdlog.h` — a stub, because spdlog is a submodule and the submodules
  are empty in a plain checkout. The recorder only calls `info` and `error`
  with a format string and one argument, so the stub swallows both.
- `filesystem` — only on toolsets older than VS2019, where `std::filesystem`
  existed as `std::experimental::filesystem`. The shim aliases the namespace
  and includes the real header by absolute path.

Neither touches `src/`. The build folder is deleted on success unless `-Keep`
is passed.

## Files

| File | What it is |
| --- | --- |
| `build.ps1` | finds the toolchain, generates the shims, compiles, runs, verifies |
| `main.cpp` | eight scenarios against `VoiceRecorder`, printing machine-readable lines |
| `verify.py` | parses `build/out/*.wav` with the stdlib and checks the invariants |

`-CompileOnly` stops after the build, which is the useful mode when only the
compiler is in question.

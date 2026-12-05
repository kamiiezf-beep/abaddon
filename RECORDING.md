# Call recording

Every voice call written to a WAV file as it happens.

```ini
[voice]
record=true
recordings_dir=
```

That is the whole interface. There is no switch in a settings dialog because
Abaddon does not have a settings dialog — the config file is the settings UI,
and everything in the README's settings tables is set there.

Default is `false`: an existing config behaves exactly as before until it asks
for the change.

## What the file is

```
48,000 Hz
stereo
16-bit PCM
canonical 44-byte WAV header
```

That is exactly what Opus decodes into, so nothing is resampled, nothing is
re-encoded, and nothing is lossy on the way to disk.

The tap sits on the mixed playback stream — the sum of every participant you
are not locally muting, before your volume sliders are applied. So the file is
the call, not the call as you happened to be listening to it.

## Where it goes

`recordings_dir` empty means:

```
Windows:  %LOCALAPPDATA%\abaddon\recordings\abaddon-voice-<channel id>-<YYYYmmdd-HHMMSS>.wav
Linux:    ~/.cache/abaddon/recordings/abaddon-voice-<channel id>-<YYYYmmdd-HHMMSS>.wav
```

The per-user folder, not the program folder, because the program folder is
read-only for a normal user when Abaddon lives in Program Files.

Windows needs its own line there. `Platform::FindStateCacheFolder()` returns
`"."` on Windows — the folder the exe was launched from — and `"."` is exactly
the program folder this is trying to avoid. It is correct on Linux and macOS, so
`RecordingDirectory()` reads `%LOCALAPPDATA%` directly on Windows and falls back
to the state folder everywhere else.

Names never collide: a second call in the same second gets a `-1` suffix instead
of truncating the first.

## Why it cannot drop or stutter the voice stream

This is the only part of the feature that needed design.

```
audio callback  ->  Push()  ->  ring (2 MB, lock-free)  ->  writer thread  ->  disk
```

- `Push()` runs inside the miniaudio playback callback. It allocates nothing,
  locks nothing, writes nothing, and does not touch the file. It converts into a
  preallocated ring and returns.
- The writer thread owns the file. It drains the ring in 4096-frame chunks and
  does the `write()` off the audio thread.
- The ring holds 2^18 frames, about 5.5 seconds at 48 kHz. If the disk stalls
  long enough to fill it, incoming frames are dropped and counted, and the drop
  count goes to the log when the file closes. The stream keeps running. A gap in
  the recording is recoverable; a gap in the voice stream is not.
- When recording is off, the callback costs one atomic load.

## Failure behaviour

| Situation | Result |
| --- | --- |
| folder cannot be created | recording stays off, one error in the log, voice unaffected |
| file cannot be opened | same |
| disk fills mid-call | write fails, the file is marked full, the header still gets patched so the file opens |
| 4 GiB reached (about 6.2 hours) | appending stops, the file stays valid and playable |
| disconnect | the ring is drained, the header is patched with the real length, the thread is joined |
| app closed mid-call | the destructor stops the recorder the same way, so the file is still valid |

### The 4 GiB ceiling

A RIFF file cannot describe more than 4 GiB: both the chunk size and the data
size are 32-bit. Stereo 48 kHz 16-bit is 192,000 bytes per second, so the ceiling
is about 6.2 hours.

`MaxDataBytes` is `0xFFFFFFFF - 44`, not `0xFFFFFFFF`. That is deliberately
conservative: the RIFF chunk size is `36 + data`, so keeping `data` at
`0xFFFFFFFF - 44` leaves the field at `0xFFFFFFFF - 8` and it can never wrap.

The guard sits where the bytes are about to be written, not where they are
queued, so `m_data_bytes` only ever counts what actually reached the file. When
the next chunk would cross the line the recorder marks itself full, drops the
backlog and counts it in the drop total — every frame that went in is either in
the file or in the count, never silently missing. The header patch clamps to the
same constant, which makes it a no-op in practice and a backstop if the guard is
ever moved.

### The ring is not freed on stop

`Stop()` joins the writer and patches the header, but leaves the 1 MiB ring
allocated. `Push()` runs in the audio callback and can still be inside its copy
loop when the join returns, so freeing the buffer there would hand a live write
to the allocator. Leaving it also means a second call reuses the same block
instead of allocating during `Start()`. The harness records twice on one object
and checks the second file does not inherit the first one's length.

## Verifying it

```powershell
node tests\recording.test.mjs
```

79 static checks: the setting is registered once and ships off, every field of
the WAV header is written at the right offset, the audio callback contains no
file access, no allocation and no extra lock, `Push` is realtime-safe, the ring
is a power of two with a release/acquire handshake, the writer is joined before
the header is patched, and start/stop hang off the voice connection.

Those checks read the source. They prove the wiring and nothing about the bytes
on disk. For that:

```powershell
pwsh tests\recorder-harness\build.ps1
```

That compiles the real `src/audio/recorder.cpp` against the STL — no GTK, no
miniaudio, no opus, no spdlog beyond a two-method stub — runs nine scenarios,
and hands the resulting files to Python's `wave` module. 83 checks, including
that a one-second cadence produces exactly 48000 frames, that 16 frames pushed
at 2.5 come back as full scale rather than noise, that a destructor leaves a
valid file, that one object records twice without the second file inheriting the
first one's length, and that `written + dropped == pushed` over 30 seconds of
audio. See [tests/recorder-harness/README.md](tests/recorder-harness/README.md).

What still needs a real build and a real call: that Abaddon compiles as a whole,
and that a recorded conversation sounds right.

## Confirming a recording is really 48 kHz stereo

```powershell
$fs = [System.IO.File]::OpenRead("path\to\recording.wav")
$b = New-Object byte[] 44
$fs.Read($b, 0, 44) | Out-Null
$fs.Close()
[Text.Encoding]::ASCII.GetString($b, 0, 4)     # RIFF
[Text.Encoding]::ASCII.GetString($b, 8, 4)     # WAVE
[BitConverter]::ToUInt16($b, 22)               # 2   channels
[BitConverter]::ToUInt32($b, 24)               # 48000
[BitConverter]::ToUInt16($b, 34)               # 16  bits
[BitConverter]::ToUInt32($b, 40) / 192000      # seconds
```

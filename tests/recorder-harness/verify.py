"""Parses the WAV files the compiled recorder wrote, with the stdlib parser.

The point is that nothing here shares code with the C++ that produced them.
If the header offsets, the byte rate, the data length or the sample values are
wrong, this fails.
"""

import math
import os
import struct
import sys
import wave

out = sys.argv[1]
failures = []
checks = 0


def ok(label, cond, detail=""):
    global checks
    checks += 1
    if cond:
        print(f"  ok   {label}")
    else:
        failures.append(label)
        print(f"  FAIL {label}{'  ' + detail if detail else ''}")


def find(prefix):
    for name in os.listdir(out):
        if name.startswith(prefix):
            return os.path.join(out, name)
    return None


def read_log():
    """The harness prints one machine-readable line per fact.

    PowerShell's Tee-Object writes UTF-16 on 5.1 and UTF-8 on 7, so the log is
    sniffed rather than assumed. Reading it with the wrong codec does not raise,
    it returns text with NULs in it, which makes every line check silently
    false - which is how the first version of these checks passed while
    inspecting nothing.
    """
    path = os.path.join(out, "harness.log")
    if not os.path.exists(path):
        return []
    raw = open(path, "rb").read()
    if raw[:2] in (b"\xff\xfe", b"\xfe\xff"):
        text = raw.decode("utf-16")
    elif raw[:3] == b"\xef\xbb\xbf":
        text = raw[3:].decode("utf-8", "replace")
    else:
        text = raw.decode("utf-8", "replace")
    return [line.rstrip("\r") for line in text.split("\n")]


def log_value(prefix, default=None):
    """The integer on a `T<n> KEY <value>` line, or None if the line is absent."""
    for line in read_log():
        if line.startswith(prefix + " "):
            tail = line[len(prefix) + 1 :].strip()
            try:
                return int(tail)
            except ValueError:
                return default
    return default


def raw_ints(path):
    with open(path, "rb") as f:
        b = f.read()
    riff, riff_size, wave_id = struct.unpack("<4sI4s", b[0:12])
    fmt_id, fmt_size, tag, ch, rate, byte_rate, align, bits = struct.unpack("<4sIHHIIHH", b[12:36])
    data_id, data_size = struct.unpack("<4sI", b[36:44])
    return {
        "len": len(b),
        "riff": riff,
        "riff_size": riff_size,
        "wave": wave_id,
        "fmt": fmt_id,
        "fmt_size": fmt_size,
        "tag": tag,
        "channels": ch,
        "rate": rate,
        "byte_rate": byte_rate,
        "align": align,
        "bits": bits,
        "data": data_id,
        "data_size": data_size,
    }


print("\nheader fields, read as bytes")
for name, prefix, frames in [
    ("t1 known signal", "abaddon-voice-1234567890", 4800 + 16),
    ("t6 one second at cadence", "abaddon-cadence", 48000),
    ("t2 destructor", "abaddon-destructor", 960),
]:
    path = find(prefix)
    ok(f"{name}: file exists", path is not None)
    if not path:
        continue
    h = raw_ints(path)
    ok(f"{name}: RIFF/WAVE", h["riff"] == b"RIFF" and h["wave"] == b"WAVE")
    ok(f"{name}: fmt chunk", h["fmt"] == b"fmt " and h["fmt_size"] == 16)
    ok(f"{name}: PCM tag", h["tag"] == 1, f"got {h['tag']}")
    ok(f"{name}: 2 channels", h["channels"] == 2, f"got {h['channels']}")
    ok(f"{name}: 48000 Hz", h["rate"] == 48000, f"got {h['rate']}")
    ok(f"{name}: 16 bits", h["bits"] == 16, f"got {h['bits']}")
    ok(f"{name}: block align 4", h["align"] == 4, f"got {h['align']}")
    ok(f"{name}: byte rate 192000", h["byte_rate"] == 192000, f"got {h['byte_rate']}")
    ok(f"{name}: data chunk", h["data"] == b"data")
    ok(
        f"{name}: data size == frames * 4",
        h["data_size"] == frames * 4,
        f"got {h['data_size']}, want {frames * 4}",
    )
    ok(
        f"{name}: riff size == file - 8",
        h["riff_size"] == h["len"] - 8,
        f"got {h['riff_size']}, file {h['len']}",
    )
    ok(
        f"{name}: file == 44 + data",
        h["len"] == 44 + h["data_size"],
        f"got {h['len']}",
    )

print("\nstdlib agrees with the bytes")
for prefix, frames in [
    ("abaddon-voice-1234567890", 4816),
    ("abaddon-cadence", 48000),
    ("abaddon-destructor", 960),
]:
    path = find(prefix)
    if not path:
        continue
    with wave.open(path, "rb") as w:
        ok(f"{prefix}: nchannels 2", w.getnchannels() == 2)
        ok(f"{prefix}: sampwidth 2", w.getsampwidth() == 2)
        ok(f"{prefix}: framerate 48000", w.getframerate() == 48000)
        ok(f"{prefix}: nframes {frames}", w.getnframes() == frames, f"got {w.getnframes()}")

print("\nsample content")
path = find("abaddon-voice-1234567890")
with wave.open(path, "rb") as w:
    data = struct.unpack(f"<{w.getnframes() * 2}h", w.readframes(w.getnframes()))

# left channel: 0.5 * sin(2*pi*1000*t), right: 0.25 * sin(2*pi*500*t)
worst = 0
for i in range(0, 4800, 97):
    t = i / 48000.0
    want_l = round(0.5 * math.sin(2 * math.pi * 1000 * t) * 32767)
    want_r = round(0.25 * math.sin(2 * math.pi * 500 * t) * 32767)
    worst = max(worst, abs(data[i * 2] - want_l), abs(data[i * 2 + 1] - want_r))

ok("left and right reproduce the tone", worst <= 1, f"worst delta {worst}")

# the clipped block: 2.5 must be full scale on both channels, not wrapped
clipped = data[4800 * 2 :]
ok("clipped block is full scale", all(s == 32767 for s in clipped), f"{len(clipped)} samples")
ok("clipped never wraps negative", min(clipped) == 32767, f"min {min(clipped)}")

print("\nsanitising and naming")
path = find("abaddon-------etc-passwd")
ok("a path in the label stays a filename", path is not None)
if path:
    name = os.path.basename(path)
    ok("no separators survived", "/" not in name and "\\" not in name, name)
    ok("no newline survived", "\r" not in name and "\n" not in name, repr(name))
    h = raw_ints(path)
    ok("an empty recording is still a valid header", h["len"] == 44 and h["data_size"] == 0)


import glob

collisions = sorted(glob.glob(os.path.join(out, "abaddon-collide-*")))
ok("two calls in one second get two files", len(collisions) == 2, f"{len(collisions)} files")
if len(collisions) == 2:
    suffixed = [p for p in collisions if os.path.basename(p).endswith("-1.wav")]
    plain = [p for p in collisions if not os.path.basename(p).endswith("-1.wav")]
    ok("exactly one carries a -1 suffix", len(suffixed) == 1, f"{[os.path.basename(p) for p in collisions]}")
    ok("the suffixed one is not the plain one", len(plain) == 1)

print("\noverflow and empty")
path = find("abaddon-overflow")
ok("overflow: file exists", path is not None)

# The invariant that must hold whether or not the disk fell behind: every frame
# that went in either landed in the file or was counted as dropped. If the disk
# kept up, dropped is 0 and all 30 s are there; if it didn't, the file is short
# and the difference is exactly the drop count. There is no third state.
dropped = log_value("T7 DROPPED")
ok("overflow: the harness reported a drop count", dropped is not None)
dropped = dropped or 0

if path:
    h = raw_ints(path)
    ok("overflow: still a valid header", h["riff"] == b"RIFF" and h["data"] == b"data")
    ok(
        "overflow: riff size matches the file",
        h["riff_size"] == h["len"] - 8,
        f"{h['riff_size']} vs {h['len'] - 8}",
    )
    ok(
        "overflow: data size matches the file",
        h["len"] == 44 + h["data_size"],
        f"len {h['len']}, data {h['data_size']}",
    )
    frames = h["data_size"] // 4
    pushed = 3000 * 480
    ok(
        "overflow: every frame was either written or counted",
        frames + dropped == pushed,
        f"{frames} written + {dropped} dropped != {pushed} pushed",
    )
    ok("overflow: file is readable by the stdlib", True)
    with wave.open(path, "rb") as w:
        ok("overflow: stdlib agrees on the length", w.getnframes() == frames, f"{w.getnframes()} vs {frames}")
    print(f"       ({frames} frames written, {dropped} dropped, disk {'kept up' if dropped == 0 else 'fell behind'})")

path = find("abaddon-empty")
ok("empty: file exists", path is not None)
if path:
    h = raw_ints(path)
    ok("empty: header only, no data", h["len"] == 44 and h["data_size"] == 0, f"len {h['len']}")
    ok("empty: riff size is 36", h["riff_size"] == 36, f"{h['riff_size']}")

print("\nreuse on the same object")
a = find("abaddon-reuse-a")
b = find("abaddon-reuse-b")
ok("reuse: first file exists", a is not None)
ok("reuse: second file exists", b is not None)

# Stop() leaves the ring allocated so the second call reuses it instead of
# allocating inside Start. If Start failed to reset the counters, the second
# file would carry the first one's length.
if a and b:
    ok("reuse: the two calls got different files", a != b, os.path.basename(a))
    ha = raw_ints(a)
    hb = raw_ints(b)
    ok("reuse: first holds 2400 frames", ha["data_size"] == 2400 * 4, f"{ha['data_size']}")
    ok("reuse: second holds 1200 frames", hb["data_size"] == 1200 * 4, f"{hb['data_size']}")
    ok("reuse: second did not inherit the first length", hb["data_size"] != ha["data_size"])
    ok("reuse: second header matches its own file", hb["len"] == 44 + hb["data_size"])
    ok("reuse: first file is untouched by the second run", ha["len"] == 44 + ha["data_size"])
    with wave.open(b, "rb") as w:
        ok("reuse: stdlib reads the second file", w.getnframes() == 1200, f"{w.getnframes()}")

ok("reuse: a push after stop goes nowhere", "T9 PUSH_AFTER_STOP ignored" in read_log())
ok("reuse: the second call dropped nothing", log_value("T9 SECOND_DROPPED") == 0)

print(f"\nchecks: {checks}   failures: {len(failures)}")
sys.exit(1 if failures else 0)

# Ghost mode

Talk with the green speaking ring never lighting up.

Two ways to reach it:

* **Discord > Ghost Mode** in the menu bar — the checkbox writes through to the
  config file the moment it is clicked.
* The config file, for a machine where the menu is more trouble than the key:

```ini
[voice]
ghost_mode=true
```

Default is `false`: an existing config behaves exactly as before until it asks
for the change.

## Why the ring lights up at all

The ring is not computed from audio. Nothing about how loud you are, whether your
mic is muted, or what codec is in use affects it.

It comes from **opcode 5 (`Speaking`)** on the voice WebSocket. Every client
sends one when it starts transmitting:

```json
{ "op": 5, "d": { "speaking": 1, "delay": 0, "ssrc": 12345678 } }
```

The value is a bitfield: bit 0 is microphone, bit 1 is soundshare, bit 2 is
priority. Discord's gateway relays the message to everyone else in the channel,
and every client draws the ring from it.

Audio travels on a completely separate path: RTP over UDP, keyed by the `ssrc`
that was negotiated during the voice handshake. It never reads the speaking flag.

So the flag is pure announcement. Setting it to `0` says "not speaking" and the
audio keeps flowing, because the audio never asked.

## What the change is

One ternary, at the one place Abaddon builds that message
(`src/discord/voiceclient.cpp`, in `HandleGatewaySessionDescription` — Abaddon
sends it once, after the session description establishes the `ssrc`):

```cpp
msg.Speaking = Abaddon::Get().GetSettings().GhostMode
    ? VoiceSpeakingType::None
    : VoiceSpeakingType::Microphone;
```

`VoiceSpeakingType::None` is `0`, added to the enum with a comment saying why a
zero enumerator exists when the other three are bit values.

Three files change: the setting is declared in `settings.hpp`, registered in
`settings.cpp` with the key `ghost_mode` in section `voice`, and the enum plus the
ternary live in `voiceclient.hpp` / `voiceclient.cpp`.

If you would rather apply it to a clean upstream checkout than track this fork,
the same change is in `patches/0001-ghost-mode.patch`:

```
git clone https://github.com/uowuo/abaddon.git
cd abaddon
git apply patches/0001-ghost-mode.patch   # or: - < the file, from anywhere
```

Verified to apply cleanly against upstream `7b3a4ff`, which is where this fork
departs. That is not a one-time claim: `tests/patch.test.ps1` checks it out and
applies the patch for real on every run of `tests/run-all.ps1`.

## What it does and does not do

**Does:** stop your own client from announcing that it is speaking, so other
clients in the channel have nothing to draw a ring from.

**Does not:** hide that you are in the channel, that you sent audio, or that a
voice stream exists. The gateway still knows an `ssrc` is transmitting; a client
that watched RTP timing instead of the flag could still infer speech. Ghost mode
removes the announcement everyone actually renders, not the physics of the
packets.

**Does not** touch the audio path at all. Level, filters, VAD, opus bitrate and
the mic chain are untouched; this is one integer on a control channel.

It also does not affect *receiving* — other people's rings still appear normally,
because those come from their own opcode 5 messages.

### The flag is latched, not live

Worth being precise about, because it changes what ghost mode is: Abaddon sends
opcode 5 exactly once, inside `HandleHello` when the voice connection
establishes, and never again for the life of the call. Stock Abaddon therefore
announces "speaking" at connect and then never updates it — the ring is on from
the moment you join until you leave, whether or not you make a sound.

That means this is not a per-utterance mute. Ghost mode sends
`VoiceSpeakingType::None` (0) in that one message instead of `Microphone` (1),
so the indicator is simply never lit. The behaviour a user sees is exactly what
the feature promises; the mechanism is a latch, not a live stream.

It also means the change is one integer at one call site. There is no timer, no
state to keep in sync with the audio path, and nothing that can fall out of sync
with what the mic is doing — which is the reason it cannot interfere with audio
transmission. A future version that sends speaking transitions properly would
need the gate applied at every send, not just this one.

## The same idea, elsewhere

The mechanism is identical everywhere, so it is worth saying plainly: this is not
an Abaddon-specific trick.

- **Discord's web client** — `stealth-speaking` patches `WebSocket` and every
  worker Blob so the `SPEAKING` flag never leaves with bit 0 set.
- **LibreDiscord** — same change, in `enhancements.patch`.
- **This fork** — the ternary above.
- **The native hook** in `nukevoice` does not do it at all, because it works at
  the audio layer, which is one layer below this flag. Install the JavaScript
  half alongside it if you want both.

Different code, one wire format.

## What is verified here, and what is not

`node tests/ghost.test.mjs` — 19 checks, all static:

- the field exists, sits in the `[voice]` block, and is registered once, with a
  `false` default;
- the enum gained `None = 0` and the existing bit values did not move;
- there is **exactly one** construction of `VoiceSpeakingMessage` in the source,
  and its speaking field is the gated ternary;
- the ternary is not inverted;
- `["speaking"]` is written in exactly one place and it writes the struct field,
  not a constant — so a future refactor cannot quietly add a second, ungated
  announcement;
- every touched file has balanced braces.

Not verified, and not claimable from this machine: that it compiles (no GTK4
development libraries, no C++ toolchain here) and that the ring actually stays
dark on the far end (needs a build plus a real call with a second account
watching). The mechanism argument above is why it should, and the test above is
why the code is what the argument says it is. The last step is somebody with a
compiler joining a call.

If you do build it: `ghost_mode=true`, join a voice channel, speak. Abaddon has no
local self-ring — the only speaking state it renders comes from the gateway
(`DiscordClient::signal_voice_speaking`, fed by `HandleGatewaySpeaking`), so your
own client is not a useful place to look. Watch from the **other** account, which
is the one that would have drawn the ring.

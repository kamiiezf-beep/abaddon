# .redesign/tools

Two QA tools for the redesign, plus the fixtures one of them writes. Node 18 or
newer, ESM, no dependencies, nothing to install. Run each from the repo root
with one command.

```
node .redesign/tools/contrast.mjs
node .redesign/tools/fixtures.mjs
```

Both are read-only on app source. The only files they touch are the six
generated `.css` sheets in `themes/` (read, never written) and
`.redesign/fixtures/*.json`.

## contrast.mjs

Scores every palette against WCAG 2.1.

`themes/build.mjs` is read as text and the `THEMES` map is lifted out of it with
a brace scanner. It is not imported: the last statement in that module writes
six `.css` files, so importing it to measure it would rewrite generated source.

Gates:

- normal text 4.5:1 (WCAG 1.4.3)
- non-text UI and focus ring 3.0:1 (WCAG 1.4.11)

52 gated pairs per theme: `text body muted dim accent` on `bg panel raised
hover`, `danger success online idle dnd` on `bg panel`, `onAccent` on `accent`
and `accentHover`, the accent focus ring on all four surfaces, `border` on all
four surfaces, the scroll thumb on `bg` and `panel`, the destructive fill on the raised surface, and eight composite pairs
where the label sits on a tinted fill rather than a role.

The composites are the pairs a role-against-role table cannot see. A rule that
paints `rgba(accent, 0.14)` behind `accentSoft` shows neither colour: it shows
the blend. Scoring the role alone said a near-black label on a 35% accent wash
was fine at 1.9:1, so the tint is resolved to the colour it actually draws
before the ratio is taken. `themes/tests/tokens.test.mjs` fails if a rule paints
a label on a `tint()` that no `push_washed` call names.

The palette defines no `danger` or `success` role. Those two names are scored
through the roles that actually carry them: `dnd` paints
`.message-text.failed` and `.message-input.bad-input`, and `online` is the green
the client uses for a good state. The table prints the alias, for example
`danger (= dnd) on bg`, so nothing is hidden.

`borderSoft` (hairline divider) and `scrollHover` (thumb under the pointer) are
printed with their ratio but not gated. WCAG 1.4.11 covers boundaries needed to
identify a control; a divider and a hover state are not those.

```
node .redesign/tools/contrast.mjs --theme onyx
```

Exit 0 when every gated pair in scope passes, 1 when any fails, 2 on a usage or
parse error (unknown theme, missing role, a role that is not a hex colour).

Real output of one run, `node .redesign/tools/contrast.mjs --theme onyx`,
exit 1:

```
onyx - Onyx, true-black OLED with a champagne accent, the premium sheet
  kind pair                          fg       bg       need  ratio  verdict
  text text on bg                    #f2f2f5  #000000  4.5   18.79  PASS
  text text on panel                 #f2f2f5  #050506  4.5   18.23  PASS
  text text on raised                #f2f2f5  #0b0b0d  4.5   17.60  PASS
  text text on hover                 #f2f2f5  #121216  4.5   16.72  PASS
  text body on bg                    #c9c9d1  #000000  4.5   12.76  PASS
  text body on panel                 #c9c9d1  #050506  4.5   12.38  PASS
  text body on raised                #c9c9d1  #0b0b0d  4.5   11.95  PASS
  text body on hover                 #c9c9d1  #121216  4.5   11.35  PASS
  text muted on bg                   #8a8a94  #000000  4.5   6.14   PASS
  text muted on panel                #8a8a94  #050506  4.5   5.96   PASS
  text muted on raised               #8a8a94  #0b0b0d  4.5   5.75   PASS
  text muted on hover                #8a8a94  #121216  4.5   5.47   PASS
  text dim on bg                     #55555e  #000000  4.5   2.85   FAIL
  text dim on panel                  #55555e  #050506  4.5   2.76   FAIL
  text dim on raised                 #55555e  #0b0b0d  4.5   2.67   FAIL
  text dim on hover                  #55555e  #121216  4.5   2.53   FAIL
  text accent on bg                  #e8c87a  #000000  4.5   12.97  PASS
  text accent on panel               #e8c87a  #050506  4.5   12.59  PASS
  text accent on raised              #e8c87a  #0b0b0d  4.5   12.15  PASS
  text accent on hover               #e8c87a  #121216  4.5   11.54  PASS
  text danger (= dnd) on bg          #f87171  #000000  4.5   7.59   PASS
  text danger (= dnd) on panel       #f87171  #050506  4.5   7.37   PASS
  text success (= online) on bg      #4ade80  #000000  4.5   12.05  PASS
  text success (= online) on panel   #4ade80  #050506  4.5   11.69  PASS
  text online on bg                  #4ade80  #000000  4.5   12.05  PASS
  text online on panel               #4ade80  #050506  4.5   11.69  PASS
  text idle on bg                    #fbbf24  #000000  4.5   12.58  PASS
  text idle on panel                 #fbbf24  #050506  4.5   12.20  PASS
  text dnd on bg                     #f87171  #000000  4.5   7.59   PASS
  text dnd on panel                  #f87171  #050506  4.5   7.37   PASS
  text onAccent on accent            #14100a  #e8c87a  4.5   11.71  PASS
  text onAccent on accentHover       #14100a  #f4d794  4.5   13.53  PASS
  ui   accent ring on bg             #e8c87a  #000000  3.0   12.97  PASS
  ui   border on bg                  #1e1e22  #000000  3.0   1.26   FAIL
  ui   accent ring on panel          #e8c87a  #050506  3.0   12.59  PASS
  ui   border on panel               #1e1e22  #050506  3.0   1.23   FAIL
  ui   accent ring on raised         #e8c87a  #0b0b0d  3.0   12.15  PASS
  ui   border on raised              #1e1e22  #0b0b0d  3.0   1.18   FAIL
  ui   accent ring on hover          #e8c87a  #121216  3.0   11.54  PASS
  ui   border on hover               #1e1e22  #121216  3.0   1.12   FAIL
  ui   scroll on bg                  #232329  #000000  3.0   1.34   FAIL
  ui   scroll on panel               #232329  #050506  3.0   1.30   FAIL
  info borderSoft on bg              #141417  #000000  -     1.14   info
  info borderSoft on panel           #141417  #050506  -     1.11   info
  info scrollHover on bg             #33333b  #000000  -     1.68   info
  info scrollHover on panel          #33333b  #050506  -     1.63   info
  -> 52 gated pairs, 10 failed

theme onyx, 52 gated pairs, 10 failed
```

Every theme, one run each, summary line as printed:

```
theme slate, 52 gated pairs, 16 failed
theme abyss, 52 gated pairs, 10 failed
theme nord, 52 gated pairs, 26 failed
theme mocha, 52 gated pairs, 11 failed
theme gruvbox, 52 gated pairs, 13 failed
theme onyx, 52 gated pairs, 10 failed
```

The full run, no `--theme`, totals `6 themes, 312 gated pairs, 86 failed`.

Limitation: it scores the palette map, not painted pixels, so a rule that
overrides a role's colour in CSS, a tint, or an opacity is not composited and
the table proves the tokens are readable, not the screen.

## fixtures.mjs

Writes eleven fictional fixtures to `.redesign/fixtures/`. One fixed seed, one
fixed clock (`2026-01-01T00:00:00.000Z`), ids from a fixed base. Two runs are
byte-identical, which the sha256 column below shows and which `git status` on a
second run will also show as no change.

Coverage, one file each:

- `long-name.json` - display name of 99 characters
- `cjk-name.json` - CJK names, one with no break opportunity
- `rtl-name.json` - Arabic and Hebrew names, plus one mixed-direction line
- `emoji-name.json` - emoji-only names, including a ZWJ sequence with a skin tone
- `reply.json` - a message with a reply whose original is present
- `reply-missing.json` - a reply whose original is gone, `available: false`
- `unread.json` - nine messages, new-messages divider at index 6
- `mentions.json` - two users, one role, one channel, one `everyone: false`
- `attachments.json` - image, archive and ogg voice message, plus a second image
- `channel-200.json` - 200 messages, long bodies, replies, one attachment band
- `members-40.json` - 40 members, 12 online / 10 idle / 8 dnd / 10 offline

Every file carries `fictional: true`, the seed, and the generator path. Every
name, handle and message body is invented in the generator. Nothing is taken
from an account, a guild or a conversation, per `RULES.md` section 8.

Real output of one run, `node .redesign/tools/fixtures.mjs`, exit 0:

```
.redesign/fixtures/long-name.json             1 message     1550 bytes    sha256:bb519bb4619f51d5
.redesign/fixtures/cjk-name.json              2 messages    2391 bytes    sha256:20e41544e895edaa
.redesign/fixtures/rtl-name.json              3 messages    2938 bytes    sha256:139a92f4511ddc8f
.redesign/fixtures/emoji-name.json            2 messages    2174 bytes    sha256:c0d71714b6aea8b5
.redesign/fixtures/reply.json                 2 messages    2536 bytes    sha256:457eedccffdc2b0b
.redesign/fixtures/reply-missing.json         1 message     1900 bytes    sha256:15fda05efcfd80be
.redesign/fixtures/unread.json                9 messages    7118 bytes    sha256:3f765acd983bf754
.redesign/fixtures/mentions.json              1 message     3561 bytes    sha256:60e069a604231e35
.redesign/fixtures/attachments.json           4 messages    4559 bytes    sha256:c41a43dd251a494f
.redesign/fixtures/channel-200.json           200 messages  129035 bytes  sha256:f37cd42b3651b7cd
.redesign/fixtures/members-40.json            40 members    12623 bytes   sha256:2ccacd1cd2721665

11 files, 170385 bytes, seed 1592634285, clock 2026-01-01T00:00:00.000Z
```

Each write is checked twice before it counts: the size on disk must equal the
byte length of the text, and a read-back must equal the text. A build that
throws, a write that fails and a short write are all reported, and any of them
exits 1 with the list of failures.

Schema, shared by every file so one loader can read all of them: `fixture`,
`description`, `fictional`, `generated_by`, `seed`, `generated_at`, `guild`,
`channel`, `members[]`, `messages[]`, and where it applies `unread`,
`mention_set`, `reply_target`, `message_count`, `display_name_length`,
`presence_tally`. A message carries `id`, `type`, `author`, `timestamp`,
`edited_timestamp`, `content`, `reply`, `attachments`, `mentions`, `reactions`,
`grouped_with_previous`.

Limitation: these are static documents, not protocol frames - the client has no
fixture loader yet, so they prove data coverage for a layout harness that must
be given them, not that the client renders them.

## What is not here

The screenshot probe, the runtime contrast probe and the performance harness
from the same order of work are not in this commit. Only these two tools and
their output are.

// Deterministic fictional fixtures for the layout and scroll tests.
//
//   node .redesign/tools/fixtures.mjs
//
// Writes .redesign/fixtures/*.json. Same seed, same bytes, every run: no clock
// is read, no random source is used, and the ids and timestamps come from the
// fixed counters below. Every name, handle and message body in the output is
// invented here. Nothing is copied from a real account, a real guild or a real
// conversation, per RULES.md section 8.
//
// No dependencies. Node 18+, ESM.

import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo_root = resolve(here, "..", "..");
const output_dir = join(repo_root, ".redesign", "fixtures");

/* ----- named values ----- */

const SEED = 0x5eed_abad; // fixed 32-bit seed. Changing it changes every file.

// 2026-01-01T00:00:00Z as epoch ms. Not the current time: a clock reading would
// make two runs differ, and the point of these fixtures is byte equality.
const CLOCK_BASE_MS = Date.UTC(2026, 0, 1, 0, 0, 0);

// Discord-shaped 64-bit ids as decimal strings. A fixed base plus an index keeps
// them sortable, unique and stable across runs.
const ID_BASE = 900000000000000000n;

// The order asks for these two sizes exactly. They are also the two numbers a
// scroll path and a roster layout regress on first.
const CHANNEL_MESSAGE_COUNT = 200;
const ROSTER_MEMBER_COUNT = 40;

// Presence buckets for the 40-member roster. Twelve plus ten plus eight plus ten
// is forty, and every state the client can draw appears.
const ROSTER_PRESENCE = { online: 12, idle: 10, dnd: 8, offline: 10 };

const PRESENCE_STATES = ["online", "idle", "dnd", "offline"];

/* ----- invented vocabulary -----
   Every word below is a made-up compound. None of it is a real handle, a real
   guild or a line from any conversation. */

const NAME_HEAD = [
  "Ash", "Bell", "Cinder", "Dusk", "Ember", "Fen", "Gale", "Hollow", "Iron",
  "Juniper", "Kelp", "Lantern", "Moss", "Nettle", "Oar", "Pike", "Quill",
  "Rook", "Sedge", "Tallow", "Umber", "Vale", "Wick", "Yarrow", "Zephyr",
];

const NAME_TAIL = [
  "grove", "mere", "wake", "fall", "harrow", "stead", "cairn", "weir",
  "hollow", "reach",
];

const MESSAGE_POOL = [
  "the lantern in the north corridor is out again",
  "moved the survey table under the window, the light is better there",
  "who has the key to the archive cabinet",
  "third pass on the ledger done, two rows still do not balance",
  "leaving the dock light on tonight, the tide turns at four",
  "found a box of unlabelled slides behind the press",
  "the kettle is on, come up when you can",
  "counted the crates twice, the number is thirteen both times",
  "does anyone still have the map from the summer survey",
  "the bell rope needs splicing before the weekend",
  "put the spare fuses in the drawer under the bench",
  "quiet night, nothing moved on the water",
  "the old clock is running fast again, about a minute a day",
  "printed the new labels, they are on the shelf by the door",
  "rain all week by the look of it",
  "the south stair is closed, use the back one",
  "left a note on the board about the delivery",
  "the shelf brackets held, checked them this morning",
  "someone has been reading the second volume, the ribbon moved",
  "logs from the first week are indexed now",
  "the lamp by the gate flickers when it is cold",
  "two of the crates are damp, keep them off the floor",
  "the roster on the wall is out of date, I will fix it",
  "found the missing key, it was in the coat pocket the whole time",
];

const LONG_POOL = [
  "For the record, the second survey ran from the low water mark to the old boundary stone and back, and every stake we set in the autumn was still standing, though two had lost their paint. " +
    "The ground between the third and fourth stake is softer than the map says and the wheelbarrow sank past the axle, so if we run the line again in the wet season it should go by the gravel track instead.",
  "Reading the ledger against the crates: the first column is the count as delivered, the second is the count after the second pass, and the third is what the shelf actually holds. " +
    "Where the first and third disagree the second one is wrong, not the shelf, and that happened four times this month, always on the same two rows.",
  "Note for whoever takes the night watch next: the light on the north corridor is on a timer that nobody has found, the archive cabinet sticks unless you lift the door slightly, and the kettle switch is worn enough that it needs holding for a second before it catches.",
];

const ATTACHMENT_IMAGE = {
  kind: "image",
  filename: "beacon-array.png",
  content_type: "image/png",
  size_bytes: 148_213,
  width: 1920,
  height: 1080,
  spoiler: false,
};

const ATTACHMENT_ARCHIVE = {
  kind: "archive",
  filename: "site-survey-notes.zip",
  content_type: "application/zip",
  size_bytes: 5_523_100,
  entry_count: 184,
  spoiler: false,
};

const ATTACHMENT_VOICE = {
  kind: "voice_message",
  filename: "voice-message.ogg",
  content_type: "audio/ogg",
  size_bytes: 41_287,
  duration_secs: 7.4,
  waveform: [
    12, 34, 51, 47, 29, 18, 40, 66, 88, 74, 55, 39, 62, 96, 120, 104, 78, 52,
    44, 61, 83, 71, 49, 31, 22, 45, 68, 92, 110, 87, 60, 37,
  ],
  spoiler: false,
};

/* ----- deterministic source ----- */

// mulberry32. One 32-bit state, integer maths only, same stream on every engine
// that has Math.imul.
function make_rng(seed) {
  let state = seed >>> 0;
  return function next_unit() {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = make_rng(SEED);

function pick(list) {
  const index = Math.floor(rng() * list.length);
  return list[index >= list.length ? list.length - 1 : index];
}

function random_between(min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function snowflake(index) {
  return (ID_BASE + BigInt(index)).toString();
}

function isots(offset_ms) {
  return new Date(CLOCK_BASE_MS + offset_ms).toISOString();
}

/* ----- shapes ----- */

function make_member(index, overrides) {
  const head = NAME_HEAD[index % NAME_HEAD.length];
  const tail = NAME_TAIL[(index * 7) % NAME_TAIL.length];
  const handle = `${head.toLowerCase()}${tail}`;
  const member = {
    id: snowflake(1_000 + index),
    username: handle,
    global_name: `${head}${tail[0].toUpperCase()}${tail.slice(1)}`,
    avatar_initial: head[0],
    avatar_accent: ["#7c5cff", "#35d0ba", "#f5a524", "#ff6161", "#a3be8c"][index % 5],
    presence: PRESENCE_STATES[index % PRESENCE_STATES.length],
    bot: false,
    roles: [snowflake(500 + (index % 4))],
  };
  return Object.assign(member, overrides ?? {});
}

function members(count) {
  const list = [];
  for (let index = 0; index < count; index += 1) {
    list.push(make_member(index));
  }
  return list;
}

function empty_mentions() {
  return { users: [], roles: [], channels: [], everyone: false };
}

function make_message(options) {
  const {
    index,
    author,
    content,
    offset_ms,
    reply = null,
    attachments = [],
    mentions = empty_mentions(),
    reactions = [],
    edited = false,
  } = options;
  return {
    id: snowflake(index),
    type: "default",
    author: { id: author.id, username: author.username, global_name: author.global_name, bot: author.bot },
    timestamp: isots(offset_ms),
    edited_timestamp: edited ? isots(offset_ms + 45_000) : null,
    content,
    reply,
    attachments,
    mentions,
    reactions,
    grouped_with_previous: false,
  };
}

function reply_to(original, available) {
  if (!available) {
    return {
      message_id: original.id,
      available: false,
      author_id: null,
      author_name: null,
      content_excerpt: null,
    };
  }
  const excerpt = original.content.length > 64 ? `${original.content.slice(0, 61)}...` : original.content;
  return {
    message_id: original.id,
    available: true,
    author_id: original.author.id,
    author_name: original.author.global_name,
    content_excerpt: excerpt,
  };
}

function envelope(fixture, description, body) {
  return {
    fixture,
    description,
    fictional: true,
    generated_by: ".redesign/tools/fixtures.mjs",
    seed: String(SEED),
    generated_at: isots(0),
    ...body,
  };
}

function channel_body(list, message_list, extra) {
  return {
    guild: { id: snowflake(2_000), name: "Tin Lantern Society", icon: null },
    channel: { id: snowflake(3_000), name: "night-watch", type: "guild_text", topic: "the long bench, after dark" },
    members: list,
    messages: message_list,
    ...extra,
  };
}

/* ----- fixture set ----- */

const roster = members(ROSTER_MEMBER_COUNT);

// 40 members, every presence state present. Counts match ROSTER_PRESENCE exactly:
// IDs are handed out in index order, so the buckets are assigned by walking the
// index and taking the state the bucket table says is due.
function build_roster() {
  const buckets = [];
  for (const state of PRESENCE_STATES) {
    for (let count = 0; count < ROSTER_PRESENCE[state]; count += 1) {
      buckets.push(state);
    }
  }
  const list = roster.map((member, index) =>
    Object.assign({}, member, { presence: buckets[index], online: buckets[index] !== "offline" }),
  );
  const tally = {};
  for (const state of PRESENCE_STATES) {
    tally[state] = list.filter((member) => member.presence === state).length;
  }
  return { list, tally };
}

function build_long_name() {
  const author = make_member(0, {
    username: "quillfeatherkeeper",
    global_name:
      "Bartholomew Quillfeather, Keeper of the Long Nightwatch, Third Bench, Extra-Mural Division, Retired",
  });
  author.avatar_initial = "B";
  const message = make_message({
    index: 10,
    author,
    content: "the long name is the point of this file, everything else here is ordinary",
    offset_ms: 0,
  });
  return envelope("long-name", "One message from a display name long enough to overflow any row width.", {
    channel: { id: snowflake(3_100), name: "long-name", type: "guild_text", topic: null },
    members: [author],
    messages: [message],
    display_name_length: author.global_name.length,
  });
}

function build_cjk_name() {
  const author = make_member(1, {
    username: "hoshi_no_tori",
    global_name: "星屑を数える見習い書記官",
    avatar_initial: "星",
  });
  const second = make_member(2, {
    username: "yonaki_watari",
    global_name: "夜更かしの渡り鳥が星を数えるとても長い名前",
    avatar_initial: "夜",
  });
  const messages = [
    make_message({ index: 20, author, content: "今夜は静かです。灯りは北の通路だけです。", offset_ms: 0 }),
    make_message({
      index: 21,
      author: second,
      content: "星屑を数える見習い書記官、台帳の三列目がまだ合いません。",
      offset_ms: 60_000,
    }),
  ];
  return envelope("cjk-name", "CJK display names, one short and one with no break opportunity.", {
    channel: { id: snowflake(3_200), name: "cjk-name", type: "guild_text", topic: null },
    members: [author, second],
    messages,
  });
}

function build_rtl_name() {
  const arabic = make_member(3, {
    username: "laylat_alsaqee",
    global_name: "ليلة الصقيع الطويلة",
    avatar_initial: "ل",
  });
  const hebrew = make_member(4, {
    username: "or_rishon",
    global_name: "אור ראשון במזח",
    avatar_initial: "א",
  });
  const messages = [
    make_message({ index: 30, author: arabic, content: "الرحلة 42 تبدأ عند 03:15، والحبل في المستودع.", offset_ms: 0 }),
    make_message({ index: 31, author: hebrew, content: "המנורה בצפון כבויה שוב. (03:20)", offset_ms: 90_000 }),
    make_message({
      index: 32,
      author: arabic,
      content: "mixed direction: 65% من العدد ثم latin text ثم 35%",
      offset_ms: 150_000,
    }),
  ];
  return envelope("rtl-name", "RTL display names and bodies, plus one mixed-direction line.", {
    channel: { id: snowflake(3_300), name: "rtl-name", type: "guild_text", topic: null },
    members: [arabic, hebrew],
    messages,
  });
}

function build_emoji_name() {
  const simple = make_member(5, { username: "squid_anchor", global_name: "🦑🌊⚓", avatar_initial: "🦑" });
  const joined = make_member(6, {
    username: "map_reader",
    global_name: "🧑🏽‍🚀🌙🧭",
    avatar_initial: "🧑🏽‍🚀",
  });
  const messages = [
    make_message({ index: 40, author: simple, content: "🦑🌊⚓", offset_ms: 0 }),
    make_message({ index: 41, author: joined, content: "🧭🕯️🗺️ three of them", offset_ms: 30_000 }),
  ];
  return envelope("emoji-name", "Emoji-only display names, including a ZWJ sequence with a skin tone.", {
    channel: { id: snowflake(3_400), name: "emoji-name", type: "guild_text", topic: null },
    members: [simple, joined],
    messages,
  });
}

function build_reply() {
  const author = make_member(7);
  const replier = make_member(8);
  const original = make_message({
    index: 50,
    author,
    content: "the survey table is under the window now, the light is better there",
    offset_ms: 0,
  });
  const answer = make_message({
    index: 51,
    author: replier,
    content: "good, that keeps it out of the draught as well",
    offset_ms: 120_000,
    reply: reply_to(original, true),
  });
  return envelope("reply", "A message with a reply whose original is still present.", {
    channel: { id: snowflake(3_500), name: "reply", type: "guild_text", topic: null },
    members: [author, replier],
    messages: [original, answer],
    reply_target: { message_id: original.id, referenced_by: answer.id },
  });
}

function build_reply_missing() {
  const author = make_member(9);
  const replier = make_member(10);
  const orphan = make_message({
    index: 60,
    author,
    content: "this one quotes a message the client was never given",
    offset_ms: 0,
  });
  const answer = make_message({
    index: 61,
    author: replier,
    content: "quoting something no longer in the window",
    offset_ms: 45_000,
    reply: reply_to(orphan, false),
  });
  return envelope(
    "reply-missing",
    "A message whose reply target is absent. The client must show the unavailable state, not an empty bar.",
    {
      channel: { id: snowflake(3_600), name: "reply-missing", type: "guild_text", topic: null },
      members: [author, replier],
      messages: [answer],
      reply_target: { message_id: orphan.id, referenced_by: answer.id, present: false },
    },
  );
}

function build_unread() {
  const list = members(4);
  const messages = [];
  for (let index = 0; index < 9; index += 1) {
    messages.push(
      make_message({
        index: 70 + index,
        author: list[index % list.length],
        content: MESSAGE_POOL[index % MESSAGE_POOL.length],
        offset_ms: index * 95_000,
      }),
    );
  }
  const first_unread = messages[6];
  return envelope("unread", "Nine messages with the new-messages divider before index 6.", {
    channel: { id: snowflake(3_700), name: "unread", type: "guild_text", topic: null },
    members: list,
    messages,
    unread: {
      first_unread_message_id: first_unread.id,
      first_unread_index: 6,
      unread_count: 3,
      mention_count: 1,
      divider: "new_messages",
    },
  });
}

function build_mentions() {
  const author = make_member(11);
  const targets = [make_member(12), make_member(13), make_member(14)];
  const content =
    `hey <@${targets[0].id}> and <@${targets[1].id}>, the crates for ` +
    `<#${snowflake(3_000)}> are in the back, <@&${snowflake(501)}> decides where they go`;
  const message = make_message({
    index: 80,
    author,
    content,
    offset_ms: 0,
    mentions: {
      users: targets.map((member) => ({ id: member.id, global_name: member.global_name })),
      roles: [{ id: snowflake(501), name: "night-watch", color: "#e8c87a" }],
      channels: [{ id: snowflake(3_000), name: "night-watch" }],
      everyone: false,
    },
    reactions: [
      { emoji: "🕯️", count: 3, me: false },
      { emoji: "⚓", count: 1, me: true },
    ],
  });
  return envelope("mentions", "One message that mentions two users, one role and one channel.", {
    channel: { id: snowflake(3_800), name: "mentions", type: "guild_text", topic: null },
    members: [author, ...targets],
    messages: [message],
    mention_set: message.mentions,
  });
}

function build_attachments() {
  const author = make_member(15);
  const messages = [
    make_message({
      index: 90,
      author,
      content: "the frame from the north corridor, before the lamp went out",
      offset_ms: 0,
      attachments: [ATTACHMENT_IMAGE],
    }),
    make_message({
      index: 91,
      author,
      content: "and the notes, all of them this time",
      offset_ms: 70_000,
      attachments: [ATTACHMENT_ARCHIVE],
    }),
    make_message({
      index: 92,
      author,
      content: "",
      offset_ms: 140_000,
      attachments: [ATTACHMENT_VOICE],
    }),
    make_message({
      index: 93,
      author,
      content: "three in a row, one of each kind",
      offset_ms: 200_000,
      attachments: [{ ...ATTACHMENT_IMAGE, filename: "second-frame.png" }],
    }),
  ];
  return envelope(
    "attachments",
    "Image, archive and ogg voice message, plus one second image to check stacking.",
    {
      channel: { id: snowflake(3_900), name: "attachments", type: "guild_text", topic: null },
      members: [author],
      messages,
    },
  );
}

function build_channel_200() {
  const list = members(6);
  const messages = [];
  let offset = 0;
  for (let index = 0; index < CHANNEL_MESSAGE_COUNT; index += 1) {
    const author = list[index % list.length];
    const is_long = index % 37 === 0;
    const is_reply = index % 11 === 5 && index > 0;
    const is_attachment = index % 53 === 17;
    const content = is_long ? LONG_POOL[(index / 37) % LONG_POOL.length] : MESSAGE_POOL[index % MESSAGE_POOL.length];
    offset += random_between(4, 90) * 1_000;
    const message = make_message({
      index: 100 + index,
      author,
      content: is_attachment ? `${content}\n` : content,
      offset_ms: offset,
      reply: is_reply ? reply_to(messages[messages.length - 1], index % 22 !== 5) : null,
      // Every other reply in this file points at an original the client cannot
      // resolve, so the unavailable state appears during a scroll test too.
      attachments: is_attachment ? [{ ...ATTACHMENT_IMAGE, filename: `frame-${index}.png` }] : [],
    });
    message.grouped_with_previous = index > 0 && messages[index - 1].author.id === author.id;
    messages.push(message);
  }
  return envelope(
    "channel-200",
    "Two hundred messages for scroll and reflow tests, with long bodies, replies and one attachment band.",
    channel_body(list, messages, {
      message_count: messages.length,
      first_message_id: messages[0].id,
      last_message_id: messages[messages.length - 1].id,
    }),
  );
}

function build_members_40() {
  const { list, tally } = build_roster();
  return envelope("members-40", "Forty members covering every presence state, counts given in presence_tally.", {
    guild: { id: snowflake(2_000), name: "Tin Lantern Society", icon: null },
    channel: { id: snowflake(3_000), name: "night-watch", type: "guild_text", topic: null },
    members: list,
    messages: [],
    member_count: list.length,
    presence_tally: tally,
  });
}

/* ----- write ----- */

const FIXTURES = [
  build_long_name,
  build_cjk_name,
  build_rtl_name,
  build_emoji_name,
  build_reply,
  build_reply_missing,
  build_unread,
  build_mentions,
  build_attachments,
  build_channel_200,
  build_members_40,
];

function count_records(payload) {
  if (Array.isArray(payload.messages) && payload.messages.length > 0) {
    const count = payload.messages.length;
    return `${count} message${count === 1 ? "" : "s"}`;
  }
  if (Array.isArray(payload.members)) {
    const count = payload.members.length;
    return `${count} member${count === 1 ? "" : "s"}`;
  }
  return "-";
}

function pad(text, width) {
  const value = String(text);
  return value.length >= width ? value : value + " ".repeat(width - value.length);
}

function main() {
  const failures = [];

  try {
    mkdirSync(output_dir, { recursive: true });
    if (!statSync(output_dir).isDirectory()) {
      throw new Error(`${output_dir} exists and is not a directory`);
    }
  } catch (error) {
    process.stderr.write(`fixtures: cannot use ${output_dir}: ${error.message}\n`);
    process.exit(1);
  }

  let total_bytes = 0;
  const rows = [];

  for (const build of FIXTURES) {
    let payload;
    try {
      payload = build();
    } catch (error) {
      failures.push(`build ${build.name}: ${error.message}`);
      continue;
    }

    const name = `${payload.fixture}.json`;
    const target = join(output_dir, name);
    const text = `${JSON.stringify(payload, null, 2)}\n`;
    const bytes = Buffer.byteLength(text, "utf8");

    try {
      writeFileSync(target, text, "utf8");
      const written = statSync(target);
      if (written.size !== bytes) {
        throw new Error(`wrote ${written.size} bytes, expected ${bytes}`);
      }
      const read_back = readFileSync(target, "utf8");
      if (read_back !== text) {
        throw new Error("read-back does not match what was written");
      }
    } catch (error) {
      failures.push(`${name}: ${error.message}`);
      continue;
    }

    total_bytes += bytes;
    const digest = createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);
    rows.push({ path: relative(repo_root, target), bytes, records: count_records(payload), digest });
  }

  for (const row of rows) {
    process.stdout.write(
      `${pad(row.path, 46)}${pad(row.records, 14)}${pad(`${row.bytes} bytes`, 14)}sha256:${row.digest}\n`,
    );
  }

  process.stdout.write(
    `\n${rows.length} files, ${total_bytes} bytes, seed ${SEED}, clock ${isots(0)}\n`,
  );

  if (failures.length > 0) {
    for (const failure of failures) {
      process.stderr.write(`fixtures: ${failure}\n`);
    }
    process.stderr.write(`fixtures: ${failures.length} failure(s); output is incomplete\n`);
    process.exit(1);
  }
}

main();

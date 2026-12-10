# Abaddon redesign brief

Source: Claude, chat "Discord client redesign brief". This file is the intent.
Where the brief and the code conflict, the smallest change that achieves the
intent wins, and the conflict is written down in `FINDINGS.md`.

## Goal

Redesign the Abaddon Discord client (`github.com/kamiiezf-beep/abaddon`, master)
into a polished, distinctive, calm desktop client. Improve the look and UX of
what already exists. Do not add features or touch protocol, networking, or auth
logic. Deliverable: tested changes on a feature branch, ready for a PR.

## Working rules

1. Start read-only. Work out the build system, UI toolkit, how styling and
   theming are applied, where settings persist, how to run the app, what testing
   exists. Write findings on anything infeasible or needing adaptation.
2. Where the brief and the code conflict, choose the smallest change that
   achieves the intent and flag it.
3. Preserve existing functionality, shortcuts and saved settings. Migrate,
   never reset.
4. Small, logical commits. No heavy dependencies without a stated reason.

## Observed in the current UI (verify at runtime)

- Pure black with a gold accent and a brown selection tint that do not read as
  one system.
- Text glyphs (`>`, `V`) used as category and channel markers, inconsistent
  icons, many hidden channels adding noise.
- Timestamps pinned far right at low contrast, uneven vertical rhythm.
- Attachments as bare pills ("voice-message.ogg 22KB"), an italic
  "reply unavailable" with a gold bar.
- Voice status bottom-left with overlapping text and icon, no in-chat header, a
  narrow member panel, an attach button floating outside the composer.

## Visual direction: "Ink & Brass"

Warm graphite surfaces in tonal layers, hairline dividers, one muted brass
accent used sparingly. Editorial and quiet. Hierarchy from weight, tone and
spacing, not decoration. It evolves the gold already in the app.

| Role | Starting value |
| --- | --- |
| App frame / rails | `#0E0D0C` |
| Sidebar | `#131211` |
| Chat canvas | `#171615` |
| Raised (composer, menus) | `#1F1D1B` |
| Hairline | `rgba(255,244,225,.07)` |
| Text primary | `#ECE7DF` |
| Text secondary | `#B3ACA1` |
| Text tertiary | `#8A8378` |
| Brass accent | `#C9A45C` (12% tint for selection) |
| Danger | `#E5675B` |
| Success | `#6FB58A` |

Starting values, not gospel. Every text pair at 4.5:1 or better, every UI
boundary and focus ring at 3:1 or better. Lift tertiary text if it fails. Offer
a True Black variant as a token override only.

Accent is limited to: the active-item marker (2px edge), focus ring, mentions
and unread, primary actions, active toggles.

Type: one family, system UI font, or one bundled open-licensed face (IBM Plex
Sans) if licensing and packaging allow, with a proper fallback stack. Tabular
numerals for timestamps and counts, monospace only for code. Chat body 14-15px
at 1.45 line height. Category labels 11px uppercase with slight tracking.

Spacing and shape: 4px grid, 32px list rows, 4-6px radii, circular avatars, 2px
gap inside message groups, about 16px between groups.

Icons: one consistent monoline set replacing text glyphs, reusing what is
bundled if adequate.

Avoid: gradients, glassmorphism, glows, neon, heavy shadows, emoji in app
chrome, oversized radii, decorative effects.

## UX improvements (only where existing features support them)

- **Navigation**: evaluate a clearer split (server rail, then channel/DM list).
  Rotating chevrons for collapse, consistent hash/speaker/lock icons, unread
  shown by weight plus a dot, not boldness alone.
- **Inaccessible channels**: dim with a lock, make them collapsible, with a
  setting to hide them if one does not exist.
- **Chat header**: slim row with channel or DM name, one-line ellipsized topic
  or presence, only the actions the client already supports.
- **Messages**: timestamp beside the author in tertiary text, shown on hover for
  grouped messages. Date dividers, a brass "new messages" divider, consistent
  reply headers, failure state worded "Original message unavailable", muted.
- **Attachments**: file-type icon, name, size, open/download. Inline voice
  player only if audio playback already exists or is cheap.
- **Composer**: one container holding the attach button and the input, growing
  to about 8 lines, clear focus state.
- **Voice panel**: two-line layout (channel, server, both ellipsized), icon
  buttons with tooltips and distinct toggled states.
- **Member panel**: grouped with section headings, presence through shape as
  well as colour.
- **States**: designed empty, loading and connection-error states using simple
  fades. No shimmer, no looping.

## Motion

Tokens: 100ms (hover/press), 160ms (selection, fades), 220ms (panel/collapse),
`cubic-bezier(.2,0,0,1)`, exits about 40% shorter.

Animate: hover and selection backgrounds, chevron rotation, category collapse
(fade if height animation is not practical), member-panel toggle, tooltip and
popover fade with a 4px offset, focus ring, new-message fade-in (opacity only,
never while the user is scrolled up reading).

Do not animate: scrolling, list reflow, avatar loading, anything looping,
parallax or blur-based.

Setting: Settings > Appearance > Animations: Follow system / On / Off,
defaulting to Follow system. Honour the toolkit reduce-motion preference. Applies
live and persists. Off means instant, not faster, with no meaning lost.

Nothing redraws while idle.

Settings footprint for the whole redesign: Animations, Theme (Ink / True Black),
Text size (follow system, scaling 90-130% for chat).

## Responsive

Window-size responsiveness with a sensible minimum window size.

- 1100px or wider: full layout.
- 800-1100px: member panel becomes a toggled overlay.
- 600-800px: channel list narrows to a minimum width.
- Under 600px: channel list becomes a toggleable drawer.

Verify HiDPI and fractional scaling (100/150/200%), long names truncating with
ellipsis, CJK, RTL and emoji with font fallback.

## Accessibility

Full keyboard operation, logical tab order, arrow-key list navigation, visible
2px focus ring. Never colour alone (unread, presence, mute, errors). Hit targets
at least 32px, tooltips on icon-only buttons, accessible names and roles where
the toolkit exposes them. Meet the contrast targets.

## Performance

No blur, large shadows, per-frame effects. Cache scaled avatars, keep image
decoding off the UI thread if the architecture allows. Before and after: startup
time, memory, scroll smoothness in a long channel, idle CPU with animations on
and off. Report numbers, avoid regressions.

## Implementation order

1. Discovery and findings note.
2. Token layer and the Ink & Brass palette, with contrast proof.
3. Frame: rails, header, dividers, density.
4. Channel list and navigation.
5. Chat header, messages, dividers, attachments.
6. Composer and voice panel.
7. Member panel and states.
8. Motion tokens and the Animations setting.
9. Responsive behaviour.
10. Accessibility sweep.
11. Performance measurement and regression fixes.
12. Changelog, screenshots, publish prep.

## Out of scope

Protocol, networking, auth, new features, emoji rendering, plugin APIs, mobile.

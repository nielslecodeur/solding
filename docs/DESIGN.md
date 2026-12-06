# Solding visual direction (v2, "Solana night")

Inspiration: the hackathon site (hackathons.solana.com, see screenshot description below). We borrow its *mood*,
not its identity: no Solana logo, no "Hackathons on Solana" branding, no copied illustrations.

What the inspiration does:
- Near-black page, cards a shade lighter with a 1px white/8 % border and large radius (16 px).
- Big confident grotesk headlines (white), small metadata in **uppercase monospace** (gray).
- **Mint green** for money and "live" (big `$50,000` numbers, LIVE pill, FUNDED pills).
- **Purple** for the primary action button; secondary buttons are white (solid) or dark outlined.
- A **dot-matrix / halftone** frame around the key section (mint dots fading toward the center), and a dithered
  purple texture on the hero.
- Tables: thin dividers, label left in gray, value right in white/mint, generous row height.
- Sparse: few colors, lots of black, one accent per block.

## Tokens (implemented in apps/web/app/globals.css — use these, don't invent new hex values)

| Token (Tailwind class) | Use |
|---|---|
| `bg-ink` | page background (#050506) |
| `bg-surface` / `.card` | cards (#0e0e11, border `border-line`, `rounded-2xl`) |
| `bg-surface-2` | inner tiles, inputs, hover rows |
| `border-line` / `border-line-strong` | dividers / emphasized borders |
| `brand-400…700` | purple (#9945ff = 500): primary buttons, links, focus rings |
| `text-mint` / `bg-mint` | money, live, positive numbers, success |
| `yes` / `yes-mark` | YES side: text/pill = `text-yes`, chart/bar fill = `bg-yes-mark` |
| `no` / `no-mark` | NO side: text = `text-no` (light fuchsia), fills = `bg-no-mark` (fuchsia) |
| `calm` / `normal` / `hot` | funding gauge (diverging: cool, neutral, warm) |
| `.label-mono` | uppercase mono metadata label |
| `.pill-live` | "LIVE" / "OPEN" pill (mint dot + mono) |
| `.dot-grid` / `.dot-grid-purple` + `.mask-frame` | dot-matrix decorative layer (absolute, pointer-events-none) |
| `font-mono` | Geist Mono: labels, addresses, hashes, odds, timers |
| `font-sans` | Geist: everything else |

YES = mint, NO = fuchsia (not red): green/red fails deuteranopia; mint vs fuchsia passes (validated with the
dataviz validator on #0b0b0d). YES/NO are always written out next to the color (never color alone).

## Rules
- Dark only. The light theme and the theme toggle are removed; drop `dark:` duplicates and light-only classes in
  files you touch (`bg-white`, `text-zinc-900`, `bg-zinc-50`…).
- One accent per block: purple = "do something", mint = "money / live / YES", fuchsia = "NO".
- Headline numbers big (text-4xl/5xl, tabular-nums); labels small mono gray above them.
- Buttons: primary `bg-brand-500 hover:bg-brand-600 text-white rounded-xl`, secondary white solid
  (`bg-white text-black`) or outlined (`border border-line-strong`). Height 40–44 px, font-semibold.
- Hover states on every clickable card (border → `border-line-strong`, subtle lift); focus-visible ring brand-400.
- Motion: subtle (opacity/translate 150–200 ms), respect `prefers-reduced-motion`.
- Keep every `data-testid`, every piece of copy logic and every behavior. This is a visual redesign, not a rewrite:
  plain-language copy from docs/UX_COPY.md stays.

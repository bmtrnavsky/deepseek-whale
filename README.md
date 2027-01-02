# 🐳 DeepSeek Whale — DeepSeek Off-Peak Pricing Indicator for Hermes Agent Desktop

![Chip states: blue x0.5 off-peak vs grey PEAK](docs/titlebar-demo.png)

![DeepSeek Whale](docs/social-preview.png)

![Live in the Hermes 1.0 status bar: Cache live, Smart, grey whale PEAK, v1.0.3](docs/statusbar-demo.png)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE) [![Hermes Desktop plugin](https://img.shields.io/badge/Hermes-Desktop%20plugin-8A63D2.svg)](https://github.com/NousResearch/hermes-agent)

A live [DeepSeek API](https://api-docs.deepseek.com/quick_start/pricing) pricing indicator for the [Hermes Agent](https://github.com/NousResearch/hermes-agent) desktop app. A whale chip in the status bar tells you at a glance whether DeepSeek is in **peak hours (full price)** or **off-peak hours (half-price discount)**, so you never burn full-price tokens by accident.

- 🔵 **Off-peak = half price** — full-color blue whale with `x0.5`
- 🟡 **30-minute warning** — the last 30 minutes before a peak window starts: the label switches to `PEAK in Nm` so you can finish or wait
- ⚪ **Peak = full price** — greyed-out whale with `PEAK`

Click the whale (or hover) for a live countdown to the next pricing switch. Repaints every 30 seconds. No backend, no API key — pure clock math against DeepSeek's fixed UTC peak windows (01:00–04:00 and 06:00–10:00 UTC, Monday–Friday excluding Chinese public holidays; weekends and holidays always off-peak).

Also answers to Ctrl+K → `DeepSeek Whale: peak status`.

## Why this exists

DeepSeek charges full price during peak hours and ~50% off during off-peak hours. That pricing question — *"am I in peak right now?"* — deserves an answer without opening a browser tab. This plugin puts it in the Hermes desktop status bar, alongside the workspace and cache chips. (Hermes Desktop 1.0’s redesigned shell retired the window titlebar band, so version 1.2.0 moved the chip from the titlebar to the status bar.)

Peak hours per [DeepSeek's pricing page](https://api-docs.deepseek.com/quick_start/pricing): 01:00–04:00 and 06:00–10:00 UTC, Monday through Friday, excluding Chinese public holidays. All other hours are off-peak, including full weekends and Chinese public holidays in full.

Note: the plugin is pure clock math with no holiday calendar, so on a Chinese public holiday that falls on a weekday it will still show peak — when in doubt, check the pricing page.

The two peak windows are half-open and do not touch: `[01:00, 04:00)` and `[06:00, 10:00)` UTC. The gap between them, 04:00–06:00 UTC on a weekday, bills at the off-peak rate, and the boundary hours follow the same rule (`04:00:00` is already off-peak, `06:00:00` is already peak).

The 30-minute warning starts exactly 30 minutes before a peak window begins (inclusive at the 30:00 mark: `00:30:00` UTC warns for the `01:00` peak, `00:29:59` does not; likewise `05:30:00` for the `06:00` peak). It never shows during peak itself, and weekends never warn.

## How it works

```mermaid
flowchart LR
    CLK([system clock UTC]) --> WK{weekday?}
    WK -- no --> BLUE([blue whale x0.5])
    WK -- yes --> WIN{in 01-04 or 06-10 UTC?}
    WIN -- yes --> GREY([grey whale PEAK])
    WIN -- no --> NEAR{peak starts within 30 min?}
    NEAR -- yes --> WARN([PEAK in Nm warning])
    NEAR -- no --> BLUE
    BLUE --> CD[countdown to next switch]
    WARN --> CD
    GREY --> CD
    CD --> RE[repaint 30s]
    RE --> CLK
```

- Reads your system clock, converts to UTC, and checks it against the two weekday peak windows.
- Weekends always read off-peak. The countdown sweeps forward to the next rate switch, so Friday evening correctly counts down to Monday 01:00 UTC.
- Zero network calls, zero config, zero API keys. It never touches your requests — it only makes the cheap hours visible.

## Install (Hermes desktop plugin)

### From the Hermes plugin catalog

DeepSeek Whale is in the official Hermes plugin catalog. In the desktop app open **Settings → Plugins** and install **DeepSeek Whale**, or from a terminal:

```bash
hermes plugins install deepseek-whale
```

Update it with `hermes plugins update deepseek-whale`. Catalog installs are pinned to a reviewed commit, so use the update command rather than copying files over the installed copy.

### Manual install

The plugin is one file, `desktop/plugin.js`, and it has to land at this exact path:

```
$HERMES_HOME/desktop-plugins/deepseek-whale/plugin.js
```

`$HERMES_HOME` is your Hermes home directory: `~/.hermes` on macOS and Linux, `%USERPROFILE%\.hermes` on Windows by default (some setups point `HERMES_HOME` elsewhere, e.g. `~/.hermes-home`). The `deepseek-whale` folder name is not decoration — it must equal the plugin `id` in `plugin.yaml`, and a mismatch loads nothing, silently. Create the folder if it is not there already.

From a clone of this repo (bash):

```bash
git clone https://github.com/bmtrnavsky/deepseek-whale.git
mkdir -p "$HERMES_HOME/desktop-plugins/deepseek-whale"
cp deepseek-whale/desktop/plugin.js "$HERMES_HOME/desktop-plugins/deepseek-whale/plugin.js"
```

Windows PowerShell equivalent:

```powershell
git clone https://github.com/bmtrnavsky/deepseek-whale.git
New-Item -ItemType Directory -Force "$env:USERPROFILE\.hermes\desktop-plugins\deepseek-whale" | Out-Null
Copy-Item deepseek-whale\desktop\plugin.js "$env:USERPROFILE\.hermes\desktop-plugins\deepseek-whale\plugin.js"
```

Then in the desktop app: Ctrl+K → **Reload desktop plugins**. Toggle it in Settings → Plugins; the whale appears in the status bar chip strip at the bottom of the window (or in the System popover when the bar is collapsed).

Requires Hermes 1.0 or newer (`requires_hermes: '>=1.0'`) with the Hermes desktop app (`hermes desktop`). Built on the [@hermes/plugin-sdk](https://hermes-agent.nousresearch.com/docs/developer-guide/desktop-plugin-sdk) status bar contribution area (`STATUSBAR_AREAS.right`) — single ESM file, no build step, nothing to compile.

### Hermes below 1.0

Version 1.2.2 requires Hermes 1.0 or newer (`requires_hermes: '>=1.0'`). On older Hermes, install the [v1.1.0 release](https://github.com/bmtrnavsky/deepseek-whale/releases/tag/1.1.0) instead — its `desktop/plugin.js` puts the whale in the pre-1.0 titlebar and installs the same way. Catalog installs below 1.0 are gated by `requires_hermes` and stay on their current pin.

## Color theme

The chip ships with the **Legacy blue / grey** look: blue whale off-peak, greyed whale at peak. You can switch the chip's colors from **Settings → Plugins → DeepSeek Whale**, or press Ctrl+K and run `DeepSeek Whale: color theme`:

- **Legacy blue / grey** — the original look (blue whale with `x0.5` off-peak, greyed whale with `PEAK` at peak). The 30-minute warning still shows in the label (`PEAK in Nm`) but the whale stays blue until peak starts.
- **Stoplight** — green off-peak, yellow during the 30-minute warning, red at peak, drawn from the app theme's success and danger colors (with a yellow fallback until Hermes defines a warning color) so it matches every Hermes theme.
- **Custom** — pick your own colors for all three states with the three color pickers: off-peak, 30-minute warning, and peak.

The chip repaints as soon as you pick a mode or color, and each 30-second refresh keeps the active theme. Your choice is saved in the plugin's own storage and restored on the next launch; a fresh install stays on Legacy blue / grey. A theme saved by version 1.2.1 keeps its mode and colors and gains the default warning color. Changing the theme only recolors the chip — the peak/off-peak math and countdown are unchanged.

## FAQ

**When are DeepSeek off-peak hours?**
Every hour outside 01:00–04:00 and 06:00–10:00 UTC, Monday–Friday — plus full weekends and Chinese public holidays. Off-peak tokens cost half the peak rate.

**What is the 30-minute warning?**
In the last 30 minutes before a peak window starts (for example 00:30–01:00 UTC before the 01:00 peak), the chip label reads `PEAK in Nm` and the detail line says how long until peak starts. Stoplight turns yellow for those 30 minutes; Custom paints your warning color.

**Does the whale work on weekends?**
Yes — and it stays in its off-peak look all weekend, since weekends are always off-peak and never enter the 30-minute warning.

**Does it send any data anywhere?**
No. It reads your clock and does arithmetic locally. Nothing leaves your machine.

## Retune the windows

If DeepSeek changes its peak schedule, edit `PEAK_WINDOWS` at the top of `desktop/plugin.js`:

```js
// [startHour, endHour) in UTC
const PEAK_WINDOWS = [[1, 4], [6, 10]]
```

## Development

Run the theme tests with plain Node (no install needed):

```bash
node --test test/theme.test.mjs
```

## Keywords

deepseek, deepseek-api, peak-hours, off-peak, api-pricing, cost-optimization, hermes-agent, desktop-plugin, statusbar-widget, llm-pricing

## More in this suite

Four public MIT projects, each usable on its own:

| Project | What it gives you |
|---|---|
| [storm-fusion-research-pipeline](https://github.com/bmtrnavsky/storm-fusion-research-pipeline) | Multi-model research panel: seats retrieve and cite, a verifier checks every quote, a human holds the gates. |
| [spec-driven-data-analysis](https://github.com/bmtrnavsky/spec-driven-data-analysis) | Data analysis that shows its work: the question is locked before the data opens, evidence is append-only, a fresh reviewer checks it. |
| [scire-sensus](https://github.com/bmtrnavsky/scire-sensus) | Personal knowledge RAG on Postgres/pgvector: hybrid search where every hit carries its file path and page. |
| [deepseek-whale](https://github.com/bmtrnavsky/deepseek-whale) | This plugin: DeepSeek peak/off-peak pricing in the Hermes desktop status bar. |

## Built by

DeepSeek Whale was built by [Brad Trnavsky](https://bradtrnavsky.com), an operations leader and solutions architect who designs AI systems that hold up in real operations. The [project page on bradtrnavsky.com](https://bradtrnavsky.com/projects/deepseek-whale/) tells the story behind it, including how it evolved and why each design choice was made, and the rest of my open-source work is on the [Projects page](https://bradtrnavsky.com/projects/).

## License

MIT — see [LICENSE](LICENSE).

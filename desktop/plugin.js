// DeepSeek Whale — status-bar chip showing DeepSeek API peak/off-peak status.
// Peak windows are fixed UTC slots: 01:00-04:00 and 06:00-10:00 UTC,
// Monday through Friday only. Weekends (and Chinese public holidays)
// are off-peak in full. Source: https://api-docs.deepseek.com/quick_start/pricing
// Peak = full price (grey whale), off-peak = half price (blue whale).
//
// Hermes Desktop 1.0's redesigned shell retires the window titlebar band and
// parks titleBar.* slots hidden (inert), so the chip registers in the status
// bar instead (STATUSBAR_AREAS.right) — the chip strip both shells render.
// Repaints every 30s by dispose + re-register. No backend, no API key, clock math.
import { PALETTE_AREA, STATUSBAR_AREAS, SegmentedControl, haptic, host, pluginSettingsHref } from '@hermes/plugin-sdk'
import { jsx, jsxs } from 'react/jsx-runtime'
import { useState } from 'react'

const ID = 'deepseek-whale'
const CHIP_ID = 'whale'

// [startHour, endHour) in UTC, weekdays only (getUTCDay 1-5).
const PEAK_WINDOWS = [[1, 4], [6, 10]]

// Chip color theme, stored under ctx.storage key `theme` (namespaced by the
// host to hermes.plugin.deepseek-whale.theme). Legacy blue / grey is the
// original look: blue whale emoji off-peak, greyed whale at peak.
const THEME_KEY = 'theme'
const THEME_MODES = ['deepseek', 'traffic', 'custom']
const HEX_COLOR = /^#[0-9a-f]{6}$/i
const DEFAULT_THEME = { mode: 'deepseek', offPeak: '#16a34a', warning: '#eab308', peak: '#dc2626' }
// Stoplight preset follows the app's theme variables instead of fixed hex;
// Hermes defines no --ui-warning yet, so the fallback supplies yellow.
const TRAFFIC_COLORS = {
  offPeak: 'var(--ui-success)',
  warning: 'var(--ui-warning, #eab308)',
  peak: 'var(--dt-destructive)'
}
// Off-peak counts as a warning during the last 30 minutes before a peak start.
const WARNING_MINUTES = 30

// The whale glyph (24x24) used when the theme colors it; the emoji stays for
// the Legacy blue / grey look so that look is unchanged.
const WHALE_PATHS = [
  'M2.5 13.6C2.5 9.4 5.6 6.4 9.6 6.4c4.2 0 7.4 3.1 7.4 7.2 0 4.1-3.2 7.2-7.4 7.2-4 0-7.1-3-7.1-7.2Z',
  'M16.6 13.6c1.3-.5 2.4-1.5 3.1-2.8.3-.5 1-.5 1.2.1.5 1.1.8 2.3.8 3.5s-.3 2.4-.8 3.5c-.2.6-.9.6-1.2.1-.7-1.3-1.8-2.3-3.1-2.8Z',
  'M7.2 5.4c-.5-1.6.3-3.3 2-4-.4 1.3-.1 2.2.5 2.9.5.6.3 1.5-.5 1.9-.9.4-1.8 0-2-.8Z'
]

function isPeak(date) {
  var day = date.getUTCDay() // 0 = Sunday, 6 = Saturday
  if (day === 0 || day === 6) return false
  var h = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600
  return PEAK_WINDOWS.some(function (w) { return h >= w[0] && h < w[1] })
}

function nextSwitch(now) {
  var peak = isPeak(now)
  var cursor = new Date(now.getTime())
  cursor.setUTCSeconds(0, 0)
  cursor.setUTCMinutes(cursor.getUTCMinutes() + 1)
  // Minute-by-minute sweep; the longest jump is the weekend (~3 days),
  // so an 8-day margin covers it without any day arithmetic.
  for (var i = 0; i < 60 * 24 * 8; i++) {
    if (isPeak(cursor) !== peak) return cursor
    cursor.setUTCMinutes(cursor.getUTCMinutes() + 1)
  }
  return null
}

function whaleStatus(now) {
  now = now || new Date()
  var inPeak = isPeak(now)
  var next = nextSwitch(now)
  var mins = next ? Math.max(1, Math.round((next - now) / 60000)) : 0
  // Boundary: 30:00 exactly warns, 30:01 does not.
  var inWarning = !inPeak && !!next && (next - now) <= WARNING_MINUTES * 60000
  return { inPeak: inPeak, inWarning: inWarning, minsToSwitch: mins }
}

function detailLine(st) {
  const hh = Math.floor(st.minsToSwitch / 60)
  const mm = st.minsToSwitch % 60
  const when = hh > 0 ? hh + 'h ' + mm + 'm' : mm + 'm'
  if (st.inPeak) return 'DeepSeek PEAK x1.0, half price in ' + when
  if (st.inWarning) return 'DeepSeek OFF-PEAK x0.5, peak starts in ' + when + ' (30-min warning)'
  return 'DeepSeek OFF-PEAK x0.5, peak in ' + when
}

/** Validate a theme; anything malformed falls back to `fallback` (Legacy default). */
function normalizeTheme(raw, fallback) {
  const base = fallback || DEFAULT_THEME
  if (!raw || typeof raw !== 'object') return Object.assign({}, base)
  if (!THEME_MODES.includes(raw.mode)) return Object.assign({}, base)
  if (typeof raw.offPeak !== 'string' || !HEX_COLOR.test(raw.offPeak)) return Object.assign({}, base)
  if (typeof raw.peak !== 'string' || !HEX_COLOR.test(raw.peak)) return Object.assign({}, base)
  // A theme saved by 1.2.1 has no warning field: keep its colors, add the default.
  if (raw.warning === undefined) {
    return {
      mode: raw.mode,
      offPeak: raw.offPeak.toLowerCase(),
      warning: base.warning,
      peak: raw.peak.toLowerCase()
    }
  }
  if (typeof raw.warning !== 'string' || !HEX_COLOR.test(raw.warning)) return Object.assign({}, base)
  return {
    mode: raw.mode,
    offPeak: raw.offPeak.toLowerCase(),
    warning: raw.warning.toLowerCase(),
    peak: raw.peak.toLowerCase()
  }
}

/** What the chip paints for 'offPeak' | 'warning' | 'peak': Legacy keeps the emoji look. */
function themePaint(theme, state) {
  if (theme.mode === 'traffic') {
    return { svg: true, color: TRAFFIC_COLORS[state] }
  }
  if (theme.mode === 'custom') {
    return { svg: true, color: theme[state] }
  }
  return { svg: false, color: null }
}

/** The status-bar item (StatusbarItem shape) for the state as of now. */
function whaleItem(st, theme) {
  const line = detailLine(st)
  const state = st.inPeak ? 'peak' : st.inWarning ? 'warning' : 'offPeak'
  const paint = themePaint(theme, state)
  const icon = paint.svg
    ? jsx('svg', {
        key: 'w',
        width: 12,
        height: 12,
        viewBox: '0 0 24 24',
        'aria-hidden': true,
        style: { color: paint.color, flexShrink: 0 },
        children: WHALE_PATHS.map(function (d, i) {
          return jsx('path', { d: d, fill: 'currentColor' }, i)
        })
      })
    : jsx('span', {
        key: 'w',
        'aria-hidden': true,
        style: {
          fontSize: '13px',
          lineHeight: 1,
          // blue whale at half price, grey whale at peak
          filter: st.inPeak ? 'grayscale(1) opacity(0.6)' : 'none'
        },
        children: '🐳'
      })
  return {
    id: CHIP_ID,
    variant: 'text',
    title: line,
    icon: icon,
    label: jsx('span', {
      key: 't',
      style: paint.color ? { color: paint.color } : undefined,
      children: st.inPeak
        ? 'PEAK'
        : st.inWarning ? 'PEAK in ' + st.minsToSwitch + 'm' : 'x0.5'
    }),
    onSelect: function () {
      haptic('tap')
      host.notify({ kind: 'info', message: line })
    }
  }
}

/** Settings → Plugins page: pick the mode and, for Custom, the three colors. */
function ThemeSettings(props) {
  const [theme, setLocal] = useState(props.theme)

  const update = function (patch) {
    // An invalid pick keeps the last good theme instead of storing junk.
    const next = normalizeTheme(Object.assign({}, theme, patch), theme)
    setLocal(next)
    props.onChange(next)
  }

  const colorField = function (label, value, patch) {
    return jsxs('label', {
      className: 'flex items-center gap-2 text-xs',
      children: [
        jsx('input', {
          type: 'color',
          value: value,
          'aria-label': label,
          className: 'size-7 cursor-pointer rounded border border-(--dt-border) bg-transparent p-0',
          onChange: function (event) { update(patch(event.target.value)) }
        }),
        jsx('span', { children: label }),
        jsx('span', { className: 'font-mono text-(--ui-text-tertiary)', children: value })
      ]
    })
  }

  const children = [
    jsx(SegmentedControl, {
      value: theme.mode,
      options: [
        { id: 'deepseek', label: 'Legacy blue / grey' },
        { id: 'traffic', label: 'Stoplight' },
        { id: 'custom', label: 'Custom' }
      ],
      onChange: function (mode) { update({ mode: mode }) }
    }, 'mode'),
    jsx('p', {
      key: 'hint',
      className: 'text-xs text-(--ui-text-tertiary)',
      children: theme.mode === 'deepseek'
        ? 'Legacy blue / grey: blue whale off-peak, greyed whale at peak; the 30-minute warning shows in the label.'
        : theme.mode === 'traffic'
          ? 'Stoplight: green off-peak, yellow during the 30-minute warning, red at peak.'
          : 'Pick the off-peak, 30-minute warning, and peak colors for the whale and its label.'
    }, 'hint')
  ]
  if (theme.mode === 'custom') {
    children.push(jsxs('div', {
      key: 'colors',
      className: 'flex flex-wrap items-center gap-4',
      children: [
        colorField('Off-peak color', theme.offPeak, function (value) { return { offPeak: value } }),
        colorField('Warning color', theme.warning, function (value) { return { warning: value } }),
        colorField('Peak color', theme.peak, function (value) { return { peak: value } })
      ]
    }))
  }
  return jsxs('div', { className: 'flex flex-col gap-3 p-1', children: children })
}

export { isPeak, whaleStatus, themePaint, normalizeTheme }

export default {
  id: ID, // must match the folder name
  name: 'DeepSeek Whale',
  register(ctx) {
    let disposeChip = null
    let theme = normalizeTheme(ctx.storage.get(THEME_KEY, undefined))

    const paint = function () {
      if (disposeChip) disposeChip()
      disposeChip = ctx.register({
        id: CHIP_ID,
        area: STATUSBAR_AREAS.right,
        order: 999,
        data: whaleItem(whaleStatus(), theme)
      })
    }

    // Persist the pick and repaint the chip now, not on the next 30s tick.
    const setTheme = function (next) {
      theme = normalizeTheme(next)
      ctx.storage.set(THEME_KEY, theme)
      paint()
    }

    paint()
    const timer = setInterval(paint, 30000)
    if (ctx.onDispose) ctx.onDispose(function () { clearInterval(timer) })

    if (ctx.registerSettingsPage) {
      ctx.registerSettingsPage({
        id: 'theme',
        title: 'DeepSeek Whale',
        icon: 'symbol-color',
        order: 100,
        render: function () { return jsx(ThemeSettings, { theme: theme, onChange: setTheme }) }
      })
    }

    ctx.register({
      id: 'status',
      area: PALETTE_AREA,
      data: {
        id: 'deepseek-whale.status',
        label: 'DeepSeek Whale: peak status',
        keywords: ['deepseek', 'peak', 'whale', 'pricing'],
        run: function () { host.notify({ kind: 'info', message: detailLine(whaleStatus()) }) }
      }
    })

    ctx.register({
      id: 'theme-command',
      area: PALETTE_AREA,
      data: {
        id: 'deepseek-whale.theme',
        label: 'DeepSeek Whale: color theme',
        keywords: ['deepseek', 'whale', 'theme', 'color', 'traffic', 'stoplight', 'warning'],
        run: function () { host.navigate(pluginSettingsHref(ID)) }
      }
    })
  }
}

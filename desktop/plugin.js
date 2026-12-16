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
import { PALETTE_AREA, STATUSBAR_AREAS, haptic, host } from '@hermes/plugin-sdk'
import { jsx } from 'react/jsx-runtime'

const ID = 'deepseek-whale'
const CHIP_ID = 'whale'

// [startHour, endHour) in UTC, weekdays only (getUTCDay 1-5).
const PEAK_WINDOWS = [[1, 4], [6, 10]]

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
  return { inPeak: inPeak, minsToSwitch: mins }
}

function detailLine(st) {
  const hh = Math.floor(st.minsToSwitch / 60)
  const mm = st.minsToSwitch % 60
  const when = hh > 0 ? hh + 'h ' + mm + 'm' : mm + 'm'
  return st.inPeak
    ? 'DeepSeek PEAK x1.0, half price in ' + when
    : 'DeepSeek OFF-PEAK x0.5, peak in ' + when
}

/** The status-bar item (StatusbarItem shape) for the state as of now. */
function whaleItem(st) {
  const line = detailLine(st)
  return {
    id: CHIP_ID,
    variant: 'text',
    title: line,
    icon: jsx('span', {
      key: 'w',
      'aria-hidden': true,
      style: {
        fontSize: '13px',
        lineHeight: 1,
        // blue whale at half price, grey whale at peak
        filter: st.inPeak ? 'grayscale(1) opacity(0.6)' : 'none'
      },
      children: '🐳'
    }),
    label: jsx('span', { key: 't', children: st.inPeak ? 'PEAK' : 'x0.5' }),
    onSelect: function () {
      haptic('tap')
      host.notify({ kind: 'info', message: line })
    }
  }
}

export default {
  id: ID, // must match the folder name
  name: 'DeepSeek Whale',
  register(ctx) {
    let disposeChip = null

    const paint = function () {
      if (disposeChip) disposeChip()
      disposeChip = ctx.register({
        id: CHIP_ID,
        area: STATUSBAR_AREAS.right,
        order: 999,
        data: whaleItem(whaleStatus())
      })
    }

    paint()
    const timer = setInterval(paint, 30000)
    if (ctx.onDispose) ctx.onDispose(function () { clearInterval(timer) })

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
  }
}

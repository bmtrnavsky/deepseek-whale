// Node check for the DeepSeek Whale color theme toggle and 30-minute warning:
// default look, stoplight preset, custom picker (three states), persistence
// across a restart, immediate repaint and 30s refresh. Runs the real
// desktop/plugin.js; only the desktop-only imports (@hermes/plugin-sdk,
// react, react/jsx-runtime) are stubbed, because Node has no Hermes desktop
// runtime.
//
// Run: node --test test/theme.test.mjs
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const sdkStub = [
  "export const PALETTE_AREA = 'palette'",
  "export const STATUSBAR_AREAS = { left: 'statusBar.left', right: 'statusBar.right' }",
  'export const haptic = function () {}',
  'export const host = { notify: function () {}, navigate: function (path) { globalThis.__whaleNavigated = path } }',
  "export const SegmentedControl = 'SegmentedControl'",
  "export const pluginSettingsHref = function (plugin) { return '/settings?tab=plugins&plugin=' + plugin }"
].join('\n')

const jsxStub = [
  'export const jsx = function (type, props) { return { type: type, props: props } }',
  'export const jsxs = function (type, props) { return { type: type, props: props } }'
].join('\n')

const reactStub = 'export const useState = function (initial) { return [initial, function () {}] }'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@hermes/plugin-sdk') return { url: 'stub:sdk', shortCircuit: true }
    if (specifier === 'react/jsx-runtime') return { url: 'stub:jsx', shortCircuit: true }
    if (specifier === 'react') return { url: 'stub:react', shortCircuit: true }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url === 'stub:sdk') return { format: 'module', source: sdkStub, shortCircuit: true }
    if (url === 'stub:jsx') return { format: 'module', source: jsxStub, shortCircuit: true }
    if (url === 'stub:react') return { format: 'module', source: reactStub, shortCircuit: true }
    return nextLoad(url, context)
  }
})

const mod = await import('../desktop/plugin.js')
const plugin = mod.default
const { isPeak, whaleStatus, themePaint, normalizeTheme } = mod

const clone = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)))
const RealDate = globalThis.Date

// Fixed UTC times (2027-01-04 is a Monday; 2027-01-01 is a Friday).
const OFF_PEAK = '2027-01-04T00:10:00Z' // 50m before 01:00 peak, no warning
const WARNING = '2027-01-04T00:45:00Z' // 15m before 01:00 peak
const PEAK = '2027-01-04T02:00:00Z' // inside 01:00-04:00 peak

// Controllable clock for the plugin's `new Date()` reads, no wall-clock flake.
function fakeClock(t) {
  let nowMs = 0
  class FixedDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [nowMs])) }
    static now() { return nowMs }
  }
  globalThis.Date = FixedDate
  t.after(() => { globalThis.Date = RealDate })
  return {
    set(iso) { nowMs = new RealDate(iso).getTime() },
    at(iso) { nowMs = new RealDate(iso).getTime(); return nowMs }
  }
}

// Capture the 30s repaint interval so tests can fire it on demand.
function captureIntervals(t) {
  const realSetInterval = globalThis.setInterval
  const realClearInterval = globalThis.clearInterval
  const timers = []
  globalThis.setInterval = (fn, ms) => { timers.push({ fn, ms }); return timers.length }
  globalThis.clearInterval = () => {}
  t.after(() => {
    globalThis.setInterval = realSetInterval
    globalThis.clearInterval = realClearInterval
  })
  return timers
}

// Minimal stand-in for the desktop plugin context the plugin touches.
function makeCtx(store) {
  const ctx = {
    chips: [],
    palette: [],
    settingsPage: null,
    disposers: [],
    register(contrib) {
      if (contrib.area === 'statusBar.right') ctx.chips.push(contrib.data)
      else if (contrib.area === 'palette') ctx.palette.push(contrib.data)
      return function () {}
    },
    registerSettingsPage(page) {
      ctx.settingsPage = page
      return function () {}
    },
    storage: {
      get(key, fallback) {
        return store.has(key) ? clone(store.get(key)) : fallback
      },
      set(key, value) {
        store.set(key, clone(value))
      },
      remove(key) {
        store.delete(key)
      }
    },
    onDispose(fn) {
      ctx.disposers.push(fn)
    },
    dispose() {
      ctx.disposers.forEach(fn => fn())
    }
  }
  return ctx
}

// Expand function components (ThemeSettings) the way React would for one pass.
function expand(node) {
  if (!node || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(expand)
  if (typeof node.type === 'function') return expand(node.type(node.props || {}))
  const props = node.props ? { ...node.props } : {}
  if ('children' in props) props.children = expand(props.children)
  return { ...node, props }
}

function findAll(node, pred, out = []) {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    node.forEach(child => findAll(child, pred, out))
    return out
  }
  if (pred(node)) out.push(node)
  if (node.props && 'children' in node.props) findAll(node.props.children, pred, out)
  return out
}

function renderSettings(ctx) {
  assert.ok(ctx.settingsPage, 'plugin registers a Settings -> Plugins page')
  return expand(ctx.settingsPage.render())
}

function modeControl(ctx) {
  const found = findAll(renderSettings(ctx), node => node.type === 'SegmentedControl')
  assert.equal(found.length, 1, 'one theme mode control')
  return found[0]
}

function hintTexts(ctx) {
  return findAll(renderSettings(ctx), node => node.type === 'p')
    .map(node => node.props.children)
}

function colorInputs(ctx) {
  return findAll(renderSettings(ctx), node => node.type === 'input' && node.props && node.props.type === 'color')
}

function colorInput(ctx, label) {
  const input = colorInputs(ctx).find(node => node.props['aria-label'] === label)
  assert.ok(input, 'color input: ' + label)
  return input
}

function chip(ctx) {
  return ctx.chips[ctx.chips.length - 1]
}

function labelText(item) {
  return item.label.props.children
}

function iconColor(item) {
  return item.icon.props.style.color
}

function labelColor(item) {
  return item.label.props.style && item.label.props.style.color
}

// Fixed UTC boundary cases: [iso, expected inWarning, expected inPeak].
const WARNING_CASES = [
  ['2027-01-04T00:29:59Z', false, false], // 1s before the 30-minute mark
  ['2027-01-04T00:30:00Z', true, false], // exactly 30 minutes before 01:00 peak
  ['2027-01-04T00:59:59Z', true, false],
  ['2027-01-04T01:00:00Z', false, true], // peak itself never warns
  ['2027-01-04T03:59:59Z', false, true],
  ['2027-01-04T04:00:00Z', false, false], // off-peak gap, next peak 06:00 is 2h away
  ['2027-01-04T05:29:59Z', false, false],
  ['2027-01-04T05:30:00Z', true, false], // exactly 30 minutes before 06:00 peak
  ['2027-01-04T05:59:59Z', true, false],
  ['2027-01-04T06:00:00Z', false, true],
  ['2027-01-04T06:30:00Z', false, true], // peak time, never a warning
  ['2027-01-03T23:59:59Z', false, false], // Sunday night, next switch Monday 01:00
  ['2027-01-03T00:30:00Z', false, false], // Sunday 00:30 is not 30 min before a peak
  ['2027-01-02T00:30:00Z', false, false], // Saturday, next switch Monday 01:00
  ['2027-01-01T09:59:59Z', false, true], // Friday peak end
  ['2027-01-01T10:00:00Z', false, false], // Friday, next switch Monday 01:00
  ['2027-01-01T00:30:00Z', true, false] // Friday 00:30 warns for 01:00
]

test('30-minute warning boundary: off-peak within 30 minutes of the next peak start', () => {
  for (const [iso, warning, peak] of WARNING_CASES) {
    const st = whaleStatus(new RealDate(iso))
    assert.equal(isPeak(new RealDate(iso)), peak, 'isPeak at ' + iso)
    assert.equal(st.inWarning, warning, 'inWarning at ' + iso)
    assert.equal(st.inPeak, peak, 'inPeak at ' + iso)
  }
  assert.equal(whaleStatus(new RealDate('2027-01-04T00:30:00Z')).minsToSwitch, 30)
  assert.equal(whaleStatus(new RealDate('2027-01-04T00:45:00Z')).minsToSwitch, 15)
})

test('themePaint maps Legacy, Stoplight and Custom across off-peak, warning and peak', () => {
  const legacy = { mode: 'deepseek', offPeak: '#16a34a', warning: '#eab308', peak: '#dc2626' }
  for (const state of ['offPeak', 'warning', 'peak']) {
    assert.deepEqual(themePaint(legacy, state), { svg: false, color: null }, 'legacy ' + state)
  }

  const stoplight = { mode: 'traffic', offPeak: '#16a34a', warning: '#eab308', peak: '#dc2626' }
  assert.deepEqual(themePaint(stoplight, 'offPeak'), { svg: true, color: 'var(--ui-success)' })
  assert.deepEqual(themePaint(stoplight, 'warning'), { svg: true, color: 'var(--ui-warning, #eab308)' })
  assert.deepEqual(themePaint(stoplight, 'peak'), { svg: true, color: 'var(--dt-destructive)' })

  const custom = { mode: 'custom', offPeak: '#111111', warning: '#222222', peak: '#333333' }
  assert.deepEqual(themePaint(custom, 'offPeak'), { svg: true, color: '#111111' })
  assert.deepEqual(themePaint(custom, 'warning'), { svg: true, color: '#222222' })
  assert.deepEqual(themePaint(custom, 'peak'), { svg: true, color: '#333333' })
})

test('normalizeTheme upgrades a 1.2.1 theme without warning and rejects a bad warning', () => {
  const upgraded = normalizeTheme({ mode: 'custom', offPeak: '#00FF00', peak: '#FF0000' })
  assert.deepEqual(upgraded, { mode: 'custom', offPeak: '#00ff00', warning: '#eab308', peak: '#ff0000' })

  const badWarning = normalizeTheme({ mode: 'custom', offPeak: '#00ff00', warning: 'yellow', peak: '#ff0000' })
  assert.deepEqual(badWarning, { mode: 'deepseek', offPeak: '#16a34a', warning: '#eab308', peak: '#dc2626' })
})

test('fresh install keeps the Legacy blue / grey look and offers three labeled modes', t => {
  const clock = fakeClock(t)
  clock.set(OFF_PEAK)
  const store = new Map()
  const ctx = makeCtx(store)
  t.after(() => ctx.dispose())
  plugin.register(ctx)

  assert.equal(ctx.chips.length, 1)
  const item = chip(ctx)
  assert.equal(item.icon.type, 'span')
  assert.equal(item.icon.props.children, '🐳')
  assert.equal(labelColor(item), undefined)
  assert.equal(item.icon.props.style.filter, 'none')
  assert.equal(labelText(item), 'x0.5')
  assert.equal(item.title, 'DeepSeek OFF-PEAK x0.5, peak in 50m')
  assert.equal(store.has('theme'), false, 'default is not written until the user picks')

  const control = modeControl(ctx)
  assert.deepEqual(
    control.props.options.map(option => option.id),
    ['deepseek', 'traffic', 'custom']
  )
  assert.deepEqual(
    control.props.options.map(option => option.label),
    ['Legacy blue / grey', 'Stoplight', 'Custom']
  )
  assert.equal(control.props.value, 'deepseek')
  assert.equal(ctx.settingsPage.title, 'DeepSeek Whale')
  const hints = hintTexts(ctx)
  assert.match(hints.join(' '), /30-minute warning/i)
  ctx.dispose()
})

test('Legacy blue / grey keeps emoji whale in all states and labels the warning', t => {
  const clock = fakeClock(t)
  clock.set(OFF_PEAK)
  const timers = captureIntervals(t)
  const store = new Map()
  const ctx = makeCtx(store)
  t.after(() => ctx.dispose())
  plugin.register(ctx)
  const refresh = timers.find(timer => timer.ms === 30000).fn

  // Off-peak: blue emoji, x0.5
  let item = chip(ctx)
  assert.equal(item.icon.type, 'span')
  assert.equal(item.icon.props.style.filter, 'none')
  assert.equal(labelText(item), 'x0.5')
  assert.equal(labelColor(item), undefined)

  // 30-minute warning: still the blue emoji, label announces the warning
  clock.set(WARNING)
  refresh()
  item = chip(ctx)
  assert.equal(item.icon.type, 'span')
  assert.equal(item.icon.props.style.filter, 'none')
  assert.equal(labelText(item), 'PEAK in 15m')
  assert.equal(labelColor(item), undefined)
  assert.equal(item.title, 'DeepSeek OFF-PEAK x0.5, peak starts in 15m (30-min warning)')

  // Peak: greyed whale, PEAK
  clock.set(PEAK)
  refresh()
  item = chip(ctx)
  assert.equal(item.icon.type, 'span')
  assert.equal(item.icon.props.style.filter, 'grayscale(1) opacity(0.6)')
  assert.equal(labelText(item), 'PEAK')
  assert.equal(item.title, 'DeepSeek PEAK x1.0, half price in 2h 0m')
  ctx.dispose()
})

test('Stoplight paints green off-peak, yellow during the warning, red at peak, and repaints at once', t => {
  const clock = fakeClock(t)
  clock.set(OFF_PEAK)
  const timers = captureIntervals(t)
  const store = new Map()
  const ctx = makeCtx(store)
  t.after(() => ctx.dispose())
  plugin.register(ctx)
  const paintsBefore = ctx.chips.length

  modeControl(ctx).props.onChange('traffic')

  assert.equal(ctx.chips.length, paintsBefore + 1, 'chip repaints immediately')
  assert.deepEqual(store.get('theme'), {
    mode: 'traffic', offPeak: '#16a34a', warning: '#eab308', peak: '#dc2626'
  })
  const refresh = timers.find(timer => timer.ms === 30000).fn

  let item = chip(ctx)
  assert.equal(item.icon.type, 'svg')
  assert.equal(labelText(item), 'x0.5')
  assert.equal(iconColor(item), 'var(--ui-success)')
  assert.equal(labelColor(item), 'var(--ui-success)')

  clock.set(WARNING)
  refresh()
  item = chip(ctx)
  assert.equal(labelText(item), 'PEAK in 15m')
  assert.equal(iconColor(item), 'var(--ui-warning, #eab308)')
  assert.equal(labelColor(item), 'var(--ui-warning, #eab308)')
  assert.equal(item.title, 'DeepSeek OFF-PEAK x0.5, peak starts in 15m (30-min warning)')

  clock.set(PEAK)
  refresh()
  item = chip(ctx)
  assert.equal(labelText(item), 'PEAK')
  assert.equal(iconColor(item), 'var(--dt-destructive)')
  assert.equal(labelColor(item), 'var(--dt-destructive)')
  assert.equal(item.icon.props.children.length, 3)
  ctx.dispose()
})

test('Custom picker shows off-peak, warning and peak colors, persists and paints chosen hexes', t => {
  const clock = fakeClock(t)
  clock.set(OFF_PEAK)
  const timers = captureIntervals(t)
  const store = new Map()
  const ctx = makeCtx(store)
  t.after(() => ctx.dispose())
  plugin.register(ctx)
  const refresh = timers.find(timer => timer.ms === 30000).fn

  modeControl(ctx).props.onChange('custom')
  assert.deepEqual(
    colorInputs(ctx).map(input => input.props['aria-label']),
    ['Off-peak color', 'Warning color', 'Peak color']
  )

  colorInput(ctx, 'Off-peak color').props.onChange({ target: { value: '#AABBCC' } })
  colorInput(ctx, 'Warning color').props.onChange({ target: { value: '#00FF00' } })
  colorInput(ctx, 'Peak color').props.onChange({ target: { value: '#123456' } })

  assert.deepEqual(store.get('theme'), {
    mode: 'custom', offPeak: '#aabbcc', warning: '#00ff00', peak: '#123456'
  })

  let item = chip(ctx)
  assert.equal(labelText(item), 'x0.5')
  assert.equal(iconColor(item), '#aabbcc')
  assert.equal(labelColor(item), '#aabbcc')

  clock.set(WARNING)
  refresh()
  item = chip(ctx)
  assert.equal(labelText(item), 'PEAK in 15m')
  assert.equal(iconColor(item), '#00ff00')
  assert.equal(labelColor(item), '#00ff00')

  clock.set(PEAK)
  refresh()
  item = chip(ctx)
  assert.equal(labelText(item), 'PEAK')
  assert.equal(iconColor(item), '#123456')
  assert.equal(labelColor(item), '#123456')

  // A bad value is ignored; the last good color stays instead of being stored.
  colorInput(ctx, 'Warning color').props.onChange({ target: { value: 'red' } })
  assert.equal(store.get('theme').warning, '#00ff00')
  assert.equal(store.get('theme').mode, 'custom')
  ctx.dispose()
})

test('changing mode or color repaints immediately and the 30s refresh keeps the active theme', t => {
  const clock = fakeClock(t)
  clock.set(WARNING)
  const timers = captureIntervals(t)
  const store = new Map()
  const ctx = makeCtx(store)
  t.after(() => ctx.dispose())
  plugin.register(ctx)
  const refresh = timers.find(timer => timer.ms === 30000).fn
  assert.ok(refresh, '30s repaint timer registered')

  const afterRegister = ctx.chips.length
  modeControl(ctx).props.onChange('custom')
  assert.equal(ctx.chips.length, afterRegister + 1, 'mode change repaints immediately')
  const afterMode = ctx.chips.length
  colorInput(ctx, 'Warning color').props.onChange({ target: { value: '#ABCDEF' } })
  assert.equal(ctx.chips.length, afterMode + 1, 'color change repaints immediately')
  assert.equal(iconColor(chip(ctx)), '#abcdef')

  refresh()
  const item = chip(ctx)
  assert.equal(item.icon.type, 'svg')
  assert.equal(labelText(item), 'PEAK in 15m')
  assert.equal(iconColor(item), '#abcdef')
  assert.equal(labelColor(item), '#abcdef')
  ctx.dispose()
})

test('the saved choice survives a restart', t => {
  const clock = fakeClock(t)
  clock.set(WARNING)
  const store = new Map()
  const first = makeCtx(store)
  t.after(() => first.dispose())
  plugin.register(first)
  modeControl(first).props.onChange('custom')
  colorInput(first, 'Off-peak color').props.onChange({ target: { value: '#00ff00' } })
  colorInput(first, 'Warning color').props.onChange({ target: { value: '#0000ff' } })
  colorInput(first, 'Peak color').props.onChange({ target: { value: '#ff0000' } })
  first.dispose()

  const second = makeCtx(store)
  t.after(() => second.dispose())
  plugin.register(second)
  const item = chip(second)
  assert.equal(item.icon.type, 'svg')
  assert.equal(labelText(item), 'PEAK in 15m')
  assert.equal(iconColor(item), '#0000ff')
  assert.equal(labelColor(item), '#0000ff')
  assert.equal(modeControl(second).props.value, 'custom')
  assert.equal(colorInputs(second).length, 3)
  second.dispose()
})

test('a 1.2.1 stored theme without warning keeps its colors and gains the default warning', t => {
  const clock = fakeClock(t)
  clock.set(WARNING)
  const store = new Map([['theme', { mode: 'custom', offPeak: '#00ff00', peak: '#ff0000' }]])
  const ctx = makeCtx(store)
  t.after(() => ctx.dispose())
  plugin.register(ctx)

  const item = chip(ctx)
  assert.equal(item.icon.type, 'svg')
  assert.equal(iconColor(item), '#eab308')
  assert.equal(labelColor(item), '#eab308')
  assert.equal(modeControl(ctx).props.value, 'custom')
  assert.equal(colorInput(ctx, 'Off-peak color').props.value, '#00ff00')
  assert.equal(colorInput(ctx, 'Warning color').props.value, '#eab308')
  assert.equal(colorInput(ctx, 'Peak color').props.value, '#ff0000')
  ctx.dispose()
})

test('corrupt or unknown stored theme falls back to Legacy blue / grey default', t => {
  const clock = fakeClock(t)
  clock.set(OFF_PEAK)
  const badValues = [
    { mode: 'neon', offPeak: 'red', peak: 42 },
    'oops',
    null,
    { mode: 'custom', offPeak: '#12', peak: '#1234567' },
    { mode: 'custom', offPeak: '#00ff00', warning: 'yellow', peak: '#ff0000' }
  ]
  for (const bad of badValues) {
    const store = new Map([['theme', bad]])
    const ctx = makeCtx(store)
    t.after(() => ctx.dispose())
    plugin.register(ctx)
    const item = chip(ctx)
    assert.equal(item.icon.type, 'span', 'default emoji whale for ' + JSON.stringify(bad))
    assert.equal(item.icon.props.children, '🐳')
    assert.equal(labelColor(item), undefined)
    ctx.dispose()
  }
})

test('settings hints make the three modes and the warning state clear', t => {
  const store = new Map()
  const ctx = makeCtx(store)
  t.after(() => ctx.dispose())
  plugin.register(ctx)

  const hints = hintTexts(ctx)
  assert.equal(hints.length, 1)
  assert.match(hints[0], /Legacy|blue|original/i)
  assert.match(hints[0], /30-minute/i)

  modeControl(ctx).props.onChange('traffic')
  assert.match(hintTexts(ctx)[0], /Stoplight/i)
  assert.match(hintTexts(ctx)[0], /yellow/i)
  assert.match(hintTexts(ctx)[0], /30-minute warning/i)

  modeControl(ctx).props.onChange('custom')
  assert.match(hintTexts(ctx)[0], /off-peak/i)
  assert.match(hintTexts(ctx)[0], /warning/i)
  assert.match(hintTexts(ctx)[0], /peak/i)
  ctx.dispose()
})

test('palette command opens the DeepSeek Whale settings page with warning-aware keywords', t => {
  const store = new Map()
  const ctx = makeCtx(store)
  t.after(() => ctx.dispose())
  plugin.register(ctx)
  const command = ctx.palette.find(entry => entry.id === 'deepseek-whale.theme')
  assert.ok(command, 'palette command registered')
  assert.equal(command.label, 'DeepSeek Whale: color theme')
  assert.ok(command.keywords.includes('warning'), 'palette keywords mention warning')
  assert.ok(command.keywords.includes('stoplight'), 'palette keywords mention stoplight')
  globalThis.__whaleNavigated = undefined
  command.run()
  assert.equal(globalThis.__whaleNavigated, '/settings?tab=plugins&plugin=deepseek-whale')
  ctx.dispose()
})

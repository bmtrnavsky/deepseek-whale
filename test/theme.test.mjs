// Node check for the DeepSeek Whale color theme toggle: default look, traffic
// light preset, custom picker, persistence across a restart and immediate
// repaint. Runs the real desktop/plugin.js; only the desktop-only imports
// (@hermes/plugin-sdk, react, react/jsx-runtime) are stubbed, because Node
// has no Hermes desktop runtime.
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

const plugin = (await import('../desktop/plugin.js')).default

const clone = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)))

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

test('fresh install keeps the DeepSeek default look and offers three modes', t => {
  const store = new Map()
  const ctx = makeCtx(store)
  t.after(() => ctx.dispose())
  plugin.register(ctx)

  assert.equal(ctx.chips.length, 1)
  const item = chip(ctx)
  assert.equal(item.icon.type, 'span')
  assert.equal(item.icon.props.children, '🐳')
  assert.equal(labelColor(item), undefined)
  const peak = labelText(item) === 'PEAK'
  assert.equal(item.icon.props.style.filter, peak ? 'grayscale(1) opacity(0.6)' : 'none')
  assert.equal(store.has('theme'), false, 'default is not written until the user picks')

  const control = modeControl(ctx)
  assert.deepEqual(
    control.props.options.map(option => option.id),
    ['deepseek', 'traffic', 'custom']
  )
  assert.equal(control.props.value, 'deepseek')
  assert.equal(ctx.settingsPage.title, 'DeepSeek Whale')
  ctx.dispose()
})

test('traffic light preset paints green off-peak, red at peak, and repaints at once', t => {
  const store = new Map()
  const ctx = makeCtx(store)
  t.after(() => ctx.dispose())
  plugin.register(ctx)
  const paintsBefore = ctx.chips.length

  modeControl(ctx).props.onChange('traffic')

  assert.equal(ctx.chips.length, paintsBefore + 1, 'chip repaints immediately')
  assert.deepEqual(store.get('theme'), { mode: 'traffic', offPeak: '#16a34a', peak: '#dc2626' })
  const item = chip(ctx)
  assert.equal(item.icon.type, 'svg')
  const peak = labelText(item) === 'PEAK'
  const expected = peak ? 'var(--dt-destructive)' : 'var(--ui-success)'
  assert.equal(iconColor(item), expected)
  assert.equal(labelColor(item), expected)
  assert.equal(item.icon.props.children.length, 3)
  ctx.dispose()
})

test('custom picker shows off-peak and peak colors, persists and paints chosen hexes', t => {
  const store = new Map()
  const ctx = makeCtx(store)
  t.after(() => ctx.dispose())
  plugin.register(ctx)

  modeControl(ctx).props.onChange('custom')
  assert.equal(colorInputs(ctx).length, 2)

  colorInput(ctx, 'Off-peak color').props.onChange({ target: { value: '#AABBCC' } })
  colorInput(ctx, 'Peak color').props.onChange({ target: { value: '#123456' } })

  assert.deepEqual(store.get('theme'), { mode: 'custom', offPeak: '#aabbcc', peak: '#123456' })
  const item = chip(ctx)
  const peak = labelText(item) === 'PEAK'
  assert.equal(iconColor(item), peak ? '#123456' : '#aabbcc')
  assert.equal(labelColor(item), peak ? '#123456' : '#aabbcc')

  // A bad value is ignored; the last good color stays instead of being stored.
  colorInput(ctx, 'Off-peak color').props.onChange({ target: { value: 'red' } })
  assert.equal(store.get('theme').offPeak, '#aabbcc')
  assert.equal(store.get('theme').mode, 'custom')
  ctx.dispose()
})

test('the saved choice survives a restart', t => {
  const store = new Map()
  const first = makeCtx(store)
  t.after(() => first.dispose())
  plugin.register(first)
  modeControl(first).props.onChange('custom')
  colorInput(first, 'Off-peak color').props.onChange({ target: { value: '#00ff00' } })
  colorInput(first, 'Peak color').props.onChange({ target: { value: '#ff0000' } })
  first.dispose()

  const second = makeCtx(store)
  t.after(() => second.dispose())
  plugin.register(second)
  const item = chip(second)
  assert.equal(item.icon.type, 'svg')
  const peak = labelText(item) === 'PEAK'
  assert.equal(iconColor(item), peak ? '#ff0000' : '#00ff00')
  assert.equal(modeControl(second).props.value, 'custom')
  assert.equal(colorInputs(second).length, 2)
  second.dispose()
})

test('corrupt or unknown stored theme falls back to DeepSeek default', t => {
  const badValues = [
    { mode: 'neon', offPeak: 'red', peak: 42 },
    'oops',
    null,
    { mode: 'custom', offPeak: '#12', peak: '#1234567' }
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

test('palette command opens the DeepSeek Whale settings page', t => {
  const store = new Map()
  const ctx = makeCtx(store)
  t.after(() => ctx.dispose())
  plugin.register(ctx)
  const command = ctx.palette.find(entry => entry.id === 'deepseek-whale.theme')
  assert.ok(command, 'palette command registered')
  globalThis.__whaleNavigated = undefined
  command.run()
  assert.equal(globalThis.__whaleNavigated, '/settings?tab=plugins&plugin=deepseek-whale')
  ctx.dispose()
})

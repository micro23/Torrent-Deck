/* eslint-disable @typescript-eslint/no-require-imports -- Exercise settings initialization and failed saves without Electron. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function loadModule(filename, globals = {}) {
  const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText
  const exports = {}
  vm.runInNewContext(source, { exports, ...globals }, { filename })
  return exports
}

test('repeated save notices stay in one place and expire after the latest save', () => {
  const timers = new Set()
  const timeout = fn => { timers.add(fn); return fn }
  timeout.cancel = fn => timers.delete(fn)
  const scope = { $on() {} }
  let notify
  const root = { $on(_name, callback) { notify = callback; return () => {} } }
  const bridge = { updates: { onStatus() {} }, certificates: { onChallenge() {} } }
  const exports = loadModule('src/renderer/app/directives/notifications-center/notifications-center.controller.ts', { window: { electorrent: bridge } })
  new exports.NotificationsCenterController(scope, root, timeout, {}, {}, {})
  const saved = { type: 'positive', title: 'Saved Settings', message: 'Your settings have been updated' }
  notify(null, saved)
  const firstTimer = scope.notifications[0].timer
  notify(null, { ...saved })
  assert.equal(scope.notifications.length, 1)
  assert.equal(timers.has(firstTimer), false)
  assert.equal(timers.size, 1)
  notify(null, { type: 'negative', title: 'Save failed', message: 'Disk full' })
  scope.notifications[0].timer()
  assert.deepEqual(Array.from(scope.notifications, item => item.title), ['Save failed'])
})

async function flush() {
  await new Promise(resolve => setImmediate(resolve))
}

function settingsPage(save = async () => {}, options = {}) {
  let resolve, reject, writes = 0
  const ready = new Promise((yes, no) => { resolve = yes; reject = no })
  const server = { id: 'server', isConnected: true, equals: () => true }
  const scope = { $on() {}, $applyAsync() {}, $emit() {} }
  const bridge = { settings: { listThemes: async () => [] }, app: {
    getMeta: async () => ({ versions: {} }), getDefaultProtocolStatus: async () => false,
    setDefaultProtocolStatus: async () => {},
  } }
  const exports = loadModule('src/renderer/app/directives/settings-page/settings-page.controller.ts', {
    window: { electorrent: bridge }, angular: { copy: value => ({ ...value }) }, console: { error() {} },
    localStorage: { getItem: () => null },
    require: name => {
      if (name === '@shared/server-address') return require('../../src/shared/server-address.ts')
      if (name === '../tracker-favicon/favicon-candidates') return options.icons || { trackerIconsEnabled: () => false }
      if (name === './preference-search') return {}
      return require('../../src/renderer/app/directives/torrents-page/speed-history.ts')
    },
  })
  new exports.SettingsPageController({ $server: options.active || server, $broadcast: name => options.events?.push(name) }, scope, {}, {}, [], {
    whenReady: () => ready, getAllSettingsCopy: () => ({ servers: [server] }),
    saveAllSettings: async () => { writes++; await save() },
  }, { ok() {}, alert() {} })
  return { scope, resolve, reject, writes: () => writes }
}

test('settings cannot be saved before stored values finish loading', async () => {
  const page = settingsPage()
  page.scope.save()
  await flush()
  assert.equal(page.writes(), 0)
  assert.equal(page.scope.settingsReady, false)
  page.resolve()
  await flush()
  assert.equal(page.scope.settingsReady, true)
  page.scope.save()
  page.scope.save()
  await flush()
  assert.equal(page.writes(), 1, 'duplicate Save clicks must not start parallel writes')
})

test('failed settings loads stay visible and cannot overwrite stored configuration', async () => {
  const page = settingsPage()
  page.reject(new Error('Read failed'))
  await flush()
  assert.equal(page.scope.settingsReady, false)
  assert.match(page.scope.settingsError, /Unable to load/)
  page.scope.save()
  assert.equal(page.writes(), 0)
})

test('a failed settings write allows the user to retry', async () => {
  const page = settingsPage(async () => { throw Error('Disk full') })
  page.resolve()
  await flush()
  page.scope.save()
  await flush()
  assert.equal(page.scope.saving, false)
  assert.equal(page.scope.settingsReady, true)
  page.scope.save()
  await flush()
  assert.equal(page.writes(), 2)
})

test('tracker network access changes only after a successful settings save', async () => {
  const writes = [], events = []
  let fail = true
  const icons = { trackerIconsEnabled: () => false, saveTrackerIcons: enabled => { writes.push(enabled); return true } }
  const page = settingsPage(async () => { if (fail) throw Error('disk full') }, { icons, events })
  page.resolve()
  await flush()
  page.scope.layoutDraft.fetchTrackerIcons = true
  page.scope.save()
  await flush()
  assert.deepEqual(writes, [])
  fail = false
  page.scope.save()
  await flush()
  assert.deepEqual(writes, [true])
  assert.ok(events.includes('tracker-icons:changed'))
})

test('column presets retain custom order and undo repeated previews without resetting widths', () => {
  const { SettingsLayoutController } = loadModule('src/renderer/app/directives/settings-layout/settings-layout.controller.ts', {
    angular: { copy: structuredClone },
  })
  const ctl = new SettingsLayoutController()
  const initial = ['ratio', 'decodedName', 'downloadSpeed', 'statusMessage', 'torrentQueueOrder', 'custom']
    .map((attribute, index) => ({ attribute, enabled: index % 2 === 0 }))
  ctl.server = { columns: structuredClone(initial), defaultColumns: () => [] }
  ctl.draft = {}
  const visible = () => ctl.server.columns.filter(col => col.enabled).map(col => col.attribute)
  ctl.applyPreset(ctl.presets[0])
  assert.deepEqual(visible(), ['decodedName', 'downloadSpeed', 'statusMessage'])
  ctl.applyPreset(ctl.presets[1])
  assert.deepEqual(visible(), ['decodedName', 'downloadSpeed', 'statusMessage', 'torrentQueueOrder'])
  ctl.applyPreset(ctl.presets[2])
  assert.deepEqual(visible(), ['ratio', 'decodedName', 'statusMessage'])
  ctl.applyPreset(ctl.presets[3])
  assert.deepEqual(visible(), initial.map(col => col.attribute))
  assert.equal(ctl.draft.resetWidths, undefined)
  ctl.undoReset()
  assert.deepEqual(ctl.server.columns, initial)
  ctl.resetColumns()
  assert.equal(ctl.draft.resetWidths, true)
  ctl.undoReset()
  assert.deepEqual(ctl.server.columns, initial)
  assert.equal(ctl.draft.resetWidths, undefined)
})

test('switching from a saved theme to System uses the OS appearance immediately', async () => {
  const catalog = loadModule('src/shared/deck-themes.ts')
  const scopeListeners = {}
  const scope = {
    $root: { $on() {} }, $applyAsync() {},
    $on(name, callback) { scopeListeners[name] = callback },
  }
  const document = {
    documentElement: { dataset: {} },
    querySelectorAll: () => ['dark', 'light'].map(deckBaseTheme => ({ dataset: { deckBaseTheme } })),
  }
  let osChanged
  const window = {
    addEventListener() {},
    matchMedia: () => ({ matches: false }),
    electorrent: {
      app: { initialTheme: 'dark' },
      settings: { onSystemThemeChanged(callback) { osChanged = callback } },
    },
  }
  const { AppThemeController } = loadModule('src/renderer/app/directives/app-theme/app-theme.controller.ts', {
    window, document, require: () => catalog,
  })
  new AppThemeController(scope, {
    whenReady: () => Promise.resolve(), getAllSettings: () => ({ ui: { theme: 'darkhand' } }),
  })
  await flush()
  assert.equal(document.documentElement.dataset.theme, 'darkhand')
  scopeListeners['new:settings'](null, { ui: { theme: 'system' } })
  assert.equal(document.documentElement.dataset.theme, 'light')
  osChanged('dark')
  assert.equal(document.documentElement.dataset.theme, 'dark')
})

test('native window colors and theme picker assets match the installed palettes', () => {
  const path = require('node:path')
  const catalog = loadModule('src/shared/deck-themes.ts')
  const dependencies = { '@shared/deck-themes': catalog, fs: { existsSync: () => true }, path, electron: { nativeTheme: { shouldUseDarkColors: false } } }
  const themes = loadModule('src/main/lib/themes.ts', { __dirname, require: name => dependencies[name] })
  const lightPalettes = new Set(['light', 'forest', 'valentine', 'st-patricks', 'independence', 'system'])
  const choices = themes.default()
  assert.deepEqual(Array.from(choices, choice => choice.basename), ['system', ...catalog.DECK_THEME_ORDER])
  for (const { basename, css } of choices) {
    const expected = lightPalettes.has(basename) ? 'light' : 'dark'
    assert.equal(themes.resolveTheme(basename), expected, basename)
    assert.equal(path.parse(css).name, expected, basename)
  }
})

test('Preferences wipes drafts before changing the endpoint of the connected Deluge profile', async () => {
  const events = []
  const active = { id: 'server', ip: 'alpha.test', client: 'deluge', path: '/one', user: 'first' }
  const page = settingsPage(async () => {}, { active, events })
  page.resolve()
  await flush()
  Object.assign(page.scope.server, { ...active, path: '/two', connect: async () => events.push('connect') })
  page.scope.save()
  while (page.scope.saving) await flush()
  assert.deepEqual(events.slice(0, 3), ['stop:torrents', 'wipe:torrents', 'connect'])
  assert.equal(page.writes(), 1)
})

/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the renderer icon loader without a browser or external network. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

function load(file, globals) {
  const filename = path.resolve(__dirname, '../../src/renderer/app/directives/tracker-favicon', file + '.ts')
  const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const exports = {}
  vm.runInNewContext(source, { exports, URL, ...globals }, { filename })
  return exports
}

const { trackerBadge } = load('favicon-candidates')

function fixture(response = () => new Response(new Uint8Array([1, 2]), { headers: { 'Content-Type': 'image/x-icon' } })) {
  const values = new Map()
  const requests = []
  const localStorage = {
    getItem: key => values.get(key),
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  }
  const icons = load('favicon-candidates', {
    localStorage, AbortController, Blob, setTimeout, clearTimeout,
    fetch: async (url, options) => { requests.push({ url, options }); return response() },
  })
  const { TrackerFaviconDirective } = load('tracker-favicon.directive', { require: () => icons })
  function row(host) {
    const events = {}
    const images = []
    const element = {
      0: { ownerDocument: { createElement() {
        const listeners = new Map()
        const img = { addEventListener: (name, fn) => listeners.set(name, fn),
          removeEventListener: name => listeners.delete(name), emit: name => listeners.get(name)?.() }
        images.push(img)
        return img
      } } },
      empty() { this.value = ''; return this },
      removeClass() { return this },
      addClass() { return this },
      prop(name, value) { this[name] = value; return this },
      attr() { return this },
      text(value) { this.value = value; return this },
      append(image) { this.value = image.src; return this },
    }
    const scope = { $watch(_expression, fn) { events.watch = fn }, $on(name, fn) { events[name] = fn } }
    new TrackerFaviconDirective().link(scope, element, { trackerFavicon: 'tracker' })
    events.watch(host)
    return { element, images, change: events.watch, destroy: events.$destroy, refresh: events['tracker-icons:changed'] }
  }
  return { ...icons, row, requests, localStorage, values }
}

test('tracker initials display locally by default and only the exact HTTPS host may be requested', () => {
  const f = fixture()
  const row = f.row('udp://tracker2.example.org:6969/announce?key=hidden')
  assert.equal(row.element.value, 'EX')
  assert.equal(f.requests.length, 0)
  assert.equal(row.images.length, 0)
  assert.equal(trackerBadge('udp://tracker2.example.org:6969/announce?key=hidden').url, 'https://tracker2.example.org/favicon.ico')
  row.change('https://announce.some-tracker.org/path')
  assert.equal(row.element.value, 'SO')
  assert.equal(f.requests.length, 0)
  row.destroy()
})

test('private names, addresses and credentials never become icon requests', () => {
  const f = fixture()
  f.saveTrackerIcons(true)
  for (const host of ['localhost', '192.168.1.2', '127.0.0.1', '10.1.1.2', 'host.local.', 'host.onion',
    'host.i2p', 'intranet', '[::1]', 'not a hostname', 'https://user:secret@tracker.site.org/path', 'file:///path']) {
    const row = f.row(host)
    assert.equal(f.requests.length, 0, host)
    row.destroy()
  }
})

test('direct requests omit credentials, block redirects, and release shared resources on opt-out', async () => {
  const f = fixture()
  const first = f.row('tracker.example.org')
  assert.equal(f.saveTrackerIcons(true), true)
  first.refresh()
  const second = f.row('tracker.example.org')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.requests.length, 1)
  const { url, options } = f.requests[0]
  assert.equal(url, 'https://tracker.example.org/favicon.ico')
  assert.equal(options.credentials, 'omit')
  assert.equal(options.redirect, 'error')
  assert.equal(options.referrerPolicy, 'no-referrer')
  assert.match(first.images[0].src, /^blob:/)
  assert.equal(first.images[0].src, second.images[0].src)
  first.images[0].emit('load')
  assert.equal(first.element.value, first.images[0].src)
  f.saveTrackerIcons(false)
  first.refresh()
  assert.equal(first.element.value, 'EX')
  assert.equal(options.signal.aborted, false)
  second.refresh()
  assert.equal(options.signal.aborted, true)
  second.images[0].emit('load')
  assert.equal(second.element.value, 'EX')
  assert.equal(f.values.size, 0)
})

test('failed, oversized, or non-image requests keep the initials without a third-party fallback', async () => {
  for (const response of [
    () => { throw Error('network') },
    () => new Response('<html>no image</html>', { headers: { 'Content-Type': 'text/html' } }),
    () => new Response(new Uint8Array(256 * 1024 + 1), { headers: { 'Content-Type': 'image/x-icon' } }),
  ]) {
    const f = fixture(response)
    f.saveTrackerIcons(true)
    const row = f.row('tracker.site.org')
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(row.images[0].src, undefined)
    assert.equal(row.element.value, 'SI')
    assert.equal(f.requests.length, 1)
    row.destroy()
  }
})

test('revocation clears stored consent at quota and fails closed on blocked storage', () => {
  const f = fixture()
  f.saveTrackerIcons(true)
  f.localStorage.setItem = () => { throw Error('quota') }
  assert.equal(f.saveTrackerIcons(false), true)
  assert.equal(f.values.size, 0)
  assert.equal(f.saveTrackerIcons(true), false)
  assert.equal(f.trackerIconsEnabled(), false)
  const g = fixture()
  g.saveTrackerIcons(true)
  g.localStorage.removeItem = () => { throw Error('blocked') }
  assert.equal(g.saveTrackerIcons(false), false)
  assert.equal(g.trackerIconsEnabled(), false)
  assert.equal(g.row('tracker.example.org').element.value, 'EX')
  assert.equal(g.requests.length, 0)
})

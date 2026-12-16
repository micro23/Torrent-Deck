/* eslint-disable @typescript-eslint/no-require-imports -- Run refresh lifecycle checks without a native window. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function createPage(parse) {
  const events = new Map()
  const timers = new Set()
  const windowEvents = new Map()
  const stored = new Map()
  const alerts = []
  const notices = []
  const page = { $applyAsync() {}, $evalAsync() {}, $on: (event, callback) => events.set(event, callback), $watch() {}, $broadcast() {} }
  const root = { $on: () => () => {}, $applyAsync() {}, $emit() {} }
  const timeout = callback => { timers.add(callback); return callback }
  timeout.cancel = callback => timers.delete(callback)
  const q = Object.assign(executor => new Promise(executor), {
    resolve: value => Promise.resolve(value), reject: error => Promise.reject(error),
  })
  const exports = {}
  const compiled = ts.transpileModule(fs.readFileSync('src/renderer/app/directives/torrents-page/torrents-page.controller.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText
  vm.runInNewContext(compiled, {
    exports,
    document: { activeElement: { id: "torrentTable" } },
    localStorage: { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value), removeItem: key => stored.delete(key) },
    window: { performance, addEventListener: (name, fn) => windowEvents.set(name, fn),
      removeEventListener: name => windowEvents.delete(name),
      electorrent: { torrents: { parse }, app: { getMeta: async () => ({}) }, bittorrent: { setSelectedTorrents() {} } } },
    require: name => {
      if (name === '@shared/server-address') return require('../../src/shared/server-address.ts')
      if (name === '@shared/queue-position') return require('../../src/shared/queue-position.ts')
      if (name === '@shared/transfer-link') return require('../../src/shared/transfer-link.ts')
      if (name === 'fuse.js') return require(name)
      if (name === './speed-history') return require('../../src/renderer/app/directives/torrents-page/speed-history.ts')
      if (name === '@renderer/app/services/column') return require('../../src/renderer/app/services/column.ts')
      if (name === './library-search') return require('../../src/renderer/app/directives/torrents-page/library-search.ts')
      if (name === './ocean-telemetry') return require('../../src/renderer/app/directives/torrents-page/ocean-telemetry.ts')
      if (name.endsWith('torrent-label-filter')) return { matchesLabelFilter: (label, filter) => !filter || label === filter }
      return {}
    },
  })
  new exports.TorrentsPageController(root, page, timeout, () => {}, q, {}, {
    alert: (...args) => alerts.push(args), warning: (...args) => alerts.push(args), ok: (...args) => notices.push(args), enableAll() {}, disableAll() {},
  }, { getAllSettings: () => ({ ui: {} }) })
  return { events, timers, windowEvents, stored, alerts, notices, page, root }
}

test('queue controls respect the live position and use one post-action snapshot for the entire selection', async () => {
  const { page, root, alerts, notices } = createPage()
  const first = { id: 'a', torrentQueueOrder: 1 }
  const second = { id: 'b', torrentQueueOrder: 2 }
  page.arrayTorrents = [first, second]
  page.torrents = { a: first, b: second }
  root.$btclient = {}
  let moves = 0, reads = 0
  const move = async () => { moves++ }
  const request = (queueDirection, rows) => page.doContextAction(move, 'Queue', { queueDirection }, rows)
  page.update = async full => {
    assert.equal(full, true)
    reads++
    first.torrentQueueOrder = 2
  }
  await request('up', [first])
  await request('top', [first, second])
  assert.equal(moves, 0)
  assert.match(alerts.at(-1)[1], /top/)
  await request('down', [first])
  assert.match(notices.at(-1)[1], /position is 2/)
  await request('bottom', [first])
  assert.match(notices.at(-1)[1], /Still at position 2/)
  second.torrentQueueOrder = 3
  await request('down', [first, second])
  assert.equal(moves, 3)
  assert.equal(reads, 3)
  assert.match(notices.at(-1)[1], /2 unchanged/)
  second.torrentQueueOrder = undefined
  await request('up', [second])
  assert.equal(moves, 3)
  assert.match(alerts.at(-1)[1], /only transfers in the queue/)
  page.update = async () => { throw Error('offline') }
  await request('top', [first])
  assert.match(alerts.at(-1)[1], /Could not check/)
  assert.equal(notices.length, 3)
})

test('returning online retries the existing session immediately and leaves stopped polling stopped', async () => {
  const { events, windowEvents, timers, root, page } = createPage()
  let reads = 0, logins = 0
  root.$server = { id: 'one', isConnected: true, connect: async () => { logins++ } }
  root.$btclient = { torrents: async () => {
    if (++reads === 1) throw Error('Service temporarily unavailable')
    return { sessionStats: { connections: 7 } }
  } }
  events.get('start:torrents')({}, true)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(page.connectionLost, true)
  windowEvents.get('online')()
  const retry = [...timers].at(-1)
  timers.delete(retry)
  retry()
  await page.update()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(logins, 0)
  assert.equal(reads, 2)
  assert.equal(page.connectionLost, false)
  assert.equal(page.sessionStats.connections, 7)
  events.get('stop:torrents')()
  windowEvents.get('online')()
  assert.equal(reads, 2)
})

test('a poll that fails after leaving the torrent page cannot restart the previous session', async () => {
  const { events, timers, alerts, root } = createPage()
  let rejectSnapshot
  root.$server = { id: 'old' }
  root.$btclient = { torrents: () => new Promise((_resolve, reject) => { rejectSnapshot = reject }) }
  events.get('start:torrents')({}, true)
  events.get('stop:torrents')()
  rejectSnapshot(new Error('Previous profile disconnected'))
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(timers.size, 0)
  assert.deepEqual(alerts, [])
})

test('the transfer chart switches to each server’s own saved history', async () => {
  const { events, stored, page, root } = createPage()
  const now = Date.now() - 1000
  stored.set('electorrent-deck-history:first', JSON.stringify([[now, 110, 220]]))
  stored.set('electorrent-deck-history:second', JSON.stringify([[now, 550, 660]]))
  root.$btclient = { torrents: async () => ({ all: [], dirty: true }) }
  const columns = [{ attribute: 'dateAdded', sort: (a, b) => a - b }]
  root.$server = { id: 'first', columns }
  await page.update()
  assert.equal(page.deckChartMax, 220 * 1.2)
  events.get('stop:torrents')()
  events.get('wipe:torrents')()
  root.$server = { id: 'second', columns }
  await page.update()
  assert.equal(page.deckChartMax, 660 * 1.2)
  assert.equal(JSON.parse(stored.get('electorrent-deck-history:first'))[0][2], 220)
})

test('Ocean telemetry groups actual torrents and samples each server separately', async () => {
  const { events, page, root } = createPage()
  const row = (id, percent, uploadSpeed) => ({
    id, percent, uploadSpeed, downloadSpeed: 0,
    isStatusDownloading: () => false, isStatusSeeding: () => true,
    isStatusPaused: () => false, isStatusQueued: () => false, isStatusCompleted: () => true,
    isStatusStopped: () => false, isStatusError: () => false,
  })
  root.deckTheme = 'ocean'
  root.$server = { id: 'ocean', columns: [] }
  root.$btclient = { torrents: async () => ({
    all: [row('1', 970, 100), row('2', 990, 200)], dirty: true,
    sessionStats: { download_rate: 800, upload_rate: 300, num_connections: 6, max_num_connections: 12 },
  }) }
  await page.update()
  assert.equal(page.oceanLibrary.sectors[1].count, 2)
  assert.equal(page.oceanLibrary.contacts.length, 1)
  assert.equal(page.oceanLibrary.contacts[0].progress, 98)
  assert.equal(page.oceanLibrary.peak, 300)
  assert.equal(page.oceanTrace.peak, 800)
  assert.equal(page.oceanConnectionFill, 50)
  page.changeSorting({ sortKey: 'size', descending: true })
  assert.equal(page.oceanTrace.samples, 1)
  events.get('wipe:torrents')()
  assert.equal(page.oceanTrace.samples, 0)
  assert.equal(page.oceanLibrary.contacts.length, 0)
})

test('mutations during a poll share a fresh full snapshot after it completes', async () => {
  const { page, root } = createPage()
  const requests = []
  root.$server = { id: 'one', columns: [] }
  root.$btclient = { torrents: full => new Promise(resolve => requests.push({ full, resolve })) }
  const poll = page.update()
  const afterUpload = page.update(true)
  assert.equal(page.update(true), afterUpload)
  assert.deepEqual(requests.map(request => request.full), [false])
  requests[0].resolve({ all: [], dirty: true, sessionStats: { connections: 3 } })
  await poll
  assert.deepEqual(requests.map(request => request.full), [false, true])
  requests[1].resolve({ all: [], dirty: true, sessionStats: { connections: 4 } })
  await afterUpload
  assert.equal(page.sessionStats.connections, 4)
})

test('a queued refresh from an old server never starts on the new profile', async () => {
  const { events, page, root } = createPage()
  let finishOld
  let newCalls = 0
  root.$server = { id: 'one' }
  root.$btclient = { torrents: () => new Promise(resolve => { finishOld = resolve }) }
  const pending = page.update()
  const queued = page.update(true)
  events.get('stop:torrents')()
  root.$server = { id: 'two' }
  root.$btclient = { torrents: async () => { newCalls++; return { sessionStats: { connections: 9 } } } }
  await page.update(true)
  finishOld({ sessionStats: { connections: 1 } })
  await Promise.all([pending, queued])
  assert.equal(newCalls, 1)
  assert.equal(page.sessionStats.connections, 9)
})

test('cached sidebar counts include active and paused torrents when a saved sort key is unavailable', async () => {
  const { page, root } = createPage()
  const row = (id, paused) => ({
    id, dateAdded: id, isStatusPaused: () => paused, isStatusStopped: () => paused,
    isStatusDownloading: () => !paused, isStatusSeeding: () => false,
    isStatusQueued: () => false, isStatusCompleted: () => false, isStatusError: () => false,
  })
  root.$server = { id: 'one', columns: [{ attribute: 'dateAdded', sort: (a, b) => a - b }] }
  root.$btclient = { torrents: async () => ({ all: [row(1, false), row(2, true)], dirty: true }) }
  page.changeSorting({ sortKey: 'retiredColumn', descending: true })
  await page.update()
  assert.deepEqual(Array.from(page.arrayTorrents, torrent => torrent.id), [1, 2])
  assert.equal(page.statusCounts.all, 2)
  assert.equal(page.statusCounts.active, 1)
  assert.equal(page.statusCounts.paused, 1)
})

test('keyboard focus follows the adjacent visible torrent after a live disappearance', async () => {
  const { page, root } = createPage()
  const rows = Array.from({ length: 300 }, (_, index) => ({
    id: 'row-' + index, isStatusDownloading: () => false, isStatusSeeding: () => false,
    isStatusPaused: () => true, isStatusStopped: () => false, isStatusQueued: () => false,
    isStatusCompleted: () => false, isStatusError: () => false,
  }))
  let snapshot = { all: rows, dirty: true }
  root.$server = { id: 'deluge', columns: [] }
  root.$btclient = { torrents: async () => snapshot }
  await page.update()
  page.openTorrentDetails(rows[249])
  snapshot = { deleted: [rows[249].id] }
  await page.update()
  assert.ok(page.isCurrentTorrent(rows[250]))
  page.navigateSelection({ key: 'ArrowDown', preventDefault() {} })
  assert.ok(page.isCurrentTorrent(rows[251]))
  snapshot = { all: rows.filter(row => row !== rows[249] && row !== rows[251]), dirty: true }
  await page.update(true)
  assert.ok(page.isCurrentTorrent(rows[252]))
})

test('Deluge speed history preserves partial bucket weights and draws a separate point after an outage', () => {
  const { speedPlot, compactSpeedHistory } = require('../../src/renderer/app/directives/torrents-page/speed-history.ts')
  const now = Date.UTC(2026, 0, 10)
  const start = now - 2 * 86400000
  const previous = compactSpeedHistory([[start, 200, 20], [start + 15000, 200, 20]], now)
  const [average] = compactSpeedHistory([...previous, [start + 60000, 50, 5]], now)
  assert.equal(average[1], 150)
  assert.equal(average[2], 15)
  const graph = speedPlot([[now - 15000, 1, 2], [now, 2, 4, 1]], now, 1)
  assert.match(graph.paths[0], /^M[\d.,]+h0\.01 M[\d.,]+h0\.01$/)
  assert.equal(new Set(graph.labels).size, 3, 'one-minute labels distinguish seconds')
  const day = speedPlot([], now, 1440)
  assert.equal(new Set(day.labels).size, 3, 'one-day labels distinguish hours')
})

test('Darkhand exchanges local history for the optional Deluge recorder and restores local samples if it is disabled', async () => {
  const { page, root } = createPage()
  const now = Date.now()
  root.$server = { id: 'deluge', columns: [] }
  let response = { now, interval: 15000, samples: [[now, 99, 55]] }
  const reads = []
  root.$btclient = {
    torrents: async () => ({ dirty: true, all: [], sessionStats: { download_rate: 11, upload_rate: 22 } }),
    getSpeedHistory: async minutes => { reads.push(minutes); return response },
  }
  root.deckTheme = 'forest'
  await page.update()
  assert.equal(reads.length, 0)
  root.deckTheme = 'darkhand'
  await page.update()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(page.usingDaemonHistory, true)
  assert.equal(page.deckChartMax, 99 * 1.2)
  response = null
  page.updateDeckChart(1)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(page.usingDaemonHistory, false)
  assert.equal(page.deckChartMax, 22 * 1.2)
  assert.deepEqual(reads, [5, 1])
})

test('Deluge intake preserves same-name files, deduplicates their hashes and abandons stale profile reads', async () => {
  let finishRead
  const parse = ({ data }) => data[0] === 3
    ? new Promise(resolve => { finishRead = resolve })
    : Promise.resolve({ name: 'same', infoHash: String(data[0]), files: [], announce: [] })
  const { page, root, events } = createPage(parse)
  root.$btclient = { features: { uploadOptions: {} } }
  root.$server = { id: 'first', isConnected: true }
  const queue = n => events.get('torrents:add')({}, { type: 'file', filename: 'same.torrent', data: Uint8Array.of(n) }, true)
  for (const n of [1, 1, 2, 3, 4]) queue(n)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(Array.from(page.pendingTorrentFiles, item => item.data[0]), [1, 2])
  events.get('wipe:torrents')()
  root.$server = { id: 'next', isConnected: true }
  queue(5)
  await new Promise(resolve => setImmediate(resolve))
  finishRead({ name: 'late', files: [], announce: [] })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(Array.from(page.pendingTorrentFiles, item => item.data[0]), [5])
})

test('bulk removal reviews failures separately and retries only the remaining transfers', async () => {
  const { page, root } = createPage()
  root.$server = { id: 'server' }
  root.$btclient = {}
  const calls = []
  let fail = true
  const targets = [{ id: 'removed' }, { id: 'retry' }]
  page.deleteConfirmation = { serverId: 'server', torrents: targets, removeAction: async ([torrent]) => {
    calls.push(torrent.id)
    if (fail && torrent.id === 'retry') throw Error('refused')
  } }
  page.update = async () => {}
  await page.confirmRemoveSelection(false)
  assert.deepEqual(Array.from(page.deleteConfirmation.torrents, item => item.id), ['retry'])
  assert.match(page.deleteConfirmation.error, /1 of 2 removed/)
  root.$server = { id: 'other' }
  await page.confirmRemoveSelection(false)
  assert.deepEqual(calls, ['removed', 'retry'])
  root.$server = { id: 'server' }
  fail = false
  await page.confirmRemoveSelection(false)
  assert.deepEqual(calls, ['removed', 'retry', 'retry'])
})

test('wiping a reused profile clears its removal confirmation and blocks retry', async () => {
  const { page, root, events } = createPage()
  root.$server = { id: 'same' }
  root.$btclient = {}
  let writes = 0
  let hides = 0
  page.deleteModalref = { hideModal: () => { hides++ } }
  page.deleteConfirmation = { serverId: 'same', torrents: [{ id: 'same-hash' }], removeAction: async () => { writes++ } }
  events.get('wipe:torrents')()
  await page.confirmRemoveSelection(false)
  assert.equal(writes, 0)
  assert.equal(hides, 1)
  assert.equal(page.deleteConfirmation.torrents.length, 0)
})

test('editing a Deluge profile isolates chart history and preserves its original samples on return', async () => {
  const { events, page, root, stored } = createPage()
  const oldServer = { id: 'profile', ip: 'alpha.test', proto: 'http', port: 8112, path: '/web', user: 'old-account', client: 'deluge', columns: [] }
  const original = [[Date.now() - 2000, 110, 220]]
  stored.set('electorrent-deck-history:profile', JSON.stringify(original))
  root.$btclient = { torrents: async () => ({ all: [], dirty: true, sessionStats: { download_rate: 4, upload_rate: 8 } }) }
  root.$server = oldServer
  await page.update()
  assert.equal(page.deckChartMax, 220 * 1.2)
  events.get('stop:torrents')()
  events.get('wipe:torrents')()
  root.$server = { ...oldServer, user: 'new-account', password: 'private-password' }
  await page.update()
  assert.equal(page.deckChartMax, 8 * 1.2)
  assert.ok([...stored.keys()].every(key => !/account|alpha|private-password/.test(key)))
  events.get('stop:torrents')()
  events.get('wipe:torrents')()
  root.$server = oldServer
  await page.update()
  assert.equal(page.deckChartMax, 220 * 1.2)
})

test('live search combines phrases, exclusions, numeric thresholds and independent swarm counts', () => {
  const { compileLibraryQuery } = require('../../src/renderer/app/directives/torrents-page/library-search.ts')
  const row = {
    name: 'Live set Café', hash: 'abc456', trackerHost: 'music.example.org', savePath: '/Live Archives',
    statusText: () => 'Downloading', torrentQueueOrder: 1, size: 2 * 1024 ** 3, uploaded: 1024 ** 3,
    percent: 999.9, eta: 840, seedingTime: 604800, ratio: Infinity, downloadSpeed: 1024 ** 2, uploadSpeed: 0,
    seedsInSwarm: 8, seedsConnected: 0, peersInSwarm: 10, peersConnected: 3, reportsLongEta: true,
  }
  const matches = (query, changes = {}) => compileLibraryQuery(query)({ ...row, ...changes })
  assert.equal(compileLibraryQuery('live cafe'), undefined, 'ordinary words use the original fuzzy cache')
  assert.ok(matches('name:"live set" cafe\u0301 -demo path:"live archives" tracker:example hash:c45'))
  assert.ok(matches('is:transferring down:>=1MiB/s up:0 size:2GB uploaded:>=1024MB'))
  assert.ok(matches('state:"downloading" eta:<15m seeded:>=7d progress:>99.9% progress:<100 ratio:>50'))
  assert.ok(matches('seeds:8 connected-seeds:0 peers:10 connected-peers:3 queue:<=5'))
  assert.ok(!matches('state:"downloading"', { statusText: () => 'Downloading Metadata' }))
  assert.ok(!matches('name:"live set" -demo', { name: 'Live set demo' }))
  assert.ok(!matches('queue:<=5', { torrentQueueOrder: 0 }))
  assert.ok(!matches('eta:<15m', { eta: 0 }))
  assert.ok(!matches('down:0', { downloadSpeed: undefined }))
  assert.ok(!matches('connected-peers:0', { peersConnected: -1 }))
  assert.ok(!matches('progress:100%'))
})

test('pinned queries and two-level sorting use live values, and selection totals cover all filtered rows', async () => {
  const { page, root, events, stored } = createPage()
  const { Column } = require('../../src/renderer/app/services/column.ts')
  const row = (id, speed) => ({
    id, name: 'Album', decodedName: 'Album', size: 4, downloadSpeed: speed, uploadSpeed: 0,
    isStatusDownloading: () => true, isStatusSeeding: () => false, statusText: () => 'Downloading',
    isStatusPaused: () => false, isStatusQueued: () => false, isStatusCompleted: () => false,
    isStatusStopped: () => false, isStatusError: () => false,
  })
  const rows = Array.from({ length: 200 }, (_, index) => row(String(index), index))
  root.$server = { id: 'test', columns: [
    { attribute: 'decodedName', sort: Column.ALPHABETICAL },
    { attribute: 'downloadSpeed', sort: Column.NUMERICAL },
  ] }
  root.$btclient = { torrents: async () => ({ dirty: true, all: rows }) }
  const palette = { query: '' }
  const updatePalette = () => events.get('shortcut:library')({}, palette, false)
  await page.update()
  events.get('shortcut:pin')({}, 'down:>=100', false)
  events.get('shortcut:pin')({}, 'down:>=100', false)
  updatePalette()
  assert.equal(palette.pins.length, 1)
  assert.equal(palette.pins[0].count, 100)
  page.changeSorting({ sortKey: 'decodedName', descending: false, secondary: 'downloadSpeed', secondaryDescending: true })
  assert.equal(page.arrayTorrents[0].id, '199')
  events.get('select:torrents')()
  assert.equal(page.selectionTotals.size, 800)
  assert.equal(page.selectionTotals.down, 19900)
  assert.equal(page.selectionTotals.up, 0)
  rows[0] = { ...row('0', 1000), uploadSpeed: undefined }
  await page.update()
  updatePalette()
  assert.equal(palette.pins[0].count, 101)
  assert.equal(page.arrayTorrents[0].id, '0')
  assert.equal(page.selectionTotals.down, 20900)
  assert.equal(page.selectionTotals.up, null)
  events.get('shortcut:apply-search')({}, 'down:>=100')
  assert.equal(page.arrayTorrents.length, 101)
  assert.equal(page.selectedCount(), 101)
  rows[0] = row('0', 1)
  await page.update()
  assert.equal(page.arrayTorrents.length, 100)
  assert.equal(page.selectedCount(), 100)
  root.$server.id = 'different-server'
  updatePalette()
  assert.equal(palette.pins.length, 0)
  root.$server.id = 'test'
  events.get('shortcut:pin')({}, 'down:>=100', true)
  updatePalette()
  assert.equal(palette.pins.length, 0)
  stored.set('torrent-deck.pins.test', '{invalid')
  updatePalette()
  assert.equal(palette.pins.length, 0)
})

test('library sort remembers direction and tied fields per server and clears a tie with Shift on the primary', () => {
  const exports = {}
  const columns = require('../../src/renderer/app/services/column.ts')
  const source = ts.transpileModule(fs.readFileSync('src/renderer/app/directives/sorting/sorting.controller.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  vm.runInNewContext(source, { exports, require: () => columns })
  const store = new Map()
  const localStorage = {
    getItem: key => store.get(key),
    setItem: (key, value) => store.set(key, value),
    removeItem: key => store.delete(key),
  }
  let state
  function start(mode) {
    const ctl = new exports.SortingController({ localStorage }, { $on() {}, $applyAsync() {} })
    ctl.onSortChange = event => { state = event.$event }
    ctl.mode = mode
    ctl.libraryColumns = [
      { attribute: 'statusMessage', sort: columns.Column.ALPHABETICAL },
      { attribute: 'downloadSpeed', sort: columns.Column.NUMERICAL },
    ]
    ctl.$onInit()
    return ctl
  }
  const first = start('first')
  first.select('statusMessage', false)
  first.select('downloadSpeed', true)
  assert.equal(state.descending, false)
  assert.equal(state.secondaryDescending, true)
  first.select('downloadSpeed', true)
  start('second')
  assert.equal(state.secondary, undefined)
  const restored = start('first')
  assert.equal(state.sortKey, 'statusMessage')
  assert.equal(state.descending, false)
  assert.equal(state.secondary, 'downloadSpeed')
  assert.equal(state.secondaryDescending, false)
  restored.select('statusMessage', true)
  assert.equal(state.secondary, undefined)
  start('first')
  assert.equal(state.secondary, undefined)
})

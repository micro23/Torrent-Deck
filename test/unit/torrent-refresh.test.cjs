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
    localStorage: { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) },
    window: { performance, addEventListener: (name, fn) => windowEvents.set(name, fn),
      removeEventListener: name => windowEvents.delete(name),
      electorrent: { torrents: { parse }, app: { getMeta: async () => ({}) }, bittorrent: { setSelectedTorrents() {} } } },
    require: name => {
      if (name === '@shared/server-address') return require('../../src/shared/server-address.ts')
      if (name === '@shared/transfer-link') return require('../../src/shared/transfer-link.ts')
      if (name === 'fuse.js') return require(name)
      if (name === './speed-history') return require('../../src/renderer/app/directives/torrents-page/speed-history.ts')
      if (name === './ocean-telemetry') return require('../../src/renderer/app/directives/torrents-page/ocean-telemetry.ts')
      if (name.endsWith('torrent-label-filter')) return { matchesLabelFilter: (label, filter) => !filter || label === filter }
      return {}
    },
  })
  new exports.TorrentsPageController(root, page, timeout, () => {}, q, {}, {
    alert: (...args) => alerts.push(args), warning: (...args) => alerts.push(args), ok() {}, enableAll() {}, disableAll() {},
  }, { getAllSettings: () => ({ ui: {} }) })
  return { events, timers, windowEvents, stored, alerts, page, root }
}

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

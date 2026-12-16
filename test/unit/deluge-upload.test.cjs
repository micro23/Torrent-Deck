/* eslint-disable @typescript-eslint/no-require-imports -- VM harness verifies Deluge requests and upload failure handling. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function load(filename, modules) {
  const exports = {}
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText
  vm.runInNewContext(compiled, { exports, Buffer, Error, setTimeout, __dirname: require('node:path').resolve('app'), require: name => modules[name] || require(name) })
  return exports
}

function runtime(result = 'torrent-hash', error, response) {
  const calls = []
  const helpers = {
    HTTP_REQUEST_TIMEOUT: 30000,
    defer: fn => new Promise((resolve, reject) => fn((err, value) => err ? reject(err) : resolve(value))),
  }
  const { DelugeRuntime } = load('src/main/lib/bittorrent/clients/deluge/index.ts', {
    '@main/lib/bittorrent/helpers': helpers,
    './torrent-metadata': require('../../src/main/lib/bittorrent/clients/deluge/torrent-metadata.ts'),
    '@shared/transfer-link': require('../../src/shared/transfer-link.ts'),
    '@cypress/request': (options, callback) => {
      calls.push(options)
      callback(null, { statusCode: 200 }, response ? response(options.body) : { result, error })
    },
  })
  const api = new DelugeRuntime()
  api.rpcUrl = 'https://example.test/deluge/json'
  api.requestOptions = { jar: 'authenticated-cookie-jar' }
  return { api, calls }
}

test('Deluge sends exact file bytes through the authenticated JSON endpoint with upload options', async () => {
  const { api, calls } = runtime()
  const bytes = new Uint8Array([0, 128, 255, 100])
  await api.uploadTorrent(bytes, 'example.torrent', { saveLocation: '/downloads', startTorrent: false,
    fileSelection: [{ index: 0, wanted: true }, { index: 1, wanted: false }] })
  assert.equal(calls.length, 1)
  const request = calls[0]
  assert.equal(request.url, 'https://example.test/deluge/json')
  assert.equal(request.jar, 'authenticated-cookie-jar')
  assert.equal(request.body.method, 'core.add_torrent_file')
  assert.equal(request.body.params[0], 'example.torrent')
  assert.deepEqual(Buffer.from(request.body.params[1], 'base64'), Buffer.from(bytes))
  assert.equal(request.body.params[2].download_location, '/downloads')
  assert.equal(request.body.params[2].add_paused, true)
  assert.deepEqual(Array.from(request.body.params[2].file_priorities), [4, 0])
  assert.equal(request.body.params[2].max_download_speed, undefined, 'Preserve server defaults')
})

test('Deluge rejection is not treated as a successful upload', async () => {
  const { api } = runtime(null)
  await assert.rejects(api.uploadTorrent(new Uint8Array([1]), 'bad.torrent'), /did not add the torrent/)
})

test('Deluge removal rejects negative and malformed acknowledgments for both removal modes', async () => {
  for (const result of [false, null, [], {}, 'true']) {
    for (const method of ['remove', 'removeAndDelete']) {
      await assert.rejects(runtime(result).api[method](['rejected-hash']), /did not remove torrent rejected-hash/)
    }
  }
  for (const method of ['remove', 'removeAndDelete']) {
    const { api, calls } = runtime(true)
    await api[method](['one', 'two'])
    assert.equal(calls.length, 2)
    assert.equal(calls[0].body.params[1], method === 'removeAndDelete')
  }
})

test('Deluge reports a failed member of a multi-torrent removal', async () => {
  const { api, calls } = runtime(null, null, ({ params }) => ({ result: params[0] !== 'refused' }))
  await assert.rejects(api.remove(['removed', 'refused']), /did not remove torrent refused/)
  assert.equal(calls.length, 2)
})

test('Deluge priority writes recheck completion and preserve changed, unknown and unselected files', async () => {
  for (const [filter, expected] of [['incomplete', [0, 1, 7, 4]], ['complete', [4, 0, 7, 4]]]) {
    const { api, calls } = runtime(null, null, ({ method, params }) => {
      if (method === 'core.set_torrent_options') return { result: null }
      return { result: params[1].includes('file_progress')
        ? { files: [{}, {}, {}, {}], file_progress: [0.9999, 1, null, 0.5], file_priorities: [4, 1, 7, 4] }
        : { file_priorities: expected } }
    })
    assert.equal((await api.setTorrentFilePriority('hash', [0, 1, 2], 'skip', filter)).skipped, 2)
    assert.deepEqual(calls.map(call => call.body.method), ['core.get_torrent_status', 'core.set_torrent_options', 'core.get_torrent_status'])
    assert.deepEqual(Array.from(calls[1].body.params[1].file_priorities), expected)
  }
})

test('Deluge does not send a priority write when every reviewed file has left the filter', async () => {
  for (const file_progress of [[1], [], undefined]) {
    const { api, calls } = runtime({ files: [{}], file_priorities: [4], file_progress })
    assert.equal((await api.setTorrentFilePriority('hash', [0], 'skip', 'incomplete')).skipped, 1)
    assert.equal(calls.length, 1)
  }
})

test('Deluge rejects negative queue acknowledgements before the UI reports a new position', async () => {
  for (const action of ['queueUp', 'queueTop', 'queueDown', 'queueBottom']) {
    const { api, calls } = runtime(false)
    await assert.rejects(api[action](['hash']), /declined/)
    assert.equal(calls.length, 1)
    assert.deepEqual(Array.from(calls[0].body.params[0]), ['hash'])
  }
})

test('Deluge reads first/last-piece status separately from the write option name', async () => {
  for (const value of [true, false]) {
    const { api, calls } = runtime({ prioritize_first_last: value, prioritize_first_last_pieces: !value })
    assert.equal((await api.getTorrentDetails('hash')).info.prioritizeFirstLast, value)
    assert.ok(calls[0].body.params[1].includes('prioritize_first_last'))
  }
  assert.equal((await runtime({ prioritize_first_last_pieces: true }).api.getTorrentDetails('hash')).info.prioritizeFirstLast, true)
})

test('Deluge URL fallback preserves the daemon defaults for pause and allocation', async () => {
  const { api, calls } = runtime(null, null, ({ method }) => ({ result:
    method === 'web.download_torrent_from_url' ? '/tmp/upload.torrent' : [[true, 'hash']] }))
  await api.addTorrentUrl('https://example.test/file.torrent')
  const options = calls.find(call => call.body.method === 'web.add_torrents').body.params[0][0].options
  assert.equal(options.pre_allocate_storage, undefined)
  assert.equal(options.add_paused, undefined)
  assert.equal(options.max_download_speed, undefined)
  assert.equal('compact_allocation' in options, false)
})

test('Deluge reports the actual per-torrent refusal for a URL add', async () => {
  const { api } = runtime(null, null, ({ method }) => ({ result:
    method === 'web.download_torrent_from_url' ? '/tmp/upload.torrent' : [[false, 'Permission denied']] }))
  await assert.rejects(api.addTorrentUrl('https://example.test/file.torrent'), /Permission denied/)
})

test('Deluge reports the server add error', async () => {
  const { api } = runtime(null, { message: 'Permission denied in download directory' })
  await assert.rejects(api.uploadTorrent(new Uint8Array([1]), 'example.torrent'), /Permission denied/)
})

test('Deluge identifies a rejected Web session for the connection error dialog', async () => {
  const { api } = runtime(null, { message: 'Not authenticated', code: 1 })
  await assert.rejects(api.pause(['hash']), error => error.code === 'DELUGE_SESSION_EXPIRED')
})

test('Deluge rejects malformed RPC envelopes but accepts valid void results', async () => {
  for (const body of [null, '<html>proxy error</html>', [], {}, { error: null }]) {
    const { api } = runtime(null, null, () => body)
    await assert.rejects(api.pause(['hash']), /Invalid response/)
  }
  await runtime(null).api.pause(['hash'])
  const { api } = runtime(null, { code: 1 })
  await assert.rejects(api.pause(['hash']), /Deluge API request failed/)
})

test('Deluge rejects malformed snapshots instead of replacing the list with an empty one', async () => {
  for (const result of [null, {}, { torrents: null }, { torrents: [] }]) {
    await assert.rejects(runtime(result).api.getSnapshot(), /Invalid torrent snapshot/)
  }
  const snapshot = await runtime({ torrents: {}, stats: {} }).api.getSnapshot()
  assert.deepEqual(Object.keys(snapshot.torrents), [])
  await assert.rejects(runtime({ connected: false, torrents: {} }).api.getSnapshot(), /disconnected from its daemon/)
})

test('Deluge keeps a healthy list and last labels if supplemental status fails', async () => {
  let unavailable = false
  const { api } = runtime(null, null, ({ method }) => {
    if (method === 'web.update_ui') return { result: { connected: true, torrents: { sample: { name: 'Sample' } } } }
    if (unavailable) return { error: { message: 'Status temporarily unavailable' } }
    return { result: method === 'label.get_labels' ? ['movies'] : 1024 }
  })
  api.supportsLabels = true
  api.downloadLocation = '/downloads'
  assert.equal((await api.getSnapshot()).freeDiskSpace, 1024)
  unavailable = true
  const snapshot = await api.getSnapshot()
  assert.deepEqual(Object.keys(snapshot.torrents), ['sample'])
  assert.deepEqual(Array.from(snapshot.labels), ['movies'])
  assert.equal(snapshot.freeDiskSpace, null)
})

test('Deluge snapshot requests stay constant as torrent count grows', async () => {
  for (const count of [0, 1, 1000]) {
    const torrents = Object.fromEntries(Array.from({ length: count }, (_, i) => [String(i), { name: String(i) }]))
    const { api, calls } = runtime(null, null, ({ method }) => ({ result:
      method === 'web.update_ui' ? { torrents, stats: {} } : method === 'label.get_labels' ? ['movies'] : 1024 }))
    api.supportsLabels = true
    api.downloadLocation = '/downloads'
    const snapshot = await api.getSnapshot()
    assert.equal(Object.keys(snapshot.torrents).length, count)
    assert.equal(calls.length, 3)
  }
})

test('Deluge preserves unavailable free space instead of reporting a full disk', async () => {
  for (const value of [null, undefined, '', ' ', -1, 'bad', 0, '1024']) {
    const { api } = runtime(null, null, ({ method }) => ({ result:
      method === 'web.update_ui' ? { torrents: {} } : value }))
    api.downloadLocation = '/downloads'
    assert.equal((await api.getSnapshot()).freeDiskSpace, value === 0 ? 0 : value === '1024' ? 1024 : null)
  }
})

test('Deluge tracker edits preserve tier zero returned as a string', async () => {
  const { api, calls } = runtime(null, null, ({ method }) => ({ result:
    method === 'web.get_torrent_status' ? { trackers: [{ url: 'udp://first', tier: '0' }, { url: 'udp://second', tier: '0' }] } : null }))
  await api.editTorrentTracker('hash', 'udp://second', 'udp://changed')
  const trackers = calls[1].body.params[1]
  assert.equal(trackers[1].url, 'udp://changed')
  assert.equal(trackers[1].tier, 0)
})

test('failed add keeps the queued file and shows its error for retry', async () => {
  const { AddTorrentModalController } = load('src/renderer/app/directives/add-torrent-modal/add-torrent-modal.controller.ts', {})
  const file = { type: 'file', filename: 'example.torrent', data: new Uint8Array([1]) }
  const scope = { torrents: [file], $watch() {}, $applyAsync() {},
    uploadTorrentAction: async () => { throw new Error('Deluge rejected the torrent') } }
  const controller = new AddTorrentModalController(scope, {})
  controller.modalref = { hideModal() { throw new Error('Failed upload closed the dialog') } }
  await controller.uploadCurrentTorrent()
  assert.equal(scope.torrents[0], file)
  assert.equal(controller.uploadError, 'Deluge rejected the torrent')
  assert.equal(controller.isLoading, false)
})

test('an interrupted reply requires review, preserves choices across items and blocks duplicate retries', async () => {
  const { AddTorrentModalController } = load('src/renderer/app/directives/add-torrent-modal/add-torrent-modal.controller.ts', {})
  const file = { type: 'file', data: new Uint8Array([1]), metadata: { infoHash: 'abc' } }
  const next = { type: 'link', uri: 'magnet:second' }
  let attempts = 0
  const scope = { torrents: [file, next], $watch() {}, $applyAsync() {},
    uploadTorrentAction: async () => { if (++attempts === 1) throw Error('Disconnected') } }
  const controller = new AddTorrentModalController(scope, {})
  controller.onShow()
  controller.updateFileSelection([{ index: 0, wanted: true }, { index: 1, wanted: false }])
  await controller.uploadCurrentTorrent()
  controller.reviewItem = next
  controller.reviewSelected()
  assert.equal(controller.canSubmit(), true)
  assert.equal(controller.uploadOptions.fileSelection, undefined)
  controller.reviewItem = file
  controller.reviewSelected()
  assert.equal(controller.uploadOptions.fileSelection[1].wanted, false)
  assert.equal(controller.uploadError, 'Disconnected')
  await controller.uploadCurrentTorrent()
  assert.equal(attempts, 1)
  controller.retryApproved = true
  scope.library = { id: { hash: 'ABC' } }
  await controller.uploadCurrentTorrent()
  assert.equal(attempts, 1)
  scope.library = {}
  await controller.uploadCurrentTorrent()
  assert.equal(attempts, 2)
  assert.deepEqual(scope.torrents, [next])
})

test('speed chart inspection snaps to a real sample across gaps', () => {
  const { nearestSpeedPoint, speedPlot } = require('../../src/renderer/app/directives/torrents-page/speed-history.ts')
  const points = speedPlot([[1000, 100, 0], [59000, 0, 5, 1]], 60000, 1).points
  assert.equal(nearestSpeedPoint([], 0), -1)
  assert.equal(nearestSpeedPoint(points, 0), 0)
  assert.equal(nearestSpeedPoint(points, 29000), 0)
  assert.equal(nearestSpeedPoint(points, 31000), 1)
  assert.equal(nearestSpeedPoint(points, 61000), 1)
})

test('Deluge normalizes base32 hybrid magnets and preserves tracker parameters', async () => {
  const hash = '953bad769164e8482c7785a21d12166f94b9e14d'
  const v2 = '1220' + 'f'.repeat(64)
  const tracker = 'https://tracker.test/announce?token=a%2Bb+c&user=1'
  const { api, calls } = runtime(hash)
  api.addMethods = new Set(['core.add_torrent_magnet'])
  await api.addTorrentUrl('MAGNET:?XT=URN%3ABTIH%3ASU5225URMTUEQLDXQWRB2EQWN6KLTYKN&xt=urn:btmh:' + v2 + '&tr=' + encodeURIComponent(tracker))
  assert.equal(calls.length, 1)
  const [uri, options] = calls[0].body.params
  assert.ok(uri.startsWith('magnet:?xt=urn:btih:' + hash))
  assert.deepEqual(new URL(uri).searchParams.getAll('xt'), ['urn:btih:' + hash, 'urn:btmh:' + v2])
  assert.equal(new URL(uri).searchParams.get('tr'), tracker)
  assert.deepEqual(Object.keys(options), [], 'Let Deluge apply current add defaults')
  await assert.rejects(api.addTorrentUrl('magnet:?xt=urn:btmh:' + v2), /torrent file/)
  await assert.rejects(api.addTorrentUrl('magnet:?xt=urn:btih:' + hash + '&xt=urn:btih:' + 'e'.repeat(40)), /multiple torrents/)
  assert.equal(calls.length, 1)
})

test('Deluge previews native collision paths and excludes legacy padding without changing indexes', async () => {
  const bencode = require('bencode')
  const bytes = bencode.encode({ info: { name: 'release', 'piece length': 16384, pieces: Buffer.alloc(20), files: [
    { path: ['Readme.txt'], length: 10 }, { path: ['_____padding_file_0'], length: 1024 },
    { path: ['README.txt'], length: 7 }, { path: ['folder'], length: 3 },
    { path: ['folder', 'file'], length: 1 },
  ] } })
  const { api, calls } = runtime()
  const metadata = await api.inspectTorrentFile(bytes)
  assert.equal(metadata.length, 21)
  assert.equal(metadata.files[1].padding, true)
  assert.equal(metadata.files[2].path, 'release/README.1.txt')
  assert.equal(metadata.files[3].path, 'release/folder.1')
  assert.equal(metadata.infoHash, require('parse-torrent')(bytes).infoHash)
  assert.equal(calls.length, 0)
  const broken = Buffer.from(bytes.toString('latin1').replace('6:pieces20:', '6:pieces19:'), 'latin1')
  assert.match((await api.inspectTorrentFile(broken)).problem, /invalid|truncated/)
})

test('v2 preview uses daemon-specific padding indexes and caches the version per session', async () => {
  const leaf = length => ({ '': length ? { length, 'pieces root': Buffer.alloc(32) } : { length: 0 } })
  const bytes = require('bencode').encode({ info: {
    'file tree': { 'a.txt': leaf(1), 'b.txt': leaf(0), 'c.txt': leaf(1) },
    'meta version': 2, name: 'root', 'piece length': 16384,
  } })
  for (const [version, names] of [
    ['2.0.3.0', ['a.txt', 'b.txt', '', 'c.txt']],
    ['2.0.4.0', ['a.txt', '', 'b.txt', 'c.txt', '']],
  ]) {
    const { api, calls } = runtime(version)
    const first = await api.inspectTorrentFile(bytes)
    assert.deepEqual(first.files.map(file => file.name), names)
    assert.equal(first.length, 2)
    assert.equal(first.infoHash.length, 64)
    await api.inspectTorrentFile(bytes)
    assert.deepEqual(calls.map(call => call.body.method), ['core.get_libtorrent_version'])
  }
  assert.match((await runtime('1.2.0.0').api.inspectTorrentFile(bytes)).problem, /needs libtorrent 2/)
})

test('Deluge checks normalized daemon storage paths without submitting another move', async () => {
  let current = '/before'
  const { api, calls } = runtime(null, null, ({ method }) => ({ result:
    method === 'core.move_storage' ? null : { download_location: current, state: 'Paused' } }))
  await api.setLocation(['hash'], '/media//movies/./')
  await assert.rejects(api.checkLocation(['hash'], '/media//movies/./'), /not confirmed/)
  current = '/media/movies'
  await api.checkLocation(['hash'], '/media//movies/./')
  current = 'd:\\Videos\\Film'
  await api.checkLocation(['hash'], 'D:/Videos/./Film/')
  await assert.rejects(api.checkLocation(['hash'], 'D:/Videos/../Videos/Film/'), /not confirmed/)
  assert.equal(calls.filter(call => call.body.method === 'core.move_storage').length, 1)
})

test('Deluge confirms changed file priorities while keeping other clients’ edits', async () => {
  let reads = 0
  const { api, calls } = runtime(null, null, ({ method }) => ({ result: method === 'core.set_torrent_options'
    ? null : { files: [{}, {}, {}], file_priorities: ++reads === 1 ? [4, 7, 4] : [0, 7, 4] } }))
  await assert.rejects(api.setTorrentFilePriority('hash', [0, 2], 'skip'), /1 of 2 files/)
  assert.deepEqual(Array.from(calls[1].body.params[1].file_priorities), [0, 7, 0])
})

test('Deluge verifies transfer options using their status keys and rejects refused state changes', async () => {
  const { api, calls } = runtime(null, null, ({ method }) => ({ result:
    method === 'core.get_torrent_status' ? { prioritize_first_last: false } : null }))
  await assert.rejects(api.setTransferOption(['hash'], 'first-last-priority', true), /did not confirm/)
  assert.deepEqual(Array.from(calls[1].body.params[1]), ['prioritize_first_last'])
  await assert.rejects(runtime(false).api.pause(['hash']), /declined/)
  await assert.rejects(runtime(false).api.resume(['hash']), /declined/)
})

test('retrying a partial speed-limit edit keeps confirmed fields and stops after a profile switch', async () => {
  const { TorrentSpeedModalController } = load('src/renderer/app/directives/torrent-speed-modal/torrent-speed-modal.controller.ts', {})
  let fail = true
  const writes = []
  const scope = { $on() {}, $evalAsync() {} }
  const root = { $server: { id: 'one' }, $btclient: { features: { speedLimits: true }, setSpeedLimits: async ([torrent], values) => {
    writes.push([torrent.id, Object.keys(values)[0]])
    if (fail && torrent.id === 'two' && 'uploadSpeedLimit' in values) throw Error('refused')
  } } }
  const dialog = new TorrentSpeedModalController(scope, root)
  dialog.open([{ id: 'one' }, { id: 'two' }])
  scope.downloadSpeedLimit = 30
  scope.uploadSpeedLimit = 40
  await dialog.apply()
  assert.equal(scope.error, 'refused')
  assert.equal(writes.length, 4)
  root.$server = { id: 'different' }
  await dialog.apply()
  assert.match(scope.error, /active server changed/)
  assert.equal(writes.length, 4)
  root.$server = { id: 'one' }
  fail = false
  await dialog.apply()
  assert.deepEqual(writes.slice(4), [['two', 'uploadSpeedLimit']])
})

test('a label error after a confirmed Deluge add reports partial success for files and links', async () => {
  const { api, calls } = runtime(null, null, ({ method }) => method === 'label.set_torrent'
    ? { error: { message: 'Label refused' } } : { result: 'accepted-hash' })
  api.supportsLabels = true
  api.addMethods = new Set(['core.add_torrent_magnet'])
  const options = { category: 'movies' }
  const results = [
    await api.uploadTorrent(Buffer.from('data'), 'file.torrent', options),
    await api.addTorrentUrl('magnet:?xt=urn:btih:' + 'a'.repeat(40), options),
  ]
  for (const notice of results) {
    assert.equal(notice.type, 'warning')
    assert.match(notice.message, /movies.*Label refused.*Set Label/)
  }
  assert.deepEqual(calls.map(call => call.body.method), [
    'core.add_torrent_file', 'label.set_torrent', 'core.add_torrent_magnet', 'label.set_torrent',
  ])
})

test('endpoint wipe invalidates a pending speed-limit batch even with the same server ID', async () => {
  const { TorrentSpeedModalController } = load('src/renderer/app/directives/torrent-speed-modal/torrent-speed-modal.controller.ts', {})
  const callbacks = new Map()
  let release
  const writes = []
  const root = { $server: { id: 'same' }, $btclient: { features: { speedLimits: true }, setSpeedLimits: async ([torrent]) => {
    writes.push(torrent.id)
    await new Promise(resolve => { release = resolve })
  } } }
  const scope = { $on: (event, fn) => callbacks.set(event, fn), $evalAsync() {} }
  const dialog = new TorrentSpeedModalController(scope, root)
  dialog.open([{ id: 'one' }, { id: 'two' }])
  scope.downloadSpeedLimit = 30
  const firstSave = dialog.apply()
  callbacks.get('wipe:torrents')()
  release()
  await firstSave
  await dialog.apply()
  assert.deepEqual(writes, ['one'])
  assert.equal(scope.torrents.length, 0)
})

test('speed-limit verification reads fresh daemon state again after an old response without replaying the write', async () => {
  let reads = 0
  const { api, calls } = runtime(null, null, ({ method }) => {
    if (method === 'core.set_torrent_options') return { result: null }
    if (method !== 'core.get_torrent_status') throw Error('Expected fresh daemon status')
    return { result: { max_download_speed: ++reads > 1 ? 41 : -1 } }
  })
  await api.setSpeedLimits(['hash'], { downloadSpeedLimit: 41 })
  assert.equal(reads, 2)
  assert.equal(calls.filter(call => call.body.method === 'core.set_torrent_options').length, 1)
})

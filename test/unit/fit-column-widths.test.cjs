/* eslint-disable @typescript-eslint/no-require-imports -- Verify column allocation without Electron. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const exportsObject = {}
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/renderer/app/lib/fit-column-widths.ts','utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, { exports: exportsObject, Set })
const fit = exportsObject.fitColumnWidths
const resize = exportsObject.resizeFittedColumn

test('a tiny saved State preference keeps a readable width without enlarging the table', () => {
  for (const available of [600, 1200, 2400]) {
    const widths = fit([9000, 1, 90, 90], available, [32, 108, 32, 32])
    assert.ok(widths[1] >= 108)
    assert.ok(Math.abs(widths.reduce((a,b) => a+b,0) - available) < 1e-6)
    assert.ok(widths.every(width => width >= 32))
  }
})
test('impossible floors still fit the available pane and handle empty or invalid preferences', () => {
  for (const available of [0, 50, 120]) {
    const widths = fit([NaN, -1, 0], available, [32, 108, 32])
    assert.ok(widths.every(width => Number.isFinite(width) && width >= 0))
    assert.ok(Math.abs(widths.reduce((a,b) => a+b,0)-available) < 1e-6)
  }
  assert.equal(fit([], 800).length, 0)
})

test('dragging the divider can grow Name even when the State column is already at its floor', () => {
  const floors = [110, 108, 58, 70]
  const resized = resize([140, 108, 80, 110], floors, [false, false, false, false], 0, 40)
  assert.deepEqual(Array.from(resized), [180, 108, 58, 92])
  assert.deepEqual(Array.from(fit(resized, 438, floors)), [180, 108, 58, 92], 'refreshes must preserve the dragged divider')
})

test('shrinking keeps readable minimums, honors fixed controls, and reuses the entire table width', () => {
  const widths = [30, 220, 108, 72]
  const floors = [30, 110, 108, 52]
  const fixed = [true, false, false, false]
  const resized = resize(widths, floors, fixed, 1, -500)
  assert.equal(resized[0], 30)
  assert.equal(resized[1], 110)
  assert.ok(resized[2] > widths[2] && resized[3] > widths[3])
  assert.ok(Math.abs(resized.reduce((a, b) => a + b, 0) - 430) < 1e-6)
  assert.deepEqual(Array.from(resize(widths, floors, fixed, 0, 30)), widths)
  assert.equal(resize(widths, floors, fixed, 3, -100)[3], 52)
})

const { libraryColumnTracks, fitColumnTracks } = exportsObject
const defaults = ['decodedName', 'statusMessage', 'size', 'percent', 'downloadSpeed', 'uploadSpeed',
  'eta', 'ratio', 'seedsConnected', 'peersConnected', 'seedingTime', 'uploaded']
const all = [...defaults, 'label', 'dateAdded', 'dateCompleted', 'torrentQueueOrder', 'ratioLimit',
  'downloadLimit', 'uploadLimit', 'distributedCopies', 'autoManaged', 'numFiles', 'totalRemaining',
  'seedsPeersRatio', 'storageMode', 'trackerHost']

test('shared dividers move together and retain the new widths after fitting again', () => {
  const { positions, hints, bands } = libraryColumnTracks(defaults, 530)
  assert.equal(bands, 2)
  assert.deepEqual(Array.from(positions), [0, 1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5])
  const fixed = hints.map(() => false)
  const { widths, floors } = fitColumnTracks(hints, fixed, 530, undefined, bands)
  const state = positions[defaults.indexOf('statusMessage')]
  const ratio = positions[defaults.indexOf('ratio')]
  const resized = resize(widths, floors, fixed, ratio, 12)
  assert.equal(resized[state], widths[state] + 12)
  const restored = fitColumnTracks(hints, fixed, 530, resized, bands)
  assert.deepEqual(restored.widths.map(Math.round), resized.map(Math.round))
})

test('the name can be reordered or disabled without leaving an empty track', () => {
  const keys = ['percent', 'eta', 'decodedName', 'statusMessage', 'size']
  const wide = libraryColumnTracks(keys, 1024)
  assert.equal(wide.bands, 1)
  assert.deepEqual(Array.from(wide.positions), [0, 1, 2, 3, 4])
  const narrow = libraryColumnTracks(keys, 360)
  assert.equal(narrow.bands, 2)
  assert.deepEqual(Array.from(narrow.positions), [1, 2, 0, 1, 2])
  assert.ok(narrow.hints[1][1] >= 108, 'shared State sets the minimum even on a later line')
  const noName = libraryColumnTracks(keys.filter(key => key !== 'decodedName'), 280)
  assert.deepEqual(Array.from(noName.positions), [0, 1, 0, 1])
  assert.equal(noName.hints.length, 2)
})

test('narrow and wide panes fit every enabled field, even with stale width preferences', () => {
  for (const keys of [defaults, all, ['decodedName'], ['decodedName', 'trackerHost'], ['size', 'eta', 'label']]) {
    for (const available of [0, 280, 400, 460, 530, 600, 680, 835, 1024, 1440, 2560]) {
      const { positions, bands, hints } = libraryColumnTracks(keys, available)
      const fixed = hints.map(() => false)
      const saved = hints.map((_, i) => i === 0 ? 9000 : 1)
      for (const preferred of [undefined, saved]) {
        const { widths } = fitColumnTracks(hints, fixed, available, preferred, bands)
        assert.equal(positions.length, keys.length)
        assert.ok(positions.every(index => Number.isFinite(widths[index]) && widths[index] >= 0))
        assert.ok(Math.abs(widths.reduce((a, b) => a + b, 0) - available) < 1e-6)
        assert.equal(new Set(positions).size, widths.length)
        assert.ok(positions.every(index => positions.filter(i => i === index).length <= bands))
        if (keys === defaults && available >= 400) assert.ok(widths[positions[1]] >= 80)
      }
    }
  }
  assert.ok(libraryColumnTracks(all, 460).bands > 2)
  assert.equal(libraryColumnTracks(defaults, 1024).bands, 1)
  assert.equal(libraryColumnTracks(all, 2560).bands, 1)
})

test('detail tables retain their separate fixed-width selection column', () => {
  const result = fitColumnTracks([[80, 48], [270, 90], [140, 60]], [true, false, false], 440)
  assert.equal(result.widths[0], 30)
  assert.equal(result.floors[0], 30)
  assert.equal(result.widths[1] + result.widths[2], 410)
})

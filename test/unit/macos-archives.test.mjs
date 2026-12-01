import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getMacArchives } from '../../util/after-sign.js'

function context(platform, targets, artifactPaths) {
  return { platformToTargets: new Map([[{ nodeName: platform }, new Map(targets.map(name => [name, {}]))]]), artifactPaths }
}

test('a requested macOS ZIP must be produced in the current build', () => {
  const unrelated = ['build/Torrent-Deck-2.19.33-Linux-x64.zip', 'build/latest-mac.yml']
  assert.throws(() => getMacArchives(context('darwin', ['zip'], unrelated)), /requested ZIP is missing/)
  assert.deepEqual(getMacArchives(context('darwin', ['dir'], [])), [])
  assert.deepEqual(getMacArchives(context('linux', ['zip'], unrelated)), [])
})

test('only macOS installers are verified, with the architectures promised by the ZIP filename', () => {
  const file = 'build/Torrent-Deck-2.19.33-macOS-universal.zip'
  const arm = 'build/Torrent-Deck-2.19.33-macOS-arm64.zip'
  const otherZip = 'build/Torrent-Deck-2.19.33-Linux-x64.zip'
  assert.deepEqual(getMacArchives(context('darwin', ['zip'], [file, arm, otherZip])), [
    { file, architectures: new Set(['arm64', 'x86_64']) },
    { file: arm, architectures: new Set(['arm64']) },
  ])
  assert.throws(() => getMacArchives(context('darwin', ['zip'], [file, file])), /duplicate architecture/)
  assert.throws(() => getMacArchives(context('darwin', ['zip'], [file.replace('universal', 'unknown')])), /unknown or duplicate architecture/)
})

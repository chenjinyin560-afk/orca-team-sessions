/** Two computers of one person can each have an `Ubuntu`. Review: Codex, accounts, 7 (the WSL of the other computer was shown as the one here, and connecting one replaced the other). */
import { assert, test } from 'orca/testing'
import { asSeenHere, distributionOf, isWsl, placeToTell } from './wsl'

const host = (place: string, name = 'ubuntu') => ({ place, name })
const seen = (...places: string[]) => asSeenHere(places.map((place) => host(place)), 'desk').map(({ place, name }) => [place, name])

test('the server is told on which computer a WSL is; of any other place it is told what Orca calls it', () => {
  assert.deepEqual([placeToTell('wsl:Ubuntu', 'desk'), placeToTell('ssh:box', 'desk'), placeToTell('local', 'desk')], ['wsl:Ubuntu@desk', 'ssh:box', 'local'])
  assert.deepEqual([isWsl('wsl:Ubuntu'), isWsl('ssh:wsl:x'), distributionOf('wsl:Ubuntu-24.04')], [true, false, 'Ubuntu-24.04'])
})

test('only the one on this computer goes by its place here; that of another is one that another Orca looks after, and is named after its computer', () => {
  assert.deepEqual(seen('wsl:Ubuntu@desk', 'wsl:Ubuntu@laptop', 'ssh:box', 'local'), [['wsl:Ubuntu', 'ubuntu'], ['local', 'laptop 上的 WSL Ubuntu'], ['ssh:box', 'ubuntu'], ['local', 'ubuntu']])
})

test('one that a plugin from before connected, which did not say where it is, counts as here until there is one here that says so', () => {
  assert.deepEqual(seen('wsl:Ubuntu', 'wsl:Ubuntu@laptop'), [['wsl:Ubuntu', 'ubuntu'], ['local', 'laptop 上的 WSL Ubuntu']])
  assert.deepEqual(seen('wsl:Ubuntu', 'wsl:Ubuntu@desk'), [['local', 'ubuntu 上的 WSL Ubuntu'], ['wsl:Ubuntu', 'ubuntu']])
  assert.deepEqual(seen('wsl:Ubuntu', 'wsl:Debian@desk').map(([place]) => place), ['wsl:Ubuntu', 'wsl:Debian'], 'another distribution here says nothing about it')
})

test('a computer’s name can have any sign in it, and what is not a WSL is left as it is', () => {
  assert.deepEqual(asSeenHere([host('wsl:Ubuntu@安 的@电脑')], '安 的@电脑').map(({ place }) => place), ['wsl:Ubuntu'])
  const other = host('other:h1')
  assert.equal(asSeenHere([other], 'desk')[0], other)
})

/** What is kept for the next time the panel is opened: when it is written, and what becomes of it when writing fails. */
import type { OrcaFrameApi } from 'orca/frame'
import { assert, test } from 'orca/testing'
import { createKeeper, type Kept } from './kept'
import { FIRST_VIEW } from './logic/own-view'
import { initialState } from './store'
import { testClock } from './test/kit'

const there: Kept = { ...initialState(0), tab: 'mine', ownView: { ...FIRST_VIEW, open: ['ssh:box /srv/web'] } }

const where = (kept: unknown) => [(kept as Kept).tab, (kept as Kept).ownView.open]

/** Orca's storage for the panel. `fails`: writing fails, as when Orca says that the panel asks too often. */
function storage() {
  const state = { kept: {} as Record<string, unknown>, fails: false, writes: 0 }
  const orca = {
    storage: {
      get: async (key: string) => state.kept[key] ?? null,
      set: async (key: string, value: unknown) => {
        state.writes++
        if (state.fails) throw Object.assign(new Error('rate limited'), { code: 'rate_limited' })
        state.kept[key] = structuredClone(value)
      }
    }
  } as unknown as OrcaFrameApi
  return { state, orca }
}

test('where one is, is written half a second after it changed, though the panel goes on changing in other ways all the while', async () => {
  const { state, orca } = storage()
  const clock = testClock()
  const keeper = createKeeper(orca, clock)
  await keeper.read()
  keeper.save(there)
  // The panel calls with every change in it. Lists that are read anew change nothing of what is kept.
  for (let turn = 0; turn < 10; turn++) {
    await clock.tick(300)
    keeper.save({ ...there })
  }
  assert.deepEqual(where(state.kept.panel), ['mine', ['ssh:box /srv/web']], 'three seconds later')
  assert.equal('records' in (state.kept.panel as object), false, 'and nothing of what the panel can read again')
})

test('what a panel of before narrowed the list of the team by, and this one does not know, is gone: nobody would see it, nor could take it off', async () => {
  const { state, orca } = storage()
  state.kept.panel = { tab: 'team', narrowing: { everyones: true, running: true, project: 'web', ownerId: 'bob' } }
  assert.deepEqual(await createKeeper(orca, testClock()).read(), { tab: 'team', narrowing: { project: 'web', ownerId: 'bob' } })
})

// Against: of whoever had a version of 24 Dec., the standard of 知识 was never drawn any more: that one had noted `null` where there is a list by now.
test('a panel of before noted that there was nothing of something, where this one has a list: it begins with the list as it does for anybody, and what can be nothing still is', async () => {
  const { state, orca } = storage()
  state.kept.panel = { page: 'knowledge', pageStates: { knowledge: { writing: null, editing: null, ticked: { 3: { isOn: true, seal: 's' } } } } }
  assert.deepEqual((await createKeeper(orca, testClock()).read()).pageStates, { knowledge: { editing: null, ticked: { 3: { isOn: true, seal: 's' } } } })
})

test('what could not be written is written later, though where one is has not changed since', async () => {
  const { state, orca } = storage()
  const clock = testClock()
  const keeper = createKeeper(orca, clock)
  await keeper.read()
  state.fails = true
  keeper.save(there)
  await clock.tick(500)
  assert.ok(state.writes >= 1 && state.kept.panel === undefined, 'Orca refused it')
  state.fails = false
  // The panel goes on changing, and calls with the same again.
  keeper.save({ ...there })
  await clock.tick(10_000)
  assert.deepEqual(where(state.kept.panel), ['mine', ['ssh:box /srv/web']])
  const written = state.writes
  keeper.save({ ...there })
  await clock.tick(10_000)
  assert.equal(state.writes, written, 'and what is there is not written again')
})

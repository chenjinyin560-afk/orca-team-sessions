/**
 * A colleague's computer, as far as the team server hears from it about Feishu Project: what `rounds.ts` in the plugin does
 * there, with what this person sees in the made-up Feishu (`fake-meegle.mjs`). Each step can be done by itself, late, or
 * not at all, which the plugin does only when something goes wrong.
 */
import { randomUUID } from 'node:crypto'
import { FIXER } from './fake-meegle.mjs'

/** Later than anything: where nothing of that kind is asked for. */
const END = Infinity
/** A list gives the time of the last change to the second, and so does a comment its own. */
const toTheSecond = (at) => Math.floor(at / 1_000) * 1_000

/**
 * @param {import('../host/link.mjs').ServerLink} link of this person
 * @param {ReturnType<typeof import('./fake-meegle.mjs').fakeFeishu>} feishu
 * @param {string} key who they are in there
 */
export function computerOf(link, feishu, key) {
  const nameOf = (one) => ({ key: one, name: feishu.read().people.find((person) => person.key === one)?.name ?? one })
  const call = (path, body = {}) => link.call('POST', `/api/feishu/project/${path}`, { login: computer.login, ...body })
  const spaceOf = (all, one) => all.spaces.find((space) => space.key === one.space)
  const stateOf = (all, one) => spaceOf(all, one).states.find((state) => state.name === one.state)

  const computer = {
    key, call,
    /** One for each time that they sign in. */
    login: randomUUID(),
    /** What a defect looks like on their list. */
    told(one, all = feishu.read()) {
      const { key: space, simple, word, fields } = spaceOf(all, one)
      const { isDone = false, waitsFor } = stateOf(all, one)
      return {
        number: one.number, title: one.title, iterations: one.iterations, state: one.state, isDone, isBack: one.state === '重新打开', severity: fields.find(({ key: field }) => field === 'severity').options.find(([id]) => id === one.values.severity)?.[1] ?? '',
        waits: (one.roles[waitsFor] ?? []).map(nameOf), fixers: (one.roles[FIXER] ?? []).map(nameOf), reporter: nameOf(one.reporter), updatedAt: toTheSecond(one.updatedAt), link: `https://project.feishu.cn/${simple}/${word}/detail/${one.number}`, space
      }
    },
    /** Their list of an iteration; `since`: only what was changed from then on; null: all of it. */
    list({ space, iteration, since = null }) {
      const all = feishu.read()
      const at = spaceOf(all, { space })
      if (at.members && !at.members.includes(key)) return { space, iteration, isRefused: true }
      const mine = all.defects.filter((one) => one.space === space && one.iterations.includes(iteration) && !one.hiddenFrom.includes(key))
      return {
        space, iteration, isWhole: since === null, isDone: all.iterations.find(({ id }) => id === iteration).isDone, at: Date.now(),
        defects: mine.filter(({ updatedAt }) => since === null || updatedAt >= since).map((one) => computer.told(one, all))
      }
    },
    begin: () => call('rounds', { me: { ...nameOf(key), lark: feishu.read().people.find((one) => one.key === key).lark } }),
    lists: (lists) => call('lists', { lists }),
    /** What happened to one that this computer is to look at closer. */
    findOut({ number, lease, records, comments, wantsWords }) {
      const all = feishu.read()
      const one = all.defects.find((defect) => defect.number === number)
      const who = (by) => by && nameOf(by)
      const happened = one.changes.filter(({ at }) => at >= (records ?? END)).flatMap(({ kind, at, by, ...change }) => {
        const base = (what) => ({ id: `${number} ${what} ${at} ${by ?? ''}`, what, at, by: who(by) })
        if (kind === 'made') return [base('made')]
        if (kind === 'state') return [{ ...base(change.to === '重新打开' ? 'reopen' : 'state'), from: change.from, to: change.to }]
        if (kind === 'people') return change.role === FIXER && change.add.length > 0 ? [{ ...base('new'), whom: change.add.map(nameOf) }] : []
        return change.key === 'field_note' ? [base('note')] : []
      })
      const said = one.comments.filter(({ at }) => at >= (comments ?? END))
      const last = said.at(-1)
      return {
        number, lease, upTo: { ...(records !== null && { records: Date.now() }), ...(comments !== null && { comments: Date.now() }) },
        changes: [...happened, ...said.map(({ id, at, by, text }) => ({ id: `${number} comment ${id}`, what: 'comment', at: toTheSecond(at), by: who(by), asked: [...text.matchAll(/lark_user_id_(\d+)/g)].map(([, lark]) => lark) }))],
        ...(wantsWords && last && { last: { by: who(last.by), at: toTheSecond(last.at), text: last.text } })
      }
    },
    changes: (found) => call('changes', { found }),
    /** All of it, as the plugin does it every five minutes. @returns what it was told to look at closer */
    async round() {
      const { watched } = await computer.begin()
      if (watched.length === 0) return []
      const { toRead } = await computer.lists(watched.map(computer.list))
      for (const one of toRead) await computer.changes([computer.findOut(one)])
      return toRead
    },
    async leave() {
      await call('signed-out')
      computer.login = randomUUID()
    },
    /** What the page 告诉谁 of an iteration says to them. */
    toldIn: (iteration, space) => link.call('GET', `/api/feishu/project/told?iteration=${iteration}&space=${space}`),
    mine: () => link.call('GET', '/api/feishu/project/mine')
  }
  return computer
}

/**
 * Stands in for `meegle`, the command-line tool of Feishu Project, and for the Feishu behind it. It takes the words that
 * the plugin gives the real one and answers in the same form (1.0.26 and 1.0.30); everybody and everything in here is
 * made up. How the answers of reading commands are made was seen once with the real one, reading only; how it fails, with
 * the real program (1.0.30) and a made-up server beside it. `becomes('1.0.9')`: it refuses what the real one of that version
 * refuses, which does not count what stands in `--params` for something that a command needs.
 *
 * Nobody has ever written anything with the real one from here. To be looked at when it is tried for real, as this is
 * only what its help and README say, or a guess:
 *   - what `workitem create`, `workitem update`, `workflow transition-state` and `comment add` answer, and the words with
 *     which Feishu refuses a change (`ErrNoPermission`), a status that wants something first, and a space of others
 *   - that a list and one defect give the time of the last change to the same second, and the same title
 *   - how a picture that was sent as `![name](address)<!-- token -->` stands in a comment that is read, and whether a
 *     comment can have words together with `file_token`
 *   - `workflow list-state-required` where something is required: only its answer `{}` was seen
 *   - that `role_operate` takes the id of a role as `role_key`, and the order of two of them
 *   - whether Feishu writes the text of a note a little otherwise than it was given
 *   - the two steps of `auth login --device-code`: the names of what the first one answers, and of the states of the second
 *
 * Feishu is one file, `feishu.json` in the folder `FAKE_FEISHU`; see `SPACE` and `fakeFeishu` for what is in it. Beside it:
 *   calls.jsonl       { "at", "as", "words", "params", "reports" }, one line for each time that it was run; `reports`: the real
 *                     one would tell its makers when it fails, as `MEEGLE_TELEMETRY` is not `disabled`
 *   meanwhile.json    what somebody else does right before or right after a command, each once: see `meanwhile`
 *   files/            what was uploaded, by its token
 * Each person has a folder of their own, `FAKE_MEEGLE_HOME`:
 *   login.json        { "as": key or null, "isOver"?: true, "wasNever"?: true }
 *   agree.json        what they do with the address of a login: { "as": key }, or { "refused": true }
 *   mood              one word, and behind it the command that it is for: `offline comment add`
 *     signed_out, login_over    nobody is signed in any more; Feishu takes the login no more
 *     offline, slow, odd        it does not get through; takes longer than anybody waits; answers something that nobody understands
 *     refused                   Feishu says no to it, for good
 *     silent, lost              it is done, and then nothing is said; or it says that it did not get through
 *     held                      it waits, before it does anything, until `go()`; `late`: it waits with its answer
 *   says.json         what it says to a command in the place of all that, word for word, and how it ends: see `says`
 */
import { createHash } from 'node:crypto'
import { appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const THIS_FILE = fileURLToPath(import.meta.url)
/** Longer than anybody waits for one command. */
const TOO_LONG = 60_000
const PER_PAGE = 20

// ----- what tests are written with -----

export const [LI, WANG, ZHOU, ZHAO] = ['7000000000000000001', '7000000000000000002', '7000000000000000003', '7000000000000000004']
export const NAMES = { [LI]: '小李', [WANG]: '小王', [ZHOU]: '小周', [ZHAO]: '小赵' }
/** So long that a number cannot hold it. */
export const [SPRINT, NEXT_SPRINT] = ['6000000000000000101', '6000000000000000102']
export const FIXER = 'role_f1a2b3'
const TESTER = 'role_t4c5d6'

/** The one space that is there to begin with. `asks`: what has to be filled in before a defect can have that status. */
export const SPACE = {
  key: 'aaaaaaaaaaaaaaaaaaaaaaaa', name: '演示空间', simple: 'demo', defect: 'dddddddddddddddddddddddd', word: 'bug', members: null,
  roles: [{ id: 'role_r7e8f9', name: '报告人' }, { id: FIXER, name: '经办人' }, { id: TESTER, name: '验证人' }],
  states: [
    { key: 'started', name: '待处理', waitsFor: FIXER, to: ['doing', 'fixed', 'delay', 'closed'] },
    { key: 'doing', name: '处理中', waitsFor: FIXER, to: ['fixed', 'delay'] },
    { key: 'fixed', name: '已修复', waitsFor: TESTER, to: ['reopen', 'closed'] },
    { key: 'reopen', name: '重新打开', waitsFor: FIXER, to: ['fixed', 'delay'] },
    { key: 'delay', name: '延期', waitsFor: FIXER, to: ['doing'], asks: ['field_reason'] },
    { key: 'closed', name: '已关闭', isDone: true, to: [] }
  ],
  fields: [
    { key: 'field_within', name: '关联迭代', type: 'workitem_related_multi_select' },
    { key: 'severity', name: '严重程度', type: 'select', options: [['sev_a', '致命'], ['sev_b', '严重'], ['sev_c', '一般']] },
    { key: 'priority', name: '优先级', type: 'select', options: [['pri_a', 'P0'], ['pri_b', 'P1'], ['pri_c', 'P2']] },
    { key: 'field_back', name: 'Reopen 次数', type: 'number' }, { key: 'field_note', name: '备注', type: 'multi_text' }, { key: 'field_files', name: '附件', type: 'multi-file' },
    { key: 'field_reason', name: '延期原因', type: 'text' }, { key: 'field_env', name: '环境', type: 'text' }, { key: 'template', name: '模板', type: '_template', options: [['1000001', '缺陷流程']] }
  ],
  required: ['name', 'field_within', 'severity']
}

/**
 * A Feishu to begin with: 小李 repairs, 小王 tests, 小周 and 小赵 are in the space as well; one iteration that runs and one after it.
 * @param {string} folder an empty one
 */
export function fakeFeishu(folder) {
  const file = path.join(folder, 'feishu.json')
  mkdirSync(path.join(folder, 'files'), { recursive: true })
  writeFileSync(file, JSON.stringify({
    people: Object.entries(NAMES).map(([key, name]) => ({ key, name, email: `${key.at(-1)}@example.com`, lark: `8${key.slice(1)}` })),
    spaces: [SPACE], defects: [],
    iterations: [{ id: SPRINT, space: SPACE.key, name: '第一个迭代', isDone: false, group: 'oc_demo' }, { id: NEXT_SPRINT, space: SPACE.key, name: '第二个迭代', isDone: false }]
  }))
  const read = () => JSON.parse(readFileSync(file, 'utf8'))
  const change = (work) => inTurn(file, work)
  const feishu = {
    folder, read, change,
    defect: (number) => read().defects.find((one) => one.number === number),
    /** A new defect; `about` says what differs. @returns its number */
    put(about = {}) {
      const number = about.number ?? `10000${String(read().defects.length + 1).padStart(5, '0')}`
      const at = about.updatedAt ?? Date.now()
      change((all) => {
        const roles = { role_r7e8f9: [WANG], [FIXER]: [LI], [TESTER]: [WANG], ...about.roles }
        all.defects.push({
          number, space: SPACE.key, iterations: [SPRINT], title: `缺陷 ${number.slice(-2)}`, state: '待处理', note: '', reporter: WANG, sentBack: 0, comments: [], files: [], hiddenFrom: [],
          values: { severity: 'sev_c', ...about.values }, changes: [{ kind: 'made', at, by: about.reporter ?? WANG }], ...about, roles, updatedAt: at
        })
      })
      return number
    },
    /** Somebody does something in Feishu itself, without any plugin. */
    does: (by, number, what) => change((all) => happens(all, { by, number, ...what })),
    /** The same, but only once a command is run: `on`, as `workitem update`; right `before` it, or right after it. */
    meanwhile(on, { before = false, by, number, ...what }) {
      const others = path.join(folder, 'meanwhile.json')
      const all = existsSync(others) ? JSON.parse(readFileSync(others, 'utf8')) : []
      writeFileSync(others, JSON.stringify([...all, { on, before, does: { by, number, ...what } }]))
    },
    /** Each time that it was run, less those that only look who is signed in. */
    calls: (command = '') => (existsSync(path.join(folder, 'calls.jsonl')) ? readFileSync(path.join(folder, 'calls.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [])
      .filter(({ words }) => words[0] !== 'auth' && words.join(' ').startsWith(command)),
    install: (home, as) => installMeegle(home, folder, as)
  }
  return feishu
}

/**
 * Puts it where npm would put the real one, for one person; `path` is for the PATH.
 * @param {string} home a folder of this person's own
 * @param {string | null} [as] the key of whoever is signed in there to begin with
 */
function installMeegle(home, feishu, as = null) {
  /** The program in this folder is another version from now on, and what stands beside it says so. */
  const putIn = (folder, version) => {
    mkdirSync(folder, { recursive: true })
    const file = path.join(folder, `meegle-${process.platform}-${process.arch}`)
    writeFileSync(`${file}.new`, `#!/bin/sh\nFAKE_VERSION=${version} FAKE_FEISHU=${quoted(feishu)} FAKE_MEEGLE_HOME=${quoted(own)} exec ${quoted(process.execPath)} ${quoted(THIS_FILE)} "$@"\n`, { mode: 0o755 })
    renameSync(`${file}.new`, file)
    return file
  }
  const [bin, inPackage, own] = [path.join(home, 'npm', 'bin'), path.join(home, 'npm', 'lib', 'node_modules', '@lark-project', 'meegle', 'bin'), path.join(home, 'meegle')]
  for (const one of [bin, inPackage, own]) mkdirSync(one, { recursive: true })
  const quoted = (text) => `'${text.replaceAll("'", String.raw`'\''`)}'`
  /** As when npm puts another version in its place. */
  const becomes = (version) => {
    writeFileSync(path.join(inPackage, '..', 'package.json'), JSON.stringify({ name: '@lark-project/meegle', version }))
    return putIn(inPackage, version)
  }
  const program = becomes('1.0.26')
  // The real one starts the program beside it, after a look for a newer version. Nobody should need this one.
  writeFileSync(path.join(inPackage, 'meegle.js'), '#!/bin/sh\necho "this is not the program itself" >&2\nexit 9\n', { mode: 0o755 })
  if (!existsSync(path.join(bin, 'meegle'))) symlinkSync(path.relative(bin, path.join(inPackage, 'meegle.js')), path.join(bin, 'meegle'))
  const write = (name, content) => {
    writeFileSync(path.join(own, `${name}.new`), content)
    renameSync(path.join(own, `${name}.new`), path.join(own, name))
  }
  const meegle = {
    path: bin, program, becomes,
    /** What the plugin has fetched for itself. */
    isFetched: (version) => putIn(path.join(home, '.orca-team-sessions', 'tools', `meegle-${version}`), version),
    signedInAs: (key, more = {}) => write('login.json', JSON.stringify({ as: key, ...(key === null && { wasNever: true }), ...more })),
    /** What this person does with the address of the login that is asked for next, or already. */
    agrees: (key) => write('agree.json', JSON.stringify({ as: key })),
    refuses: () => write('agree.json', JSON.stringify({ refused: true })),
    mood: (words = 'ok') => {
      rmSync(path.join(own, 'go'), { force: true })
      write('mood', words)
    },
    /** From now on it answers this command so, whatever it would say itself; without a command, everything as before. @param {{ out?: string, err?: string, exit?: number }} [how] */
    says: (command, { out = '', err = '', exit = 0 } = {}) => {
      const all = command ? JSON.parse(existsSync(path.join(own, 'says.json')) ? readFileSync(path.join(own, 'says.json'), 'utf8') : '[]') : []
      write('says.json', JSON.stringify(command ? [{ command, out, err, exit }, ...all] : []))
    },
    /** What was `held` or `late` goes on. */
    go: () => write('go', ''),
    /** Whether something waits for `go`. */
    waits: () => existsSync(path.join(own, 'waits'))
  }
  meegle.signedInAs(as)
  return meegle
}

// ----- the Feishu behind it -----

/** Changes a file while nobody else does: two that write at the same moment are both to be found in it. */
function inTurn(file, work) {
  const lock = `${file}.lock`
  for (;;) {
    try {
      closeSync(openSync(lock, 'wx'))
      break
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
  }
  try {
    const content = JSON.parse(readFileSync(file, 'utf8'))
    const said = work(content)
    writeFileSync(`${file}.new`, JSON.stringify(content))
    renameSync(`${file}.new`, file)
    return said
  } finally {
    rmSync(lock)
  }
}

/** What somebody does to a defect: `to` a status by its name, `note`, `values`, `roles`, `title`, `comment`, `iterations`, `hiddenFrom`. All of it is in the records, but for the last and the comments. */
function happens(all, { by, number, to, note, values = {}, roles = {}, title, comment, iterations, hiddenFrom, at = Date.now() }) {
  const one = all.defects.find((defect) => defect.number === number)
  const before = structuredClone(one)
  if (hiddenFrom) one.hiddenFrom = hiddenFrom
  if (comment) one.comments.push({ id: `9${String(at).padStart(15, '0')}${String(one.comments.length).padStart(3, '0')}`, by, at, file: '', notified: [], ...(typeof comment === 'string' ? { text: comment } : comment) })
  if (to) {
    one.state = to
    one.changes.push({ kind: 'state', at, by, from: before.state, to })
    if (to === '重新打开') one.sentBack++
  }
  if (title !== undefined) one.changes.push({ kind: 'field', at, by, key: 'name', to: [one.title = title] })
  if (note !== undefined) one.changes.push({ kind: 'field', at, by, key: 'field_note', to: [one.note = note] })
  if (iterations) one.changes.push({ kind: 'field', at, by, key: 'field_within', to: one.iterations = iterations })
  for (const [key, value] of Object.entries(values)) one.changes.push({ kind: 'field', at, by, key, to: [one.values[key] = value] })
  for (const [role, people] of Object.entries(roles)) {
    const were = one.roles[role] ?? []
    one.roles[role] = people
    one.changes.push({ kind: 'people', at, by, role, add: people.filter((key) => !were.includes(key)), gone: were.filter((key) => !people.includes(key)) })
  }
  // A comment changes nothing on the defect itself.
  if (one.changes.length > before.changes.length) one.updatedAt = at
}

// ----- what it says -----

/** What the tool says when something is wrong, on stderr; it ends with 1. */
class Refusal extends Error {}
const refusal = (code, message, more = {}) => new Refusal(JSON.stringify({ data: null, error: { code, message, retryable: code !== 'AUTH_REQUIRED', ...more }, meta: { logid: '0' } }, null, 2))
const fromServer = (name, message) => refusal('SERVER_CALL_FAILED', `error=${name},message=${message},retriable=false`)
const unreached = () => refusal('UNKNOWN', 'http request: Post "https://project.feishu.cn/mcp_server/v1": dial tcp 127.0.0.1:443: connect: connection refused', { retryable: false })
const timedOut = () => refusal('SERVER_TIMEOUT', 'request timed out, please check your network connection and retry', { suggestion: 'check your network or try again later' })
const notFound = (number) => fromServer('WorkItemNotFound', `work item ${number} was not found.`)

const inFeishu = (name) => path.join(process.env.FAKE_FEISHU, name)
const atHome = (name) => path.join(process.env.FAKE_MEEGLE_HOME, name)
const readJson = (file, otherwise = null) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : otherwise)
const feishuNow = () => readJson(inFeishu('feishu.json'))
const me = () => readJson(atHome('login.json')).as

/** A number that is too long for one here: it stands in the answer without quotes. */
const asNumber = (digits) => `#number:${digits}`
const asText = (answer) => JSON.stringify(answer, null, 2).replace(/"#number:(\d+)"/g, '$1')
/** Times are by the clock of Beijing. A list and a comment do not say so. */
const inBeijing = (at) => new Date(at + 8 * 3_600_000).toISOString().slice(0, 19)
const spaced = (at) => inBeijing(at).replace('T', ' ')

const personIn = (all, key) => {
  const { name = key, email = '' } = all.people.find((one) => one.key === key) ?? {}
  return { email, key, name }
}
const userIn = (all, key) => {
  const { name, email } = personIn(all, key)
  return { email, name_cn: name, name_en: name, user_key: key }
}
const spaceIn = (all, asked) => {
  const space = all.spaces.find(({ key, simple, name }) => [key, simple, name].includes(asked))
  if (!space || (space.members && !space.members.includes(me()))) throw fromServer('ErrProjectNoPermission', 'No Permission')
  return space
}
const stateIn = (space, name) => space.states.find((state) => state.name === name)
const fieldIn = (space, key) => space.fields.find((field) => field.key === key)
const optionIn = (space, key, id) => {
  const found = fieldIn(space, key)?.options?.find(([option]) => option === id)
  return found ? { label: found[1], value: found[0] } : null
}
const waitsFor = (space, defect) => {
  const { waitsFor: role } = stateIn(space, defect.state)
  return role ? defect.roles[role] ?? [] : []
}
const isSeen = (defect) => !defect.hiddenFrom.includes(me())

function defectIn(all, { 'project-key': asked, 'work-item-id': number }) {
  if (!/^\d+$/.test(number ?? '')) throw fromServer('ErrInvalidParamsStable', `params is invalid,strconv.ParseInt: parsing ${JSON.stringify(number)}: invalid syntax`)
  const space = spaceIn(all, asked)
  const defect = all.defects.find((one) => one.number === number && one.space === space.key)
  if (!defect || !isSeen(defect)) throw notFound(number)
  return { space, defect }
}

/** A field of one defect, as `workitem get` has it. */
function valueOf(all, space, defect, key) {
  const field = fieldIn(space, key)
  if (key === 'current_status_operator') return waitsFor(space, defect).map((one) => personIn(all, one))
  if (key === 'archiving_status') return String(stateIn(space, defect.state).isDone === true)
  if (key === 'field_within') {
    const those = defect.iterations.map((id) => ({ id: asNumber(id), name: all.iterations.find((one) => one.id === id)?.name ?? '' }))
    return field.type.includes('multi') ? those : those[0] ?? null
  }
  if (key === 'field_note') return defect.note
  if (key === 'field_back') return String(defect.sentBack)
  if (key === 'field_files') return defect.files
  return field?.type === 'select' ? optionIn(space, key, defect.values[key]) : defect.values[key] ?? null
}

/** The same as a list has it. */
function cellOf(all, space, defect, key) {
  const users = (keys) => (keys.length > 1 ? { user_value_list: keys.map((one) => userIn(all, one)) } : keys[0] ? { user_value: userIn(all, keys[0]) } : null)
  const [, role] = /^__role_.*_(role_\w+)$/.exec(key) ?? []
  if (role) return users(defect.roles[role] ?? [])
  const state = stateIn(space, defect.state)
  const cells = {
    work_item_id: () => ({ long_value: asNumber(defect.number) }), name: () => ({ string_value: defect.title }), work_item_status: () => ({ key_label_value_list: [{ key: state.key, label: state.name }] }),
    archiving_status: () => ({ bool_value: state.isDone === true }), current_status_operator: () => users(waitsFor(space, defect)), updated_at: () => ({ string_value: spaced(defect.updatedAt) }), owner: () => users([defect.reporter]),
    field_within: () => ({ key_label_value_list: defect.iterations.map((id) => ({ key: id, label: all.iterations.find((one) => one.id === id)?.name ?? '' })) })
  }
  if (cells[key]) return cells[key]()
  const chosen = optionIn(space, key, defect.values[key])
  return chosen && { key_label_value: { key: chosen.value, label: chosen.label } }
}

const iterationCell = (one, key) => ({
  work_item_id: { long_value: asNumber(one.id) }, name: { string_value: one.name }, work_item_status: { key_label_value_list: [{ key: one.isDone ? 'end' : 'doing', label: one.isDone ? '已结束' : '进行中' }] },
  archiving_status: { bool_value: one.isDone }, archiving_date: one.isDone ? { string_value: '2026-12-20 10:00:00' } : null, start_time: { string_value: '2026-12-01 00:00:00' }
}[key] ?? null)

/** Reads a query as the plugin writes them, and no other: what is written otherwise, the real one may not know either. */
function queried(all, mql) {
  const [, asked, space, kind, where = '', order, limit] = /^SELECT (.+) FROM `(\w+)`\.`(\w+)`(?: WHERE (.+))? ORDER BY `(\w+)` DESC LIMIT (\d+)$/.exec(mql) ?? []
  if (!asked) throw fromServer('ErrMQLSyntax', `syntax error near ${mql.slice(0, 40)}`)
  const at = spaceIn(all, space)
  const keys = asked.split(', ').map((key) => /^`(\w+)`$/.exec(key)[1])
  if (kind === 'sprint') return { keys, cells: iterationCell, found: all.iterations.filter((one) => one.space === at.key), limit }
  let found = all.defects.filter((one) => one.space === at.key && isSeen(one))
  for (const condition of where ? where.split(' AND ') : []) {
    const [, within] = /^`field_within` in \((.+)\)$/.exec(condition) ?? []
    const [, since] = /^`updated_at` >= '(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)'$/.exec(condition) ?? []
    if (within) {
      const ids = within.split(', ').map((one) => /^'<id:(\d+)>'$/.exec(one)[1])
      found = found.filter(({ iterations }) => iterations.some((id) => ids.includes(id)))
    } else if (since) found = found.filter(({ updatedAt }) => inBeijing(updatedAt) >= since)
    else if (condition === '`archiving_status` = false') found = found.filter(({ state }) => !stateIn(at, state).isDone)
    else throw fromServer('ErrMQLSyntax', `syntax error near ${condition}`)
  }
  if (order === 'updated_at') found.sort((a, b) => b.updatedAt - a.updatedAt)
  return { keys, cells: (one, key) => cellOf(all, at, one, key), found, limit }
}

/** What stands in the records of one change: a status is in there twice, and whom it waits for since then once. */
function recordsOf(space, defect, { kind, at, by, ...what }) {
  const who = by ? { operator: by, operator_type: 'user', source: null, source_type: null } : { operator: '7000000000000009999', operator_type: 'auto', source: '7000000000000009999', source_type: 'auto' }
  const nothing = { add: [], belong_object: null, delete: [], extra: null, new: [], object: null, object_property: null, old: [], status_values: null }
  const record = (module, contents, how = 'modify') => ({
    op_record_module: module, operation_time: at, operation_type: how, ...who, project_key: space.key, work_item_id: asNumber(defect.number), work_item_type_key: space.defect, record_contents: [{ ...nothing, ...contents }]
  })
  const itself = { object_type: 'work_item', object_value: defect.number }
  if (kind === 'made') return [record('work_item_mod', { object: itself }, 'create')]
  if (kind === 'state') {
    const change = { old: [stateIn(space, what.from).key], new: [stateIn(space, what.to).key], object_property: 'workitem_status' }
    return [
      record('work_item_mod', { ...change, object: itself }), record('field_mod', { ...change, object: { object_type: 'field', object_value: 'work_item_status' } }),
      record('field_mod', { new: ['role_b'], old: ['role_a'], object: { object_type: 'field', object_value: 'current_status_operator_role' } })
    ]
  }
  if (kind === 'people') return [record('role_and_user_mod', { add: what.add, delete: what.gone, object: { object_type: 'role', object_value: `${defect.number}_${what.role}` } })]
  return [record('field_mod', { new: what.to, object: { object_type: 'field', object_value: what.key } })]
}

/** Which fields a status still wants of a defect. */
const lacking = (state, defect) => (state.asks ?? []).filter((key) => !defect.values[key])

/** Whether whoever is signed in may change this one: everybody may but those whom it names. */
function requireMay(defect) {
  if (defect.lockedFor?.includes(me())) throw fromServer('ErrNoPermission', '你没有权限修改这个工作项')
}

function changeFields(defect, fields) {
  const changes = { values: {} }
  for (const { field_key: key, field_value: value } of fields) {
    if (typeof value !== 'string') throw fromServer('ErrInvalidParamsStable', `field ${key}: field_value should be a string`)
    if (key === 'field_note') changes.note = value
    else if (key === 'name') changes.title = value
    else if (key === 'field_within') changes.iterations = value.replace(/[[\]\s]/g, '').split(',')
    else if (key === 'field_files') defect.files = JSON.parse(value)
    else changes.values[key] = value
  }
  return changes
}

const ANSWERS = {
  'user me': () => userIn(feishuNow(), me()),
  /** By a key, an address, or all of a name. */
  'user search': ({ 'user-keys': asked, 'need-all-status': all }) => {
    if (asked.length > 20) throw fromServer('ErrInvalidParamsStable', 'user_keys: at most 20')
    const feishu = feishuNow()
    return feishu.people.filter(({ key, name, email, hasLeft }) => (all || !hasLeft) && [key, name, email].some((one) => asked.includes(one)))
      .map((one) => ({ avatar_url: '', ...userIn(feishu, one.key), lark_user_id: asNumber(one.lark), status: 'activated', username: one.key }))
  },
  'project search': ({ 'project-key': asked }) => {
    const mine = feishuNow().spaces.filter(({ members }) => !members || members.includes(me()))
    const projects = mine.filter(({ key, simple, name }) => !asked || [key, simple, name].includes(asked)).map(({ key, name, simple }) => ({ name, project_key: key, simple_name: simple }))
    return { pagination: { has_more: false, page_num: 1, page_size: 50, total: projects.length }, projects }
  },
  'workitem meta-types': ({ 'project-key': asked }) => {
    const space = spaceIn(feishuNow(), asked)
    const type = (name, key, word) => ({ api_name: word, enable_model_resource_lib: false, is_disable: 2, name, type_key: key })
    return { list: [type('需求', 'story', 'story'), type('迭代', 'sprint', 'sprint'), type('缺陷', space.defect, space.word)] }
  },
  'workitem meta-fields': ({ 'project-key': asked, 'work-item-type': kind, 'page-num': page = '1' }) => {
    const space = spaceIn(feishuNow(), asked)
    const own = kind === 'sprint' ? [] : space.fields
    const list = [
      { field_key: 'name', field_name: '名称', field_type: 'text' },
      { field_key: 'work_item_status', field_name: '状态', field_type: '_work_item_status', option: space.states.map(({ key, name }) => ({ option_id: key, option_name: name })) },
      ...own.map(({ key, name, type, options }) => ({ field_key: key, field_name: name, field_type: type, ...(options && { option: options.map(([id, called]) => ({ option_id: id, option_name: called })) }) }))
    ]
    return { list: page === '1' ? list : [], pagination: { has_more: false, page_num: Number(page), page_size: 50, total: list.length } }
  },
  'workitem meta-roles': ({ 'project-key': asked }) => {
    const { roles } = spaceIn(feishuNow(), asked)
    return { list: roles.map(({ id, name }) => ({ role_id: id, role_name: name })), pagination: { has_more: false, page_num: 1, page_size: 50, total: roles.length } }
  },
  'workitem meta-create-fields': ({ 'project-key': asked }) => {
    const space = spaceIn(feishuNow(), asked)
    const field = (key, name, type) => ({ default_value: { default_appear: 2, value: null }, field_alias: '', field_key: key, field_name: name, field_type_key: type, is_required: space.required.includes(key) ? 1 : 2 })
    return { FieldConfList: [field('name', '名称', 'text'), ...space.fields.map(({ key, name, type }) => field(key, name, type))] }
  },
  'workitem query': ({ mql, 'session-id': session, 'group-pagination-list': pages }) => {
    // The name of a question has it all in it: nothing has to be kept from one time to the next.
    const { keys, cells, found, limit } = queried(feishuNow(), session ? Buffer.from(session, 'base64url').toString() : mql)
    const page = pages ? JSON.parse(pages)[0].page_num : 1
    const rows = found.slice((page - 1) * limit, page * limit)
    return {
      data: rows.length > 0 ? { 1: rows.map((one) => ({ moql_field_list: keys.map((key) => ({ key, name: key, value: cells(one, key), value_type: '' })) })) } : null,
      extra_info: null, list: [{ count: found.length, group_infos: [{ group_id: '1', group_name: '' }] }], search_status_info: null, session_id: session ?? Buffer.from(mql).toString('base64url')
    }
  },
  'workitem get': (options) => {
    const all = feishuNow()
    const iteration = all.iterations.find(({ id }) => id === options['work-item-id'])
    if (iteration) return { work_item_attribute: { work_item_id: iteration.id, work_item_name: iteration.name }, work_item_fields: [{ key: 'group_type', name: '群', value: iteration.group ? { group_id: iteration.group } : null }], pagination: null }
    const { space, defect } = defectIn(all, options)
    const keys = options.fields === '_all' ? ['current_status_operator', 'archiving_status', ...space.fields.map(({ key }) => key)] : (options.fields?.split(',') ?? ['current_status_operator'])
    const state = stateIn(space, defect.state)
    return {
      work_item_attribute: {
        create_by: personIn(all, defect.reporter), create_time: `${inBeijing(defect.changes[0].at)}+08:00`, owned_project: { key: space.key, name: space.name, simple_name: space.simple },
        role_members: space.roles.map(({ id, name }) => ({ key: id, name, ...(defect.roles[id]?.length > 0 && { members: defect.roles[id].map((key) => personIn(all, key)) }) })),
        template: { id: 1_000_001, name: '缺陷流程' }, update_time: `${inBeijing(defect.updatedAt)}+08:00`, updated_by: personIn(all, defect.changes.at(-1).by ?? defect.reporter),
        work_item_id: defect.number, work_item_mod: '状态流', work_item_name: defect.title, work_item_status: { key: state.key, name: state.name }, work_item_type: { key: space.defect, name: '缺陷' }
      },
      work_item_fields: keys.map((key) => ({ key, name: fieldIn(space, key)?.name ?? key, value: valueOf(all, space, defect, key) })), pagination: null
    }
  },
  'workitem list-op-records': (options) => {
    const { space, defect } = defectIn(feishuNow(), options)
    const [start, end] = [Number(options.start ?? 0), Number(options.end ?? Infinity)]
    return { has_more: false, op_records: defect.changes.filter(({ at }) => at >= start && at <= end).flatMap((change) => recordsOf(space, defect, change)) }
  },
  'workitem update': (options) => writing((all) => {
    const { defect } = defectIn(all, options)
    requireMay(defect)
    const roles = {}
    for (const { op, role_key: role, user_keys: keys } of options['role-operate'] ?? []) {
      const were = roles[role] ?? defect.roles[role] ?? []
      roles[role] = op === 'add' ? [...new Set([...were, ...keys])] : were.filter((key) => !keys.includes(key))
    }
    happens(all, { by: me(), number: defect.number, ...changeFields(defect, options.fields ?? []), roles })
    return { success: true }
  }),
  'workitem create': (options) => writing((all) => {
    const space = spaceIn(all, options['project-key'])
    const given = Object.fromEntries(options.fields.map(({ field_key: key, field_value: value }) => [key, value]))
    const missing = space.required.filter((key) => !given[key])
    if (missing.length > 0) throw fromServer('ErrRequiredField', `${missing.join('、')} 是必填的`)
    const number = `10000${String(all.defects.length + 1).padStart(5, '0')}`
    const defect = { number, space: space.key, state: space.states[0].name, note: '', iterations: [], reporter: me(), sentBack: 0, comments: [], files: [], hiddenFrom: [], values: {}, updatedAt: Date.now(), roles: { role_r7e8f9: [me()] }, changes: [{ kind: 'made', at: Date.now(), by: me() }] }
    const { title, note = '', iterations, values } = changeFields(defect, options.fields.filter(({ field_key: key }) => key !== 'role_owners'))
    for (const { role, owners } of JSON.parse(given.role_owners ?? '[]')) defect.roles[role] = owners
    all.defects.push({ ...defect, title, note, iterations, values })
    return { work_item_id: asNumber(number), url: '' }
  }),
  'workflow list-state-transitions': (options) => {
    const { space, defect } = defectIn(feishuNow(), options)
    const from = stateIn(space, defect.state)
    const all = space.states.map(({ key }) => key)
    const transition = from.to.map((key) => {
      const to = space.states.find((state) => state.key === key)
      return { confirm_form: to.asks ? to.asks.map((field) => ({ class: 'field', key: field })) : null, id: 10_000_000 + all.indexOf(from.key) * 100 + all.indexOf(key), state_key: key, state_name: to.name }
    })
    return { state_key: from.key, state_name: from.name, transition: transition.length > 0 ? transition : null }
  },
  'workflow list-state-required': (options) => {
    const { space, defect } = defectIn(feishuNow(), options)
    const missing = lacking(space.states.find(({ key }) => key === options['state-key']), defect)
    return missing.length > 0 ? { form_items: missing.map((key) => ({ class: 'field', field_key: key, finished: false, form_item_type: 'field', key })) } : {}
  },
  'workflow transition-state': (options) => writing((all) => {
    const { space, defect } = defectIn(all, options)
    requireMay(defect)
    const [from, to] = [Math.floor((Number(options['transition-id']) - 10_000_000) / 100), (Number(options['transition-id']) - 10_000_000) % 100].map((at) => space.states[at])
    if (from?.name !== defect.state) throw fromServer('ErrTransitionNotFound', 'transition is not available for the current state')
    if (lacking(to, defect).length > 0) throw fromServer('ErrRequiredField', '有必填项没有填')
    happens(all, { by: me(), number: defect.number, to: to.name })
    return { success: true }
  }),
  'comment list': (options) => {
    const [start, page] = [Number(options['start-time'] ?? 0), Number(options['page-num'] ?? 1)]
    const all = defectIn(feishuNow(), options).defect.comments.filter(({ at }) => at >= start).sort((a, b) => a.at - b.at)
    const comments = all.slice((page - 1) * PER_PAGE, page * PER_PAGE)
    const total = comments.length > 0 ? all.length : 0 // what it says of a page that is not there
    return {
      comments: comments.map(({ id, by, at, text, file }) => ({ comment_id: id, content: text, created_at: spaced(at), creator: by, file_url: file })),
      pagination: { page_num: page, page_size: PER_PAGE, total, total_pages: Math.ceil(total / PER_PAGE) }
    }
  },
  'comment add': (options) => writing((all) => {
    const { defect } = defectIn(all, options)
    const text = (options.content ?? '').replace(/!\[([^\]\n]*)\]\(([^)\s]+)\)\s*<!--\s*([\w-]+)\s*-->/g, (_, name, address, token) => {
      if (!existsSync(inFeishu(`files/${token}`))) throw fromServer('ErrFileToken', 'file token is invalid')
      return `![${name}](${address})<!-- image:${JSON.stringify({ token })} -->`
    })
    const token = options['file-token']
    happens(all, { by: me(), number: defect.number, comment: { text, notified: options['notify-user-list'] ?? [], file: token ? `https://files.example.com/${token}` : '' } })
    return { action: 'create', success: true }
  })
}

const writing = (work) => inTurn(inFeishu('feishu.json'), work)

const typeOf = (name) => ({ png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf', txt: 'text/plain' })[path.extname(name).slice(1).toLowerCase()] ?? 'application/octet-stream'

/** `attachment`: the only two that take a word of their own behind the command. */
function carried(command, word, options) {
  defectIn(feishuNow(), options)
  if (command === 'attachment +upload') {
    if (!['13', '14', '15', '16'].includes(options['resource-type'])) throw new Refusal(`unknown --resource-type ${options['resource-type']}; expected one of 13|14|15|16`)
    const name = options.filename ?? path.basename(word)
    const token = `${options['resource-type']}-${createHash('sha1').update(`${word} ${Date.now()} ${process.pid}`).digest('hex').slice(0, 16)}`
    copyFileSync(word, inFeishu(`files/${token}`))
    writeFileSync(inFeishu(`files/${token}.json`), JSON.stringify({ name, type: options['content-type'] ?? typeOf(name) }))
    return { file_token: token, file_url: `https://files.example.com/${token}`, name, size: statSync(word).size, mime_type: options['content-type'] ?? typeOf(name) }
  }
  const token = word.split('/').at(-1)
  const { name, type } = readJson(inFeishu(`files/${token}.json`)) ?? {}
  if (!name) throw fromServer('ErrFileNotFound', 'file was not found')
  copyFileSync(inFeishu(`files/${token}`), options.output)
  return { path: options.output, size: statSync(options.output).size, name, mime_type: type }
}

/** Signing in goes in two steps; between them this person agrees in the browser, or does not. */
async function login(command, options) {
  const file = atHome('login.json')
  const mood = moodFor(command)
  if (mood === 'held') await untilGo()
  if (mood === 'offline') process.exit(2) // what it ends with when it could not ask
  if (command === 'auth status') {
    const { as, isOver, wasNever } = readJson(file)
    if (mood === 'late') await untilGo()
    if (as && !isOver) return { authenticated: true, expires_in_minutes: 100, host: 'project.feishu.cn' }
    console.log(JSON.stringify({ authenticated: false, host: 'project.feishu.cn', reason: wasNever ? 'no local token' : 'token rejected by server' }))
    process.exit(1)
  }
  if (command === 'auth logout') {
    writeFileSync(file, JSON.stringify({ as: null, wasNever: true }))
    return { success: true }
  }
  if (options.phase === 'init') return { device_code: 'device-1', client_id: 'client-1', user_code: 'ABCD-EFGH', verification_uri: 'https://project.feishu.cn/device', verification_uri_complete: 'https://project.feishu.cn/device?code=ABCD-EFGH', expires_in: 600, interval: 1 }
  const said = readJson(atHome('agree.json'))
  if (said?.refused) throw refusal('DEVICE_CODE_FAILED', 'access_denied')
  if (!said) return { status: 'authorization_pending' }
  rmSync(atHome('agree.json'))
  writeFileSync(file, JSON.stringify({ as: said.as }))
  return { status: 'ok' }
}

// ----- being run -----

/** Lists can be given with commas between them, or as JSON in `--params`. */
const LISTS = ['user-keys', 'notify-user-list']
/** What a command cannot do without. Before 1.0.18 it has to be an option of its own, as seen with the real 1.0.9 on 2026-12-25. */
const NEEDS = {
  'user search': ['user-keys'], 'comment add': ['work-item-id'], 'workitem update': ['work-item-id'], 'workitem create': ['work-item-type'], 'workflow transition-state': ['transition-id', 'work-item-id']
}
const isOld = () => /^1\.0\.(?:\d|1[0-7])$/.test(process.env.FAKE_VERSION ?? '')

/** `--name=value`, `--name`, and `--params`: JSON, or `@` and the name of a file with it. What stands without a name is for `attachment`. */
function optionsOf(words) {
  const [options, plain] = [{}, []]
  for (const word of words) {
    const [, name, value] = /^--([\w-]+)(?:=([\s\S]*))?$/.exec(word) ?? []
    if (!name) plain.push(word)
    else if (name === 'params') for (const [key, given] of Object.entries(JSON.parse(value.startsWith('@') ? readFileSync(value.slice(1), 'utf8') : value))) options[key.replaceAll('_', '-')] = given
    else options[name] = LISTS.includes(name) ? value.split(',') : value ?? true
  }
  return { options, plain }
}

/** In what mood it is for this command. */
function moodFor(command) {
  const [mood = 'ok', ...only] = existsSync(atHome('mood')) ? readFileSync(atHome('mood'), 'utf8').trim().split(/\s+/).filter(Boolean) : []
  return command.startsWith(only.join(' ')) ? mood : 'ok'
}

async function untilGo() {
  writeFileSync(atHome('waits'), '')
  while (!existsSync(atHome('go'))) await sleep(20)
  rmSync(atHome('waits'), { force: true })
}

/** What somebody else does right before a command, or right after it. */
function others(command, isBefore) {
  const file = inFeishu('meanwhile.json')
  const all = readJson(file, [])
  const now = all.filter(({ on, before }) => command.startsWith(on) && before === isBefore)
  if (now.length === 0) return
  writeFileSync(file, JSON.stringify(all.filter((one) => !now.includes(one))))
  for (const { does } of now) writing((feishu) => happens(feishu, does))
}

async function answer(words) {
  const command = words.slice(0, 2).join(' ')
  if (command === 'version') return process.env.FAKE_VERSION
  const { options, plain } = optionsOf(words.slice(2))
  if (words[0] === 'auth') return login(command, options)
  const { as, isOver, wasNever } = readJson(atHome('login.json'))
  const mood = moodFor(command)
  // The commands are what Feishu tells whoever is signed in: without that, there are none.
  if (wasNever || (!ANSWERS[command] && words[0] !== 'attachment')) throw new Refusal(`unknown command "${words[0]}" for "meegle"`)
  const lacking = isOld() ? (NEEDS[command] ?? []).filter((name) => !words.some((word) => word.startsWith(`--${name}=`))) : []
  if (lacking.length > 0) throw new Refusal(`required flag(s) ${lacking.map((name) => `"${name}"`).join(', ')} not set`)
  if (mood === 'held') await untilGo()
  if (mood === 'slow') await sleep(TOO_LONG)
  if (!as || mood === 'signed_out') throw refusal('AUTH_REQUIRED', 'authentication required', { suggestion: 'Re-run with --device-code, e.g.: meegle auth login --device-code --host <host>' })
  if (isOver || mood === 'login_over') throw refusal('SERVER_HTTP_ERROR', 'server returned error (401)')
  if (mood === 'offline') throw unreached()
  if (mood === 'refused') throw fromServer('ErrNoPermission', '你没有权限修改这个工作项')
  if (mood === 'odd') return '<!doctype html><title>飞书项目</title>'
  others(command, true)
  const said = asText(words[0] === 'attachment' ? carried(command, plain[0], options) : ANSWERS[command](options))
  others(command, false)
  if (mood === 'late') await untilGo()
  if (mood === 'silent') await sleep(TOO_LONG)
  if (mood === 'lost') throw timedOut()
  return said
}

if (process.argv[1] && realpathSync(process.argv[1]) === THIS_FILE) {
  const words = process.argv.slice(2)
  const given = words.find((word) => word.startsWith('--params=@'))
  appendFileSync(inFeishu('calls.jsonl'), `${JSON.stringify({ at: Date.now(), as: me(), words, reports: process.env.MEEGLE_TELEMETRY !== 'disabled', ...(given && { params: readJson(given.slice('--params=@'.length)) }) })}\n`)
  const instead = readJson(atHome('says.json'), []).find(({ command }) => words.join(' ').startsWith(command))
  if (instead) {
    process.stderr.write(instead.err)
    process.stdout.write(instead.out)
    process.exitCode = instead.exit
  } else try {
    const said = await answer(words)
    console.log(typeof said === 'string' ? said : JSON.stringify(said, null, 2))
  } catch (error) {
    if (!(error instanceof Refusal)) throw error
    console.error(error.message)
    process.exitCode = 1
  }
}

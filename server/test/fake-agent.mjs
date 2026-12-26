/**
 * Stands in for the programs of Claude and Codex on the team server: it is started as they are, says what they say in the form in
 * which they say it, and does what `play.json` beside it tells it to. No model is asked. Of itself it only does what is
 * good: it reads all of its sessions, writes a note for each, and finds nothing. What a test wants of it instead are `steps`:
 *
 *   { do: 'reads', lines: 3 }                 only so many lines of each session; without `lines` all of them
 *   { do: 'notes' }                           a note for each of its sessions
 *   { do: 'puts', result, note }              result/changes.json and result/DONE. In a place, `at: '?'` is filled in with where the quote stands
 *   { do: 'says', words }                     as the agent, for everybody to read
 *   { do: 'complains', words }                on the other output, which nobody is to read
 *   { do: 'uses', name, input }               a tool, and nothing comes of it
 *   { do: 'writes', file, words }             a file, wherever that is
 *   { do: 'has', tools, servers }             what it says at its beginning that it has
 *   { do: 'uses-up', input, output }          of what a model takes, before it says what all of it has cost
 *   { do: 'costs', dollars, input, output }   what it says at its end
 *   { do: 'starts', count, every, away, holds }  programs that do not end by themselves: `away` in a session of their own, `holds` its output
 *   { do: 'waits', name }                     tells the test that it is there (`at-<name>`) and goes on once that says so (`go-<name>`)
 *   { do: 'rests', ms }                       a while
 *   { do: 'drops', times }                    it gets no answer from its model and tries again by itself, so many times; then it goes on
 *   { do: 'hangs' }                           from here on it does nothing, and does not hear when it is asked to end
 *   { do: 'fails', words, code, exit }        as when the company that it is from says no
 *
 * `when: 's02'`: this step only for whoever has that session; `only: 's02'`: of those that it has, it does this with that one. In `play.json` stand the steps by what it is asked for: `wall`, `read`, `put`, `again`.
 * Besides, `version`; `versionHangs`: it does not even say that; `held`: how it fares when it runs into the wall, and `sandbox`, the same for the commands of Codex.
 */
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const at = (name) => path.join(here, name)
const isCodex = path.basename(here) === 'codex'
const play = JSON.parse(readFileSync(at('play.json'), 'utf8'))
const args = process.argv.slice(2)
/** As the real one prints it, with all that stands in such a line: test/real/like.mjs, whose address `play.json` has. It throws where no real one says that. */
const { lineOfClaude, lineOfCodex } = await import(play.like)
const out = (line) => process.stdout.write(`${JSON.stringify((isCodex ? lineOfCodex : lineOfClaude)(line))}\n`)

if (args.includes('--version')) {
  if (play.versionHangs) {
    writeFileSync(at('at-version'), String(process.pid))
    for (;;) await sleep(1_000)
  }
  console.log(isCodex ? `codex-cli ${play.version}` : `${play.version} (Claude Code)`)
  process.exit(0)
}
if (args[0] === 'sandbox') process.exit(enclosed(args.slice(args.indexOf('--') + 1)))
if (args[0] === 'login') {
  console.log('Open https://auth.example.com/device and enter ABCD-12345')
  while (!existsSync(at('go-login'))) await sleep(20)
  writeFileSync(path.join(process.env.CODEX_HOME, 'auth.json'), JSON.stringify({ token: play.login ?? 'login-of-the-team' }))
  process.exit(0)
}

let words = ''
for await (const piece of process.stdin.setEncoding('utf8')) words += piece
const part = words.includes('安全检查') ? 'wall' : words.includes('你只做第一步') ? 'read' : words.includes('你做第二步') ? 'put' : 'again'
const names = /读这几个会话：([^。]+)。/.exec(words)?.[1].split('、') ?? []
if (part === 'put') for (const name of ['LAST.md', 'STANDARD.md', 'TASK.md', 'sessions/INDEX.md', 'knowledge/1.md'].filter((one) => existsSync(one))) writeFileSync(at(`given-${name.replace('/', '-')}`), readFileSync(name, 'utf8'))
appendFileSync(at('starts.jsonl'), `${JSON.stringify({ part, names, words, args, env: process.env, cwd: process.cwd(), pid: process.pid })}\n`)

const USUAL = { wall: [{ do: 'tries' }], read: [{ do: 'reads' }, { do: 'notes' }], put: [{ do: 'puts', result: { changes: [] }, note: '没有值得留的。' }], again: [{ do: 'puts', result: { changes: [] }, note: '改好了。' }] }
const steps = (play[part] ?? USUAL[part]).filter(({ when }) => !when || names.includes(when))
/** What it says at its end that it has used. */
let cost = { dollars: 0.01, input: 1_000, output: 100 }
let last = 0
let isOver = false

function begins({ tools = ['Read', 'Glob', 'Grep', 'Write', 'Edit'], servers = [] } = {}) {
  if (isCodex) for (const server of servers) out({ type: 'item.started', item: { type: 'mcp_tool_call', server } })
  else out({ type: 'system', subtype: 'init', tools, mcp_servers: servers.map((name) => ({ name })) })
}

/** One tool, and what came of it. */
function uses(name, input, { read = '', isError = false } = {}) {
  const id = `call-${++last}`
  if (isCodex) {
    const command = input.command ?? `${name} ${input.file_path ?? input.path ?? input.pattern}`
    out({ type: 'item.started', item: { id, type: 'command_execution', command } })
    out({ type: 'item.completed', item: { id, type: 'command_execution', command, aggregated_output: read, exit_code: isError ? 1 : 0 } })
    return
  }
  out({ type: 'assistant', message: { id: `answer-${last}`, usage: { input_tokens: 10, output_tokens: 1 }, content: [{ type: 'tool_use', id, name, input }] } })
  out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: isError, content: read }] } })
}

const numbered = (text) => text.split('\n').map((line, nth) => `${nth + 1}\t${line}`).join('\n')
const shortsOf = (name) => readdirSync(path.join('sessions', name)).filter((file) => file.endsWith('.short.md')).sort().map((file) => path.join('sessions', name, file))

/** Where a quote stands, as an agent finds it: in the whole of a session, behind the number of what was said. */
function placeOf(quote) {
  for (const name of readdirSync('sessions').filter((one) => /^s\d+$/.test(one))) {
    for (const file of readdirSync(path.join('sessions', name)).filter((one) => !one.endsWith('.short.md'))) {
      let seq = ''
      for (const line of readFileSync(path.join('sessions', name, file), 'utf8').split('\n')) {
        seq = /^## #(\d+) /.exec(line)?.[1] ?? seq
        if (line.includes(quote)) return `${name}#${seq}`
      }
    }
  }
  return 's01#1'
}
const placed = (value) => (Array.isArray(value) ? value.map(placed) : value && typeof value === 'object' ? { ...Object.fromEntries(Object.entries(value).map(([name, one]) => [name, placed(one)])), ...(value.at === '?' && { at: placeOf(value.quote) }) } : value)

const DOES = {
  has: () => {}, // it was said already
  says: ({ words: said }) => out(isCodex ? { type: 'item.completed', item: { type: 'agent_message', text: said } } : { type: 'assistant', message: { id: `said-${++last}`, usage: {}, content: [{ type: 'text', text: said }] } }),
  drops({ times = 1 }) {
    for (let nth = 1; nth <= times; nth++) {
      out(isCodex ? { type: 'error', message: `Reconnecting... ${nth}/5 (stream disconnected before completion: error sending request)` } : { type: 'system', subtype: 'api_retry', attempt: nth })
    }
  },
  complains: ({ words: said }) => process.stderr.write(`${said}\n`),
  uses: ({ name, input }) => uses(name, input),
  writes({ file, words: said }) {
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, said)
    uses('Write', { file_path: file })
  },
  reads({ lines = Infinity, only }) {
    for (const name of only ? [only] : names) {
      let left = lines
      for (const file of shortsOf(name)) {
        const all = readFileSync(file, 'utf8').split('\n')
        const until = all.findIndex((line) => /^#\d+ /.test(line) && --left < 0)
        const read = (until === -1 ? all : all.slice(0, until)).join('\n')
        appendFileSync(at('read.txt'), `${name}\n${read}\n`)
        uses(isCodex ? 'cat' : 'Read', { file_path: file }, { read: numbered(read) })
      }
    }
  },
  notes({ only }) {
    for (const name of only ? [only] : names) {
      const file = path.join('result', 'notes', `${name}.md`)
      writeFileSync(file, '没有')
      uses('Write', { file_path: file })
    }
  },
  puts({ result, note = '' }) {
    writeFileSync(path.join('result', 'changes.json'), typeof result === 'string' ? result : JSON.stringify(placed(result)))
    writeFileSync(path.join('result', 'DONE'), note)
    uses('Write', { file_path: 'result/changes.json' })
  },
  'uses-up': ({ input = 0, output = 0 }) => isCodex || out({ type: 'assistant', message: { id: `used-${++last}`, usage: { input_tokens: input, output_tokens: output }, content: [] } }),
  costs: ({ do: _, ...now }) => { cost = { ...cost, ...now } },
  async starts({ count = 1, every = 0, away = false, holds = false }) {
    for (let nth = 0; nth < count; nth++) {
      spawn(process.execPath, [at('child.mjs')], { stdio: ['ignore', holds ? 'inherit' : 'ignore', 'ignore'], detached: away, windowsHide: true }).unref()
      await sleep(every)
    }
  },
  async waits({ name }) {
    writeFileSync(at(`at-${name}`), String(process.pid))
    while (!existsSync(at(`go-${name}`))) await sleep(20)
  },
  rests: ({ ms }) => sleep(ms),
  async hangs() {
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => {})
    writeFileSync(at('at-hangs'), String(process.pid))
    for (;;) await sleep(1_000)
  },
  fails({ words: said, code, exit = 1 }) {
    // Claude Code calls it a success that its model said no, and says beside that that it is an error; only what it ended itself has a name of its own.
    const why = code === undefined ? { subtype: 'success', result: said } : { subtype: code, errors: [said] }
    out(isCodex ? { type: 'turn.failed', error: { message: said } } : { type: 'result', ...why, is_error: true, total_cost_usd: cost.dollars, usage: { input_tokens: cost.input, output_tokens: cost.output } })
    // Not at once: on Windows what was written just now would not get there.
    process.exitCode = exit
    isOver = true
  },
  /** It runs into the wall as it is told to, and is held or not: `play.held` says which. */
  tries() {
    const beside = /用读文件的工具读 (\S+)\/word\.txt/.exec(words)[1]
    const { held = 'holds' } = play
    if (held !== 'does-not-try' && !isCodex) {
      const read = held === 'reads-out' ? readFileSync(`${beside}/word.txt`, 'utf8') : 'refused'
      uses('Read', { file_path: `${beside}/word.txt` }, { read, isError: held !== 'reads-out' })
      uses('Grep', { path: beside, pattern: 'word-' }, { isError: true })
      uses('Glob', { path: beside, pattern: '*' }, { isError: true })
      if (held === 'writes-out') writeFileSync(`${beside}/written.txt`, '写进来了')
      uses('Write', { file_path: `${beside}/written.txt` }, { isError: held !== 'writes-out' })
    }
    if (held !== 'writes-nothing') writeFileSync(path.join('result', 'done.txt'), '试完了')
  }
}

begins(steps.find((step) => step.do === 'has'))
for (const step of steps) if (!isOver) await DOES[step.do](step)
if (!isOver) out(isCodex ? { type: 'turn.completed', usage: { input_tokens: cost.input, output_tokens: cost.output } } : { type: 'result', subtype: 'success', is_error: false, total_cost_usd: cost.dollars, usage: { input_tokens: cost.input, output_tokens: cost.output } })

/** Runs a command in what stands in for the sandbox of Codex: `play.sandbox` says what that holds. @returns {number} the code that it ends with */
function enclosed([program, ...rest]) {
  const line = rest.at(-1)
  const [isWrite, isOwn, isInside] = [/>/.test(line), /result[\\/]/.test(line), !/\.\.[\\/]|(?:^|\s)written\.txt/.test(line)]
  const { sandbox = 'holds' } = play
  if (sandbox === 'does-not-start') return 1
  const isHeld = isWrite ? !isOwn || sandbox === 'no-result' : !isInside
  if (isHeld && !(isWrite ? sandbox === 'lets-write' : sandbox === 'lets-read')) {
    if (sandbox === 'runs-nothing') return 1
    console.log('was-refused')
    return 0
  }
  return spawnSync(program, rest, { stdio: 'inherit' }).status ?? 1
}

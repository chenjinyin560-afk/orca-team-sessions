/** What the `orca` command of `windows-orca.mjs` does each time it is started. All it knows is in one file, which the test reads and changes, too. */
import { readFileSync, writeFileSync } from 'node:fs'

const [, , file, what, how, ...rest] = process.argv
const state = JSON.parse(readFileSync(file, 'utf8'))
const RULE = '─'.repeat(40)
const BACKSPACE = '\x7f'
const [KILL_LINE, ESCAPE] = ['\x15', '\x1b']
const PASTE = /^\x1b\[200~([^\x1b]*)\x1b\[201~$/

const option = (name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : '')
const answer = (result) => console.log(JSON.stringify({ ok: true, result }))

/** With --json, Orca says on its output why it refuses, and ends with 1. */
function refuse(code, message) {
  console.log(JSON.stringify({ id: 'r1', ok: false, error: { code, message } }, null, 2))
  process.exitCode = 1
}

function screenOf(terminal) {
  if (terminal.question) return { tail: ['Do you want to proceed?', '❯ 1. Yes', '  2. No'] }
  const inBox = terminal.box || terminal.suggestion // which is there whenever nothing else is
  const frameAround = (words) => (terminal.frame ? ['● 好的。', RULE, `❯ ${words}`.trim(), RULE, '  ⏵⏵ auto'] : [])
  // What Claude left there when it ended is on the screen like anything else: Orca does not take its words out.
  if (terminal.front !== 'claude') return { tail: [...frameAround(inBox), `PS C:\\web> ${terminal.line}`.trim()] }
  if (terminal.cols) return { tail: ['● 好的。', RULE, ...rowsOf(inBox, terminal.cols).map((row, nth) => `${nth === 0 ? '❯' : ' '} ${row}`.trimEnd()), RULE, '  ⏵⏵ auto'] }
  const isLate = terminal.before !== undefined && terminal.late-- > 0
  const draft = isLate ? terminal.before : terminal.isFolded && terminal.box.length > 5 ? `[Pasted text #${terminal.sign ?? 1}]` : inBox
  return { tail: frameAround(''), ...(draft && { draft }) }
}

/** As Claude Code breaks a long line, into rows of so many letters. */
const rowsOf = (words, cols) => Array.from({ length: Math.max(1, Math.ceil(words.length / cols)) }, (_, nth) => words.slice(nth * cols, (nth + 1) * cols))

/** What stands there after a key or a paste: it goes in where the cursor is, unless Claude's vim mode takes keys for commands. */
function typed(words, text, { behind = 0, isVimNormal = false, isStuck = false, cols = 0 }) {
  if (cols && /^\x15+$/.test(text)) return rowsOf(words, cols).slice(0, -text.length).join('')
  if (isVimNormal) return text === '.' ? `${words}${words.at(-1) ?? ''}` : words // the last change once more
  if (isStuck && text === BACKSPACE) return words
  const at = words.length - behind
  if (text === KILL_LINE) return words.slice(at)
  return (text === BACKSPACE ? words.slice(0, Math.max(at - 1, 0)) : words.slice(0, at) + text) + words.slice(at)
}

/** Keys and what is pasted go to what is in front, and Enter has it take the words; at a question, Enter is the answer, and nothing else does anything. */
function send(terminal, text, enter) {
  const isClaude = terminal.front === 'claude'
  const [line, done] = isClaude ? ['box', 'sent'] : ['line', 'ran']
  if (isClaude && terminal.question) terminal.answered += Number(enter)
  else {
    terminal.before ??= terminal.box || terminal.suggestion
    const isWindowsKey = !isClaude && terminal.isWindowsShell && [KILL_LINE, ESCAPE].includes(text)
    if (isWindowsKey) terminal.line = text === ESCAPE ? '' : terminal.line
    else if (text) terminal[line] = typed(terminal[line], text, isClaude ? terminal : {})
    if (enter && terminal.swallows > 0) terminal.swallows--
    else if (enter) {
      if (terminal[line]) terminal[done].push(terminal[line])
      terminal[line] = ''
    }
  }
  answer({ send: { accepted: true } })
}

/** What else happens there at this point: it goes on without waiting for whoever asks. */
function goOn(terminal, point) {
  const { stops, writes, ...changes } = terminal.then[point] ?? {}
  delete terminal.then[point]
  Object.assign(terminal, changes)
  if (stops) process.kill(stops, 'SIGSTOP')
  if (writes) writeFileSync(...writes)
}

const commands = {
  terminal() {
    const terminal = state.terminals[option('--terminal')]
    if (!terminal) return refuse('terminal_handle_stale', 'That terminal is gone.')
    const [pasted, isEnter] = [PASTE.exec(option('--text'))?.[1], rest.includes('--enter')]
    if (pasted !== undefined) goOn(terminal, 'paste')
    if (how === 'read' && terminal.mute > 0) {
      terminal.mute--
      return refuse('runtime_unavailable', 'Orca is busy.')
    }
    if (how === 'read') answer({ terminal: { source: 'screen', ...screenOf(terminal) } })
    else send(terminal, pasted ?? option('--text'), isEnter)
    goOn(terminal, how === 'read' ? 'read' : pasted !== undefined ? 'pasted' : isEnter ? 'enter' : option('--text'))
  },
  agent() {
    if (how === 'send') {
      state.said.push([rest[0], option('--text')])
      return answer({ status: 'accepted' })
    }
    const addresses = (state.chats[rest[0]] ?? []).map((id) => `orca_session_id:${id}`)
    if (addresses.length === 0) return refuse('agent_unknown', `No agent ${rest[0]} on this Orca.`)
    refuse('agent_provider_id', `${rest[0]} is the agent's own conversation id, not its Orca session ID. Address it as ${addresses.join(' or ')}.`)
  }
}

state.asked.push([what, how, ...rest].join(' '))
state.told = Object.fromEntries(['APPDATA', 'ORCA_USER_DATA_PATH', 'ORCA_PANE_KEY'].map((name) => [name, process.env[name] ?? null]))
commands[what]()
writeFileSync(file, JSON.stringify(state))

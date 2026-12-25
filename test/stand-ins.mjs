/** Stand-ins for programs that tests cannot have for real. */
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, request as forward } from 'node:http'
import { connect, createServer as createListener } from 'node:net'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { answerOfOrca, printedByOrca } from './real/like.mjs'

const RULE = '─'.repeat(40)

/**
 * A running Claude Code, as far as the host program can tell: a process in front in a terminal of its
 * own, with a state file, and an `orca` command that shows its screen and writes down what it is asked. What is pasted
 * stands in the box until Enter comes alone, and is only heard then, or until Ctrl+U takes it out; in one piece with it can come the key
 * of Claude's own that sends it. What it hears in a terminal, it writes into the session's file, where there is one.
 * @param {{ root: string, home: string, sessionId: string, env?: object, startedByOrca?: boolean, version?: string | null }} how `version`: which Claude it says it is; null for one that does not say so, and gets no such key
 */
export async function startClaude({ root, home, sessionId, env, startedByOrca = false, version = '2.1.358' }) {
  const file = (name) => path.join(root, name)
  for (const name of ['pid', 'refuses', 'pasted']) await rm(file(name), { force: true })
  /** What Orca says of the agent's own name of a session: which chat has it, or that none does. */
  const isInChat = (chat) => writeFile(file('show'), JSON.stringify(printedByOrca({ ok: false, error: chat
    ? { code: 'agent_provider_id', message: `${sessionId} is the agent's own conversation id, not its Orca session ID. Address it as orca_session_id:${chat}.` }
    : { code: 'agent_unknown', message: `No agent ${sessionId} on this Orca. If it runs on another host, run this there or add \`--environment <host>\`.` } })))
  await isInChat(env?.ORCA_AGENT_SESSION_ID)
  const screenOf = (terminal) => JSON.stringify(printedByOrca({ ok: true, result: { terminal: { source: 'screen', ...terminal } } }))
  const box = `const [, , words, file] = process.argv; const said = ${screenOf({ tail: ['● 好的。', RULE, '❯', RULE, '  ⏵⏵ auto'] })}; said.result.terminal.draft = words; require('fs').writeFileSync(file, JSON.stringify(said))`
  for (const [name, what] of [['accepted', 'agent send, a chat'], ['typed', 'terminal send --text']]) await writeFile(file(name), JSON.stringify(answerOfOrca(what)))
  await writeFile(file('box.cjs'), box)
  await writeFile(file('hears.cjs'), `const { appendFileSync, existsSync, readdirSync, readFileSync } = require('fs')
const all = ${JSON.stringify(path.join(home, '.claude', 'projects'))}
const own = (existsSync(all) ? readdirSync(all) : []).map((folder) => all + '/' + folder + '/${sessionId}.jsonl').find(existsSync)
if (own) {
  const { uuid = null, cwd } = readFileSync(own, 'utf8').trim().split(String.fromCharCode(10)).map((line) => JSON.parse(line)).filter(({ uuid }) => uuid).at(-1) ?? {}
  const record = { parentUuid: uuid, isSidechain: false, type: 'user', message: { role: 'user', content: process.argv[2] }, uuid: require('crypto').randomUUID(), timestamp: new Date().toISOString(), cwd, sessionId: '${sessionId}', version: '1' }
  appendFileSync(own, JSON.stringify(record) + String.fromCharCode(10))
}`)
  await writeFile(file('orca'), `#!/bin/sh
key=$(printf '\\177')
back=$(printf '\\025')
paste=$(printf '\\033[200~')
away=$(printf '\\033[115;5u')
key_of_its_own=$(printf '\\033[120;5u\\033[115;5u')
said=$6
[ "$5" = --enter ] && said=⏎
case "$said" in "$away"*"$key_of_its_own") said=\${said#"$away"}; said=\${said%"$key_of_its_own"}; sent=yes ;; esac
case "$said" in "$paste"*) said=\${said#"$paste"}; said=\${said%?????}; said=\${said%?}; pasted=yes ;; esac
printf '%s\\n' "$2 $said" \${sent:+'send ⏎'} >> "${file('commands')}"
refuses=$(head -n 1 "${file('refuses')}" 2>/dev/null)
if [ -n "$refuses" ] && { [ "$refuses" = "$1" ] || [ "$refuses" = "$1 $2" ]; }; then tail -n +2 "${file('refuses')}" >&2; exit 1; fi
[ "$1 $2" = 'terminal send' ] && cat "${file('typed')}"
hears() { printf '%s\\n' "\${ORCA_AGENT_SESSION_ID-nobody}" "$@" --json > "${file('heard')}"; "${process.execPath}" "${file('hears.cjs')}" "$6"; }
if [ -n "$sent" ]; then hears "$1" "$2" "$3" "$4" --text "$said"; exit; fi
if [ -n "$pasted" ]; then printf '%s' "$said" > "${file('pasted')}"; "${process.execPath}" "${file('box.cjs')}" "$said" "${file('screen-pasted')}"; exit; fi
if [ "$said" = ⏎ ]; then
  [ -f "${file('pasted')}" ] && hears "$1" "$2" "$3" "$4" --text "$(cat "${file('pasted')}")" --enter
  rm -f "${file('pasted')}"
  exit
fi
case "$2 $6" in
  "show "*) cat "${file('show')}"; exit 1 ;;
  "read "*) for one in pasted touched; do [ -f "${root}/$one" ] && exec cat "${root}/screen-$one"; done; cat "${file('screen')}" ;;
  "send ·") touch "${file('touched')}" ;;
  "send $key") rm -f "${file('touched')}" ;;
  "send $back") rm -f "${file('pasted')}" ;;
  *) printf '%s\\n' "\${ORCA_AGENT_SESSION_ID-nobody}" "$@" > "${file('heard')}"; [ "$1 $2" != 'agent send' ] || cat "${file('accepted')}" ;;
esac
`, { mode: 0o755 })
  await writeFile(file('claude.mjs'), `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(file('pid'))}, String(process.pid)); setInterval(() => {}, 1000)`)
  // Chats are started by a program of Orca's.
  await writeFile(file('orca-exec'), `#!/bin/sh\n"${process.execPath}" "${file('claude.mjs')}"\n`, { mode: 0o755 })
  const terminal = spawn('script', ['-qfc', startedByOrca ? file('orca-exec') : `exec "${process.execPath}" "${file('claude.mjs')}"`, '/dev/null'], {
    env: { HOME: home, PATH: process.env.PATH, ORCA_CLI_COMMAND: file('orca'), ...env }, stdio: 'ignore'
  })
  let pid = 0
  while (!pid) {
    await sleep(20)
    pid = Number(await readFile(file('pid'), 'utf8').catch(() => ''))
  }
  const procStart = (await readFile(`/proc/${pid}/stat`, 'utf8')).split(') ')[1].split(' ')[19]
  const startedAt = Date.now()
  /** So many of the commands were asked for already. Nothing is taken out of the file: what was written in that moment would be gone. */
  let told = 0
  const claude = {
    pid,
    /** At once, so that a test can let it happen between two steps of a program that it watches. */
    become: async (status, start = procStart, id = sessionId) => writeFileSync(path.join(home, '.claude', 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId: id, status, procStart: start, startedAt, ...(version && { version }), entrypoint: env?.CLAUDE_CODE_ENTRYPOINT ?? 'cli' })),
    /** Its screen, with this in the input box; without a box for null. A key goes in behind it, but in the place of a suggestion. */
    show: async (input, { isSuggestion = false } = {}) => {
      const tail = input === null ? ['~', ':wq'] : ['● 好的。', RULE, '❯', RULE, '  ⏵⏵ auto']
      const screen = (draft) => screenOf({ tail, ...(draft && { draft }) })
      await writeFile(file('screen'), screen(input))
      await writeFile(file('screen-touched'), screen(isSuggestion ? '·' : input && `${input}·`))
    },
    isInChat,
    stop: (signal) => process.kill(pid, signal),
    /** From now on, `orca <command> …` fails and says these words, as Orca does when it refuses: `agent` for all that it does with agents, `agent send` for that alone; without a command, all of them work again. */
    refuse: (command, words = '') => (command ? writeFile(file('refuses'), `${command}\n${words}\n`) : rm(file('refuses'), { force: true })),
    heard: async () => (await readFile(file('heard'), 'utf8').catch(() => '')).trim().split('\n'),
    /** Every `orca` command since the last time: `read --json`, `send <what was typed or pasted>`, `send ⏎` for what sends it: Enter alone, or that key right behind the words. With `keep`, this was not that time: they are there for the next one, too. */
    commands: async ({ keep = false } = {}) => {
      const all = (await readFile(file('commands'), 'utf8').catch(() => '')).split('\n').slice(told, -1)
      if (!keep) told += all.length
      return all
    },
    end: () => {
      for (const one of [pid, terminal.pid]) {
        try {
          process.kill(one, 'SIGKILL')
        } catch {
          // It has ended already.
        }
      }
    }
  }
  await claude.show('')
  await claude.commands()
  return claude
}

/**
 * The command that is part of Orca, in a folder that stands in for the one Orca is installed in (`ORCA_APP_RESOURCES_PATH`
 * says where that is). It gives this answer to whatever it is asked, as Orca writes them: `{ ok, result }`, or
 * `{ ok, error }`, and ends with 1; words in its place are said as they are. `heard()`: the words of each call so far.
 */
export async function orcaIn(folder, answer) {
  const [bin, heard, said] = ['bin', 'heard', 'said'].map((name) => path.join(folder, name))
  await mkdir(bin, { recursive: true })
  await writeFile(said, typeof answer === 'string' ? answer : JSON.stringify(printedByOrca(answer)))
  await writeFile(path.join(bin, 'orca-ide'), `#!/bin/sh\nprintf '%s\\0' "$@" >> '${heard}'\necho >> '${heard}'\ncat '${said}'\n! grep -q '"error"' '${said}'\n`, { mode: 0o755 })
  return { heard: async () => (await readFile(heard, 'utf8').catch(() => '')).split('\0\n').slice(0, -1).map((call) => call.split('\0')) }
}

/**
 * What can stand between a computer and the team server. `proxy.treat(path)` says what happens to a
 * request: nothing to pass it on, a number to refuse it with that status, 'hang' to never answer, 'lose'
 * to pass it on and break the connection instead of bringing the answer; a promise of any of these to wait. `target` can be another server later.
 */
export async function startProxy(server) {
  /** @type {{ target: string, treat: (path: string) => number | 'hang' | 'lose' | null | undefined | Promise<null> }} */
  const proxy = { target: server, treat: () => null }
  const listener = createServer(async (request, response) => {
    const treatment = await proxy.treat(request.url)
    if (treatment === 'hang') return
    if (treatment && treatment !== 'lose') return response.writeHead(treatment).end('Bad Gateway')
    const passedOn = forward(proxy.target + request.url, { method: request.method, headers: request.headers }, (answer) => {
      if (treatment === 'lose') return response.destroy()
      response.writeHead(answer.statusCode, answer.headers)
      answer.on('error', () => response.destroy()) // the server ended in the middle of it
      answer.pipe(response)
    })
    passedOn.on('error', () => response.destroy())
    response.on('close', () => passedOn.destroy())
    request.pipe(passedOn)
  })
  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve))
  return Object.assign(proxy, {
    server: `http://127.0.0.1:${listener.address().port}`,
    end: () => {
      listener.close()
      listener.closeAllConnections()
    }
  })
}

/**
 * The line between a computer and the team server. `cut()` makes it like one to a computer that sleeps: nothing
 * gets through, and nobody notices. What was on its way arrives after `restore()`; or never does after `renew()`, as when
 * one is on another network by then: the connections from before break, and new ones work. `target` can be another server later.
 */
export async function startLine(target) {
  let waiting = null
  const pass = (work) => (waiting ? waiting.push(work) : work())
  const sockets = new Set()
  const line = {
    target,
    cut: () => {
      waiting = []
    },
    restore: () => {
      const all = waiting ?? []
      waiting = null
      for (const work of all) work()
    },
    renew: () => {
      waiting = null
      for (const socket of sockets) socket.destroy()
    }
  }
  const watch = (socket) => {
    sockets.add(socket)
    socket.on('error', () => {})
    socket.on('close', () => sockets.delete(socket))
  }
  const listener = createListener((near) => {
    watch(near)
    pass(() => {
      const far = connect(Number(new URL(line.target).port), '127.0.0.1')
      watch(far)
      for (const [from, to] of [[near, far], [far, near]]) {
        from.on('data', (data) => pass(() => to.write(data)))
        from.on('close', () => pass(() => to.end()))
      }
    })
  })
  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve))
  return Object.assign(line, {
    server: `http://127.0.0.1:${listener.address().port}`,
    end: () => {
      listener.close()
      for (const socket of sockets) socket.destroy()
    }
  })
}

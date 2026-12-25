/**
 * Orca as the plugin finds it on a Windows computer: its command is an .exe in the app's own folder, whose name has a
 * space in it. What is typed into one of its terminals goes to what is in front there: Claude, or a shell that runs it
 * once Enter comes. What it answers is written after Orca's source. It runs on Linux, as the tests do, and there a
 * Claude that was started with its `program` as ORCA_CLI_COMMAND has it for its Orca, too.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const COMMAND = fileURLToPath(new URL('./orca-command.mjs', import.meta.url))
const TERMINAL = { front: 'claude', frame: true, question: false, answered: 0, box: '', away: '', suggestion: '', isFolded: false, swallows: 0, line: '', sent: [], ran: [], late: 0, mute: 0, takes: 0, then: {} }

export function installOrca(folder) {
  const resources = path.join(folder, 'Program Files', 'Orca', 'resources')
  const [program, file] = [path.join(resources, 'bin', 'orca.exe'), path.join(resources, 'state.json')]
  mkdirSync(path.dirname(program), { recursive: true })
  writeFileSync(program, `#!/bin/sh\nexec "${process.execPath}" "${COMMAND}" "${file}" "$@"\n`, { mode: 0o755 })
  const look = () => JSON.parse(readFileSync(file, 'utf8'))
  const change = (changes) => writeFileSync(file, JSON.stringify({ ...look(), ...changes }))
  writeFileSync(file, JSON.stringify({ terminals: {}, chats: {}, asked: [], said: [] }))
  return {
    program,
    /** Where Orca tells its plugins that the app is. */
    resources,
    /**
     * A terminal as it is from now on. `front`: `claude` or `shell`. `frame`: whether Claude's input box is on the screen,
     * with `box` in it, or a `suggestion`; `behind`: how many letters stand behind the cursor there; `isVimNormal`: keys are commands; `isStuck`:
     * Backspace deletes nothing; `isFolded`: Claude shows long words as one sign, with the number `sign`; `cols`: it breaks long lines after so many letters, and Ctrl+U takes away one row; `swallows`: so many times Enter does nothing.
     * `away`: what its owner has put away with Ctrl+S; `file`: the session's, in which Claude writes down what it takes.
     * `question`: Claude asks for something there instead, which was `answered` so many times by an Enter. `line`: what stands
     * behind the shell's prompt, which with `isWindowsShell` lets go of it by Escape alone. `late`: how often the screen is read before it shows what was typed; `mute`: how often Orca does not say what is on it; `takes`: for so many ms what is pasted is on its way, which `isOnTheWay` says of all that `look` gives, and what is there by then gets it. `then`: what of all
     * this is different from the moment on that the screen was read (`read`), a key was typed (that key), words are being
     * pasted (`paste`) or were (`pasted`), or Enter was pressed (`enter`), each once; with `stops`, the process with this
     * number is suspended then, and with `writes` a file is written: its path, and what it says from then on.
     */
    terminal: (id, about = {}) => change({ terminals: { ...look().terminals, [id]: { ...TERMINAL, ...about } } }),
    /** The same terminal, with this different from now on. */
    becomes: (id, about) => change({ terminals: { ...look().terminals, [id]: { ...look().terminals[id], ...about } } }),
    /** Under which ids of its own Orca has a session of Claude Code. */
    chat: (sessionId, ...ids) => change({ chats: { ...look().chats, [sessionId]: ids } }),
    /** The `terminals`, by id, with what Claude was `sent` there and what a shell `ran`; what was `said` in chats; each command that was `asked`; and what the last one was `told` by its environment. */
    look
  }
}

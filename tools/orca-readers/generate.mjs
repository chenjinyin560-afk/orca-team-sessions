/**
 * Makes `host/vendor/orca-readers/readers.mjs`: Orca's own code for finding and reading the sessions of other agents, as one
 * file that our program can use without anything else. Nothing in there is copied or edited by hand.
 *
 *   cd tools/orca-readers && npm ci && node generate.mjs <Orca>
 *
 * `<Orca>` is a checkout of https://github.com/stablyai/orca that has the commit below, whatever is checked out there;
 * or, on a computer without one, a tar that was made from a checkout with `git archive`, as `archive` does here.
 * It needs Node 22.13, git and tar. The same commit and the same esbuild (see package.json) give the same file, to the byte.
 *
 * To go on to a newer Orca: change COMMIT, run it, and read what `git diff` says: also the lines at the top about where
 * Orca looks for the files. Then run the tests. It stops, and writes nothing, where Orca has changed a place that is
 * changed here, too, and when the file could start a program, open a connection or write anything.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'
import { AGENTS, ALL } from './agents.mjs'

const COMMIT = '302b45e6e32d397444837694b87080cd92a4cd4d' // 2026-12-23
const HERE = fileURLToPath(new URL('.', import.meta.url))
const TARGET = path.join(HERE, '../../host/vendor/orca-readers')
/** The oldest Node that our program runs on, see README. */
const OLDEST_NODE = 'node18.17'

/** What the readers are made of, and what that needs. */
const FOLDERS = ['src/shared', 'src/main']
/** Where Orca says in which folders each agent has its files. For Codex, whose files our own code finds, that is shown at the top. */
const WHERE_TO_LOOK = 'src/main/ai-vault/discovery/session-scanner-agent-sources.ts'

/** Files of Orca that something else takes the place of, and why: see there. */
const INSTEAD = {
  'src/main/native-chat/transcript-filesystem/wsl-transcript-fs-access.ts': 'instead/file-access.mjs',
  'src/main/native-chat/transcript-streaming/transcript-zstd-decompression.ts': 'instead/unpacking.mjs',
  'src/main/ai-vault/transcripts/session-document-stream.ts': 'instead/document.mjs',
  'src/main/sqlite/sync-database.ts': 'instead/database.mjs',
  'src/main/ai-vault/scanners/opencode/reader-transport/session-scanner-opencode-sqlite-shared-client.ts': 'instead/database-client.mjs',
  'src/main/ai-vault/scanners/opencode/reader-transport/session-scanner-opencode-wsl-client.ts': 'instead/not-here.mjs',
  'src/main/ai-vault/scanners/orca-journal/session-scanner-orca-journal-worker.ts': 'instead/journal-client.mjs',
  'src/main/native-chat/transcript-history/opencode/transcript-opencode-database.ts': 'instead/not-here.mjs',
  'src/main/native-chat/transcript-decoding/omp-custom-message-blocks.ts': 'instead/not-here.mjs',
  'src/main/claude-accounts/profiles/routing/claude-profile-installed-router.ts': 'instead/not-here.mjs',
  'src/shared/agent-session/conversation-context/agent-session-compaction.ts': 'instead/not-here.mjs',
  'src/shared/agent-session/view/structured-agent-session-status-block.ts': 'instead/not-here.mjs',
  'src/shared/ai-vault/resume/ai-vault-resume-command.ts': 'instead/resume-command.mjs'
}

/** Places in files of Orca that are written differently here. */
const CHANGES = {
  // Orca makes one text for its search of what was said in a message, what was thought, and each step. Here the message goes
  // on as it is, in its parts: what was thought is a part of its own, and can be left out.
  'src/main/ai-vault/parsing/session-scanner-messages.ts': [[
    `    for (const transcript of transcriptMessagesFromDecodedMessage(message)) {
      accumulator.messages.push(transcript)
    }`,
    `    accumulator.messages.push(message)`
  ]],
  // Of a step, Orca keeps the one argument that says most. Here all of them stay, and what it is called, so that its result is known.
  'src/main/ai-vault/transcripts/session-decoded-message.ts': [[
    `blocks.push(decodeToolCall(item.name, item.input))`,
    `blocks.push({ ...decodeToolCall(item.name, item.input), input: item.input, id: item.id })`
  ], [
    `          textParts: {
            [Symbol.iterator]: () =>
              type === 'tool_result' ? toolResultParts(content) : claudeToolResultTextParts(content)
          }`,
    `          id: item.tool_use_id,
          isError: item.is_error === true,
          textParts: [...(type === 'tool_result' ? toolResultParts(content) : claudeToolResultTextParts(content))]`
  ]],
  // The same for what is read out of a database, where Orca only counts the letters of its one text.
  'src/main/ai-vault/scanners/opencode/sqlite/opencode-transcript-capture-limits.ts': [[
    `captured += message.text.length`,
    `captured += JSON.stringify(message).length`
  ]],
  'src/main/ai-vault/scanners/orca-journal/session-scanner-orca-journal-sqlite-capture.ts': [[
    `    for (const message of decoded ? transcriptMessagesFromDecodedMessage(decoded) : []) {
      ctx.sink.push(message)
    }`,
    `    if (decoded) ctx.sink.push(decoded)`
  ]],
  // Of OpenCode, that one text has what was thought in it.
  'src/main/ai-vault/scanners/opencode/sqlite/session-scanner-opencode-sqlite-capture.ts': [[
    `"('text','reasoning','tool')"`,
    `"('text','tool')"`
  ]],
  // Of Hermes, Orca cuts each text at 64 K without a word, wherever that is. Our own program cuts at 200,000 letters, once
  // passwords are out, and says how much more there was: so a cut here has to be far behind that one.
  'src/main/native-chat/transcript-history/hermes/transcript-hermes-sqlite.ts': [[
    `const BLOCK_TEXT_LIMIT = 64 * 1024`,
    `const BLOCK_TEXT_LIMIT = 1024 * 1024`
  ], [
    `const TRANSCRIPT_BYTES = 24 * 1024 * 1024`,
    `const TRANSCRIPT_BYTES = 96 * 1024 * 1024`
  ]],
  // Orca keeps this database open for the next look, seconds later: opening one in a WSL takes long. One that is read as a file
  // that does not change (`instead/database.mjs`) would not show what was written since. Here it is open for one look alone.
  'src/main/ai-vault/scanners/antigravity/session-scanner-antigravity-summaries-db-cache.ts': [[
    `const GUEST_HANDLE_IDLE_MS = 5_000`,
    `const GUEST_HANDLE_IDLE_MS = 0`
  ]],
  // Whether a WSL runs is of no matter to a program that is on the same computer as the files.
  'src/main/ai-vault/scanners/devin/session-scanner-devin-db.ts': [[
    `import { wasWslDistroLastSeenRunningSettled } from '../../../wsl/discovery/wsl-background-distro-gate'`,
    `const wasWslDistroLastSeenRunningSettled = () => true`
  ]],
  // The detailed readers of several agents make speech of what was thought inside an answer.
  'src/main/native-chat/transcript-decoding/transcript-record-blocks.ts': [[
    `      const text = blockText(record.thinking) ?? blockText(record.text)
      return text ? { type: 'text', text } : null`,
    `      return null`
  ]],
  'src/main/native-chat/transcript-decoding/transcript-line-decoders-omp.ts': [[
    `      const text = blockText(record.thinking) ?? blockText(record.text)
      return text ? { type: 'text', text } : null`,
    `      return null`
  ]]
}

/** What the file may use of Node, by name. A new name here is a decision: does it only read, and only on this computer? */
const MAY_USE = {
  'node:async_hooks': ['AsyncLocalStorage'],
  'node:crypto': ['createHash'],
  'node:fs': ['closeSync', 'constants', 'createReadStream', 'existsSync', 'fstatSync', 'openSync', 'readdirSync', 'readSync', 'statSync'],
  'node:fs/promises': ['access', 'constants', 'lstat', 'open', 'opendir', 'readdir', 'readFile', 'realpath', 'stat'],
  'node:os': ['homedir', 'tmpdir'],
  'node:path': ['basename', 'delimiter', 'dirname', 'extname', 'isAbsolute', 'join', 'normalize', 'parse', 'posix', 'relative', 'resolve', 'sep', 'win32'],
  'node:perf_hooks': ['performance'],
  'node:readline': ['createInterface'],
  'node:stream': ['pipeline'],
  'node:string_decoder': ['StringDecoder'],
  'node:timers/promises': ['setImmediate'],
  'node:url': ['fileURLToPath', 'pathToFileURL'],
  'node:zlib': ['zlib']
}
/** Ways to a program, a connection or a changed file that need no import. This finds what came along unnoticed, not what hides. */
const MUST_NOT_SAY = /\b(?:fetch|WebSocket|EventSource|XMLHttpRequest|Worker|WebAssembly|eval|Function|require|dlopen|binding)\b|\bimport\s*\(|\bglobalThis\b(?!\.Buffer\b)|\bprocess\.(?!(?:platform|env|versions)\b|getBuiltinModule\?\.\("node:sqlite"\))\w+|\bopen(?:Sync)?\d*\([^()]*, "(?!r")[\w+]+"|\bO_(?!RDONLY\b|NONBLOCK\b|NOFOLLOW\b)[A-Z]+/g

/** Git writes the commit into the first two blocks of a tar, and reads no further to tell it. */
const TAR_HEADING = 1024

class Refused extends Error {}

/** The files of that commit, in a folder of their own: neither what else is checked out there nor what was edited matters. */
function unpack(from, folder) {
  const tar = statSync(from).isDirectory() ? archive(from, path.join(folder, 'orca.tar')) : from
  const commit = execFileSync('git', ['get-tar-commit-id'], { input: readFileSync(tar).subarray(0, TAR_HEADING) }).toString().trim()
  if (commit !== COMMIT) throw new Refused(`${from} is of commit ${commit}, not of ${COMMIT}`)
  execFileSync('tar', ['-xf', tar, '-C', folder])
  return folder
}

function archive(checkout, tar) {
  const tests = [':(exclude,glob)**/*.test.ts', ':(exclude,glob)**/*.test.tsx']
  try {
    execFileSync('git', ['-C', checkout, 'archive', '--format=tar', `--output=${tar}`, COMMIT, '--', 'LICENSE', ...FOLDERS, ...tests], { stdio: 'pipe' })
  } catch (error) {
    throw new Refused(`could not take commit ${COMMIT} out of ${checkout} (does it need a "git fetch"?): ${error.stderr}`)
  }
  return tar
}

/** @returns {{ text: string, imports: { path: string, kind: string }[], pieces: [string, number][] }} `pieces`: how many bytes are of which file */
async function bundle(orca) {
  const entry = [ALL, ...Object.values(AGENTS)].flatMap(Object.entries).map(([file, names]) => `export { ${names.join(', ')} } from './${file}'`)
  const used = new Set()
  const { outputFiles, metafile } = await build({
    stdin: { contents: entry.join('\n'), resolveDir: orca, sourcefile: 'agents.mjs' },
    absWorkingDir: orca,
    bundle: true,
    write: false,
    metafile: true,
    format: 'esm',
    platform: 'node',
    target: OLDEST_NODE,
    charset: 'utf8',
    legalComments: 'none',
    logLevel: 'silent',
    tsconfigRaw: {},
    plugins: [{
      name: 'orca',
      setup({ onResolve, onLoad, resolve }) {
        // None of Orca's files does anything by merely being loaded that a reader needs. Saying so is what keeps the
        // result small: a file that nothing is used of is left out as a whole.
        onResolve({ filter: /^\./ }, async ({ path: wanted, pluginData, ...from }) => {
          if (pluginData?.isAsked) return
          const found = await resolve(wanted, { importer: from.importer, resolveDir: from.resolveDir, kind: from.kind, pluginData: { isAsked: true } })
          return found.errors.length > 0 ? found : { path: found.path, sideEffects: false }
        })
        // A package may only be asked for by code that is left out in the end (`refuse`).
        onResolve({ filter: /^[^./]/ }, ({ path: wanted }) => (wanted.startsWith('node:') || wanted === 'agents.mjs' ? undefined : { path: wanted, external: true, sideEffects: false }))
        onLoad({ filter: /\.ts$/ }, ({ path: file }) => {
          const name = path.relative(orca, file).split(path.sep).join('/')
          if (INSTEAD[name]) return used.add(name), { contents: readFileSync(path.join(HERE, INSTEAD[name]), 'utf8'), loader: 'js' }
          if (CHANGES[name]) return used.add(name), { contents: changed(name, readFileSync(file, 'utf8')), loader: 'ts' }
        })
      }
    }]
  })
  const unused = [...Object.keys(INSTEAD), ...Object.keys(CHANGES)].filter((name) => !used.has(name))
  if (unused.length > 0) throw new Refused(`nothing asks any more for ${unused.join(', ')}: where did Orca move what is changed there?`)
  const [output] = Object.values(metafile.outputs)
  const pieces = Object.entries(output.inputs).map(([name, { bytesInOutput }]) => [name, bytesInOutput]).filter(([, bytes]) => bytes > 0)
  return { text: inWordsOfOldest(outputFiles[0].text), imports: output.imports, pieces: pieces.sort((a, b) => b[1] - a[1]) }
}

/** esbuild writes what is new in the language in older words, and not what is new in Node's own objects. These came with Node 20. */
const inWordsOfOldest = (text) => text.replaceAll('.toReversed()', '.slice().reverse()').replaceAll('.toSorted(', '.slice().sort(')
/** `Map.groupBy` is not among them: it is in the reader of Hermes' database alone, and a Node that reads databases has it. */
const NEWER_THAN_OLDEST = /\.(?:toSpliced|toReversed|toSorted|isWellFormed|toWellFormed)\(|\bObject\.groupBy\b|\bArray\.fromAsync\b|\bwithResolvers\b/g

function changed(name, text) {
  return CHANGES[name].reduce((before, [old, now]) => {
    if (before.split(old).length !== 2) throw new Refused(`Orca has changed ${name}: this is not in there once:\n${old}`)
    return before.replace(old, () => now)
  }, text)
}

/** Nothing is written that could start a program, open a connection, or needs a package. */
function refuse({ text, imports }) {
  const lines = [...text.matchAll(/^import (?:\{ (.+) \}|(.+)) from "(.+)";$/gm)]
  const others = imports.filter(({ kind }) => kind !== 'import-statement').map(({ path: from, kind }) => `${from} (${kind})`)
  if (others.length > 0 || lines.length !== imports.length) {
    throw new Refused(`it loads something in a way that is not looked through here: ${others.join(', ') || `${imports.length} imports, ${lines.length} of them found`}`)
  }
  const tooMuch = lines.flatMap(([, names, whole, from]) => {
    const asked = whole ? [whole.replace(/\d+$/, '')] : names.split(', ').map((name) => name.split(' as ')[0])
    return asked.filter((name) => !MAY_USE[from]?.includes(name)).map((name) => `it wants ${name} from ${from}`)
  })
  const said = [...new Set([...text.match(MUST_NOT_SAY) ?? [], ...text.match(NEWER_THAN_OLDEST) ?? []])].map((word) => `it says ${word}`)
  if (tooMuch.length + said.length > 0) throw new Refused([...tooMuch, ...said].join('; '))
}

/** Where Orca looks for the files of an agent, as it is written there. */
function whereToLook(orca, agent) {
  const found = readFileSync(path.join(orca, WHERE_TO_LOOK), 'utf8').split(new RegExp(`^  ${agent}: \\{\n([\\s\\S]*?)^  \\},?\n`, 'm'))
  if (found.length !== 3) throw new Refused(`where Orca looks for the files of ${agent} is not in ${WHERE_TO_LOOK} once`)
  return found[1].trimEnd().split('\n').map((line) => `//  ${line}`.trimEnd()).join('\n')
}

const heading = (orca, license) => `// Generated by tools/orca-readers/generate.mjs. Do not edit this file: change that, and run it again.
// From Orca, https://github.com/stablyai/orca, commit ${COMMIT}
//
/*
${license.trim()}
*/
//
// Where Orca looks for the files of codex:
${whereToLook(orca, 'codex')}

`

async function main(from) {
  if (!from) throw new Refused('which Orca? node generate.mjs <a checkout, or a tar that git archive made>')
  const folder = mkdtempSync(path.join(tmpdir(), 'orca-readers-'))
  try {
    const orca = unpack(path.resolve(from), folder)
    const made = await bundle(orca)
    try {
      refuse(made)
    } catch (error) {
      console.error(`What it is made of:\n${made.pieces.map(([name, bytes]) => `${String(bytes).padStart(8)}  ${name}`).join('\n')}\n`)
      throw error
    }
    const license = readFileSync(path.join(orca, 'LICENSE'), 'utf8')
    const text = heading(orca, license) + made.text
    writeFileSync(path.join(TARGET, 'readers.mjs'), text)
    writeFileSync(path.join(TARGET, 'LICENSE'), license)
    console.log(`${Buffer.byteLength(text)} bytes, ${text.split('\n').length - 1} lines, ${gzipSync(text).length} bytes compressed, from ${made.pieces.length} files of Orca. The largest pieces:`)
    for (const [name, bytes] of made.pieces.slice(0, 10)) console.log(`${String(bytes).padStart(8)}  ${name}`)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

await main(process.argv[2]).catch((error) => {
  // What esbuild says: a file or a name that is not there any more.
  const said = error.errors?.map(({ text, location }) => `${location?.file}:${location?.line}: ${text}`).join('\n')
  console.error(`Nothing was written: ${said ?? (error instanceof Refused ? error.message : error.stack)}`)
  process.exitCode = 1
})

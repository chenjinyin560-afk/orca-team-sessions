/**
 * Makes `host/vendor/orca-readers/readers.mjs`: Orca's own code for reading the session files of other agents, as one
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
 * changed here, too, and when the file could start a program or open a connection.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'
import { AGENTS } from './agents.mjs'

const COMMIT = '302b45e6e32d397444837694b87080cd92a4cd4d' // 2026-12-23
const HERE = fileURLToPath(new URL('.', import.meta.url))
const TARGET = path.join(HERE, '../../host/vendor/orca-readers')
/** The oldest Node that our program runs on, see README. */
const OLDEST_NODE = 'node18.17'

/** What the readers are made of, and what that needs. */
const FOLDERS = ['src/shared', 'src/main/ai-vault', 'src/main/native-chat', 'src/main/codex']
/** Where Orca says in which folders each agent has its files. That is not taken, only shown: it draws in much more. */
const WHERE_TO_LOOK = 'src/main/ai-vault/discovery/session-scanner-agent-sources.ts'

/** Files of Orca that something else takes the place of, and why: see there. */
const INSTEAD = {
  'src/main/native-chat/transcript-filesystem/wsl-transcript-fs-access.ts': 'instead/file-access.mjs',
  'src/shared/ai-vault/resume/ai-vault-resume-command.ts': 'instead/resume-command.mjs'
}

/** Places in files of Orca that are written differently here. */
const CHANGES = {
  // Orca puts what an agent thought and what it said into one text. We do not upload thoughts, so they stay apart.
  'src/main/ai-vault/transcripts/session-transcript-message-content.ts': [[
    `    } else {
      textParts.push(block.text)
    }`,
    `    } else if (block.kind === 'reasoning') {
      pushMessage(messages, 'reasoning', { text: block.text, textTruncated: false }, decoded.timestamp)
    } else {
      textParts.push(block.text)
    }`
  ]],
  // Node can read zstd from 22.15 on. An older one could not even load a file that asks for it by name.
  'src/main/native-chat/transcript-streaming/transcript-zstd-decompression.ts': [
    [`import { createZstdDecompress } from 'node:zlib'`, `import * as zlib from 'node:zlib'`],
    [
      `  const decoder = createZstdDecompress()`,
      `  if (!zlib.createZstdDecompress) {
    raw.destroy()
    throw Object.assign(new Error('This Node cannot read files that are compressed with zstd'), { code: 'ZSTD_NOT_SUPPORTED' })
  }
  const decoder = zlib.createZstdDecompress()`
    ]
  ]
}

/** What the file may use of Node, by name. A new name here is a decision: does it only read, and only on this computer? */
const MAY_USE = {
  'node:async_hooks': ['AsyncLocalStorage'],
  'node:crypto': ['createHash'],
  'node:fs': ['createReadStream'],
  'node:fs/promises': ['open', 'stat'],
  'node:path': ['basename', 'dirname', 'extname', 'join', 'posix', 'win32'],
  'node:readline': ['createInterface'],
  'node:stream': ['pipeline', 'Transform'],
  'node:zlib': ['* as zlib']
}
/** Ways to a program or a connection that need no import. This finds what came along unnoticed, not what hides. */
const MUST_NOT_SAY = /\b(?:fetch|WebSocket|EventSource|XMLHttpRequest|Worker|WebAssembly|eval|Function|require|dlopen|binding|getBuiltinModule)\b|\bimport\s*\(|\bglobalThis\b(?!\.Buffer\b)|\bprocess\.(?!platform\b)\w+/g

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
  const entry = Object.values(AGENTS).flatMap(Object.entries).map(([file, names]) => `export { ${names.join(', ')} } from './${file}'`)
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
    // A package that is not Orca's own: it may only be asked for by code that is left out in the end (`refuse`).
    external: ['zod'],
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
  return { text: outputFiles[0].text, imports: output.imports, pieces: pieces.sort((a, b) => b[1] - a[1]) }
}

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
  for (const [, names, whole, from] of lines) {
    const asked = whole ? [whole] : names.split(', ').map((name) => name.split(' as ')[0])
    const tooMuch = asked.filter((name) => !MAY_USE[from]?.includes(name))
    if (tooMuch.length > 0) throw new Refused(`it wants ${tooMuch.join(', ')} from ${from}`)
  }
  const said = [...new Set(text.match(MUST_NOT_SAY))]
  if (said.length > 0) throw new Refused(`it says ${said.join(', ')}`)
}

/** Where Orca looks for the files of an agent, as it is written there. */
function whereToLook(orca, agent) {
  const found = readFileSync(path.join(orca, WHERE_TO_LOOK), 'utf8').split(new RegExp(`^  ${agent}: \\{\n([\\s\\S]*?)^  \\},?\n`, 'm'))
  if (found.length !== 3) throw new Refused(`where Orca looks for the files of ${agent} is not in ${WHERE_TO_LOOK} once`)
  return found[1].trimEnd().split('\n').map((line) => `//  ${line}`.trimEnd()).join('\n')
}

const heading = (orca, license) => `// Generated by tools/orca-readers/generate.mjs. Do not edit this file: change that, and run it again.
// From Orca, https://github.com/stablyai/orca, commit ${COMMIT}
// Agents: ${Object.keys(AGENTS).join(', ')}
//
/*
${license.trim()}
*/
//
${Object.keys(AGENTS).map((agent) => `// Where Orca looks for the files of ${agent}:\n${whereToLook(orca, agent)}`).join('\n//\n')}

`

async function main(from) {
  if (!from) throw new Refused('which Orca? node generate.mjs <a checkout, or a tar that git archive made>')
  const folder = mkdtempSync(path.join(tmpdir(), 'orca-readers-'))
  try {
    const orca = unpack(path.resolve(from), folder)
    const made = await bundle(orca)
    refuse(made)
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
  // What esbuild says is in its message, too: a file or a name that is not there any more.
  console.error(`Nothing was written: ${error instanceof Refused || error.errors ? error.message : error.stack}`)
  process.exitCode = 1
})

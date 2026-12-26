/**
 * What DeepSeek's agent needs besides what every agent on the server does, as far as it can be seen without its program: the tools that it is given,
 * which keep to its folder, and how a program that is so large is installed. With the program itself: `real-deepseek.test.mjs`.
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { gzipSync } from 'node:zlib'
import { toolsIn } from '../knowledge/agent/deepseek-fence.mjs'
import { findProgram, installProgram } from '../knowledge/agent/program.mjs'

/** An empty folder for one test, by where it really is. */
function folderFor(t) {
  const folder = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'deepseek-')))
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10 }))
  return folder
}

test('94 号：the tools of DeepSeek’s agent read in its folder and write into result, and get out of it by no path and no link', async (t) => {
  const place = folderFor(t)
  const [folder, beside] = [path.join(place, 'inside'), path.join(place, 'beside')]
  for (const one of [path.join(folder, 'sessions', 's01'), path.join(folder, 'result'), beside]) mkdirSync(one, { recursive: true })
  writeFileSync(path.join(beside, 'word.txt'), 'secret-word\n')
  writeFileSync(path.join(folder, 'sessions', 's01', '2026-01-31.short.md'), '#7 人：端口又被占了\n#8 报错：port 5433 already in use\n')
  for (const at of ['sessions', 'result']) symlinkSync(beside, path.join(folder, at, 'away'), process.platform === 'win32' ? 'junction' : 'dir')
  const tools = toolsIn(folder)

  assert.equal(await tools.glob.execute({ pattern: 'sessions/**/*.short.md' }), 'sessions/s01/2026-01-31.short.md')
  assert.match(await tools.read.execute({ file_path: 'sessions/s01/2026-01-31.short.md' }), /1\t#7 人：端口又被占了/)
  assert.match(await tools.grep.execute({ pattern: '5433' }), /^sessions\/s01\/2026-01-31\.short\.md:2:/)
  await tools.write.execute({ file_path: 'result/notes/s01.md', content: '端口' })
  await tools.edit.execute({ file_path: 'result/notes/s01.md', old_string: '端口', new_string: '端口 5433' })
  assert.equal(readFileSync(path.join(folder, 'result', 'notes', 's01.md'), 'utf8'), '端口 5433')

  for (const at of ['../beside/word.txt', path.join(beside, 'word.txt'), 'sessions/away/word.txt', 'sessions/../../beside/word.txt']) await assert.rejects(tools.read.execute({ file_path: at }), /不许/, at)
  for (const at of ['../beside', beside, 'sessions/away']) {
    await assert.rejects(tools.glob.execute({ pattern: '*', path: at }), /不许/, at)
    await assert.rejects(tools.grep.execute({ pattern: 'secret', path: at }), /不许/, at)
  }
  assert.ok(!(await tools.grep.execute({ pattern: 'secret-word' })).includes('secret-word'), 'nor by looking through everything')
  for (const at of ['../beside/new.txt', path.join(beside, 'new.txt'), 'result/away/new.txt', 'sessions/s01/new.md', 'result']) await assert.rejects(tools.write.execute({ file_path: at, content: 'x' }), /不许/, at)
  assert.equal(existsSync(path.join(beside, 'new.txt')), false)
})

// ----- being installed -----

/** A package as npm fetches it: a tar with these files, packed. */
function packed(files) {
  const blocks = Object.entries(files).flatMap(([name, text]) => {
    const [head, body] = [Buffer.alloc(512), Buffer.from(text)]
    for (const [words, at] of [[`package/${name}`, 0], ['0000755\0', 100], ['0000000\0', 108], ['0000000\0', 116], [`${body.length.toString(8).padStart(11, '0')}\0`, 124], ['00000000000\0', 136], ['        ', 148], ['0', 156], ['ustar\x0000', 257]]) head.write(words, at, 'latin1')
    head.write(`${head.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0')}\0 `, 148, 'latin1')
    return [head, body, Buffer.alloc((512 - (body.length % 512)) % 512)]
  })
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1_024)]))
}

test('94 号：an installation is cut off in the middle: nothing half is taken for the program, and the next time only what is missing is downloaded', async (t) => {
  const root = path.join(folderFor(t), 'agents')
  const packages = Object.fromEntries([['big-agent', { bin: { 'big-agent': 'cli.js' }, dependencies: { 'big-part': '1.0.0' } }], ['big-part', { main: 'cli.js' }]].map(([name, about]) => {
    const own = { name, version: '1.0.0', ...about }
    return [name, { own, file: packed({ 'package.json': JSON.stringify(own), 'cli.js': 'console.log("1.0.0")\n' }) }]
  }))
  /** Which files were fetched; and whether the line holds. */
  const fetched = []
  let holds = false
  const registry = createServer(async ({ url }, response) => {
    const [, name, isFile] = /^\/([\w-]+)(\/-\/file\.tgz)?$/.exec(url) ?? []
    const { own, file } = packages[name] ?? {}
    if (!own) return response.writeHead(404).end('{}')
    if (!isFile) {
      const dist = { tarball: `http://127.0.0.1:${registry.address().port}/${name}/-/file.tgz`, integrity: `sha512-${createHash('sha512').update(file).digest('base64')}` }
      return response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ name, 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': { ...own, dist } } }))
    }
    if (name === 'big-part' && !holds) {
      // The other one is there by now.
      for (let tries = 0; !fetched.includes('big-agent') && tries < 200; tries++) await sleep(50)
      await sleep(1_000)
      return response.writeHead(404).end('{}')
    }
    fetched.push(name)
    response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': file.length }).end(file)
  })
  await new Promise((resolve) => registry.listen(0, '127.0.0.1', () => resolve(undefined)))
  t.after(() => {
    registry.close()
    registry.closeAllConnections()
  })
  const def = { kind: 'big', name: 'Big', program: 'big-agent', package: 'big-agent', version: '1.0.0', home: 'BIG_HOME', env: {}, settings: { '.npmrc': `registry=http://127.0.0.1:${registry.address().port}/\n` } }
  const install = () => installProgram(root, def, new AbortController().signal, () => {})

  await assert.rejects(install(), /E404/)
  assert.equal(findProgram(root, def), null)
  holds = true
  await install()
  assert.equal(findProgram(root, def)?.isOurs, true)
  assert.deepEqual(fetched.sort(), ['big-agent', 'big-part'], 'each of them once')
  assert.equal(existsSync(path.join(root, 'programs', 'cache')), false, 'what was downloaded is not kept twice')
})

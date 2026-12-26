/**
 * Every line that this program and the plugin write into their logs, as it stands in the source, with what is worst in the
 * places that are filled in: nothing of that is told to the team's server, and what went wrong can still be read. A line
 * that somebody adds is tried here by itself.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ServerError } from '../link.mjs'
import { whyOf } from '../reports/why.mjs'
import { wordsForReport } from '../report-words.mjs'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const SESSION = '5f0c1c5e-3d0a-4b53-9c61-6a1f0f2f7c11'
const FOLDER = 'C:\\Users\\王 小明\\甲方 报价（新）'
/** What the program knows as names, as it was told: they stand without quotes in what other programs say. */
const NAMES = ['登录重构', 'acme-shop', '王 小明', 'feat/quote-3']
const THEIRS = [...NAMES, '王', '小明', '甲方', '报价', 'hunter2', SESSION, SESSION.slice(0, 8), 'team.example.com', '10.1.2.3']
const known = { names: NAMES, server: 'https://team.example.com:7420' }

const filled = (template) => template.replace(/\$\{((?:[^{}]|\{[^{}]*\})*)\}/g, (_, what) => (
  /error|why|problem|inFull|message|detail|stack/i.test(what) ? '“甲方 报价 hunter2”'
    : /folder|file|path|cwd/i.test(what) ? `${FOLDER}\\a b.md`
      : /server/i.test(what) ? 'https://team.example.com:7420'
        : /title|sought/i.test(what) ? '甲方 报价'
          : /\bname\b|number/i.test(what) ? '登录重构'
            : /id\b|Id\b|before|now|goesOnIn|sourceId/.test(what) ? SESSION : 'codex'
))

/** Templates and strings in the source, right behind what writes a line. */
const TEXT = String.raw`(\x60(?:[^\x60\\]|\\.)*\x60|'(?:[^'\\]|\\.)*')`
const WENT_WRONG = new RegExp(String.raw`\bwentWrong\([\w.#]+, ${TEXT}`, 'g')
const WHAT = new RegExp(String.raw`\bwhat: ${TEXT}`, 'g')
const PLAIN = new RegExp(String.raw`(?<!console\.)(?:\blog|#log)\(${TEXT}\)`, 'g')

function linesIn(file) {
  const text = readFileSync(file, 'utf8')
  const isLogged = /\blogged\(|\blog\(/.test(text)
  return [...text.matchAll(WENT_WRONG), ...(isLogged ? text.matchAll(WHAT) : []), ...text.matchAll(PLAIN)].map(([, said]) => said.slice(1, -1))
}

const sources = ['host', 'src'].flatMap((folder) => readdirSync(path.join(ROOT, folder), { recursive: true }).map((name) => path.join(folder, String(name))))
  .filter((name) => /\.(?:mjs|ts)$/.test(name) && !/[\\/](?:test|vendor|node_modules|view)[\\/]|\.test\.|testing\.ts$/.test(name))
const lines = [...new Set(sources.flatMap((name) => linesIn(path.join(ROOT, name))))]

const ofSystem = (code, syscall, message) => Object.assign(new Error(message), { code, syscall })
const REASONS = [
  [ofSystem('ENOENT', 'open', `ENOENT: no such file or directory, open '${FOLDER}\\a.md'`), 'open ENOENT'],
  [new Error(`没能写入 /home/王 小明/.orca-team-sessions/desktop.json，请检查磁盘空间和文件夹权限（ENOSPC）`), '没能写入 〈路径〉（ENOSPC）'],
  [new Error('Workspace 登录重构 not found'), 'Workspace 〈名字〉 not found'],
  [Object.assign(new Error('Unknown workspace "登录重构"'), { code: 'invalid_argument' }), 'invalid_argument Unknown workspace 〈…〉'],
  [new ServerError(403, 'forbidden', '王 小明 没有把《甲方 报价》共享给你'), 'forbidden 403'],
  [new ServerError(0, 'unreachable', '连不上服务器', Object.assign(new Error('connect ECONNREFUSED 10.1.2.3:7420'), { code: 'ECONNREFUSED' })), 'unreachable ECONNREFUSED'],
  [new Error(`spawn ${FOLDER}\\bin\\claude.exe ENOENT`), 'spawn 〈路径〉（ENOENT）'],
  [new SyntaxError('Unexpected token \'甲\', ..."甲方 报价 hunter2"... is not valid JSON'), 'SyntaxError Unexpected token 〈…〉'],
  [new Error(`No conversation found with session ID: ${SESSION}`), 'No conversation found with session ID: #'],
  [new TypeError("Cannot read properties of undefined (reading 'map')"), "TypeError Cannot read properties of undefined (reading 'map')"]
]

test('there are as many as there were when this was written, or more: none is overlooked', () => {
  assert.ok(lines.length >= 90, `${lines.length} lines`)
})

for (const [error, reads] of REASONS) {
  test(`in the reason: ${reads}`, () => {
    const said = wordsForReport(whyOf(error), known)
    assert.ok(said.startsWith(reads), said)
    for (const one of THEIRS) assert.ok(!said.includes(one), `${one} is in: ${said}`)
  })
}

test('nothing that is somebody\'s is left of any line, and what it says is', () => {
  for (const template of lines) {
    for (const [error] of REASONS) {
      const said = wordsForReport(`${filled(template)}：${whyOf(error)}`, known)
      for (const one of THEIRS) assert.ok(!said.includes(one), `${one} is in: ${said}\nof: ${template}`)
      const [begins] = template.split(/\$\{|[“「]/)
      assert.ok(said.startsWith(begins.trim()), `“${begins}” is not to be read any more: ${said}`)
    }
  }
})

test('a line that is told without a path in it keeps its reason to the end', () => {
  const lost = lines.filter((template) => !wordsForReport(`${filled(template)}：open ENOENT`, known).includes('open ENOENT') && !/路径/.test(wordsForReport(filled(template), known)))
  assert.deepEqual(lost, [])
})

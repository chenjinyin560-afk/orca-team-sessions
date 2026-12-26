/**
 * Writes the release that is committed into `orca-catalog.json`, the list from which Orca installs and updates the plugin by
 * one press: `node tools/catalog.mjs --source <address of the repository> [--ref main] [--path <folder in it>] [--news <what is new>]`.
 *
 * To be run once everything of a release is committed; then the list is committed, too, on the branch `main` of the
 * repository that is to serve it: a link names no other branch. That can be this repository or one of its own. Nothing is
 * sent anywhere from here. The entry itself is Orca's to make (`orca plugin release-entry`): it checks the plugin as it does
 * before it installs one, and notes the commit and what its files add up to.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const FILE = path.join(ROOT, 'orca-catalog.json')
/** Orca reads no more. */
const MOST = 32
/** On Linux, `orca` is a screen reader. */
const ORCA = { win32: 'orca.exe', linux: 'orca-ide' }[process.platform] ?? 'orca'

const { values: { source: url, ref, path: folder, news } } = parseArgs({ options: { source: { type: 'string' }, ref: { type: 'string', default: 'main' }, path: { type: 'string' }, news: { type: 'string' } } })
if (!url) stop('用法：node tools/catalog.mjs --source <仓库地址，https:// 或 git@ 开头> [--ref main] [--path 插件在仓库里的文件夹] [--news 这一版有什么新的]')

/** The address goes into the list and into the link for everybody. Nothing may stand in it that lets anybody in; before the server of one for SSH, there is only a name. */
const [, protocol = 'ssh', login = ''] = /^(?:([a-z+]+):\/\/)?(?:([^/]*)@)?/i.exec(url)
if (/[?#]/.test(url) || login.includes(':') || (login && !/ssh$/i.test(protocol))) stop('这个地址里带着登录名、密码或令牌，或者带着 ? 或 #：它会写进目录，也会在同事收到的安装链接里。换成不带这些的地址；仓库是私有的，让每台电脑自己登录（用 git@ 开头的地址和 SSH 密钥，或者 Git 自己记住的登录）。分支用 --ref 写')

/** Whose plugin it is, Orca takes from the address: the first part after the server, in small letters. */
const owner = /^(?:[^@/]+@)?[^/:]+(?::\d+(?=\/))?[/:]\/*([^/]+)\//.exec(url.replace(/^[a-z+]+:\/\//i, ''))?.[1]?.toLowerCase().replace(/[._]+/g, '-')
if (!owner) stop(`看不出 ${url} 是谁的仓库：地址里服务器后面要有组名或人名`)
if (/^(?:orca|stablyai$|official$|anthropic$|openai$|github$)/.test(owner)) stop(`Orca 不让 ${owner} 这个名字放自己的插件：换一个组名或人名下面的仓库`)

const answer = JSON.parse(execFileSync(ORCA, ['plugin', 'release-entry', ROOT, '--json'], { encoding: 'utf8' }))
const { entry, note, sourcePath = folder } = answer.result ?? answer
if (!entry) stop(`Orca 没有给出这一版：${note ?? '先运行 orca plugin validate . 看哪里不对'}`)

const manifest = JSON.parse(readFileSync(path.join(ROOT, 'orca-plugin.json'), 'utf8'))
const catalog = JSON.parse(readFileSync(FILE, 'utf8'))
const id = `${owner}.${manifest.id}`
const before = catalog.plugins.find((one) => one.id === id)?.releases ?? []
const same = before.find(({ version }) => version === entry.version)
if (same && same.commit !== entry.commit) stop(`${entry.version} 这一版已经在目录里了，是另一个提交 ${same.commit.slice(0, 8)}。发过的一版不能换内容：先把 orca-plugin.json 里的 version 改大一号再提交`)

const release = { ...entry, updatedAt: new Date().toISOString().slice(0, 10), ...(news && { changelog: news }) }
const plugin = {
  id, source: { kind: 'git', url, ref, ...(sourcePath && { path: sourcePath }) }, description: manifest.description, categories: ['collaboration'],
  releases: [release, ...before.filter((one) => one !== same)].slice(0, MOST)
}
writeFileSync(FILE, `${JSON.stringify({ ...catalog, owner, plugins: [plugin, ...catalog.plugins.filter((one) => one.id !== id)] }, null, 2)}\n`)
console.log(`写好了：${id} ${entry.version}，提交 ${entry.commit.slice(0, 8)}。把 orca-catalog.json 提交到放目录的仓库的 main 分支。

给同事的安装链接（catalog= 后面是放目录的那个仓库；和插件不在一个仓库的话，换成它的地址）：
orca://plugins/${id}?catalog=${encodeURIComponent(url)}`)

function stop(why) {
  console.error(why)
  process.exit(1)
}

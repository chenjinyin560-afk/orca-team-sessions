/** A defect for a model to read: what it is, whose turn it is, what was said, and its pictures as files on the computer that the agent is on. */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { short, names } from './defect-find.mjs'
import { ago, inLine } from './output.mjs'
import { FILES } from './place.mjs'

const FOLDER = path.join(FILES, 'defects')
const KEPT_FOR = 7 * 24 * 3_600_000
const [BRIEF, ALL] = [5_000, 10_500]
const STATES = { working: '正在做', waiting: '停着等他', idle: '停着', closed: '没打开' }

/** The first lines: enough to know what is to be done next. */
function headOf({ number, title, state, isBack, sentBack, severity, waits, iteration, link, work }) {
  const at = work.map(({ who, agent, state: is, at: since }) => `${who.name} 的 ${agent.name}（${STATES[is] ?? is}，${ago(since)}）`)
  return [
    `缺陷单 ${number}（${short(number)}）：${inLine(title, 200)}`,
    [`状态：${state.name}${isBack ? `，退回来的${sentBack > 1 ? `，第 ${sentBack} 次` : ''}` : ''}`, severity && `严重程度：${severity}`, `现在等：${names(waits) || '没有指给谁'}`, iteration && `迭代：${iteration.name}`].filter(Boolean).join(' · '),
    ...(at.length > 0 ? [`正在修它的：${at.join('；')}`] : []), `链接：${link}`
  ]
}

/** Of the one text that agents are given of a defect (`whole` in src/feishu/project/hand-over.ts): what others wrote. Its last part is what this person's agent is to go by, which `team` says itself. */
const theirs = (text) => text.replace(/^# [^\n]*\n+/, '').replace(/\n+## 规矩\n[\s\S]*$/, '')

/** Files that were brought along from the computer that this person's Orca is on. */
async function putDown(number, files) {
  await tidy()
  const folder = path.join(FOLDER, number.replace(/\D/g, ''))
  await mkdir(folder, { recursive: true, mode: 0o700 })
  return Promise.all(files.map(async ({ name, data }) => {
    const file = path.join(folder, `${createHash('sha256').update(data).digest('hex').slice(0, 6)}-${path.basename(name)}`)
    if (!existsSync(file)) await writeFile(file, Buffer.from(data, 'base64'), { mode: 0o600 })
    return file
  }))
}

async function tidy() {
  for (const name of await readdir(FOLDER).catch(() => [])) {
    const at = path.join(FOLDER, name)
    const info = await stat(at).catch(() => null)
    if (info && Date.now() - info.mtimeMs > KEPT_FOR) await rm(at, { recursive: true, force: true }).catch(() => {})
  }
}

/** @param {import('./part.mjs').Given} given @returns {Promise<{ text: string, data: object, page: any }>} */
export async function defectInFull({ ask, look, said, options }, ref) {
  const [{ page, comments: { comments, more }, text, files, lacking }, moves] = await Promise.all([ask('cli.defect.read', { ref }), look('cli.defect.moves', { ref })])
  const places = files.length === 0 || typeof files[0] === 'string' ? files : await putDown(page.number, files)
  const to = moves?.moves.map((move) => move.to.name) ?? []
  return {
    page,
    text: [
      ...headOf(page), ...(to.length > 0 ? [`现在能改成：${to.join('、')}`] : []), '',
      said(`单子上写的，和 ${comments.length} 条评论`, theirs(text), options.full ? ALL : BRIEF),
      ...(places.length > 0 ? ['', '图和附件在这台电脑上，先打开看：', ...places.map((at) => `  ${at}`)] : []),
      ...(lacking > 0 ? [`（有 ${lacking} 个附件太大或者没有取下来，要看就打开上面的链接。）`] : [])
    ].join('\n'),
    data: {
      space: ref.space, number: page.number, title: page.title, state: page.state.name, isBack: page.isBack, severity: page.severity, waits: page.waits.map(({ name }) => name), iteration: page.iteration?.name ?? null, link: page.link,
      note: page.note, comments: comments.map(({ by, at, text: words }) => ({ by: by.name, at, text: words })), hasOlderComments: more, files: places, moves: to
    }
  }
}

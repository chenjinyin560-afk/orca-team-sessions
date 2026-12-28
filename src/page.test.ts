import { assert, test } from 'orca/testing'
import { movedItem } from '../host/moved.mjs'
import { layOut, pageReader, wholeIn, type Alone, type Item } from './page'
import { folderOf, placeOf, wayInto } from './places'
import type { Call, Page, Shortened } from './protocol'

let seq = 0
const item = (kind: Item['kind'], ...blocks: Item['blocks']): Item => ({ seq: ++seq, id: `i${seq}`, kind, at: '2026-12-22T08:00:00.000Z', blocks })
const says = (text: string) => item('user', { t: 'text', text })
const replies = (text: string) => item('assistant', { t: 'text', text })
const uses = (id: string, name: string, input: Record<string, unknown>) => item('assistant', { t: 'use', id, name, input })
const result = (id: string, text: string, error = false) => item('user', { t: 'result', id, text, error })
/** What every step on a page gave, oldest first; nothing for one without a result. */
const outputsOn = ({ turns }: Page) => turns.toReversed().flatMap(({ steps }) => steps).flatMap((step) => (step.kind === 'calls' ? step.calls.map((call) => call.output) : []))

test('groups what the agent did under what it was asked, newest first', () => {
  const { turns, before } = layOut([
    says('第一问'), uses('a', 'Read', { file_path: '{{PROJECT_ROOT}}/src/a.ts' }), uses('b', 'Bash', { command: 'npm test' }),
    result('a', '内容'), result('b', '失败', true), replies('改好了'),
    says('第二问'), uses('c', 'Bash', { command: 'ls' })
  ], false)
  assert.deepEqual(turns.map(({ text }) => text), ['第二问', '第一问'])
  assert.deepEqual(turns[1].steps.map(({ kind }) => kind), ['calls', 'text'])
  const [step] = turns[1].steps
  assert.ok(step.kind === 'calls')
  assert.deepEqual(step.calls.map(({ name, about, output, failed }) => [name, about, output, failed]), [['Read', './src/a.ts', '内容', false], ['Bash', 'npm test', '失败', true]])
  const [running] = turns[0].steps
  assert.ok(running.kind === 'calls' && running.calls[0].output === '', 'a call without a result is still going on')
  assert.equal(before, null)
  assert.deepEqual(layOut([], false), { turns: [], before: null }, 'a session in which nothing was said yet is an empty page, and the only one')
})

test('a step that its owner did not allow or stopped is told from one that went wrong, with what they said', () => {
  const rejected = 'The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file).'
  const stop = 'STOP what you are doing and wait for the user to tell you how to proceed.'
  const note = '\n\nNote: The user\'s next message may contain a correction or preference. Pay close attention — if they explain what went wrong or how they\'d prefer you to work, consider saving that to memory for future sessions.'
  const answers: [text: string, refusal: Call['refusal']][] = [
    [`The user doesn't want to proceed with this tool use. ${rejected} ${stop}${note}`, { words: '' }],
    [`The user doesn't want to take this action right now. ${stop}${note}`, { words: '' }],
    [`The user doesn't want to proceed with this tool use. ${rejected} To tell you how to proceed, the user said:\n先别重启\n\n等我回来${note}`, { words: '先别重启\n\n等我回来' }],
    [`Permission for this tool use was denied. ${rejected} The user said:\n用 pnpm`, { words: '用 pnpm' }],
    [`The user doesn't want to proceed with this tool use. ${rejected} ${stop} Correction to the text above: this call was stopped while running, not refused before it ran.${note}`, { words: '' }],
    ['Error: the user said: no', undefined]
  ]
  const { turns } = layOut([says('做吧'), ...answers.flatMap(([text], at) => [uses(`c${at}`, 'Bash', { command: 'x' }), result(`c${at}`, text, true)])], false)
  const calls = turns[0].steps.flatMap((step) => (step.kind === 'calls' ? step.calls : []))
  assert.deepEqual(calls.map(({ failed, refusal }) => [failed, refusal]), answers.map(([, refusal]) => [true, refusal]))
  const fine = layOut([says('读一下'), uses('d', 'Read', {}), result('d', answers[0][0])], false).turns[0].steps[0]
  assert.ok(fine.kind === 'calls' && !fine.calls[0].refusal, 'the same words in a file that was read are what the file says')
})

test('shows what no person said as such, and an interruption where it happened', () => {
  const { turns } = layOut([
    item('summary', { t: 'text', text: '摘要' }), { ...says('任务做完了'), auto: true }, says('继续'), replies('好'), says('[Request interrupted by user]')
  ], false)
  assert.deepEqual(turns.map(({ from }) => from), ['person', 'program', 'summary'])
  assert.deepEqual(turns[0].steps.at(-1), { kind: 'text', at: Date.parse('2026-12-22T08:00:00.000Z'), text: '（到这里被打断了）' })
})

test('of what is too long a page has the beginning, how much is missing and where all of it can be asked for; what a computer left out nobody has', () => {
  const [answer, output] = ['答'.repeat(5_000), '出'.repeat(1_500)]
  const items = [
    says(`${'问'.repeat(5_000)}${'多'.repeat(7)}`), replies(`${answer}${'多'.repeat(10)}`), uses('a', 'Bash', { command: `cat ${'a'.repeat(1_600)}` }), result('a', `${output}${'多'.repeat(10)}`),
    replies(answer), uses('b', 'Bash', { command: 'cat b' }), result('b', output),
    // Of a long result from before a compaction, the computer keeps the beginning and says how much it left out.
    uses('c', 'Bash', { command: 'cat c' }), item('user', { t: 'result', id: 'c', text: `${output}${'多'.repeat(500)}`, more: 28_000 })
  ]
  const { turns: [turn] } = layOut(items, false)
  const of = (nth: number, block: number | null = 0) => ({ seq: items[nth].seq, item: items[nth].id, block })
  const texts: Shortened[] = turn.steps.flatMap((step): Shortened[] => (step.kind === 'text' ? [step] : step.calls.map((call) => ({ text: call.output, cut: call.outputCut }))))
  assert.deepEqual([turn.text, turn.cut], ['问'.repeat(5_000), { left: 7, lost: 0, of: of(0, null) }])
  assert.deepEqual(texts.map(({ text }) => text), [answer, output, answer, output, output])
  assert.deepEqual(texts.map(({ cut }) => cut), [{ left: 10, lost: 0, of: of(1) }, { left: 10, lost: 0, of: of(3) }, undefined, undefined, { left: 500, lost: 28_000, of: of(8) }])
  const [, step] = turn.steps
  assert.ok(step.kind === 'calls')
  assert.deepEqual([step.calls[0].inputCut, step.calls[0].about], [{ left: 'command: cat '.length + 100, lost: 0, of: of(2) }, `cat ${'a'.repeat(156)}…`])

  const all = (nth: number, block: number | null = 0) => wholeIn(items[nth], of(nth, block))
  assert.equal(all(0, null)?.text, `${'问'.repeat(5_000)}${'多'.repeat(7)}`)
  assert.deepEqual(all(1), { text: `${answer}${'多'.repeat(10)}` })
  assert.deepEqual(all(2), { text: `command: cat ${'a'.repeat(1_600)}` })
  assert.deepEqual(all(8), { text: `${output}${'多'.repeat(500)}`, cut: { left: 0, lost: 28_000, of: of(8) } })
  assert.equal(wholeIn(items[1], of(3)), null, 'another record stands there by now')
  assert.equal(wholeIn(undefined, of(3)), null)
})

test('all of a text is as much as Orca lets a panel be told at once', () => {
  const huge = replies('长'.repeat(400_000))
  const { text, cut } = wholeIn(huge, { seq: huge.seq, item: huge.id, block: 0 })!
  assert.ok(new TextEncoder().encode(text).length < 1024 * 1024 && text.length + cut!.left === 400_000)
})

test('a text that is cut ends with a whole character', () => {
  const { turns } = layOut([says('开始'), replies(`${'答'.repeat(4_999)}🎉还有`)], false)
  const [step] = turns[0].steps
  assert.ok(step.kind === 'text')
  // How much is left is said by the panel, beside the button that brings it, and not in the text itself.
  assert.deepEqual([step.text, step.cut?.left, step.cut?.lost], ['答'.repeat(4_999), 4, 0])
})

test('a step that ran a command says that command, whatever else it was given and wherever in it; one that is too long is not given in part', () => {
  const script = 'cat > {{PROJECT_ROOT}}/a.yml <<EOF\ndescription: 测试\ntimeout: 5\nEOF\nmake'
  const [long, tooLong] = [`echo ${'长'.repeat(2_016)}`, `echo ${'长'.repeat(4_996)}`]
  const { turns: [turn] } = layOut([
    says('开始'), uses('a', 'Bash', { description: '写一个文件', command: script, sandbox: 'off' }), uses('b', 'Bash', { command: long, timeout: 5 }),
    uses('c', 'Bash', { command: tooLong }), uses('d', 'Grep', { pattern: 'command: x' }), uses('e', 'Edit', { command: ['not', 'one'] })
  ], false)
  const [step] = turn.steps
  assert.ok(step.kind === 'calls')
  assert.deepEqual(step.calls.map(({ command }) => command), [script.replace('{{PROJECT_ROOT}}', '.'), long, null, undefined, undefined])
  assert.deepEqual([step.calls[1].input.length, step.calls[1].inputCut?.left], [1_500, 541], 'of what it was given, the page shows as much as ever')
})

test('commands that are long, but not too long, count for how much a page holds', () => {
  const steps = Array.from({ length: 80 }, (_, at) => uses(`l${at}`, 'Bash', { command: '长'.repeat(5_000) }))
  const { turns, before } = layOut([says('开始'), ...steps], false)
  assert.ok(new TextEncoder().encode(JSON.stringify(turns)).length < 400_000 && before !== null)
})

test('says that there was a picture where a person gave one', () => {
  const { turns } = layOut([item('user', { t: 'image' }, { t: 'text', text: '按钮歪了' }), replies('看到了'), item('user', { t: 'image' })], false)
  assert.deepEqual(turns.map(({ text }) => text), ['［图片］', '［图片］\n按钮歪了'])
})

test('that all of a chat was taken back is no message of anybody’s', () => {
  const { turns } = layOut([{ ...item('user', { t: 'text', text: '回到了开头，还没有接着说' }), auto: true, begunAnew: true }], false)
  assert.deepEqual(turns.map(({ from }) => from), ['anew'])
})

test('that a session goes on in another workspace is no message of anybody’s, and what is said there stands after it; a panel from before passes it by, as nothing is said in it', () => {
  const moved = { ...movedItem({ from: 'login-fix', now: 'web · main', at: '2026-12-24T03:00:00.000Z' }), seq: ++seq } as Item
  const { turns } = layOut([says('帮我看看登录页'), replies('改好了'), moved, says('还在吗'), replies('在')], false)
  assert.deepEqual(turns.map(({ from, text, steps }) => [from, text, steps.length]), [['person', '还在吗', 1], ['moved', '工作空间 login-fix 不在了，现在在 web · main 里接着做', 0], ['person', '帮我看看登录页', 1]])
  assert.deepEqual([moved.blocks, moved.auto], [[], true])
})

test('a page is never more than Orca can draw, and says where the older part is', () => {
  const long = '很长的回答'.repeat(4_000)
  const items = [says('开始'), ...Array.from({ length: 60 }, () => replies(long))]
  const { turns, before } = layOut(items, false)
  const bytes = new TextEncoder().encode(JSON.stringify(turns)).length
  assert.ok(bytes > 100_000 && bytes < 400_000, `${bytes} bytes`)
  assert.equal(turns[0].from, 'earlier')
  assert.ok(before && before > items[0].seq)
  assert.ok(layOut([replies(long)], true).before, 'the server may have more')
})

test('a page begins after the results of steps that are on the older one, so that each is with its step', () => {
  const [ask, ...rest] = [says('跑测试'), uses('a', 'Bash', { command: 'npm test' }), uses('b', 'Read', { path: 'a.ts' }), result('a', '通过'), result('b', '内容'), replies('都好了'), says('继续')]
  for (let first = 0; first < rest.length; first++) {
    const { turns, before } = layOut(rest.slice(first), true)
    const older = layOut([ask, ...rest].filter(({ seq }) => seq < before!), false)
    const steps = [...older.turns, ...turns].flatMap((turn) => turn.steps).flatMap((step) => (step.kind === 'calls' ? step.calls : []))
    assert.deepEqual(steps.map(({ name, output }) => [name, output]).sort(), [['Bash', '通过'], ['Read', '内容']], `from ${first}`)
  }
  const { turns, before } = layOut([result('z', '很早以前那一步的')], true)
  assert.deepEqual([turns, before], [[], seq], 'there is always a way on to the older ones')
})

/** Every page from the newest on: each is read up to where the one in front of it begins, and gets what that one could not place. */
function pagesOf(items: Item[]): Page[] {
  const pages: Page[] = []
  const alone: Alone = new Map()
  for (let before: number | null = Infinity; before !== null; before = pages.at(-1)!.before) {
    assert.ok(pages.length < items.length, 'the pages come to an end')
    const upTo = before
    pages.push(layOut(items.filter(({ seq: at }) => at < upTo), false, alone))
  }
  return pages
}

/** So many steps that were begun together, then their results, each as long as is shown of it. */
function stepsAtOnce(count: number) {
  const [input, output] = ['查'.repeat(1_500), '出'.repeat(1_500)]
  const ids = Array.from({ length: count }, (_, at) => `c${at}`)
  return [says('都查一遍'), ...ids.map((id) => uses(id, 'Bash', { command: input })), ...ids.map((id) => result(id, output))]
}

test('every result is with its step on some page, also when more steps were begun at once than one page holds', () => {
  // Twenty-eight steps: a little more than Orca can draw at once.
  const outputs = pagesOf(stepsAtOnce(28)).flatMap(outputsOn)
  assert.equal(outputs.length, 28, 'every step is on one of the pages')
  assert.equal(outputs.filter((one) => one === '').length, 0, 'steps that have their result are shown without it, whichever page one reads')
})

test('a page is no more than Orca can draw for the results that come to it from the pages after it', () => {
  // Eighty steps: the newest page holds results only, and the pages before it hold steps that all get theirs from there.
  const pages = pagesOf(stepsAtOnce(80))
  const bytes = pages.map(({ turns }) => new TextEncoder().encode(JSON.stringify(turns)).length)
  assert.ok(Math.max(...bytes) < 400_000, `${bytes} bytes`)
  assert.deepEqual(pages.flatMap(outputsOn).map((one) => one !== ''), Array.from({ length: 80 }, () => true))
})

test('pages that are asked for one after the other give each step its result, as many at a time as the server gives', () => {
  const ids = Array.from({ length: 45 }, (_, at) => `c${at}`)
  // More steps at once than half a page of eighty items: the first ones are on the older page, their results on the newer one.
  const items = [says('都查一遍'), ...ids.map((id) => uses(id, 'Bash', { command: `查 ${id}` })), ...ids.map((id) => result(id, `出 ${id}`))]
  const pageOf = pageReader()
  /** As the worker asks the server: the eighty items before a place, and whether there are more. */
  const read = (conversation: string, before?: number) => {
    const upTo = items.filter(({ seq: at }) => at < (before ?? Infinity))
    return pageOf(conversation, before, upTo.slice(-80), upTo.length > 80)
  }
  const newest = read('a')
  const older = read('a', newest.before!)
  assert.deepEqual([...outputsOn(older), ...outputsOn(newest)], ids.map((id) => `出 ${id}`))
  assert.equal(older.before, null)
  assert.deepEqual(outputsOn(read('a', newest.before!)), outputsOn(older), 'a page that is read again is the same')
  assert.ok(outputsOn(read('b', newest.before!)).every((one) => one === ''), 'what was read of one conversation is not put into another')
})

test('knows computers and folders the way programs there do', () => {
  assert.deepEqual([placeOf({ path: '/home/a/web', hostId: 'ssh:box' }), placeOf({ path: 'C:\\code\\web', hostId: null })], ['ssh:box', 'local'])
  for (const path of ['\\\\wsl.localhost\\Ubuntu\\home\\a\\web', '\\\\wsl$\\Ubuntu\\home\\a\\web']) {
    assert.deepEqual([placeOf({ path, hostId: 'local' }), folderOf({ path })], ['wsl:Ubuntu', '/home/a/web'])
  }
})

test('knows what is inside a folder, on this computer and on one with other paths', () => {
  const ways: [outer: string, folder: string, way: string | null][] = [
    ['/home/a/web', '/home/a/web', ''], ['/home/a/web/', '/home/a/web/docs/api', 'docs/api'], ['/', '/srv', 'srv'],
    ['/home/a/web', '/home/a/web-old', null], ['/home/a/web/docs', '/home/a/web', null], ['/home/a/web', '/home/a/web/../old', null],
    ['/home/a/web', '/home/a/web/..drafts', '..drafts'], ['/home/a/Web', '/home/a/web', null],
    // Git writes such a path with `/`, and a terminal can have the drive's letter small: on Windows both are the same folder.
    ['C:\\code\\web', 'c:\\code\\web', ''], ['C:/code/web', 'C:\\code\\web\\docs\\api', 'docs\\api'],
    ['C:\\code\\web', 'C:\\code\\web-old', null], ['C:\\code\\web', 'D:\\code\\web', null], ['\\\\files\\team\\web', '\\\\files\\team\\web\\docs', 'docs']
  ]
  for (const [outer, folder, way] of ways) assert.equal(wayInto(outer, folder), way, `${outer} -> ${folder}`)
})

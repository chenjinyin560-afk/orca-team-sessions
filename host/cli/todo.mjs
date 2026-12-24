/** `team todo`: what waits for this person, from all parts, in the order of 待办 in the panel (src/view/shell/todo.ts). */
import { ago, inLine } from './output.mjs'

const URGENCIES = ['fatal', 'approve', 'returned', 'quota', 'asked', 'colleague', 'other', 'knowledge', 'result', 'update']
const NEWS = ['result', 'update']
const MOST = 15

const line = ({ urgency, text, quote, next, at }, nth) => [
  `${nth + 1}. ${urgency === 'fatal' ? '【致命】' : ''}${text}${at ? `（${ago(at)}）` : ''}`, ...(quote ? [`   │ ${inLine(quote, 200)}`] : []), ...(next ? [`   ${next}`] : [])
].join('\n')

/** @type {import('./part.mjs').Part} */
export const todo = {
  name: 'todo', also: ['today', 'inbox', '待办'], about: '今天有什么要他做的',
  asks: ['cli.drafts'], asksFar: ['cli.drafts'],
  commands: [
    { name: '', use: '等他处理的事，急的在前。', does: 'reads', examples: ['team todo', 'team todo --json'],
      async run(given) {
        const drafts = (await given.look('cli.drafts', {}) ?? []).filter(({ state }) => ['waiting', 'failed', 'unsure'].includes(state))
        const lines = [
          ...drafts.map(({ name, title, who, at }) => ({ urgency: 'approve', at, text: `${who || 'AI'} 写好了，等他点：${inLine(title, 80)}`, next: `team draft ${name}` })),
          // One part that cannot say anything now does not hide what the others have.
          ...(await Promise.all(given.parts.filter((part) => part.todo).map((part) => part.todo(given).catch(() => [])))).flat()
        ].toSorted((one, other) => URGENCIES.indexOf(one.urgency) - URGENCIES.indexOf(other.urgency))
        const [waiting, news] = [lines.filter(({ urgency }) => !NEWS.includes(urgency)), lines.filter(({ urgency }) => NEWS.includes(urgency))]
        if (lines.length === 0) return { text: '现在没有等他的事。', data: [] }
        return {
          text: [
            waiting.length > 0 ? `等他的有 ${waiting.length} 件，急的在前：` : '现在没有等他的事。', ...waiting.slice(0, MOST).map(line), ...(waiting.length > MOST ? [`more: 还有 ${waiting.length - MOST} 件，加 --json 看全部`] : []),
            ...(news.length > 0 ? ['', '只是告诉他一声：', ...news.slice(0, 5).map(({ text }) => `- ${text}`)] : [])
          ].join('\n'),
          data: lines
        }
      } }
  ]
}

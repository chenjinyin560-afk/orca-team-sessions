/** What an agent did or is doing, in the words Orca's own chat uses: “运行 2 条命令、改了 1 个文件”. */
import type { Call, Doing } from '../../protocol'

const KINDS: [names: string[], done: (count: number) => string, now: string, wanted: string][] = [
  [['Bash', 'BashOutput', 'KillShell'], (count) => `运行 ${count} 条命令`, '正在运行', '想运行'],
  [['Edit', 'Write', 'MultiEdit', 'NotebookEdit'], (count) => `改了 ${count} 个文件`, '正在改', '想改'],
  [['Read'], (count) => `读了 ${count} 个文件`, '正在读', '想读'],
  [['Grep', 'Glob', 'ToolSearch'], (count) => `搜索 ${count} 次`, '正在搜索', '想搜索'],
  [['Task', 'Agent', 'Workflow'], (count) => `派出 ${count} 个子智能体`, '正在让子智能体做', '想让子智能体做'],
  [['WebFetch', 'WebSearch'], (count) => `查了 ${count} 次网页`, '正在查网页', '想查网页'],
  [['AskUserQuestion'], (count) => `提问 ${count} 次`, '正在提问', '有问题要问']
]

export function workIn(calls: Call[]): string {
  const counted = KINDS.map(([names, done]) => ({ count: calls.filter(({ name }) => names.includes(name)).length, done }))
  const rest = calls.length - counted.reduce((sum, { count }) => sum + count, 0)
  return [...counted.filter(({ count }) => count > 0).map(({ count, done }) => done(count)), ...(rest > 0 ? [`其他操作 ${rest} 次`] : [])].join('、')
}

/** The step it is at; for an agent that waits, the step its owner has to allow. */
export function activity({ name, about }: Doing, isWaiting: boolean): string {
  const kind = KINDS.find(([names]) => names.includes(name))
  const verb = kind ? kind[isWaiting ? 3 : 2] : `${isWaiting ? '想用' : '正在用'} ${name}`
  return about && name !== 'AskUserQuestion' ? `${verb} ${about}` : verb
}

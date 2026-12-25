/** What an agent did or is doing, in the words Orca's own chat uses: “运行 2 条命令、改了 1 个文件”. */
import type { Call, Doing } from '../../protocol'

/** The steps with which an agent has another one of its own do something: that one goes on with steps of its own. */
const DELEGATES = 'task agent workflow browsersubagent spawnagent'
export const isDelegated = ({ name }: Doing): boolean => DELEGATES.split(' ').includes(plain(name))

/** Every agent has names of its own for much the same tools: Claude's come first, then those of the others, all without what `plain` takes out of them. */
const KINDS: [names: string, done: (count: number) => string, now: string, wanted: string][] = [
  ['bash bashoutput killshell shell shellcommand execcommand runcommand runshellcommand runterminalcommand runterminalcmd execute powershell terminal', (count) => `运行 ${count} 条命令`, '正在运行', '想运行'],
  ['exec', (count) => `运行 ${count} 段脚本`, '正在运行', '想运行'], // a step of Codex, until its commands are known
  ['edit write multiedit notebookedit applypatch patch create delete writefile editfile writetofile replace replacefilecontent multireplacefilecontent strreplace strreplacefile strreplaceeditor searchreplace', (count) => `改了 ${count} 个文件`, '正在改', '想改'],
  ['read readfile readmanyfiles viewfile view', (count) => `读了 ${count} 个文件`, '正在读', '想读'],
  ['grep glob toolsearch grepsearch searchfilecontent filesearch codebasesearch semanticsearch findbyname find ls list listdir listdirectory', (count) => `搜索 ${count} 次`, '正在搜索', '想搜索'],
  // These themselves need nobody's consent: when their session waits, it is a step of theirs that does.
  [DELEGATES, (count) => `派出 ${count} 个子智能体`, '正在让子智能体做', '子智能体有一步要批准，它在做'],
  ['webfetch websearch googlewebsearch searchweb readurlcontent fetchurl', (count) => `查了 ${count} 次网页`, '正在查网页', '想查网页'],
  ['askuserquestion askquestion askuser question', (count) => `提问 ${count} 次`, '正在提问', '有问题要问']
]
const plain = (name: string) => name.toLowerCase().replace(/[^a-z]/g, '')
const BY_NAME = new Map(KINDS.flatMap((kind) => kind[0].split(' ').map((name) => [name, kind] as const)))
const kindOf = (name: string) => BY_NAME.get(plain(name))
const ASKS = kindOf('AskUserQuestion')

export function workIn(calls: Call[]): string {
  const counted = KINDS.map((kind) => ({ count: calls.filter(({ name }) => kindOf(name) === kind).length, done: kind[1] }))
  const rest = calls.length - counted.reduce((sum, { count }) => sum + count, 0)
  return [...counted.filter(({ count }) => count > 0).map(({ count, done }) => done(count)), ...(rest > 0 ? [`其他操作 ${rest} 次`] : [])].join('、')
}

/** The step it is at; for an agent that waits, the step its owner has to allow. */
export function activity({ name, about }: Doing, isWaiting: boolean): string {
  const kind = kindOf(name)
  const verb = kind ? kind[isWaiting ? 3 : 2] : `${isWaiting ? '想用' : '正在用'} ${name}`
  return about && kind !== ASKS ? `${verb} ${about}` : verb
}

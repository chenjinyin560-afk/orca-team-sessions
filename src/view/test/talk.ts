/** For tests of the session's page: conversations to read, and a worker that sends messages and ends them as the test says. */
import type { OrcaWorkerApi } from 'orca/worker'
import type { Call, Cut, Delivery, Job, Page as Read, Step, Turn } from '../../protocol'
import { answerJobs } from '../../worker/job-requests'
import { Jobs, type Doers, type Waiting } from '../../worker/jobs'
import type { Parts } from '../../worker/parts'
import { storageLikeOrcas } from '../../worker/testing'
import { NOON, ann, cat, settle, type Answers } from './kit'

/** Half an hour before what the tests take for now. */
const AT = NOON - 30 * 60_000

export const turn = (id: string, text: string, about: Partial<Turn> = {}): Turn => ({ id, from: 'person', at: AT, text, steps: [], ...about })
let count = 0
export const call = (name: string, about: string, output: string, failed = false): Call => ({ id: `c${++count}`, at: AT, name, about, input: `command: ${about}`, output, failed, ...(name === 'Bash' && { command: about }) })
export const calls = (...all: Call[]): Step => ({ kind: 'calls', calls: all })
export const text = (words: string, about: { at?: number; cut?: Cut } = {}): Step => ({ kind: 'text', at: AT, text: words, ...about })
/** Newest first, as the worker gives it. */
export const pageOf = (turns: Turn[], before: number | null = null): Read => ({ turns, before })

/** A conversation with one of everything: who said what, what was done for it, and what the agent answered. */
export const talk = (): Read => pageOf([
  turn('t5', '再跑一遍', { by: ann, steps: [calls(call('Bash', 'npm test', ''))] }),
  turn('t4', '看这张图\n［图片］\n就是这里', { by: cat, steps: [text('**好的**，改了 `login.ts`：\n\n- 第一处\n- 第二处\n\n| 文件 | 行 |\n| --- | --- |\n| login.ts | 12 |\n\n```\nconst a = 1\n```\n见 https://example.com/doc 。')] }),
  turn('t3', '之前的对话摘要：修了登录', { from: 'summary' }),
  turn('t2', '<task-notification>后台任务结束</task-notification>', { from: 'program', steps: [text('知道了')] }),
  turn('t1', '先跑测试', {
    steps: [text('我先看看'), calls(call('Read', 'src/login.ts', 'export const login = 1'), call('Bash', 'npm test', '1 failed', true)), text('有一个没过')]
  })
])

/**
 * A worker for messages: the part of the real one that keeps them, with a team server that says how each went only when
 * the test does.
 */
export function messenger(): { answers: Answers; jobs(): Job[]; wait(how?: Pick<Job, 'waits' | 'away'>): void; end(how: Delivery, text?: string): Promise<void>; arrived(text: string): void; lost(text: string, why: string): void; cameBack: Jobs['cameBack']; heardOf: Jobs['heardOf'] } {
  const answers: Answers = {}
  let going: { text: string; end: (how: Delivery) => void; waiting: Waiting }[] = []
  const say = ({ text }: { text: string }, waiting: Waiting) => new Promise<Delivery>((end) => {
    going.push({ text, end, waiting })
    waiting.signal.addEventListener('abort', () => end({ outcome: 'not_sent', why: '你不等了，这句话没有送出去' }))
  })
  const panels = { handle: (name: string, answer: unknown) => { answers[name] = answer } }
  const orca = { ...storageLikeOrcas().orca, panels } as unknown as OrcaWorkerApi
  const jobs = new Jobs(orca, { say } as unknown as Doers, () => {})
  answerJobs({ orca, jobs } as unknown as Parts)
  return {
    answers, jobs: () => jobs.list(),
    /** What is on its way has not left: Claude is at work there, or whatever else it is that it waits for. */
    wait: (how = { waits: true }) => going.forEach(({ waiting }) => waiting.stands(how)),
    /** A message that is on its way ends, as its computer says or without anyone knowing: the one with these words, or all of them. */
    async end(how, text) {
      const ending = going.filter((one) => text === undefined || one.text === text)
      going = going.filter((one) => !ending.includes(one))
      for (const one of ending) one.end(how)
      await settle()
    },
    /** Of one of which nobody knew that, its computer says later that it had it. */
    arrived: (text) => jobs.list().filter(({ work }) => work.kind === 'say' && work.text === text).forEach(({ id }) => jobs.hasArrived(id)),
    /** Of the same, that it surely is not there. */
    lost: (text, why) => jobs.list().filter(({ work }) => work.kind === 'say' && work.text === text).forEach(({ id }) => jobs.isLost(id, why)),
    /** One that waited in a queue is back with its author, and what is heard of it later. */
    cameBack: (...one) => jobs.cameBack(...one), heardOf: (...one) => jobs.heardOf(...one)
  }
}

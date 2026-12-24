/** For tests of the session's page: conversations to read, and a worker that sends messages and ends them as the test says. */
import type { Call, Delivery, Failure, Job, Page as Read, Step, Turn, Work } from '../../protocol'
import { NOON, ann, cat, type Answers } from './kit'

/** Half an hour before what the tests take for now. */
const AT = NOON - 30 * 60_000

export const turn = (id: string, text: string, about: Partial<Turn> = {}): Turn => ({ id, from: 'person', at: AT, text, steps: [], ...about })
export const call = (name: string, about: string, output: string, failed = false): Call => ({ name, about, input: `command: ${about}`, output, failed, ...(name === 'Bash' && { command: about }) })
export const calls = (...all: Call[]): Step => ({ kind: 'calls', calls: all })
export const text = (words: string): Step => ({ kind: 'text', text: words })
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
 * A worker for messages: it begins what it is asked to and keeps it going until the test ends it. A message that did
 * not arrive stays after it was read, as with the real one.
 */
export function messenger(): { answers: Answers; jobs(): Job[]; end(how: Delivery | Failure): void } {
  let jobs: Job[] = []
  let begun = 0
  return {
    jobs: () => jobs,
    answers: {
      'jobs.start': (work: Work) => {
        if (work.kind !== 'say') throw new Error('only messages here')
        const nth = ++begun
        const messageId = work.messageId ?? `m${nth}`
        const job: Job = { id: `j${nth}`, about: `${work.id} ${messageId}`, work: { ...work, messageId }, startedAt: nth, state: 'running' }
        jobs = [...jobs.filter(({ about }) => about !== job.about), job]
        return job
      },
      'jobs.list': () => jobs,
      'jobs.dismiss': ({ id }: { id: string }) => {
        jobs = jobs.flatMap((job) => (job.id !== id ? [job] : job.state === 'failed' && job.work.kind === 'say' ? [{ ...job, read: true }] : []))
        return null
      }
    },
    /** The message that is on its way ends: as its computer says, or without anyone knowing. */
    end(how) {
      jobs = jobs.map((job): Job => {
        if (job.state !== 'running') return job
        if ('ok' in how) return { ...job, state: 'failed', endedAt: 2, failure: how }
        const isIn = how.outcome === 'sent' || how.outcome === 'repeated'
        return { ...job, state: isIn ? 'done' : 'failed', endedAt: 2, result: how, ...(!isIn && { failure: { ok: false, kind: how.outcome === 'unsure' ? 'unsure' : 'refused', text: how.why } }) }
      })
    }
  }
}

/** `team accounts`: which of this person's accounts with the agents is nearly used up. Another one is chosen in the panel, by them. */
import { inLine } from './output.mjs'

const whose = ({ agent, name, of }) => `${agent.name}${name ? ` 的「${inLine(name, 40)}」账号` : ''}${of ? `（${of}）` : ''}`
const clock = (at) => new Date(at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
const line = (short) => `${whose(short)}${short.left <= 0 ? '用完了' : `还剩 ${short.left}%${short.endsAt ? `，照这个速度 ${clock(short.endsAt)} 左右用完` : ''}`}${short.backAt ? `，${clock(short.backAt)} 恢复` : ''}`

/** @type {import('./part.mjs').Part} */
export const accounts = {
  name: 'accounts', also: ['account', 'quota', 'usage', '额度'], about: '他的 AI 账号额度',
  // Whose accounts they are and what runs on them is told on the computer of Orca alone.
  asks: ['accounts.short'], needs: ['accounts.short'],
  commands: [
    { name: '', use: '哪个账号快用完了，还有哪个能换。', does: 'reads', examples: ['team accounts'],
      async run({ ask }) {
        const short = await ask('accounts.short')
        if (short.length === 0) return { text: '没有快用完的账号。', data: [] }
        return { text: short.map((one) => [line(one), ...(one.others.length > 0 ? [`  能换成：${one.others.map(({ name, left }) => `${inLine(name || '电脑上本来登录的那个', 40)}${left === null ? '' : `（还剩 ${left}%）`}`).join('、')}。要他在“待办”里点。`] : [])].join('\n')).join('\n'), data: short }
      } }
  ],
  todo: async ({ look }) => (await look('accounts.short') ?? []).map((short) => ({ urgency: 'quota', text: line(short), next: 'team accounts' }))
}

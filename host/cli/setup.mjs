/**
 * `team setup`: 帮我设置. It says how far this person is and what comes next, so that any agent can lead somebody through
 * who knows nothing of all this: one step at a time, and what they have to press at each in words from the screen.
 */
import { inLine } from './output.mjs'
import { TeamError } from './part.mjs'

const MARKS = { done: '好了', missing: '还没有', waits: '进行中', cannot: '现在看不出来' }
/** In the order in which they are done; what each part knows of its own comes after joining. */
const ORDER = ['skill', 'defect', 'say', 'know', 'mcp']

const step = ({ name, state, said, person, agent, isExtra }, nth) => [
  `${nth + 1}. [${MARKS[state]}] ${name}${isExtra ? '（可以不做）' : ''}${said ? `：${inLine(said, 200)}` : ''}`,
  ...(state !== 'done' && person ? [`   要他做：${person}`] : []), ...(state !== 'done' && agent ? [`   你来做：${agent}`] : [])
].join('\n')

async function joined({ here, look }) {
  const name = '加入团队'
  if (!here.me) return [{ name, state: 'missing', person: '打开 Orca 右边的“团队会话”，把同事发来的那一串贴进去，点“加入”。没有那一串，就请团队里的管理员在“设置 → 团队”里点“邀请同事”' }]
  const status = await look('team.status')
  return [{ name, state: 'done', said: `${here.me.name}${status?.connects === false ? '，这台电脑还没有连接（在“会话 → 我的”里点“连接这台电脑”，才能共享自己的会话）' : ''}` }]
}

async function all(given) {
  const parts = ORDER.map((name) => given.parts.find((part) => part.name === name)).filter((part) => part?.setup)
  const steps = [...await joined(given), ...(await Promise.all(parts.map((part) => part.setup(given).catch(() => [])))).flat()]
  const open = steps.filter(({ state, isExtra }) => state !== 'done' && !isExtra)
  const first = steps.findIndex((one) => one === open[0])
  return {
    text: [
      ...steps.map(step), '',
      open.length === 0 ? '要紧的都好了。标着“可以不做”的，他想要再弄。' : `先做第 ${first + 1} 步。一次只带他做一步：用平常的话告诉他点哪里，等他说好了，再运行一次 team setup 看成了没有。密码、验证码不要让他发给你。`
    ].join('\n'),
    data: steps, next: open.length === 0 ? ['team todo   今天有什么要他做的'] : []
  }
}

async function feishu({ ask }) {
  const account = await ask('feishu.project.account', { anew: true })
  if (account.is === 'in') return { text: `已经登录了：${account.me.name}。`, data: account }
  const begun = account.is === 'none' ? await ask('feishu.project.getTool') : account.is === 'asked' || account.is === 'getting' ? account : await ask('feishu.project.signIn')
  if (begun.is === 'asked') return { text: `请他用浏览器打开这个链接，看一眼上面的码是不是 ${begun.code}，是就点“同意”：\n${begun.address}\n点完以后，再运行一次 team setup。`, data: { address: begun.address, code: begun.code, until: begun.until } }
  if (begun.is === 'getting') return { text: '正在下载飞书项目的工具，一两分钟。过一会儿再运行一次同一条命令，就有链接给他点。', data: begun, next: ['team setup feishu'] }
  throw new TeamError('failed', `现在登录不了：${begun.why ?? '不知道为什么'}。`, ['team setup feishu'])
}

/** @type {import('./part.mjs').Part} */
export const setup = {
  name: 'setup', also: ['doctor', 'status', '设置'], about: '还差哪一步才能用，带他一步步弄好',
  asks: ['team.status', 'feishu.project.getTool', 'feishu.project.signIn'], asksFar: ['team.status', 'feishu.project.getTool', 'feishu.project.signIn'],
  commands: [
    { name: '', use: '每一步好了没有，下一步他要点哪里。', does: 'reads', examples: ['team setup'], run: all },
    { name: 'feishu', also: ['login', '飞书'], use: '登录飞书：拿到一个链接给他点。', does: 'here', examples: ['team setup feishu'], run: feishu }
  ]
}

/**
 * What somebody does in a colleague's chat besides writing, for machine.mjs: have its agent stop, have it go on with another model, and
 * see its commands. The Orca of its owner does it, by way of the team server, which decides who may (server/side-acts). Whoever may only
 * read is told so here at once, and whom to ask.
 */
import { MAY_WRITE } from './contents.mjs'

/** What can be chosen here. Anything else, like whether the agent asks before it does something, is for the owner. */
const KEYS = ['model', 'effort']
/** An Orca asks again with each turn, and each time the menu opens. */
const KNOWN = 15_000
/** So long the menu of an Orca may wait. */
const PATIENCE = 12_000
/** The name of the line that stands in the menu in the place of models, and says why there are none. */
const WHY = 'owner'

/** Why this person cannot do that in a session now, in a sentence; '' where they can. @param {import('./machine.mjs').Session} session @param {string} what */
export function whyMayNot({ isGone, owner, mayWrite, lost }, what) {
  if (isGone) return `${owner} 不再共享这个会话了`
  if (mayWrite === false) return `你只能看，不能${what}。要的话，请 ${owner} 在共享设置里选“${MAY_WRITE}”。`
  return lost
}

/** Why something was not done, for whoever asked for it. The server says most of it itself; an older one knows nothing of this. */
export function wordsOf({ code, message }, { owner }) {
  if (code === 'no_route') return '团队服务器还没有这个功能，要管理员更新它才行'
  if (code === 'not_found') return `${owner} 不再共享这个会话了`
  if (code === 'forbidden' && message === '你只能看这个会话') return `你只能看。要的话，请 ${owner} 在共享设置里选“${MAY_WRITE}”`
  return message
}

/**
 * @param {object} about
 * @param {import('../link.mjs').ServerLink} about.link
 * @param {{ remark: (session: object, text: string) => void }} about.contents
 */
export function createActs({ link, contents }) {
  /** Session -> what was asked last, and what came of it. @type {Map<string, { at: number, options: Promise<object> }>} */
  const known = new Map()
  /** Session -> the names of the commands that its owner's Orca listed. */
  const commandsOf = new Map()
  const ask = ({ sharedId }, asked, timeout) => link.call('POST', `/api/side-acts/${encodeURIComponent(sharedId)}`, asked, { timeout })

  /** What the owner's Orca offers for the agent there. Without that, the one it has, and a line that says why: an Orca without a list offers all that it knows of. */
  async function options(session) {
    const why = whyMayNot(session, '换模型')
    if (why) return without(session, why)
    const before = known.get(session.id)
    if (before && Date.now() - before.at < KNOWN) return before.options
    const asked = ask(session, { act: 'options' }, PATIENCE).then(({ models = [], current = {} }) => {
      if (models.length === 0) throw new Error(`${session.owner} 的 Orca 没说有哪些模型`)
      return { ...ALWAYS, models, current }
    }).catch((error) => {
      known.delete(session.id)
      return without(session, wordsOf(error, session))
    })
    known.set(session.id, { at: Date.now(), options: asked })
    return asked
  }

  /** @returns {Promise<{ value: object } | { why: string }>} */
  async function does(session, what, asked) {
    const why = whyMayNot(session, what)
    if (!why) {
      try {
        return { value: await ask(session, asked) }
      } catch (error) {
        return said(session, `没能${what}：${wordsOf(error, session)}`)
      }
    }
    return said(session, why)
  }
  /** Orca does not show why something was refused: so it stands under the conversation. */
  function said(session, why) {
    contents.remark(session, why)
    return { why }
  }

  return {
    options,
    async catalog(session) {
      const { models } = await options(session)
      return { origin: 'probe', models, fetchedAt: Date.now() }
    },
    async stop(session, { turnId }) {
      const done = await does(session, '让它停下', { act: 'stop' })
      return done.value ? { value: { ...(turnId && { turnId }), cancelled: true } } : done
    },
    async set(session, { key, value }) {
      if (!KEYS.includes(key)) return said(session, `这一项只有 ${session.owner} 本人能在自己的 Orca 里改。`)
      if (value === WHY) return said(session, whyMayNot(session, '换模型') || `没能换模型：没问到 ${session.owner} 那里有哪些模型，过一会儿再试。`)
      const done = await does(session, key === 'model' ? '换模型' : '换推理强度', { act: 'set', key, value })
      if (!done.value) return done
      known.delete(session.id)
      if (key === 'model') session.model = value
      return { value: { key, value, ...(done.value.options && { options: done.value.options }) } }
    },
    /** None where they cannot be had: nobody misses what does not stand there. */
    async commands(session) {
      if (whyMayNot(session, '用命令')) return { commands: [] }
      const { commands = [] } = await ask(session, { act: 'commands' }, PATIENCE).catch(() => ({}))
      commandsOf.set(session.id, new Set(commands.map(({ name }) => name)))
      return { commands }
    },
    /** Whether these words are one of the commands that were listed. */
    isCommand: ({ id }, words) => commandsOf.get(id)?.has(/^\/(\S+)/.exec(words.trim())?.[1]) ?? false
  }
}

/** Neither pictures nor a branch of the chat go through here. */
const ALWAYS = { acceptsImages: false, forkSupport: 'unsupported', conversationCommands: [] }
function without({ model }, why) {
  return { ...ALWAYS, models: [...(model ? [{ id: model, label: model, isDefault: true, efforts: [] }] : []), { id: WHY, label: why, isDefault: false, efforts: [] }], current: { ...(model && { model }), confirmed: model ? ['model'] : [] } }
}

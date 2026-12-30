/**
 * What the team server asks this person's Orca to do in a session of theirs for a colleague who may write into it: have the agent stop,
 * say which models and commands it has, and have it go on with another model. Orca does all of it by the same requests that its own
 * window sends (structured-agent-session-cancel-method.ts and structured-agent-session-options-read.ts in its source). To allow a step or
 * to answer a question it takes from a person at the screen alone, and nothing here tries to.
 *
 * Who may ask is the server's to decide, and it is asked once more right before anything is changed.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { isClaude, sourceOf } from '../agents'
import { isForOthers } from '../../host/side-acts/commands.mjs'
import { changeOf } from '../orca-changes'
import { OrcaChats, ORCA } from '../orca-chats'
import { OrcaQueue } from '../orca-queue'
import { NotHereError } from '../queue-keeper'
import type { WorkerPage } from '../worker/pages'
import type { Parts } from '../worker/parts'

type Asked = { hostId: string; sessionId: string; act: 'options' | 'commands' | 'stop' | 'set'; key?: string; value?: string }
type Claim = () => Promise<unknown>
type Page = { fence?: number | null; working?: boolean; actionablePromptIds?: string[] }
type Model = { id: string; label?: string; efforts?: { value: string }[] }
type Options = { models?: Model[]; current?: { model?: string; effort?: string; confirmed?: string[] } }
type Command = { name: string; kind: string; description?: string; argumentHint?: string; builtin?: true; unavailableReason?: string }
type Changed<T> = { ok: true; value: T } | { ok: false; refusal?: { code?: string; message?: string } }

const LIMIT = 10_000
/** A turn that is stopped takes a moment to end; Orca knows by its name which one it was then. */
const [LOOKS, ENDS_WITHIN] = [300, 6_000]
/** What a person presses in a terminal to have the agent there stop: Claude Code, Codex and most others take it, and one that rests does nothing for it. */
const ESCAPE = '\x1b'
/** As many as a menu can have. */
const MOST = 300

/** Tests have their own. */
export const TOOLS = { ask: ORCA.askRuntime, askOrca: ORCA.askOrca }

export const sideActs: WorkerPage = {
  name: 'side-acts',
  answer() {},
  calls: { 'side-acts.do': (params, parts, claim) => does(params as Asked, parts, claim).catch((error: Error) => {
    if (!(error instanceof No)) throw error
    return { refused: error.message }
  }) }
}

/** It is not done, and this is why. That is an answer: no other Orca of theirs is to be asked. */
class No extends Error {}

async function does(asked: Asked, parts: Parts, claim: Claim): Promise<unknown> {
  if (!(await parts.computers.reached()).has(asked.hostId)) throw new NotHereError('这个会话不在这个 Orca 连得到的电脑上')
  const { agent, id } = sourceOf(asked.sessionId)
  const chat = await new OrcaChats({ askOrca: TOOLS.askOrca, askRuntime: TOOLS.ask }, parts.orca.log).which(id)
  // Somebody can go on with a session in a terminal that was in a chat once.
  const inTerminal = await terminalOf(parts, agent.kind, id)
  if (inTerminal) {
    if (asked.act === 'stop') return stopInTerminal(parts, agent.kind, id, claim)
    if (asked.act === 'commands') return { commands: [] }
    throw new No('这个会话开在主人的终端里，只能由他在那里换模型')
  }
  if (!chat) throw new NotHereError('这个 Orca 的聊天里没有这个会话')
  if (asked.act === 'options') return optionsOf(chat.id)
  if (asked.act === 'commands') return { commands: isClaude(agent) ? await commandsOf(chat.id) : [] }
  const page = await pageOf(chat.id)
  return asked.act === 'stop' ? stop(chat.id, page, claim) : set(chat.id, page, asked, claim)
}

async function terminalOf({ sessions }: Parts, agent: string, sessionId: string): Promise<string | null> {
  return (await sessions.openAs({ agent, sessionId }).catch(() => null))?.terminalId ?? null
}

/** How the chat stands. While the agent waits for its owner, to stop it or to change it would be an answer to that. */
async function pageOf(chatId: string): Promise<Page> {
  const { page } = await TOOLS.ask<{ page: Page }>('agentSession.history', { sessionId: chatId, direction: 'tail', limit: 1 }, LIMIT)
  if (page.actionablePromptIds?.length) throw new No('智能体在等主人批准或者回答，只有他能处理')
  return page
}

async function change<T>(chatId: string, method: string, fields: Record<string, unknown>, { fence = null }: Page): Promise<T> {
  const said = await TOOLS.ask<Changed<T>>(method, changeOf(method, chatId, fields, fence), LIMIT)
  if (said.ok) return said.value
  throw new No(`主人的 Orca 没有答应${said.refusal?.message ? `：${said.refusal.message}` : ''}`)
}

/** @returns `stopped`: the turn that was, as Orca tells everybody of it afterwards; null where it had ended by itself */
async function stop(chatId: string, page: Page, claim: Claim): Promise<{ stopped: string | null }> {
  const queue = new OrcaQueue(TOOLS.ask)
  // The stop that is in force there is its owner's, and stays that.
  if (page.working === false || (await queue.read(chatId)).stopped) throw new No('它现在没有在做什么，不用停')
  await claim()
  await change(chatId, 'agentSession.cancel', {}, page)
  for (const end = Date.now() + ENDS_WITHIN; Date.now() < end; await sleep(LOOKS)) {
    const { stopped } = await queue.read(chatId).catch(() => ({ stopped: null }))
    if (stopped) return { stopped }
  }
  return { stopped: null }
}

/** Only while the agent is at work: at a question of its own, the same key would say no in the place of its owner. */
async function stopInTerminal({ sessions }: Parts, agent: string, sessionId: string, claim: Claim): Promise<{ stopped: null }> {
  await claim()
  const place = await sessions.openAs({ agent, sessionId })
  if (place?.state === 'waiting') throw new No('智能体在等主人批准或者回答，只有他能处理')
  if (place?.state !== 'working' || !place.terminalId) throw new No('它现在没有在做什么，不用停')
  await TOOLS.askOrca('terminal', 'send', '--terminal', place.terminalId, '--text', ESCAPE)
  return { stopped: null }
}

/** Orca says besides what else can be chosen, and what only the owner may: of that nothing goes out. */
async function optionsOf(chatId: string): Promise<Options> {
  const { models = [], current = {} } = await TOOLS.ask<Options>('agentSession.options', { sessionId: chatId }, LIMIT)
  const { model, effort, confirmed = [] } = current
  return { models: models.slice(0, MOST), current: { ...(model !== undefined && { model }), ...(effort !== undefined && { effort }), confirmed: confirmed.filter((key) => key === 'model' || key === 'effort') } }
}

async function set(chatId: string, page: Page, { key = '', value = '' }: Asked, claim: Claim): Promise<{ options?: Record<string, string> }> {
  const { models = [], current } = await optionsOf(chatId)
  const isThere = key === 'model' ? models.some(({ id }) => id === value) : key === 'effort' && (models.find(({ id }) => id === current?.model)?.efforts ?? []).some((one) => one.value === value)
  if (!isThere) throw new No('那个 AI 现在没有这一项，重新打开菜单再选')
  await claim()
  const { options = {} } = await change<{ options?: Record<string, string> }>(chatId, 'agentSession.setOption', { key, value }, page)
  return { options: Object.fromEntries(Object.entries(options).filter(([one]) => one === 'model' || one === 'effort')) }
}

/** Those that its owner added. Where a skill lies on their computer is nobody's business. */
async function commandsOf(chatId: string): Promise<Command[]> {
  const { commands = [] } = await TOOLS.ask<{ commands?: Command[] }>('agentSession.commands', { sessionId: chatId }, LIMIT)
  return commands.filter((one) => !one.builtin && !one.unavailableReason && isForOthers(one.name)).slice(0, MOST)
    .map(({ name, kind, description, argumentHint }) => ({ name, kind, ...(description && { description }), ...(argumentHint && { argumentHint }) }))
}

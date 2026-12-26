/**
 * 接管: going on with a session by oneself, with all that was said in it: in which workspace, with which agent, in a chat or in a
 * terminal; what differs in the code there, and what the form says before, while and after it is done. The session itself stays as it is.
 */
import { goesOnAsItIs, isClaude } from '../../agents'
import type { Agent, HandedOff, InstalledAgent, LeftBehind, Model, Session, Setup, TakenOver, Way, WorkspaceChoice } from '../../protocol'
import { isNewPlace } from '../../place-ids'
import { unsharedIn } from '../../unshared'
import { fitting } from './agent-picker'
import { WAITS_FOR_ALL } from './waits-for-all'

/** What this is called wherever it is offered. */
export const TAKE_OVER = '接管'
/** What it does, for somebody who never saw it: by its name alone one can think that it takes the session away from whoever has it. */
export const takeOverHint = ({ mine, owner }: Pick<Taken, 'mine' | 'owner'>): string => (
  mine ? '另开一份，带着整段对话接着往下做；原来的会话不动' : `在你的电脑上另开一份，带着整段对话接着往下做；${owner} 那边的会话不动`)

/** `id`: what the worker knows the session by when it is asked to go on with it. `agent`: the one that it is a session of. */
export type Taken = Pick<Session, 'id' | 'title' | 'project' | 'branch' | 'owner' | 'mine' | 'hostId'> & { agent: Agent }

/** One thing the worker is doing or has done, kept there until what became of it was read; as far as it is read here. */
type Kept = { state: 'running' | 'done' | 'failed'; work: { kind: string }; waits?: boolean; failure?: { text: string } }
/** A session being gone on with in a workspace, or what became of the last try: the worker's job that does it. */
export type TakingOver = Kept & { work: { kind: 'takeOver'; id: string; workspaceId: string; agent?: Agent; way?: Way; setup?: Setup }; result?: TakenOver }

/** What was asked for last about going on with this session. */
export function takingOverOf(jobs: Kept[], { id }: Pick<Taken, 'id'>): TakingOver | undefined {
  return jobs.filter((job): job is TakingOver => job.work.kind === 'takeOver').findLast(({ work }) => work.id === id)
}

/** What a copy went on with the last time, whichever session it was of: this person has it so on this computer. `setups`: by agent, with what each was started. */
export type LastCopy = { way: Way; agent: string | null; setups: Record<string, Setup> }
export const NO_COPY: LastCopy = { way: 'chat', agent: null, setups: {} }

/**
 * What this person chose; null for what they left alone. That stays as it was in the last try, if it came to nothing, and
 * else is what is proposed. `setups`: by agent, so that a look at another one loses nothing.
 */
export type TakeOverForm = { workspaceId: string | null; agent: string | null; way: Way | null; setups: Record<string, Setup> }

export const opened = (): TakeOverForm => ({ workspaceId: null, agent: null, way: null, setups: {} })
export const isFilled = ({ workspaceId, agent, way, setups }: TakeOverForm): boolean => [workspaceId, agent, way].some((one) => one !== null) || Object.keys(setups).length > 0

/**
 * What is known while the form is open. `choices`: the workspaces there are now. `agents`: those that Orca can start in
 * the chosen workspace; null: not known, `agentsFailure` is why once Orca did not say. `connected`: this computer is
 * connected to the team. `job`: see `takingOverOf`. `modelsOf`: the models of an agent there, null while they are not known.
 * `leftBehind`: what does not come along; null: nobody can say, and undefined while that is asked.
 */
export type Known = { choices: WorkspaceChoice[]; agents: InstalledAgent[] | null; agentsFailure?: string; connected: boolean; job?: TakingOver; last: LastCopy; modelsOf: (agent: string) => Model[] | null; leftBehind?: LeftBehind | null }

/** One that is not shared is copied to the computer that its owner sits at, which need not be connected for that, or on the one where it is, and nowhere else. */
function withinReach({ id }: Pick<Taken, 'id'>, choices: WorkspaceChoice[]): WorkspaceChoice[] {
  const own = unsharedIn(id)
  if (!own) return choices
  const there = choices.filter(({ here, hostId }) => here || (own.hostId !== null && hostId === own.hostId))
  return own.hostId === null ? there.map((one) => ({ ...one, ready: one.ready || one.reads === true })) : there
}

/** The last try, while it still says what is chosen: what is asked for again uses what it left behind, as the worker knows. */
const lastTry = ({ job }: Pick<Known, 'job'>) => (job && job.state !== 'done' ? job.work : null)

/**
 * Whatever would be proposed by now, the form stays with the workspace of a try that came to nothing. Else, only a
 * workspace of the same project is proposed, on the same branch if there is one.
 */
export function workspaceIn(form: TakeOverForm, session: Taken, known: Pick<Known, 'choices' | 'job'>): WorkspaceChoice | undefined {
  const { project, branch } = session
  const choices = withinReach(session, known.choices)
  const wanted = form.workspaceId ?? lastTry(known)?.workspaceId
  const found = wanted && choices.find(({ id }) => id === wanted)
  // A folder that was added meanwhile is a workspace of Orca's by now, with another id.
  if (found || (wanted && !isNewPlace(wanted))) return found || undefined
  const fits = choices.filter((one) => one.ready && one.project === project)
  return fits.find((one) => one.branch === branch) ?? fits[0]
}

/** The session's own agent first, the others as Orca lists them. When Orca did not say which there are, its own can still be tried. */
function offered({ agent }: Taken, { agents, agentsFailure }: Known): (Agent & Pick<InstalledAgent, 'noChat'>)[] {
  if (!agents) return agentsFailure === undefined ? [] : [agent]
  const isOwn = ({ kind }: Agent) => kind === agent.kind
  return [...agents.filter(isOwn), ...agents.filter((one) => !isOwn(one))]
}

/** The session's own; or if that is not there, the one of the last time, or the one this person uses in Orca. */
function agentIn(form: TakeOverForm, session: Taken, known: Known): (Agent & Pick<InstalledAgent, 'noChat'>) | undefined {
  const there = offered(session, known)
  const at = (wants?: string | null) => there.find(({ kind }) => kind === wants)
  return at(form.agent ?? lastTry(known)?.agent?.kind) ?? at(session.agent.kind) ?? at(known.last.agent) ?? known.agents?.find(({ isDefault }) => isDefault) ?? there[0]
}

/** With which model and effort this agent goes on; what is not there any more is left to the agent. */
export function setupIn(form: TakeOverForm, agent: string, known: Known): Setup {
  const tried = lastTry(known)
  return fitting(form.setups[agent] ?? (tried?.agent?.kind === agent ? tried.setup : undefined) ?? known.last.setups[agent] ?? {}, known.modelsOf(agent))
}

const wantedWay = (form: TakeOverForm, known: Known): Way => form.way ?? lastTry(known)?.way ?? known.last.way
const wayIn = (form: TakeOverForm, { noChat }: Pick<InstalledAgent, 'noChat'>, known: Known): Way => (noChat ? 'terminal' : wantedWay(form, known))

/** Orca resumes a session in a terminal as its agent has it by itself: only what begins anew, or goes on in a chat, is told of a model. */
const takesSetup = (session: Taken, agent: Agent, way: Way) => !goesOnAsItIs(session.agent, agent) || way === 'chat'

const placeOf = ({ project, name, branch, computer, isNew }: WorkspaceChoice) => `${project} / ${name}${branch && branch !== name ? `（${branch}）` : ''} · ${computer}${isNew ? '，还没加到 Orca，接管时会加上' : ''}`

/** One thing to choose: what there is and what is chosen. */
type Options<T> = { options: (T & { label: string })[]; chosen: string | null }

/**
 * `connect`: this computer has to be connected first; said in the place of the choice. `nothing`: there is no
 * workspace to choose from. `advice`: none of them is of the session's project. `notes`: what differs in the chosen
 * one, or stands in the way. `recheck`: a workspace that is opened in Orca meanwhile is only found by asking again. `agents`: null until a
 * workspace is chosen; `isReading`: Orca is looking which there are; `note`: there are none, or Orca did not say; `fixed`: why there
 * is no model to choose. `way`: null until there is an agent, `note`: why something is not to be chosen. `brings`: how the agent gets what was said, and `lacks`: what of it does not come along. `problem`: why the last try there came to nothing, and `prompt`: what to give
 * the agent then by hand, if that is a way out.
 */
export type TakeOverShown = {
  title: string
  about: string
  connect: string
  nothing: string
  places: Options<{ id: string; disabled: boolean }>
  placeholder: string
  advice: string
  notes: string[]
  recheck: boolean
  agents: { options: (Agent & { isOwn: boolean })[]; chosen: Agent | null; setup: Setup; fixed: string; isReading: boolean; note: string } | null
  way: { chosen: Way; chat: boolean; note: string } | null
  brings: string
  lacks: string
  problem: string
  prompt: string
  button: { text: string; disabled: boolean }
}

export function takeOverShown(form: TakeOverForm, session: Taken, known: Known): TakeOverShown {
  const { project, branch } = session
  const { connected, job } = known
  const choices = withinReach(session, known.choices)
  const place = workspaceIn(form, session, known)
  const usable = place?.ready ? place : undefined
  const ready = choices.filter((one) => one.ready)
  const hasProject = ready.some((one) => one.project === project)
  const isStuck = !usable && (form.workspaceId !== null || job?.state === 'failed')
  const agent = usable && agentIn(form, session, known)
  const failed = job?.state === 'failed' && job.work.workspaceId === place?.id ? job : undefined
  // An older program can be one that only gives Claude's to Claude. Which one it is, is known; what it can do, only once it is asked to.
  const mayBeTooOld = usable?.outdated && agent && !(isClaude(session.agent) && isClaude(agent))
  return {
    title: `${TAKE_OVER}：${session.title}`,
    about: aboutTakingOver(session),
    connect: ready.length === 0 && !connected ? '要接管，得先连接这台电脑：新会话是开在你自己的电脑上的。' : '',
    nothing: ready.length === 0 && connected ? `没有能用的工作区，也没找到 ${project} 在这台电脑上的文件夹，所以没法替你加到 Orca。代码在的话，在 Orca 里打开它再回来；如果项目在别的电脑上，到“设置和成员 → 我的电脑”里连接那台电脑。` : '',
    places: { options: choices.map((one) => ({ id: one.id, label: `${placeOf(one)}${one.ready ? '' : '，没连接'}`, disabled: !one.ready })), chosen: place?.id ?? null },
    placeholder: `你没有打开 ${project}，选一个工作区`,
    advice: ready.length > 0 && !hasProject ? `没找到 ${project} 在这台电脑上的文件夹，所以没法替你加到 Orca。选别的项目也能继续，但那里的代码和对话对不上。` : '',
    notes: [
      isStuck ? '选的工作区现在用不了：它所在的电脑没连接，或者已经关掉了。换一个，或者连接以后再来。' : '',
      usable && usable.project !== project ? `这个工作区是 ${usable.project}，会话原来在 ${project}。` : '',
      usable?.project === project && branch && usable.branch && usable.branch !== branch ? `会话原来在分支 ${branch}，这个工作区在 ${usable.branch}。` : '',
      mayBeTooOld ? `${usable.computer}上的程序是旧版，可能只会把 Claude 的会话交给 Claude，别的会把对话记录截短。先到“设置和成员 → 我的电脑”里点它旁边的“更新”。` : ''
    ].filter(Boolean),
    recheck: !hasProject,
    agents: usable ? agentsShown(usable, agent, session, form, known) : null,
    way: usable && agent ? wayShown(usable, agent, form, known) : null,
    brings: !agent ? '' : goesOnAsItIs(session.agent, agent) ? '对话原样带过去，接着往下聊。' : `${agent.name} 会新开一个会话，从对话记录接着做：先读最近的，要查以前的自己往回翻。`,
    lacks: usable && agent ? lacksWords(session, usable, agent, known) : '',
    problem: failed?.failure?.text ?? '',
    prompt: failed?.result?.handedOff?.prompt ?? '',
    button: buttonFor(agent, job)
  }
}

function aboutTakingOver({ id, owner, mine }: Taken): string {
  const whose = mine ? '另开一份，带着整段对话，让你选的 AI 工具从停下的地方接着做。原来的会话不动。'
    : `在你的电脑上另开一份，带着整段对话，用你自己的 AI 和账号从停下的地方接着做。${owner} 那边的会话不动。`
  const own = unsharedIn(id)
  const only = !own ? '' : own.hostId === null ? '这个会话没有共享，只能放到这台电脑的工作区里，内容不经过团队服务器。'
    : '这个会话没有共享，只能放到这台电脑，或者它自己那台电脑的工作区里。放到这台，内容经过团队服务器转一下，不保存。'
  return `${whose}${only}只带对话，不带代码：没推送的改动、项目里的 .env 要另外拿。`
}

/** Before anything is begun, not after: what was given up for lost is asked for while its owner is there. */
function lacksWords(session: Taken, place: WorkspaceChoice, agent: Agent, { leftBehind }: Known): string {
  if (leftBehind === undefined) return ''
  if (leftBehind === null) return '图片带不过去，特别长的内容可能只有开头。'
  const { pictures, cut, hasEarlier } = leftBehind
  const asItIs = goesOnAsItIs(session.agent, agent)
  const lacks = [
    pictures > 0 && (asItIs || !isOnItsComputer(session, place)) && `${pictures} 张图片`,
    cut > 0 && `${cut} 处太长的内容，只有开头`,
    hasEarlier && asItIs && '压缩以前的对话，只有摘要'
  ].filter(Boolean)
  return lacks.length > 0 ? `带不过去的：${lacks.join('；')}。` : ''
}

/** Whether it goes on where its own files are: there its pictures are, too. */
function isOnItsComputer({ id, mine, hostId }: Taken, place: WorkspaceChoice): boolean {
  const own = unsharedIn(id)
  if (own) return own.hostId === null ? place.here === true : own.hostId === place.hostId
  return mine && hostId !== undefined && hostId === place.hostId
}

function agentsShown({ computer }: WorkspaceChoice, chosen: ReturnType<typeof agentIn>, session: Taken, form: TakeOverForm, known: Known): TakeOverShown['agents'] {
  const { agents, agentsFailure } = known
  const options = offered(session, known).map(({ kind, name }) => ({ kind, name, isOwn: kind === session.agent.kind }))
  const isFixed = chosen && !takesSetup(session, chosen, wayIn(form, chosen, known))
  const note = agentsFailure !== undefined ? `没问到${computer}上装了哪些 AI 工具：${agentsFailure}。先只能用这个会话原来的 ${session.agent.name}。`
    : agents?.length === 0 ? `${computer}上没有能用的 AI 工具：没有装，或者在 Orca 的设置里关掉了。装好再来，或者换一个工作区。` : ''
  return {
    options, chosen: chosen ? { kind: chosen.kind, name: chosen.name } : null, setup: chosen ? setupIn(form, chosen.kind, known) : {}, isReading: !agents && agentsFailure === undefined, note,
    fixed: isFixed ? `开在终端里时，用的是 ${chosen.name} 默认的模型。想自己选，打开方式换成“聊天”。` : ''
  }
}

function wayShown({ computer }: WorkspaceChoice, agent: Agent & Pick<InstalledAgent, 'noChat'>, form: TakeOverForm, known: Known): TakeOverShown['way'] {
  const { noChat, name } = agent
  const note = noChat === 'place' ? `${computer}在 SSH 或 WSL 上，在那里只能开终端。` : noChat ? `Orca 里没有 ${name} 的聊天，会开在终端里。` : ''
  return { chosen: wayIn(form, agent, known), chat: !noChat, note }
}

function buttonFor(agent: Agent | undefined, job: TakingOver | undefined): TakeOverShown['button'] {
  if (job?.state === 'running' && job.waits) return { text: WAITS_FOR_ALL, disabled: true }
  if (job?.state === 'running') return { text: job.work.agent ? `正在接管，用 ${job.work.agent.name}…` : '正在接管…', disabled: true }
  return { text: agent ? `接管，用 ${agent.name} 接着做` : '接管', disabled: !agent }
}

/**
 * What pressing the button has the worker begin; nothing while no workspace and agent that can be used is chosen. The
 * worker does not begin the same twice at once.
 */
export function toTakeOver(form: TakeOverForm, session: Taken, known: Known): { kind: 'takeOver'; title: string; id: string; workspaceId: string; agent: Agent; way: Way; setup?: Setup } | null {
  const place = workspaceIn(form, session, known)
  const agent = place?.ready && agentIn(form, session, known)
  if (!agent) return null
  const { kind, name } = agent
  const [way, setup] = [wayIn(form, agent, known), setupIn(form, kind, known)]
  return { kind: 'takeOver', title: session.title, id: session.id, workspaceId: place.id, agent: { kind, name }, way, ...(setup.model && takesSetup(session, agent, way) && { setup }) }
}

/** What to propose the next time, once this is begun. That there was no chat for the agent here is not a choice for all others. */
export function lastCopyOf(form: TakeOverForm, session: Taken, known: Known): LastCopy {
  const agent = agentIn(form, session, known)
  if (!agent) return known.last
  return { way: wantedWay(form, known), agent: agent.kind, setups: { ...known.last.setups, [agent.kind]: setupIn(form, agent.kind, known) } }
}

const IN: Record<Way, string> = { chat: '在聊天里', terminal: '在终端里' }

/**
 * What to say once it is done: where the session goes on, with which agent and in what, what differs from what was asked
 * for, and what the computer found to differ there. `prompt`: to be given to the agent by hand, where it may not have got it.
 */
export function takenOverTold({ title }: Pick<Taken, 'title'>, choices: WorkspaceChoice[], { work, result }: TakingOver): { told: string; caution: string; prompt?: string } {
  const place = choices.find(({ id }) => id === work.workspaceId)
  const taken = `「${title}」已经接管到${place ? ` ${place.project} / ${place.name}` : '你选的工作区'}，`
  const { opened, said, warnings = [], handedOff }: Partial<TakenOver> = result ?? {}
  const differs = [said, ...warnings].filter(Boolean).map((one) => `${one}。`).join('')
  const { agent, began, prompt }: Partial<HandedOff> = handedOff ?? {}
  const where = opened ? IN[opened] : '在那里'
  if (!agent) return { told: `${taken}${where}用 ${work.agent?.name ?? 'Claude'} 打开了。`, caution: differs }
  if (began === 'yes') return { told: `${taken}${agent.name} 正${where}接着做。`, caution: differs }
  if (opened === null) return { told: `${taken}但 Orca 没有说清楚 ${agent.name} 开了没有。`, caution: `先到那个工作区里看一眼：开着的话，它要是没收到提示，就点“复制提示”，粘进去；没有的话再接管一次。${differs}`, prompt }
  if (opened === 'chat') return { told: `${taken}${agent.name} 的聊天也打开了，但不确定它收到提示没有。`, caution: `看一眼那个聊天：里面没有提示，就点“复制提示”，粘进去再发。${differs}`, prompt }
  return {
    told: `${taken}${agent.name} 的终端也打开了，但没看到它开始干活，可能没收到提示。`,
    caution: `看一眼那个终端：它在问你什么，就先回答；${agent.name} 的输入框空着，就点“复制提示”，粘进去再回车。只剩一行命令行，就是 ${agent.name} 已经退出了，别往那里粘。${differs}`, prompt
  }
}

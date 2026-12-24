/**
 * Going on with a copy of a session: in which workspace, with which agent, and how much of the conversation that gets;
 * what differs in the code there, and what the form says before, while and after it is done.
 */
import { CLAUDE } from '../../agents'
import type { Agent, Gets, HandedOff, InstalledAgent, Session, TakenOver, WorkspaceChoice } from '../../protocol'

/** What this is called wherever it is offered, and what it does, for somebody who never saw it. */
export const COPY = { name: '复制会话', hint: '把这段对话复制到你的电脑上，让你的 AI 工具从停下的地方接着做；原来的会话不受影响' }

/** `id`: what the worker knows the session by when it is asked to go on with it. `agent`: the one that it is a session of. */
export type Taken = Pick<Session, 'id' | 'title' | 'project' | 'branch' | 'owner' | 'mine' | 'ownerLeft'> & { agent: Agent }

/** One thing the worker is doing or has done, kept there until what became of it was read; as far as it is read here. */
type Kept = { state: 'running' | 'done' | 'failed'; work: { kind: string }; failure?: { text: string } }
/** A session being gone on with in a workspace, or what became of the last try: the worker's job that does it. */
export type TakingOver = Kept & { work: { kind: 'takeOver'; id: string; workspaceId: string; agent?: Agent; gets?: Gets }; result?: TakenOver }

/** What was asked for last about going on with this session. */
export function takingOverOf(jobs: Kept[], { id }: Pick<Taken, 'id'>): TakingOver | undefined {
  return jobs.filter((job): job is TakingOver => job.work.kind === 'takeOver').findLast(({ work }) => work.id === id)
}

/**
 * What this person chose; null for what they left alone. That stays as it was in the last try, if it came to nothing, and
 * else is what is proposed.
 */
export type TakeOverForm = { workspaceId: string | null; agent: string | null; gets: Gets | null }

export const opened = (): TakeOverForm => ({ workspaceId: null, agent: null, gets: null })
export const isFilled = ({ workspaceId, agent, gets }: TakeOverForm): boolean => workspaceId !== null || agent !== null || gets !== null

/**
 * What is known while the form is open. `choices`: the workspaces there are now. `agents`: those that Orca can start in
 * the chosen workspace; null: not known, `agentsFailure` is why once Orca did not say. `connected`: this computer is
 * connected to the team. `job`: see `takingOverOf`.
 */
export type Known = { choices: WorkspaceChoice[]; agents: InstalledAgent[] | null; agentsFailure?: string; connected: boolean; job?: TakingOver }

/** The last try, while it still says what is chosen: what is asked for again uses what it left behind, as the worker knows. */
const lastTry = ({ job }: Pick<Known, 'job'>) => (job && job.state !== 'done' ? job.work : null)

/**
 * Whatever would be proposed by now, the form stays with the workspace of a try that came to nothing. Else, only a
 * workspace of the same project is proposed, on the same branch if there is one.
 */
export function workspaceIn(form: TakeOverForm, { project, branch }: Taken, known: Pick<Known, 'choices' | 'job'>): WorkspaceChoice | undefined {
  const wanted = form.workspaceId ?? lastTry(known)?.workspaceId
  if (wanted) return known.choices.find(({ id }) => id === wanted)
  const fits = known.choices.filter((one) => one.ready && one.project === project)
  return fits.find((one) => one.branch === branch) ?? fits[0]
}

/** The session's own agent first, the others as Orca lists them. When Orca did not say which there are, its own can still be tried. */
function offered({ agent }: Taken, { agents, agentsFailure }: Known): Agent[] {
  if (!agents) return agentsFailure === undefined ? [] : [agent]
  const isOwn = ({ kind }: Agent) => kind === agent.kind
  return [...agents.filter(isOwn), ...agents.filter((one) => !isOwn(one))]
}

/** The session's own agent if it is there, or else the one this person uses in Orca. */
function agentIn(form: TakeOverForm, session: Taken, known: Known): Agent | undefined {
  const there = offered(session, known)
  const wanted = form.agent ?? lastTry(known)?.agent?.kind ?? session.agent.kind
  return there.find(({ kind }) => kind === wanted) ?? known.agents?.find(({ isDefault }) => isDefault) ?? there[0]
}

const GETS: Record<Gets, { label: string; about: string }> = {
  exact: { label: '原样复制', about: '整段对话变成一个新的 Claude 会话，接着往下聊。' },
  latest: { label: '最新状态', about: '新开一个会话，先告诉它停在哪里；要细节，它自己去翻记录。' },
  full: { label: '完整记录', about: '新开一个会话，先让它把整段对话读一遍。更慢，更花额度。' }
}

/** Only Claude can take a session of Claude's as it is, and then that comes first: it loses the least. */
const getsFor = (session: Taken, agent: Agent): Gets[] => (session.agent.kind === CLAUDE.kind && agent.kind === CLAUDE.kind ? ['exact', 'latest', 'full'] : ['latest', 'full'])

function getsIn(form: TakeOverForm, possible: Gets[], known: Known): Gets {
  return possible.find((one) => one === (form.gets ?? lastTry(known)?.gets)) ?? possible[0]
}

const placeOf = ({ project, name, branch, computer }: WorkspaceChoice) => `${project} / ${name}${branch && branch !== name ? `（${branch}）` : ''} · ${computer}`

/** One thing to choose: what there is and what is chosen. */
type Options<T> = { options: (T & { label: string })[]; chosen: string | null }

/**
 * `connect`: this computer has to be connected first; said in the place of the choice. `nothing`: there is no
 * workspace to choose from. `advice`: none of them is of the session's project. `notes`: what differs in the chosen
 * one, or stands in the way. `recheck`: a workspace that is opened in Orca meanwhile is only found by asking again. `agents`: null until a
 * workspace is chosen; `isReading`: Orca is looking which there are; `note`: there are none, or Orca did not say.
 * `gets`: null until there is an agent. `problem`: why the last try there came to nothing, and `prompt`: what to give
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
  agents: (Options<{ id: string }> & { isReading: boolean; note: string }) | null
  gets: Options<{ id: Gets; about: string }> | null
  problem: string
  prompt: string
  button: { text: string; disabled: boolean }
}

export function takeOverShown(form: TakeOverForm, session: Taken, known: Known): TakeOverShown {
  const { project, branch } = session
  const { choices, connected, job } = known
  const place = workspaceIn(form, session, known)
  const usable = place?.ready ? place : undefined
  const ready = choices.filter((one) => one.ready)
  const hasProject = ready.some((one) => one.project === project)
  const isStuck = !usable && (form.workspaceId !== null || job?.state === 'failed')
  const agent = usable && agentIn(form, session, known)
  const failed = job?.state === 'failed' && job.work.workspaceId === place?.id ? job : undefined
  // An older program only writes exact copies. Which one it is, is known; what it can do, only once it is asked to.
  const mayBeTooOld = usable?.outdated && agent && getsIn(form, getsFor(session, agent), known) !== 'exact'
  return {
    title: `${COPY.name}：${session.title}`,
    about: aboutCopying(session),
    connect: ready.length === 0 && !connected ? '要复制过来，得先连接这台电脑：新会话是开在你自己的电脑上的。' : '',
    nothing: ready.length === 0 && connected ? `没有能用的工作区。先在 Orca 里打开 ${project} 这个项目；如果项目在别的电脑上，到“设置和成员 → 我的电脑”里连接那台电脑。` : '',
    places: { options: choices.map((one) => ({ id: one.id, label: `${placeOf(one)}${one.ready ? '' : '，没连接'}`, disabled: !one.ready })), chosen: place?.id ?? null },
    placeholder: `你没有打开 ${project}，选一个工作区`,
    advice: ready.length > 0 && !hasProject ? `最好先在 Orca 里打开 ${project} 再来。选别的项目也能继续，但那里的代码和对话对不上。` : '',
    notes: [
      isStuck ? '选的工作区现在用不了：它所在的电脑没连接，或者已经关掉了。换一个，或者连接以后再来。' : '',
      usable && usable.project !== project ? `这个工作区是 ${usable.project}，会话原来在 ${project}。` : '',
      usable?.project === project && branch && usable.branch && usable.branch !== branch ? `会话原来在分支 ${branch}，这个工作区在 ${usable.branch}。` : '',
      mayBeTooOld ? `${usable.computer}上的程序是旧版，可能只会原样复制。先到“设置和成员 → 我的电脑”里点它旁边的“更新”。` : ''
    ].filter(Boolean),
    recheck: !hasProject,
    agents: usable ? agentsShown(usable, agent, session, known) : null,
    gets: agent ? getsShown(form, session, agent, known) : null,
    problem: failed?.failure?.text ?? '',
    prompt: failed?.result?.handedOff?.prompt ?? '',
    button: buttonFor(agent, job)
  }
}

function aboutCopying({ owner, mine, ownerLeft }: Taken): string {
  const whose = mine ? '把这段对话复制一份，你选的 AI 工具从停下的地方接着做。原来的会话不受影响。'
    : `把这段对话复制到你的电脑上，你的 AI 工具从停下的地方接着做，用你自己的账号。原来的会话不受影响。${ownerLeft ? `${owner} 已经离开团队。` : `${owner} 会知道你复制了。`}`
  return `${whose}只带对话，不带代码：没推送的改动要另外拿。图片不带；对话太长被压缩过的，前面部分只带摘要。`
}

function agentsShown({ computer }: WorkspaceChoice, chosen: Agent | undefined, session: Taken, known: Known): TakeOverShown['agents'] {
  const { agents, agentsFailure } = known
  const options = offered(session, known).map(({ kind, name }) => ({ id: kind, label: kind === session.agent.kind ? `${name}（原来用的）` : name }))
  const note = agentsFailure !== undefined ? `没问到${computer}上装了哪些 AI 工具：${agentsFailure}。先只能用这个会话原来的 ${session.agent.name}。`
    : agents?.length === 0 ? `${computer}上没有能用的 AI 工具：没有装，或者在 Orca 的设置里关掉了。装好再来，或者换一个工作区。` : ''
  return { options, chosen: chosen?.kind ?? null, isReading: !agents && agentsFailure === undefined, note }
}

function getsShown(form: TakeOverForm, session: Taken, agent: Agent, known: Known): TakeOverShown['gets'] {
  const possible = getsFor(session, agent)
  return { options: possible.map((id, at) => ({ id, label: `${GETS[id].label}${at === 0 ? '（推荐）' : ''}`, about: GETS[id].about })), chosen: getsIn(form, possible, known) }
}

function buttonFor(agent: Agent | undefined, job: TakingOver | undefined): TakeOverShown['button'] {
  if (job?.state === 'running') return { text: job.work.gets && job.work.gets !== 'exact' ? `正在复制并启动 ${job.work.agent?.name}…` : '正在复制…', disabled: true }
  return { text: agent ? `复制，用 ${agent.name} 接着做` : '复制', disabled: !agent }
}

/**
 * What pressing the button has the worker begin; nothing while no workspace and agent that can be used is chosen. The
 * worker does not begin the same twice at once.
 */
export function toTakeOver(form: TakeOverForm, session: Taken, known: Known): { kind: 'takeOver'; title: string; id: string; workspaceId: string; agent: Agent; gets: Gets } | null {
  const place = workspaceIn(form, session, known)
  const agent = place?.ready && agentIn(form, session, known)
  if (!agent) return null
  const { kind, name } = agent
  return { kind: 'takeOver', title: session.title, id: session.id, workspaceId: place.id, agent: { kind, name }, gets: getsIn(form, getsFor(session, agent), known) }
}

/** What to say once it is done: where the session goes on and with which agent, and what the computer found to differ there. `prompt`: to be given to the agent by hand, where it may not have got it. */
export function takenOverTold({ title }: Pick<Taken, 'title'>, choices: WorkspaceChoice[], { work, result }: TakingOver): { told: string; caution: string; prompt?: string } {
  const place = choices.find(({ id }) => id === work.workspaceId)
  const copied = `「${title}」已经复制到${place ? ` ${place.project} / ${place.name}` : '你选的工作区'}，`
  const differs = (result?.warnings ?? []).map((warning) => `${warning}。`).join('')
  const { agent, began, prompt }: Partial<HandedOff> = result?.handedOff ?? {}
  if (!agent) return { told: `${copied}在那里用 Claude 打开了。`, caution: differs }
  if (began === 'yes') return { told: `${copied}${agent.name} 正在那里接着做。`, caution: differs }
  return {
    told: `${copied}${agent.name} 的终端也打开了，但没看到它开始干活，可能没收到提示。`,
    caution: `看一眼那个终端：它在问你什么，就先回答；${agent.name} 的输入框空着，就点“复制提示”，粘进去再回车。只剩一行命令行，就是 ${agent.name} 已经退出了，别往那里粘。${differs}`, prompt
  }
}

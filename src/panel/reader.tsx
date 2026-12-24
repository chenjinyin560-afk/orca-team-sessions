/**
 * One session: follow it, write into it, or take it over. Laid out like a chat: the conversation
 * runs down to what was said last, and what goes on now and the box to write in stay at the bottom.
 */
import { atom, Badge, Box, Button, Callout, CodeView, Collapsible, Markdown, read, Row, Select, Separator, set, Spinner, Stack, Text, Textarea } from 'orca'
import type { Call, Doing, SessionDetails, Step, Turn, WorkspaceChoice } from '../protocol'
import { attempts, send, write } from './sending'
import { AgentSign, Facts, isRunning, lastSeen, shortModel, StateMark, WaitingSign } from './marks'
import { ActionButton, VISIBILITY, When } from './parts'
import {
  act, ask, closeSession, doing, drafts, earlierShown, isOpen, kept, manageSharing, page, pageBefore, problem, sent, status, takingOver, tell, turnPage
} from './state'
import { activity, workIn } from '../view/logic/work'

/** More lines than this are shown as one block: Orca draws only so many pieces. */
const MANY_LINES = 40
/** Of an answer, as much as fits beside the time in one line. */
const GIST = 48
/** How many more of the earlier exchanges a press shows. */
const MORE = 10
const workspace = atom<string | null>(null)

export function ReaderHead({ session }: { session: SessionDetails }) {
  const { id, title, owner, project, branch, mine, visibility, updatedAt, model, messages, state, canEdit } = session
  return (
    <Stack gap="xs">
      <Row justify="between">
        <Button size="sm" variant="ghost" onPress={() => closeSession()}>← 返回</Button>
        <Row gap="xs">
          {mine && <ActionButton name={`sharing ${id}`} busy="正在读取…" variant="ghost" onPress={() => manageSharing(id)}>{visibility === 'private' ? '共享' : '共享设置'}</ActionButton>}
          {!read(takingOver) && (
            <ActionButton name="workspaces" busy="正在读取…" variant="outline" tooltip="把对话复制到你的电脑上，用你的账号接着做；原来的会话不受影响" onPress={() => chooseWorkspace(session)}>复制一份继续</ActionButton>
          )}
        </Row>
      </Row>
      <Text weight="semibold">{title}</Text>
      <Facts
        owner={mine ? '我' : owner} where={[branch ? `${project} / ${branch}` : project]} at={updatedAt}
        more={[shortModel(model), messages ? `${messages} 条` : '', mine && VISIBILITY[visibility]]}
      />
      {(state === 'waiting' || !canEdit) && (
        <Row gap="xs">
          {state === 'waiting' && <StateMark state={state} owner={mine ? '我' : owner} />}
          {!canEdit && <Badge>只能看，不能发消息</Badge>}
        </Row>
      )}
    </Stack>
  )
}

export function Reader({ session }: { session: SessionDetails }) {
  const choices = read(takingOver)
  return (
    <>
      {choices && <TakeOver session={session} choices={choices} />}
      <Conversation session={session} />
    </>
  )
}

/** What goes on right now, and under it the one thing this person can do about it. */
export function ReaderFoot({ session }: { session: SessionDetails }) {
  const { id, state, mine, owner, ownerLeft, canEdit } = session
  if (read(takingOver)) return <Now session={session} /> // one thing to fill in at a time
  if (state === 'waiting') {
    return (
      <Stack gap="xs">
        <Now session={session} />
        <Text muted size="xs">{mine ? '到你的会话里确认之后' : `${owner} 确认之后`}，才能往里发消息。{read(drafts)[id] && '你写了一半的话还留着。'}</Text>
      </Stack>
    )
  }
  if (canEdit) return <Stack gap="xs"><Now session={session} /><Composer session={session} /></Stack>
  return (
    <Stack gap="xs">
      <Now session={session} />
      <Box background="muted" radius="md" paddingX="sm" paddingY="xs">
        <Text muted size="xs">
          {ownerLeft ? `${owner} 已经离开团队，这个会话停在这里了。你能看，要接着做就点上面的“复制一份继续”。`
            : `你只能看这个会话，不能往里发消息。要发的话，请 ${owner} 在共享设置里选“还能往里发消息”。`}
        </Text>
      </Box>
    </Stack>
  )
}

function Now({ session: { state, lastState, mine, owner, doing: known } }: { session: SessionDetails }) {
  const step = (!read(pageBefore) && currentStep(read(page)?.turns[0])) || known
  if (state === 'waiting') {
    return (
      <Box direction="row" gap="sm" background="warning" radius="md" paddingX="sm" paddingY="xs">
        <WaitingSign />
        <Box grow><Text size="sm">{`等${mine ? '你' : owner}本人确认${step ? `：${activity(step, true)}` : ''}`}</Text></Box>
      </Box>
    )
  }
  if (lastState) {
    return (
      <Box background="muted" radius="md" paddingX="sm" paddingY="xs">
        <Text size="sm">{`没连上，${lastSeen(lastState)}`}</Text>
        <Text muted size="xs">{mine ? '会话所在的' : `${owner} 的`}电脑关机、睡眠或者断网时会这样，连上后自动更新。</Text>
      </Box>
    )
  }
  if (!isRunning(state)) return null
  return (
    <Box direction="row" gap="sm" background="muted" radius="md" paddingX="sm" paddingY="xs">
      <Spinner label="运行中" labelHidden />
      <Box grow><Text size="sm" truncate>{step ? activity(step, false) : 'Claude 正在想'}</Text></Box>
    </Box>
  )
}

/** The step that has no result yet. */
function currentStep(turn?: Turn): Doing | undefined {
  const last = turn?.steps.at(-1)
  return last?.kind === 'calls' ? last.calls.findLast(({ output }) => !output) : undefined
}

/** Of a message that is sent now. */
function whatBecomesOf({ mine, owner, ownerLeft, state, lastState, disconnected }: SessionDetails): string {
  if (ownerLeft) return `${owner} 已经离开团队，消息送不到。要接着做就点上面的“复制一份继续”。`
  if (disconnected) return `那台电脑已经断开，消息送不到。要发的话，${mine ? '先在“设置和成员 → 我的电脑”里重新连接它' : `请 ${owner} 重新连接那台电脑`}。`
  if (lastState) return '那台电脑连上以后才能送到。'
  if (state === 'closed') return `会话没开着，会先${mine ? '' : '替他'}打开。`
  return isRunning(state) ? 'Claude 忙完这一步就会看到。' : ''
}

function Composer({ session }: { session: SessionDetails }) {
  const { id, mine, owner } = session
  const text = read(drafts)[id] ?? ''
  const attempt = read(attempts)[id]
  const then = whatBecomesOf(session)
  return (
    <Stack gap="xs">
      {text && attempt?.outcome === 'not_sent' && <Callout tone="danger" icon="error" title="没发出去，你写的话还在">{attempt.why}</Callout>}
      {text && attempt?.outcome === 'unsure' && (
        <Callout tone="warning" title="不确定送到没有，你写的话还在">
          {`${attempt.why}。先看一眼上面的对话：已经有这条的话，把下面写的删掉就行；没有的话，再按一次“发送”。`}
        </Callout>
      )}
      {read(kept) === id && <Text muted size="xs">这是你上次写了没发的话。</Text>}
      {(read(sent)[id] ?? []).length > 0 && <Text size="xs" tone="success">已发出，在对话最下面。</Text>}
      <Textarea
        label="发消息" labelHidden rows={2} value={text} maxLength={10_000} onChange={(value) => write(id, value)} onSubmit={() => send(session)}
        placeholder={`${mine ? '往这个会话里发消息' : `对 ${owner} 的 Claude 说`}（Ctrl+Enter 发送）`}
      />
      <Box direction="row" gap="sm">
        <Box grow><Text muted size="xs">{mine ? then : session.ownerLeft || session.disconnected ? then : `以你的名字发出，${owner} 会收到通知。${then}`}</Text></Box>
        <Box shrink={false}><ActionButton name="say" busy="正在送过去…" variant="solid" disabled={text.trim() === ''} onPress={() => send(session)}>发送</ActionButton></Box>
      </Box>
    </Stack>
  )
}

/** Only a workspace of the same project is chosen without being asked, on the same branch if there is one. */
function chooseWorkspace({ id, project, branch }: SessionDetails): void {
  void act('workspaces', async () => {
    const choices = await ask('workspaces.list', { project })
    if (!isOpen(id)) return
    const fits = choices.filter((one) => one.ready && one.project === project)
    set(workspace, (fits.find((one) => one.branch === branch) ?? fits[0])?.id ?? null)
    set(takingOver, choices)
  })
}

const placeOf = ({ project, name, branch, computer }: WorkspaceChoice) => `${project} / ${name}${branch && branch !== name ? `（${branch}）` : ''} · ${computer}`

function TakeOver({ session, choices }: { session: SessionDetails; choices: WorkspaceChoice[] }) {
  const { mine, owner, project, branch } = session
  const chosen = choices.find(({ id }) => id === read(workspace))
  const ready = choices.filter((one) => one.ready)
  const hasProject = ready.some((one) => one.project === project)
  const differs = [
    chosen && chosen.project !== project && `这个工作区是 ${chosen.project}，会话原来在 ${project}。`,
    chosen?.project === project && branch && chosen.branch && chosen.branch !== branch && `会话原来在分支 ${branch}，这个工作区在 ${chosen.branch}。`
  ].filter(Boolean)
  const takeOver = () => void act('takeOver', async () => {
    const { warnings } = await ask('session.takeOver', { id: session.id, workspaceId: chosen!.id }, { timeoutMs: 60_000 })
    // Their copy is open in the workspace now; what stays here would still be the other one.
    if (isOpen(session.id)) closeSession()
    tell(`「${session.title}」已经复制到 ${chosen!.project} / ${chosen!.name}，在那个工作区里打开了。`, undefined, warnings.map((warning) => `${warning}。`).join(''))
  }, session)
  return (
    <Box border radius="lg" background="card" padding="md" gap="sm">
      <Text weight="semibold">复制一份到你的电脑上继续</Text>
      <Text muted size="xs">
        带上对话，用你自己的账号。{mine ? '原来' : ` ${owner} `}的会话不受影响，之后各做各的。只带对话，不带代码：没推送的改动要另外拿。图片不带；对话太长被压缩过的，前面部分只带摘要。
      </Text>
      {ready.length === 0 ? (
        <Callout tone="warning" title="没有能用的工作区">
          <Stack gap="sm">
            <Text size="sm">先在 Orca 里打开 {project} 这个项目；如果项目在别的电脑上，到右上角的设置里连接那台电脑。</Text>
            <Row><ActionButton name="workspaces" busy="正在读取…" variant="outline" onPress={() => chooseWorkspace(session)}>重新检查</ActionButton></Row>
          </Stack>
        </Callout>
      ) : ready.length === 1 && chosen ? <Text size="sm">复制到 {placeOf(chosen)}</Text> : (
        <Select
          label="复制到哪个工作区" placeholder={`你没有打开 ${project}，选一个工作区`} value={chosen?.id} onChange={(value) => set(workspace, value)}
          options={choices.map((one) => ({ value: one.id, disabled: !one.ready, label: `${placeOf(one)}${one.ready ? '' : '，没连接'}` }))}
        />
      )}
      {ready.length > 0 && !hasProject && (
        <Row gap="sm">
          <Text muted size="xs">最好先在 Orca 里打开 {project} 再来。选别的项目也能继续，但那里的代码和对话对不上。</Text>
          <ActionButton name="workspaces" busy="正在读取…" variant="ghost" onPress={() => chooseWorkspace(session)}>重新检查</ActionButton>
        </Row>
      )}
      {differs.map((text) => <Text key={text as string} size="xs" tone="warning">{text}</Text>)}
      <Row gap="sm">
        <ActionButton name="takeOver" busy="正在复制…" variant="solid" disabled={!chosen} onPress={takeOver}>{chosen ? `复制到 ${chosen.project} / ${chosen.name}` : '复制一份继续'}</ActionButton>
        <Button size="sm" variant="ghost" disabled={read(doing) === 'takeOver'} onPress={() => set(takingOver, null)}>取消</Button>
      </Row>
    </Box>
  )
}

/** Oldest at the top: a few of the earlier exchanges by what was asked and answered, then the last one in full. */
function Conversation({ session }: { session: SessionDetails }) {
  const shown = read(page)
  if (!shown) {
    if (!read(problem)) return <Spinner label="正在读取对话" />
    return <Row gap="sm"><Text muted size="sm">没读到对话。</Text><Button size="xs" variant="outline" onPress={() => turnPage(null)}>重试</Button></Row>
  }
  const owner = session.mine ? '我' : session.owner
  const older = shown.before
  if (read(pageBefore)) {
    return (
      <Stack gap="md">
        {older && <Row><Button size="xs" variant="outline" onPress={() => turnPage(older)}>更早的对话</Button></Row>}
        <Stack gap="xs">{shown.turns.toReversed().map((turn) => <Past key={turn.id} turn={turn} owner={owner} />)}</Stack>
        <Row><Button size="xs" variant="outline" onPress={() => turnPage(null)}>回到最新</Button></Row>
      </Stack>
    )
  }
  const [latest, ...before] = shown.turns
  const count = read(earlierShown)
  const earlier = before.slice(0, count).toReversed()
  const hidden = before.length - earlier.length
  const waiting = read(sent)[session.id] ?? []
  if (!latest && waiting.length === 0) return <Text muted size="sm">这个会话还没有对话内容。</Text>
  return (
    <Stack gap="md">
      {hidden > 0 && <Row><Button size="xs" variant="outline" onPress={() => set(earlierShown, count + MORE)}>再显示更早的 {Math.min(hidden, MORE)} 轮</Button></Row>}
      {hidden === 0 && older && <Row><Button size="xs" variant="outline" onPress={() => turnPage(older)}>更早的对话</Button></Row>}
      {earlier.length > 0 && <Stack gap="xs">{earlier.map((turn) => <Past key={turn.id} turn={turn} owner={owner} />)}</Stack>}
      {earlier.length > 0 && latest && <Separator />}
      {latest && <Exchange turn={latest} owner={owner} isLive={session.state !== 'closed'} />}
      {waiting.map(({ text, at }) => <Said key={at} name="我" at={at} text={text} note={isRunning(session.state) ? '已送进会话。Claude 忙完手上这一步才会看到，正在做的不会停。' : '已送进会话，等 Claude 回答。'} />)}
    </Stack>
  )
}

const callsIn = (steps: Step[]) => steps.flatMap((step) => (step.kind === 'calls' ? step.calls : []))

/** What was asked, and under it when it was and what came of it. */
function Past({ turn, owner }: { turn: Turn; owner: string }) {
  const { from, text, at, steps } = turn
  const title = from === 'person' ? `${speaker(turn, owner)}：${text}` : from === 'summary' ? '之前的对话太长，已压缩成摘要' : from === 'program' ? `自动消息：${text}` : '接着更早的内容'
  const answer = steps.findLast((step) => step.kind === 'text')?.text.replace(/[`*_#>]/g, '').split('\n').find((line) => line.trim())?.trim()
  const outcome = answer ? `Claude：${answer.length > GIST ? `${answer.slice(0, GIST)}…` : answer}` : workIn(callsIn(steps))
  return (
    <Collapsible title={title.replace(/\s+/g, ' ').slice(0, 120)} description={[clock(at), outcome].filter(Boolean).join(' · ')}>
      <Exchange turn={turn} owner={owner} />
    </Collapsible>
  )
}

/** What someone said and what Claude answered; how it got there can be opened. */
function Exchange({ turn, owner, isLive = false }: { turn: Turn; owner: string; isLive?: boolean }) {
  const { from, text, at, steps } = turn
  const answerAt = steps.findLastIndex((step) => step.kind === 'text')
  const [before, answer, after] = [steps.slice(0, Math.max(answerAt, 0)), steps[answerAt], steps.slice(answerAt + 1)]
  return (
    <Stack gap="sm">
      {from === 'person' && <Said name={speaker(turn, owner)} at={at} text={text} />}
      {from === 'program' && <Collapsible title="自动消息" description={text.slice(0, 60)}><Lines text={text} /></Collapsible>}
      {from === 'summary' && <Collapsible title="之前的对话太长，已压缩成摘要"><Markdown content={text} /></Collapsible>}
      {steps.length > 0 && <Box direction="row" gap="xs"><AgentSign /><Text size="xs" weight="semibold">Claude</Text></Box>}
      {before.length > 0 && (
        <Collapsible title="中间过程" description={workIn(callsIn(before)) || `${before.length} 段说明`}>
          <Stack gap="sm">{before.map((step, index) => <StepView key={index} step={step} isLive={false} />)}</Stack>
        </Collapsible>
      )}
      {answer?.kind === 'text' && <Markdown content={answer.text} />}
      {after.map((step, index) => <StepView key={index} step={step} isLive={isLive && index === after.length - 1} />)}
    </Stack>
  )
}

/** A person's words, as in a chat. */
function Said({ name, at, text, note }: { name: string; at: number; text: string; note?: string }) {
  return (
    <Box background="muted" radius="lg" paddingX="md" paddingY="sm" gap="xs">
      <Row justify="between"><Text weight="semibold" size="xs">{name}</Text><When at={at} /></Row>
      <Lines text={text} />
      {note && <Text muted size="xs">{note}</Text>}
    </Box>
  )
}

function clock(at: number): string {
  const time = new Date(at)
  const isToday = time.toDateString() === new Date().toDateString()
  return time.toLocaleString('zh-CN', { ...(!isToday && { month: 'numeric', day: 'numeric' }), hour: '2-digit', minute: '2-digit' })
}

/** Who wrote it through the team, as the worker says; anything else is what the session's owner typed. */
function speaker({ by }: Turn, owner: string): string {
  if (!by) return owner
  return by.id === read(status)?.me?.id ? '我' : by.name
}

/** A person's words as they typed them. */
function Lines({ text }: { text: string }) {
  if (text.split('\n').length > MANY_LINES) return <CodeView code={text} wrap maxHeight="md" />
  return <Stack gap="none">{text.split('\n').map((line, index) => <Text key={index} size="sm">{line || ' '}</Text>)}</Stack>
}

/** The step that still runs is shown at the bottom of the page, not here. */
function StepView({ step, isLive }: { step: Step; isLive: boolean }) {
  if (step.kind === 'text') return <Markdown content={step.text} />
  const open = step.calls.filter(({ output }) => !output)
  const finished = step.calls.filter((call) => !open.includes(call))
  const failed = finished.filter((call) => call.failed).length
  return (
    <>
      {finished.length > 0 && (
        <Collapsible title={workIn(finished)} description={failed ? `${failed} 步出错` : undefined}>
          <Stack gap="xs">{finished.map((call, index) => <CallView key={index} call={call} />)}</Stack>
        </Collapsible>
      )}
      {!isLive && open.length > 0 && <Text muted size="xs">{workIn(open)}，没有结果</Text>}
    </>
  )
}

function CallView({ call }: { call: Call }) {
  const { name, about, input, output, failed } = call
  return (
    <Collapsible title={failed ? `${name}（出错）` : name} description={about}>
      <Stack gap="xs">
        {input && <CodeView code={input} wrap maxHeight="sm" />}
        {output ? <CodeView code={output} wrap maxHeight="md" /> : <Text muted size="xs">没有结果</Text>}
      </Stack>
    </Collapsible>
  )
}

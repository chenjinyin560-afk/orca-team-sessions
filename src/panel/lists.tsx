/** The two lists: what this person may see on the server, and the sessions on their own computers. */
import { atom, Box, Button, Collapsible, EmptyState, IconButton, Input, ListItem, read, Row, Select, set, Spinner, Stack, Text, type OrcaNode } from 'orca'
import type { Computer, Filter, OwnSession, Preview, Session } from '../protocol'
import { signatureOf } from '../../host/message.mjs'
import { Facts, isRunning, lastSeen, Rows, Section, StateMark, takenBy } from './marks'
import { ActionButton } from './parts'
import {
  act, active, computer, computers, connectTo, doing, filter, listed, load, loadOwnSessions, loadSessions, manageSharing, narrow, openSession, openSharing, openTab,
  ownSessions, PAGE, people, problem, projects, searchedFor, sessions, status
} from './state'
import { inviteNow } from './team'
import { activity } from '../view/logic/work'

const EVERY = 'all'
const DAY = 86_400_000
const MONTH = 30 * DAY
/** About two lines in a narrow sidebar. */
const PREVIEW = 64
/** How many running sessions are listed before the rest is folded away. */
const RUNNING_SHOWN = 6
/** A computer lists this many of its sessions. */
const OWN_LISTED = 100
const filtering = atom(false)
const NO_FILTER: Filter = { ownerId: undefined, project: undefined, running: undefined, everyones: undefined }
/** What is in the search box; it is searched for on Enter. */
const typed = atom('')
const searching = atom(false)

function show(change: Filter): void {
  narrow(change)
  set(searching, true)
  void load(loadSessions).finally(() => set(searching, false))
}

function clearSearch(filtersToo = false): void {
  set(typed, '')
  show({ search: undefined, ...(filtersToo && NO_FILTER) })
}

function showOlder(): void {
  const before = read(listed)
  void act('older', async () => {
    set(listed, before + PAGE)
    await loadSessions().catch((error) => {
      set(listed, before)
      throw error
    })
  })
}

export function TeamList() {
  const found = read(sessions)
  const chosen = chosenFilters()
  const write = (value: string) => {
    set(typed, value)
    if (!value && read(filter).search) show({ search: undefined }) // an emptied box means the whole list again
  }
  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Box direction="row" gap="xs">
          <Box grow>
            <Input label="搜索" labelHidden type="search" placeholder="搜对话、文件名或命令，按回车" value={read(typed)} onChange={write} onSubmit={() => show({ search: read(typed).trim() || undefined })} />
          </Box>
          <IconButton icon="filter" label={read(filtering) ? '收起筛选' : '筛选'} variant={read(filtering) || chosen.length > 0 ? 'outline' : 'ghost'} onPress={() => set(filtering, !read(filtering))} />
        </Box>
        {read(filtering) ? <Filters /> : chosen.length > 0 && (
          <Row gap="xs" wrap>
            {chosen.map(({ label, without }) => <Button key={label} size="xs" variant="outline" icon="close" tooltip="去掉这个筛选" onPress={() => show(without)}>{label}</Button>)}
            {chosen.length > 1 && <Button size="xs" variant="ghost" onPress={() => show(NO_FILTER)}>全部清除</Button>}
          </Row>
        )}
      </Stack>
      {read(searching) ? <Spinner label={read(filter).search ? '正在搜索' : '正在读取'} />
        : !found ? !read(problem) && <Spinner label="正在读取" /> : found.length === 0 ? <NothingFound /> : <TeamSections found={found} />}
      {found && !read(searching) && (found.length >= read(listed) || read(doing) === 'older') && (
        <ActionButton name="older" busy="正在读取…" variant="ghost" onPress={showOlder}>更早的会话</ActionButton>
      )}
    </Stack>
  )
}

function chosenFilters(): { label: string; without: Filter }[] {
  const { ownerId, project, running, everyones } = read(filter)
  return [
    ownerId && { label: read(people).find(({ id }) => id === ownerId)?.name ?? '某人', without: { ownerId: undefined } },
    project && { label: project, without: { project: undefined } },
    running && { label: '开着的', without: { running: undefined } },
    everyones && { label: '含没共享的', without: { everyones: undefined } }
  ].filter((one) => one !== undefined && one !== false && one !== '')
}

function Filters() {
  const { ownerId, project, running = false, everyones = false } = read(filter)
  return (
    <Row gap="xs" wrap>
      <Select
        label="谁的会话" labelHidden value={ownerId ?? EVERY} onChange={(value) => show({ ownerId: value === EVERY ? undefined : value })}
        options={[{ value: EVERY, label: '所有人' }, ...read(people).map(({ id, name }) => ({ value: id, label: name }))]}
      />
      <Select
        label="哪个项目" labelHidden value={project ?? EVERY} onChange={(value) => show({ project: value === EVERY ? undefined : value })}
        options={[{ value: EVERY, label: '所有项目' }, ...read(projects).map((name) => ({ value: name, label: name }))]}
      />
      <Select
        label="哪些会话" labelHidden value={everyones ? 'everyones' : running ? 'running' : EVERY}
        onChange={(value) => show({ running: value === 'running' || undefined, everyones: value === 'everyones' || undefined })}
        options={[
          { value: EVERY, label: '所有状态' }, { value: 'running', label: '开着的' },
          ...(read(status)?.me?.isAdmin ? [{ value: 'everyones', label: '含没共享的（只有标题）' }] : [])
        ]}
      />
    </Row>
  )
}

/** Who waits for a person first, then what runs, then the rest by when it was last used. A search shows what it found, nothing else. */
function TeamSections({ found }: { found: Session[] }) {
  if (read(searchedFor)) {
    const title = found.length >= read(listed) ? `先显示 ${found.length} 个` : `找到 ${found.length} 个`
    return <Section title={title} action={<Button size="xs" variant="ghost" icon="close" onPress={() => clearSearch()}>清除搜索</Button>}><SessionRows label="搜索结果" group={found} /></Section>
  }
  const now = read(active)
  const waiting = now.filter(({ state }) => state === 'waiting')
  const running = now.filter(({ state }) => isRunning(state))
  const above = new Set([...waiting, ...running].map(({ id }) => id))
  const rest = Map.groupBy(found.filter(({ id }) => !above.has(id)), ({ updatedAt }) => dayOf(updatedAt))
  return (
    <>
      {waiting.length > 0 && <Section title="等人确认" count={waiting.length} tone="warning"><SessionRows label="等人确认" group={waiting} /></Section>}
      {running.length > 0 && (
        <Section title="正在运行" count={running.length}>
          <SessionRows label="正在运行" group={running.slice(0, RUNNING_SHOWN)} />
          {running.length > RUNNING_SHOWN && (
            <Collapsible title={`还有 ${running.length - RUNNING_SHOWN} 个正在运行`}><SessionRows label="其余正在运行的" group={running.slice(RUNNING_SHOWN)} /></Collapsible>
          )}
        </Section>
      )}
      {[...rest].map(([day, group]) => <Section key={day} title={day}><SessionRows label={day} group={group} /></Section>)}
    </>
  )
}

function dayOf(at: number): string {
  const today = new Date().setHours(0, 0, 0, 0)
  return at >= today ? '今天' : at >= today - DAY ? '昨天' : at >= today - 6 * DAY ? '最近 7 天' : '更早'
}

function SessionRows({ label, group }: { label: string; group: Session[] }) {
  return <Rows label={label}>{group.map((session) => <SessionRow key={session.id} session={session} />)}</Rows>
}

function NothingFound() {
  const word = read(searchedFor)
  if (word || chosenFilters().length > 0) {
    return (
      <EmptyState icon="search" title={word ? `没有找到“${word}”` : '没有符合筛选的会话'} description={word ? '只搜得到共享给你的会话。换个词试试，文件名和命令也能搜。' : undefined}>
        <Button size="sm" variant="outline" onPress={() => clearSearch(true)}>清除搜索和筛选</Button>
      </EmptyState>
    )
  }
  const isAlone = read(people).length === 1 && read(status)?.me?.isAdmin
  return (
    <EmptyState
      icon="agent" title={isAlone ? '团队里还只有你' : '还没有人共享会话'}
      description={isAlone ? '邀请同事加入，他们共享的会话会出现在这里。' : '共享一个你的会话，同事就能在这里看到、一起操作或者接过去。'}
    >
      <Row gap="sm">
        {isAlone && <Button size="sm" variant="solid" tone="accent" onPress={inviteNow}>邀请同事</Button>}
        <Button size="sm" variant="outline" onPress={() => openTab('mine')}>共享我的会话</Button>
      </Row>
    </EmptyState>
  )
}

function TitleLine({ title, children }: { title: string; children?: OrcaNode }) {
  return (
    <Box direction="row" gap="sm">
      <Box grow><Text size="sm" weight="medium" truncate>{title}</Text></Box>
      {children}
    </Box>
  )
}

function SessionRow({ session }: { session: Session }) {
  const { title, owner, project, state, lastState, updatedAt, canOpen, mine, visibility, excerpt, preview, doing: step, messages } = session
  const who = mine ? '我' : owner
  return (
    <ListItem disabled={!canOpen} onPress={() => openSession(session)}>
      <TitleLine title={title}><Box shrink={false}><StateMark state={state} lastState={lastState} owner={who} /></Box></TitleLine>
      {excerpt ? <Text muted size="xs">{excerpt}</Text> : <NowOrLast session={{ state, lastState, doing: step, preview }} owner={who} />}
      <Facts owner={who} where={[project]} at={updatedAt} more={[messages ? `${messages} 条` : '', mine && visibility === 'private' && '只有我能看', !canOpen && '没共享，只能看到标题']} />
    </ListItem>
  )
}

/** The step a session is at while something goes on in it, or what it was at when its computer went away; otherwise what was said last. */
function NowOrLast({ session: { state, lastState, doing: step, preview }, owner }: { session: Pick<Session, 'state' | 'lastState' | 'doing' | 'preview'>; owner: string }) {
  if (lastState) return <Text muted size="xs">{lastSeen(lastState)}</Text>
  if (step && (state === 'waiting' || isRunning(state))) return <Text size="xs" truncate>{activity(step, state === 'waiting')}</Text>
  return preview ? <LastWords preview={preview} owner={owner} /> : null
}

function LastWords({ preview: { from, text }, owner }: { preview: Preview; owner: string }) {
  const { name, words } = from === 'agent' ? { name: 'Claude', words: text } : signatureOf(text) ?? { name: owner, words: text }
  return (
    <Text muted size="xs">
      <Text size="xs">{name}：</Text>{words.length > PREVIEW ? `${words.slice(0, PREVIEW)}…` : words}
    </Text>
  )
}

export function OwnList() {
  const found = read(ownSessions)
  const all = read(computers) ?? []
  const chosen = all.find(({ place }) => place === read(computer))
  const elsewhere = all.length > 1 ? '在上面换一台电脑。' : '到右上角的设置里连接那台电脑。'
  return (
    <Stack gap="md">
      {all.length > 1 && (
        <Select
          label="哪台电脑上的会话" value={read(computer) ?? undefined} options={all.map(({ place, name, online }) => ({ value: place, label: online ? name : `${name}（未连接）` }))}
          onChange={(value) => {
            set(computer, value)
            set(ownSessions, null)
            void load(loadOwnSessions)
          }}
        />
      )}
      {chosen && !chosen.online ? <Unconnected computer={chosen} /> : !found ? !read(problem) && <Spinner label="正在读取" /> : found.length === 0
        ? <EmptyState icon="agent" title="这台电脑上没有会话" description={`会话在别的电脑上？${elsewhere}`} />
        : <OwnSections found={found} hostId={chosen?.hostId ?? ''} />}
      {found && found.length >= OWN_LISTED && <Text muted size="xs">只列出这台电脑最近用过的 {OWN_LISTED} 个会话。</Text>}
    </Stack>
  )
}

function Unconnected({ computer: { place, name, usedBy } }: { computer: Computer }) {
  if (place === 'local' && read(status)?.problem) return <EmptyState icon="plug" title="看不到这台电脑上的会话" description="原因在上面。团队里其他人的会话照常能看。" />
  if (place === 'local') return <Spinner label="这台电脑正在连接团队服务器" />
  return (
    <EmptyState icon="plug" title={`${name} 还没连接`} description={usedBy ? `${takenBy(usedBy)}。` : '连接后才能看到那里的会话。会在那台电脑上打开一个终端，连上后自动关掉。'}>
      <ActionButton name={`connect ${place}`} busy="正在连接…" variant="solid" onPress={() => connectTo(place)}>连接</ActionButton>
    </EmptyState>
  )
}

function OwnSections({ found, hostId }: { found: OwnSession[]; hostId: string }) {
  const recent = found.filter((session) => !isShared(session) && session.updatedAt > Date.now() - MONTH)
  const older = found.filter((session) => !isShared(session) && !recent.includes(session))
  const rows = (group: OwnSession[], label: string) => <Rows label={label}>{group.map((session) => <OwnRow key={session.id} session={session} hostId={hostId} />)}</Rows>
  const section = (title: string, group: OwnSession[]) => group.length > 0 && <Section title={title} count={group.length}>{rows(group, title)}</Section>
  return (
    <>
      {section('已经共享', found.filter(isShared))}
      {section('最近 30 天，没共享', recent)}
      {older.length > 0 && <Collapsible title={`更早的 ${older.length} 个`}>{rows(older, '更早的')}</Collapsible>}
    </>
  )
}

const isShared = ({ sharedId, visibility }: OwnSession) => Boolean(sharedId) && visibility !== 'private'

/** Every row has the one thing to do with it here: share it, or change how it is shared. Reading it is what the team list is for. */
function OwnRow({ session, hostId }: { session: OwnSession; hostId: string }) {
  const { id, title, state, updatedAt, sharedId, visibility, role, envMissing, preview, project, doing: step } = session
  const shared = isShared(session) && (visibility === 'people' ? '指定同事能看' : `全团队能看${role === 'edit' ? '、能发消息' : ''}`)
  const share = () => openSharing({ title, sharedId, hostId: sharedId ? '' : hostId, sessionId: sharedId ? '' : id, access: { visibility: 'team', role: 'view', grants: [] }, envMissing })
  return (
    <ListItem>
      <TitleLine title={title}>
        <Box shrink={false}><StateMark state={state} owner="我" /></Box>
        <Box shrink={false}>
          {shared ? <Button size="xs" variant="outline" onPress={() => manageSharing(sharedId!)}>共享设置</Button> : <Button size="xs" variant="outline" onPress={share}>共享</Button>}
        </Box>
      </TitleLine>
      <NowOrLast session={{ state, doing: step, preview }} owner="我" />
      <Facts where={[project]} at={updatedAt} more={[shared]} />
    </ListItem>
  )
}

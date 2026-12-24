/** Being in the team: joining, one's own computers, and what administrators look after. */
import { atom, Box, Button, Callout, Collapsible, Heading, IconButton, Input, KeyValue, ListItem, RadioGroup, read, Row, Select, Separator, set, Spinner, Stack, Text, Textarea, update } from 'orca'
import type { Computer, Member, Rules, Status } from '../protocol'
import { isUnencrypted } from '../view/logic/address'
import { closedWords } from '../view/logic/settings'
import { Rows, Section, takenBy } from './marks'
import { ActionButton, Invitation, Outcome, When } from './parts'
import { act, ask, computers, connectTo, invitation, loadComputers, loadMembers, loadPeople, log, members, news, openPanel, openSettings, people, rules, status } from './state'

const form = atom('join', { server: '', name: '', code: '' }, { persist: 'memory' })
const leaving = atom<{ member: Member; successorId: string | null } | null>(null)
const draft = atom<{ repositories: string; visibility: Rules['visibility']; keepDays: string } | null>(null)

export function Join({ reason }: { reason: string }) {
  const { server, name, code } = read(form)
  const isComplete = Boolean(server.trim() && name.trim() && code.trim())
  const join = () => void act('join', async () => {
    set(status, await ask('team.join', { server, name, code }))
    await openPanel()
  })
  const field = (key: 'server' | 'name' | 'code') => ({ value: read(form)[key], onChange: (value: string) => update(form, (now) => ({ ...now, [key]: value })) })
  return (
    <Stack gap="md">
      <Heading level={2}>团队会话</Heading>
      <Text muted>看同事共享的会话，一起操作，或者接过来在自己的电脑上继续。</Text>
      {reason && <Callout tone="warning" title={reason} />}
      <Input label="服务器地址" placeholder="https://sessions.example.com" {...field('server')} />
      {isUnencrypted(server) && <Callout tone="warning" title="这个地址没有加密">会话内容在网络上可能被别人看到，最好用 https 开头的地址。</Callout>}
      <Input label="你的名字" placeholder="同事看到的名字" maxLength={40} {...field('name')} />
      <Input label="邀请码" placeholder="向管理员要" {...field('code')} onSubmit={() => isComplete && join()} />
      <Outcome />
      <Row><ActionButton name="join" busy="正在加入…" variant="solid" disabled={!isComplete} onPress={join}>加入</ActionButton></Row>
    </Stack>
  )
}

export function Settings({ now }: { now: Status }) {
  const { name, isAdmin } = now.me!
  const collected = read(rules)
  return (
    <Stack gap="lg">
      <Section title="我的电脑">
        <Stack gap="sm">
          {read(computers) === null ? <Spinner label="正在读取" /> : <Rows label="我的电脑">{read(computers)!.map((one) => <ComputerRow key={one.place} computer={one} />)}</Rows>}
          <Box paddingX="sm" gap="sm">
            <Text muted size="xs">会话在哪台电脑上，就要连接哪台。另一台电脑也装了 Orca 的话：在那边装上这个插件，用这里生成的登录码登录。</Text>
            <Row><ActionButton name="invite self" busy="正在生成…" variant="outline" onPress={() => invite('self')}>生成登录码</ActionButton></Row>
            {read(invitation)?.for === 'self' && <Invitation />}
          </Box>
        </Stack>
      </Section>
      <Separator />
      <Section title="账号" inset>
        <Stack gap="sm">
          <KeyValue items={[
            { label: '名字', value: `${name}${isAdmin ? '（管理员）' : ''}` },
            { label: '服务器', value: now.server },
            { label: '状态', value: now.online ? '在线' : '连不上，正在重试', tone: now.online ? 'success' : 'warning' }
          ]} />
          {!isAdmin && collected && <Collected rules={collected} />}
          {!isAdmin && <Text muted size="xs">邀请同事、改自动存到服务器的范围，要找管理员。</Text>}
          {read(isLeaving) ? <Leave isAdmin={isAdmin} /> : <Row><Button size="sm" variant="outline" onPress={() => set(isLeaving, true)}>退出团队…</Button></Row>}
        </Stack>
      </Section>
      {isAdmin && (
        <>
          <Separator />
          <Box paddingX="sm"><Text muted size="xs">下面两项只有管理员能看到</Text></Box>
          <Section title="成员" count={read(members)?.filter(({ leftAt }) => !leftAt).length}>
            <Stack gap="sm">
              <Members />
              <Box paddingX="sm" gap="sm">
                <Row><ActionButton name="invite colleague" busy="正在生成…" variant="outline" onPress={() => invite('colleague')}>{read(invitation)?.for === 'colleague' ? '再生成一个邀请码' : '邀请同事'}</ActionButton></Row>
                {read(invitation) && read(invitation)!.for !== 'self' && <Invitation />}
              </Box>
            </Stack>
          </Section>
          <Separator />
          <Section title="自动存到服务器" inset><RulesForm /></Section>
          {read(log).length > 0 && (
            <Collapsible title="管理员操作记录">
              <Stack gap="xs">{read(log).map(({ at, name, text }) => <Row key={at} gap="xs" wrap><Text size="xs">{name}{text}</Text><When at={at} /></Row>)}</Stack>
            </Collapsible>
          )}
        </>
      )}
    </Stack>
  )
}

/** For someone whose team has nobody else yet: straight to a code to pass on. */
export function inviteNow(): void {
  openSettings()
  invite('colleague')
}

const isLeaving = atom(false)
/** The member whose actions are shown. */
const managed = atom<string | null>(null)

function Leave({ isAdmin }: { isAdmin: boolean }) {
  const leave = () => void act('leave', async () => {
    set(status, await ask('team.leave'))
    set(isLeaving, false)
  })
  return (
    <Callout tone="warning" title="在这台电脑上退出团队？">
      <Stack gap="sm">
        <Text size="sm">再进来要向管理员要“重新登录码”。{isAdmin && '你是管理员，先确认还有别的管理员。'}</Text>
        <Text size="sm">上面连接过的其他电脑会继续上传，要停就先点“断开”。</Text>
        <Row gap="sm">
          <ActionButton name="leave" busy="正在退出…" variant="solid" tone="danger" onPress={leave}>退出</ActionButton>
          <Button size="sm" variant="ghost" onPress={() => set(isLeaving, false)}>取消</Button>
        </Row>
      </Stack>
    </Callout>
  )
}

function ComputerRow({ computer }: { computer: Computer }) {
  const { place, hostId, name, online, usedBy, outdated } = computer
  const isReached = place !== 'local' && !place.startsWith('other:')
  const disconnect = () => void act(`disconnect ${place}`, async () => {
    await ask('computers.disconnect', { hostId: hostId! })
    await loadComputers()
  })
  return (
    <ListItem>
      <Box direction="row" gap="sm">
        <Box grow><Text size="sm" truncate>{name} <Text size="xs" tone={online ? 'success' : undefined} muted={!online}>{online ? '已连接' : '未连接'}</Text></Text></Box>
        {!online && isReached && <ActionButton name={`connect ${place}`} busy="正在连接…" variant="outline" onPress={() => connectTo(place)}>连接</ActionButton>}
        {hostId && isReached && <ActionButton name={`disconnect ${place}`} busy="正在断开…" variant="outline" tooltip="断开后，这个系统账号可以给别的同事连接" onPress={disconnect}>断开</ActionButton>}
      </Box>
      {usedBy && <Text size="xs" tone="warning">{takenBy(usedBy)}</Text>}
      {outdated && (
        <Box direction="row" gap="sm">
          <Box grow><Text size="xs" tone="warning">这台电脑上的程序是旧版</Text></Box>
          <ActionButton name={`connect ${place}`} busy="正在更新…" variant="outline" tooltip="重新连接一次，换成新版程序；会话不受影响" onPress={() => connectTo(place)}>更新</ActionButton>
        </Box>
      )}
    </ListItem>
  )
}

function Collected({ rules: { repositories, visibility, keepDays } }: { rules: Rules }) {
  const limit = keepDays > 0 ? `服务器上的会话 ${keepDays} 天没用就删除，共享的也一样。` : ''
  if (repositories.length === 0) return <Text muted size="xs">团队没有开“自动存到服务器”，只有你共享的会话会存上去。{limit}</Text>
  return (
    <Text muted size="xs">
      管理员开了“自动存到服务器”：这些仓库里的会话会自动存上去，{visibility === 'private' ? '内容只有你自己能看，管理员看得到标题' : '全团队能看'}
      ：{repositories.join('、')}。{limit}
    </Text>
  )
}

function invite(whom: 'self' | 'colleague'): void {
  void act(`invite ${whom}`, async () => set(invitation, { ...await ask('team.invite', { self: whom === 'self' }), for: whom }))
}

function RulesForm() {
  const saved = read(rules)
  if (!saved) return <Spinner label="正在读取" />
  const { repositories, visibility, keepDays } = read(draft) ?? { ...saved, repositories: saved.repositories.join('\n'), keepDays: String(saved.keepDays) }
  const change = (part: object) => set(draft, { repositories, visibility, keepDays, ...part })
  const days = Number(keepDays || 0)
  const deletes = read(draft) !== null && Number.isInteger(days) && days > 0 && (saved.keepDays === 0 || days < saved.keepDays)
  const save = () => void act('rules', async () => {
    if (!Number.isInteger(days) || days < 0) throw new Error('天数要填整数，例如 30；0 是一直留着')
    set(rules, await ask('team.setRules', { repositories: repositories.split('\n').filter((line) => line.trim()), visibility, keepDays: days }))
    set(draft, null)
    set(news, '已保存，各台电脑马上按新的来')
  })
  return (
    <Stack gap="sm">
      <Text muted size="xs">这些仓库里的会话，每个人的电脑会自动存到服务器，不用一个个共享。一保存就开始，先存最近 30 天用过的。开着 Orca 的人会马上收到通知。</Text>
      <Textarea
        label="仓库" rows={3} value={repositories} onChange={(value) => change({ repositories: value })}
        placeholder={'一行一个，可以只写到服务器或分组，例如\ngit.example.com\ngithub.com/acme'}
      />
      <RadioGroup
        label="刚存上来时谁能看" value={visibility} onChange={(value) => change({ visibility: value })}
        options={[{ value: 'private', label: '只有本人', description: '要给别人看，由本人共享' }, { value: 'team', label: '全团队', description: '一存上来全团队就能看，本人只能事后改' }]}
      />
      <Input label="多少天没用就从服务器删除（0 是一直留着）" value={keepDays} onChange={(value) => change({ keepDays: value })} />
      <Text muted size="xs">天数对服务器上所有会话都算，包括大家自己共享的。各人电脑上的不受影响。</Text>
      {deletes && <Callout tone="warning" title={`保存后，超过 ${days} 天没用的会话马上从服务器删除`}>删了找不回来，只能由本人重新共享。</Callout>}
      <Row gap="sm">
        <ActionButton name="rules" busy="正在保存…" variant="solid" tone={deletes ? 'danger' : undefined} disabled={!read(draft)} onPress={save}>{deletes ? '保存并删除' : '保存'}</ActionButton>
        {read(draft) && <Button size="sm" variant="ghost" onPress={() => set(draft, null)}>取消</Button>}
      </Row>
    </Stack>
  )
}

function Members() {
  const all = read(members)
  const target = read(leaving)
  if (!all) return <Spinner label="正在读取" />
  if (target) return <HandOver member={target.member} successorId={target.successorId} />
  return <Rows label="成员">{all.map((member) => <MemberRow key={member.id} member={member} />)}</Rows>
}

function MemberRow({ member }: { member: Member }) {
  const { id, name, isAdmin, leftAt, sessions, working, connected, kept = 0, keeper } = member
  const isMe = id === read(status)?.me?.id
  const facts = [isAdmin && '管理员', leftAt ? '已离开' : connected ? '在线' : '不在线', `${sessions} 个会话`, leftAt && keeper && `由 ${keeper} 负责`, !leftAt && kept > 0 && `接手了 ${kept} 个`, working > 0 && `${working} 个在运行`].filter(Boolean).join(' · ')
  const isOpen = read(managed) === id
  const isLeftAlone = Boolean(leftAt) && sessions > 0 && keeper === null
  const canManage = leftAt ? keeper !== undefined : !isMe
  const promote = () => void act(`promote ${id}`, async () => {
    await ask('team.promote', { userId: id })
    await loadMembers()
  })
  const relogin = () => void act(`relogin ${id}`, async () => set(invitation, { ...await ask('team.relogin', { userId: id }), for: 'relogin' }))
  const letBack = () => void act(`return ${id}`, async () => {
    set(invitation, { ...await ask('team.relogin', { userId: id }), for: 'return' })
    set(news, `把下面的邀请码发给 ${name}，用了它才算回来。回来后先是普通成员${sessions > 0 ? '，自己的会话由本人负责；共享过的，接手的同事仍然能看' : ''}`)
  })
  return (
    <ListItem>
      <Box direction="row" gap="sm">
        <Box shrink={false}><Text size="xs" tone={connected && !leftAt ? 'success' : 'neutral'} muted={!connected || Boolean(leftAt)}>●</Text></Box>
        <Box grow><Text size="sm" truncate>{name}{isMe && '（我）'} <Text muted size="xs">{facts}</Text></Text></Box>
        {canManage && <IconButton size="xs" variant="ghost" icon="more" label={`管理 ${name}`} onPress={() => set(managed, isOpen ? null : id)} />}
      </Box>
      {isLeftAlone && <Text size="xs" tone="warning">留下的会话现在没人负责，请重新交接给一位同事</Text>}
      {isOpen && leftAt && (
        <Row gap="xs" wrap>
          <ActionButton name={`return ${id}`} busy="正在生成…" variant="outline" onPress={letBack}>让他回来</ActionButton>
          {sessions > 0 && <Button size="sm" variant="outline" onPress={() => set(leaving, { member, successorId: null })}>重新交接…</Button>}
        </Row>
      )}
      {isOpen && !leftAt && (
        <Row gap="xs" wrap>
          {!isAdmin && <ActionButton name={`promote ${id}`} busy="正在设置…" variant="outline" onPress={promote}>设为管理员</ActionButton>}
          <ActionButton name={`relogin ${id}`} busy="正在生成…" variant="outline" onPress={relogin}>重新登录码</ActionButton>
          <Button size="sm" variant="outline" tone="danger" onPress={() => set(leaving, { member, successorId: null })}>移除…</Button>
        </Row>
      )}
    </ListItem>
  )
}

/** Removes a member, or only finds other hands for what someone left who has gone already. */
function HandOver({ member, successorId }: { member: Member; successorId: string | null }) {
  const { id, name, leftAt, sessions, kept = 0, keeper, unshared = 0, keptUnshared = 0 } = member
  const handOver = () => void act('hand over', async () => {
    await ask(leftAt ? 'team.handOver' : 'team.removeMember', { userId: id, successorId: successorId! })
    set(leaving, null)
    set(invitation, null)
    await Promise.all([loadMembers(), loadPeople()])
    set(news, leftAt ? `${name} 留下的会话已经交给选定的同事` : `${name} 已不能登录，会话交给了选定的同事`)
  })
  return (
    <Callout tone="warning" title={leftAt ? `重新交接 ${name} 留下的会话` : `移除 ${name}`}>
      <Stack gap="sm">
        {leftAt
          ? <Text size="sm">{name} 留下了 {sessions} 个会话，{keeper ? `现在由 ${keeper} 负责` : '现在没人负责'}。选一位同事来看和接手。{closedWords(unshared)}</Text>
          : <Text size="sm">{name} 不能再登录。已经存到服务器的 {sessions + kept} 个会话{kept > 0 && `（其中 ${kept} 个是以前接手的）`}会留着，选一位同事来看和接手。{closedWords(unshared + keptUnshared)}还没用掉的邀请码和重新登录码会一起作废，要重新发。</Text>}
        <Select
          label="交给谁" value={successorId ?? undefined} placeholder="选一位同事" onChange={(value) => set(leaving, { member, successorId: value })}
          options={read(people).filter((one) => one.id !== id).map(({ id, name }) => ({ value: id, label: name }))}
        />
        <Row gap="sm">
          <ActionButton name="hand over" busy={leftAt ? '正在交接…' : '正在移除…'} variant="solid" tone={leftAt ? undefined : 'danger'} disabled={!successorId} onPress={handOver}>{leftAt ? '交接' : '移除并交接'}</ActionButton>
          <Button size="sm" variant="ghost" onPress={() => set(leaving, null)}>取消</Button>
        </Row>
      </Stack>
    </Callout>
  )
}

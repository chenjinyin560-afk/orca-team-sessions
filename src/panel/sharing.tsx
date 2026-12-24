/** Who may see one of this person's sessions, what they may do in it, and who has been there. */
import { atom, Button, Callout, Checkbox, Collapsible, RadioGroup, read, Row, Select, Separator, set, Stack, Text, update } from 'orca'
import type { Access, Role, Visibility, Visit } from '../protocol'
import { shareTold, whyAsked } from '../view/logic/share-form'
import { ActionButton, When } from './parts'
import { act, ask, closeSession, doing, openTab, people, reading, removing, rules, sharing, status, tab, tell, type Sharing } from './state'

const NOTHING = 'none'
const ROLES = [
  { value: 'view', label: '能看，能复制一份', description: '实时看进展；可以复制一份到自己电脑上继续，不影响我的会话' },
  { value: 'edit', label: '还能往里发消息', description: '消息直接进我的会话，和我自己输入的一样；我的会话关着时，会在我的电脑上先打开它。一直有效，直到我改掉' }
]
const VISITS: Record<Visit['kind'], string> = { view: '看过', message: '发过消息', takeover: '接过去了' }

function change(access: Partial<Access>): void {
  update(sharing, (now) => now && { ...now, access: { ...now.access, ...access } })
}

function giveTo(userId: string, choice: string, { grants }: Access): void {
  const others = grants.filter((grant) => grant.userId !== userId)
  change({ grants: choice === NOTHING ? others : [...others, { userId, role: choice as Role }] })
}

const isOnScreen = ({ sharedId, sessionId }: Sharing) => read(sharing)?.sharedId === sharedId && read(sharing)?.sessionId === sessionId

/** Back to where this form was opened from; whoever went elsewhere meanwhile stays there. */
function leave(target: Sharing, isGone: boolean): void {
  if (!isOnScreen(target)) return
  set(sharing, null)
  if (read(reading) && isGone) closeSession()
  else if (!read(reading)) openTab(read(tab))
}

/** Nothing is shared yet: its owner looks at the conversation first, and decides. `caution` is for one who is elsewhere by then. */
function askAgain(target: Sharing, oldProgram: boolean | undefined, caution: string): void {
  if (isOnScreen(target)) update(sharing, (now) => now && { ...now, envMissing: true, oldProgram })
  else tell('', undefined, caution)
}

function save(target: Sharing): void {
  const { sharedId, hostId, sessionId, access, title, envMissing } = target
  void act('save', async () => {
    let [result, warning] = ['已保存。', '']
    if (sharedId) await ask('session.setAccess', { id: sharedId, access })
    else {
      const shared = await ask('session.share', { hostId, sessionId, access, ...(envMissing && { confirmed: true }) }, { timeoutMs: 120_000 })
      const { told, caution } = shareTold(title, shared, '接过去的人')
      if (!shared.id) return askAgain(target, shared.oldProgram, caution)
      result = told
      warning = caution
    }
    leave(target, false)
    tell(result, undefined, warning)
  })
}

export function SharingForm({ target }: { target: Sharing }) {
  const { visibility, role, grants } = target.access
  const colleagues = read(people).filter(({ id }) => id !== read(status)?.me?.id)
  const isComplete = visibility !== 'people' || grants.length > 0
  const isSaving = read(doing) === 'save'
  return (
    <Stack gap="md">
      <Text weight="semibold">{target.title}</Text>
      <RadioGroup
        label="谁能看" value={visibility} disabled={isSaving} onChange={(value) => change({ visibility: value as Visibility })}
        options={[{ value: 'team', label: '全团队' }, { value: 'people', label: '指定同事' }]}
      />
      {visibility === 'team' && <RadioGroup label="他们能做什么" value={role} options={ROLES} disabled={isSaving} onChange={(value) => change({ role: value as Role })} />}
      {visibility === 'people' && (colleagues.length === 0 ? <Text muted>团队里还没有别的同事</Text> : (
        <Stack gap="xs">
          {colleagues.map(({ id, name }) => (
            <Row key={id} justify="between">
              <Text>{name}</Text>
              <Select
                label={name} labelHidden disabled={isSaving} value={grants.find(({ userId }) => userId === id)?.role ?? NOTHING} onChange={(value) => giveTo(id, value, target.access)}
                options={[{ value: NOTHING, label: '不给看' }, ...ROLES.map(({ value, label }) => ({ value, label }))]}
              />
            </Row>
          ))}
        </Stack>
      ))}
      <Callout tone="warning" title="对方能看到整段对话">包括读过的文件内容和命令输出。能认出来的密钥、密码会先去掉，但不保证一个不漏，很敏感的会话请不要共享。</Callout>
      {target.envMissing && <Callout tone="danger" title={whyAsked(target.oldProgram).title}>{whyAsked(target.oldProgram).text}</Callout>}
      {isSaving && !target.sharedId && <Text muted size="xs">正在上传，长的会话要等一会儿。可以先返回做别的，传完会告诉你。</Text>}
      <Row gap="sm">
        <ActionButton name="save" busy={target.sharedId ? '正在保存…' : '正在上传…'} variant="solid" disabled={!isComplete} onPress={() => save(target)}>
          {target.envMissing ? '仍然共享' : target.sharedId ? '保存' : visibility === 'team' ? '共享给全团队' : `共享给 ${grants.length} 位同事`}
        </ActionButton>
        {!isSaving && <Button size="sm" variant="ghost" onPress={() => set(sharing, null)}>取消</Button>}
      </Row>
      {target.sharedId && (
        <>
          <Separator />
          <Visits visits={target.visits ?? []} />
          <Stopping target={target} />
        </>
      )}
    </Stack>
  )
}

function Visits({ visits }: { visits: Visit[] }) {
  if (visits.length === 0) return <Text muted size="xs">还没有同事来看过。</Text>
  return (
    <Collapsible title={`${new Set(visits.map(({ name }) => name)).size} 位同事来过`}>
      <Stack gap="xs">
        {visits.map(({ name, kind, at }) => <Row key={`${name} ${kind} ${at}`} gap="xs"><Text size="sm">{name} {VISITS[kind]}</Text><When at={at} /></Row>)}
      </Stack>
    </Collapsible>
  )
}

/** Where the team stores sessions by itself, one that is no longer shared stays on the server for its owner alone, unless they say otherwise. */
const purge = atom(false)

function Stopping({ target }: { target: Sharing }) {
  const isCollecting = (read(rules)?.repositories.length ?? 0) > 0
  const stop = () => void act('stop', async () => {
    if (read(purge)) await ask('session.remove', { id: target.sharedId! })
    else await ask('session.setAccess', { id: target.sharedId!, access: { ...target.access, visibility: 'private', grants: [] } })
    set(removing, false)
    leave(target, true)
    tell(`已停止共享「${target.title}」，同事不能再看了。`)
  })
  if (!read(removing)) return <Row><Button size="sm" variant="outline" tone="danger" onPress={() => set(removing, true)}>停止共享…</Button></Row>
  return (
    <Callout tone="warning" title="停止共享这个会话？">
      <Stack gap="sm">
        <Text size="sm">同事不能再看，服务器上的这份会删掉。你电脑上的会话不受影响；已经被复制走的收不回来。</Text>
        {isCollecting && (
          <Checkbox
            label="以后也不要自动存上去" description="这个会话在“自动存到服务器”的范围里：不勾的话，服务器上会留一份只有你能看的。"
            checked={read(purge)} onChange={(checked) => set(purge, checked)}
          />
        )}
        <Row gap="sm">
          <ActionButton name="stop" busy="正在停止…" variant="solid" tone="danger" onPress={stop}>停止共享</ActionButton>
          <Button size="sm" variant="ghost" onPress={() => set(removing, false)}>取消</Button>
        </Row>
      </Stack>
    </Callout>
  )
}

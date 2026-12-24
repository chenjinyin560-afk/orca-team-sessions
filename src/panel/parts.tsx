/** Small pieces that several views share. */
import { Box, Button, Callout, CodeView, IconButton, read, RelativeTime, set, Stack, Text, type OrcaNode } from 'orca'
import type { Visibility } from '../protocol'
import { caution, doing, forget, invitation, news, problem } from './state'

const INVITATIONS = {
  self: { title: '在你的另一台电脑上用', text: '在 Orca 右侧的“团队会话”里填下面两项，名字随便填，会沿用原来的。' },
  colleague: { title: '把这段发给同事', text: '在 Orca 右侧的“团队会话”里填下面两项和你的名字，就加入团队了。' },
  relogin: { title: '把这段发给这位同事', text: '在 Orca 右侧的“团队会话”里填下面两项重新登录，名字随便填。用了之后，原来的登录全部失效，SSH 和 WSL 的电脑要重新连接。' },
  return: { title: '把这段发给这位同事', text: '在 Orca 右侧的“团队会话”里填下面两项，名字随便填，就能用原来的身份回到团队，以前的会话还在。SSH 和 WSL 的电脑要重新连接。' }
}

export const VISIBILITY: Record<Visibility, string> = { private: '只有我能看', people: '指定同事能看', team: '全团队能看' }

export function When({ at }: { at: number }) {
  return <Text muted size="xs"><RelativeTime at={at} /></Text>
}

/** What the last action led to; it goes away when asked to, or with the next action. */
export function Outcome() {
  const [failed, done, warned] = [read(problem), read(news), read(caution)]
  if (!failed && !done && !warned) return null
  const close = () => {
    set(problem, '')
    forget()
  }
  return (
    <Box direction="row" gap="xs" align="start">
      <Box grow gap="xs">
        {failed && <Callout tone="danger" icon="error" title={failed} />}
        {done && <Callout tone="success" icon="check" title={done} />}
        {warned && <Callout tone="warning" title={warned} />}
      </Box>
      <Box shrink={false}><IconButton size="xs" variant="ghost" icon="close" label="知道了" onPress={close} /></Box>
    </Box>
  )
}

/** A button that says so while it works. */
export function ActionButton({ name, busy, disabled, variant, tone, tooltip, onPress, children }: {
  name: string; busy: string; disabled?: boolean; variant?: 'solid' | 'outline' | 'ghost'; tone?: 'accent' | 'danger'; tooltip?: string; onPress: () => unknown; children: OrcaNode
}) {
  const current = read(doing)
  return (
    <Button size="sm" variant={variant} tone={tone ?? (variant === 'solid' ? 'accent' : undefined)} tooltip={tooltip} disabled={disabled || current !== ''} onPress={onPress}>
      {current === name ? busy : children}
    </Button>
  )
}

/** One block to select and pass on, with the address, the code and what to do with them. */
export function Invitation() {
  const shown = read(invitation)
  if (!shown) return null
  const { title, text } = INVITATIONS[shown.for]
  // A code that makes whoever has it somebody the team knows is good for less long than one for someone new.
  const lasts = shown.for === 'relogin' || shown.for === 'return' ? '1 小时' : '7 天'
  return (
    <Stack gap="xs">
      <Text size="sm" weight="medium">{title}</Text>
      <CodeView wrap code={`${text}\n服务器地址：${shown.server}\n邀请码：${shown.code}`} />
      <Text muted size="xs">{`选中上面这段复制。邀请码只能用一次，${lasts}内有效；再生成新的，不影响已经发出去的。`}</Text>
    </Stack>
  )
}

/** The small signs that Orca's own session lists use: the agent, what it is doing, and how long ago. */
import { Badge, Box, env, Image, List, RelativeTime, Separator, Spinner, Text, type OrcaNode, type Tone } from 'orca'
import type { SessionState } from '../protocol'
import { isRunning } from '../view/logic/states'

export { isRunning, lastSeen, shortModel, takenBy } from '../view/logic/states'

function Sign({ src }: { src: string }) {
  return <Box width={13} shrink={false}><Image src={`assets/${src}.png`} alt="" /></Box>
}

export const AgentSign = () => <Sign src="claude" />
export const WaitingSign = () => <Sign src={`waiting-${env.theme.colorScheme}`} />

/** What stands at the end of a session's title: nothing unless something goes on, or nobody knows. */
export function StateMark({ state, lastState, owner }: { state: SessionState; lastState?: SessionState; owner: string }) {
  if (lastState) return <Badge>没连上</Badge>
  if (state === 'waiting') return <Badge tone="warning">{owner === '我' ? '等你确认' : `等${owner}确认`}</Badge>
  // The words keep the turning circle from reading as a page that still loads.
  return isRunning(state) ? <Box direction="row" gap="xs"><Spinner label="运行中" labelHidden /><Text muted size="xs">运行中</Text></Box> : null
}

/** Whose it is, where, when and how much, in one line that ends where the panel does. */
export function Facts({ owner, where = [], at, more = [] }: { owner?: string; where?: (string | false | undefined)[]; at: number; more?: (string | false | undefined)[] }) {
  return (
    <Box direction="row" gap="xs">
      <AgentSign />
      <Box grow>
        <Text muted size="xs" truncate>
          {owner && <Text size="xs" weight="medium">{owner}</Text>}
          {owner && ' · '}
          {where.filter(Boolean).map((part) => `${part} · `)}
          <RelativeTime at={at} format="short" muted />
          {more.filter(Boolean).map((part) => ` · ${part}`)}
        </Text>
      </Box>
    </Box>
  )
}

/** A heading over part of a page, with how many there are. `inset` for content that is not a list: list rows bring their own space at the sides. */
export function Section({ title, count, tone, inset = false, action, children }: { title: string; count?: number; tone?: Tone; inset?: boolean; action?: OrcaNode; children: OrcaNode }) {
  return (
    <Box gap="xs">
      <Box direction="row" gap="sm" paddingX="sm">
        <Text size="sm" weight="semibold" tone={tone}>{title}</Text>
        {count !== undefined && <Badge tone={tone}>{count}</Badge>}
        {action && <Box grow direction="row" justify="end">{action}</Box>}
      </Box>
      {inset ? <Box paddingX="sm">{children}</Box> : children}
    </Box>
  )
}

/** Rows with a line between them, as in Orca's own lists. A List holds only rows, so each row is a list of its own. */
export function Rows({ label, children }: { label: string; children: OrcaNode[] }) {
  return (
    <Box>
      {children.flatMap((row, index) => [
        ...(index === 0 ? [] : [<Separator key={`line ${index}`} />]),
        <List key={`row ${index}`} label={`${label} ${index + 1}`}>{row}</List>
      ])}
    </Box>
  )
}

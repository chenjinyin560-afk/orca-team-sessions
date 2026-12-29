/**
 * Whether an agent that was started in a terminal has ended there. Orca types its command into a shell, and that is still
 * there afterwards, waiting for a command; Orca tells a plugin neither. What the terminal shows does.
 */
import { askOrca } from './orca-command'

/**
 * The shell shows its prompt anew once a program has ended: what stands alone in the last line then stands before the
 * agent's command as well, further up. An agent that waits for something has its own words in the last line.
 */
export function isShellBack(screen: string[]): boolean {
  const lines = screen.map((line) => line.trimEnd()).filter(Boolean)
  const last = lines.pop()
  return last !== undefined && lines.some((line) => line !== last && line.startsWith(last))
}

export async function hasEnded(terminalId: string, ask = askOrca): Promise<boolean> {
  const { terminal } = await ask<{ terminal: { tail: string[]; source?: string } }>('terminal', 'read', '--terminal', terminalId, '--screen')
  return terminal.source === 'screen' && isShellBack(terminal.tail)
}

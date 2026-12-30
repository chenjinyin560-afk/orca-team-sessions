/**
 * The computers that Orca knows, also those of which it has no folder open: its SSH hosts, and the WSL distributions of this
 * computer. No plugin is told of them, so Orca is asked as its own app for phones does it (`ssh.listTargets` and
 * `host.wsl.listDistros` in its source). An Orca that answers otherwise, or not at all, just has none to offer.
 */
import { wentWrong } from '../../host/reports/why.mjs'
import { listIn, recordIn, textIn } from '../unknown'
import { askRuntime } from '../orca-runtime'

/** Starting `wsl.exe` for the first time takes Orca some seconds. */
const LIMIT = 10_000
/** Docker's own, in which nobody works. */
const NO_PLACE_TO_WORK = /^docker-desktop/

export type Known = { place: string; name: string; kind: 'ssh' | 'wsl' }

export async function knownToOrca(log: (line: string) => void): Promise<Known[]> {
  const ask = (method: string) => askRuntime<unknown>(method, undefined, LIMIT).catch((error: Error) => {
    wentWrong(log, `没能从 Orca 问到 ${method}`, error)
    return null
  })
  const [ssh, wsl] = await Promise.all([ask('ssh.listTargets'), process.platform === 'win32' ? ask('host.wsl.listDistros') : null])
  const targets = listIn(recordIn(ssh).targets).map(recordIn).filter((one) => textIn(one.id) && one.managedServer !== true)
  return [
    // As Orca names the host of a workspace (`toSshExecutionHostId` in its source).
    ...targets.map((one): Known => ({ place: `ssh:${encodeURIComponent(textIn(one.id))}`, name: textIn(one.label) || textIn(one.id), kind: 'ssh' })),
    ...listIn(wsl).map(textIn).filter((name) => name && !NO_PLACE_TO_WORK.test(name)).map((name): Known => ({ place: `wsl:${name}`, name: `WSL ${name}`, kind: 'wsl' }))
  ]
}

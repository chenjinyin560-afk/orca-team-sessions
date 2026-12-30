/**
 * Stays for a moment after the plugin has ended, and looks whether it comes back. A plugin that is turned off or uninstalled
 * is not told so by Orca; the machine on the left would stay there, with nobody who answers. Then this takes it away, by Orca's
 * own command. Where Orca itself has ended, or the plugin runs again, there is nothing to do.
 *
 * The plugin's folder can be gone by now: so this is given to Node as text (`-e`), and needs no file.
 *   <the orca command> <the environment> <Orca's runtime that knows it; '' where the plugin ended before it had heard that> <where to note that it is off for now> <ms between two looks>
 */
const { execFile } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const [program, environmentId, begunIn, note, wait] = process.argv.slice(1)
const orca = (...words) => new Promise((resolve) => {
  execFile(program, [...words, '--json'], { timeout: 20_000, windowsHide: true, maxBuffer: 16 << 20 }, (_, said) => { try { resolve(JSON.parse(said)) } catch { resolve(null) } })
})
const AT_WORK = ['running', 'restarting', 'idle']

async function look() {
  let [seen, missed, runtimeId] = [0, 0, begunIn]
  for (let n = 0; n < 40 && seen < 5; n++) {
    await new Promise((resolve) => setTimeout(resolve, Number(wait)))
    // An Orca that is busy gives no answer in time: it is asked again.
    const now = await orca('status')
    if (!now || !now.ok) continue
    runtimeId ||= now.result.runtime.runtimeId
    // Orca has ended, or another one has begun: the plugin starts with it, and knows what stood there.
    if (now.result.runtime.runtimeId !== runtimeId) return
    const said = await orca('plugin', 'list')
    if (!said || !said.ok) continue
    const own = said.result.plugins.filter(({ pluginKey }) => pluginKey.endsWith('.team-sessions'))
    if (own.some(({ status }) => AT_WORK.includes(status))) { seen++; missed = 0; continue }
    seen = 0
    if (++missed < 3) continue // while it is updated it can be away for a moment
    // Turned off, or waiting for this person to approve it: once it runs again it is put there again.
    if (own.length > 0) { fs.mkdirSync(path.dirname(note), { recursive: true }); fs.writeFileSync(note, environmentId, { mode: 0o600 }) }
    // What Orca does not do now it is asked for after the next look: by then the plugin can be back.
    const gone = await orca('environment', 'rm', '--environment', environmentId)
    if (gone && (gone.ok || gone.error.code === 'invalid_argument')) return
  }
}
void look()

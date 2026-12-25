/**
 * Ends the agents on Linux and macOS with whatever they have started: each leads a group of processes of its own, whose
 * number is read here; with a `-` before it, it has ended and is forgotten. When what this reads from ends, the team server is
 * gone or wants them gone, and all groups are ended, and whatever has left one of them.
 */
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'
import { endThem, leftBehind } from './left-behind.mjs'

const [mark = ''] = process.argv.slice(2)
/** Something that is just being started can come after a look. */
const [LOOKS, LOOKS_EVERY] = [50, 100]
const groups = new Set()
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => {}) // what ends the server is not to end this before its work is done
console.log('ready')
for await (const line of createInterface({ input: process.stdin })) {
  if (line.startsWith('-')) {
    groups.delete(Number(line.slice(1)))
    continue
  }
  groups.add(Number(line))
  console.log(`ok ${line}`)
}
for (const group of groups) {
  try {
    process.kill(-group, 'SIGKILL')
  } catch { /* it has ended by itself */ }
}
for (let nth = 0; nth < LOOKS; nth++) {
  const others = leftBehind(mark)
  if (others.length === 0) break
  endThem(others)
  await sleep(LOOKS_EVERY)
}
process.exit(0)

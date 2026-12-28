/**
 * As when the power goes: loaded before a program (`node --import`), this ends it right before the time number CUT_AT that
 * it changes anything on the disk. What it was writing just then is there by half. A program that gets to its end says how
 * often it changed something: `changes 12`.
 */
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'

const at = Number(process.env.CUT_AT)
let count = 0
for (const name of ['rename', 'rm', 'unlink', 'symlink', 'mkdir', 'writeFile', 'cp', 'chmod', 'link', 'copyFile', 'appendFile', 'rmdir', 'truncate']) {
  const real = fs.promises[name]
  fs.promises[name] = function (...given) {
    if (++count === at) {
      if (name === 'writeFile') fs.writeFileSync(given[0], Buffer.from(given[1]).subarray(0, Buffer.byteLength(given[1]) / 2))
      process.kill(process.pid, 'SIGKILL')
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0) // not one step more
    }
    return real.apply(this, given)
  }
}
syncBuiltinESMExports()
process.on('exit', () => fs.writeSync(1, `\nchanges ${count}\n`))

/**
 * The secrets of the apps, locked. The key lies in a file of its own beside the database: whoever gets a copy of the
 * database alone, as a backup is one, cannot speak as a bot. Without the key the secrets cannot be read any more, and have to
 * be given anew (换密钥). No secret is ever in an answer to a plugin, in an error or in the log.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const HOW = 'aes-256-gcm'
const [KEY_BYTES, NONCE_BYTES, TAG_BYTES] = [32, 12, 16]

/** @param {string | null} file where the key is; null: it is only for as long as this server runs, as its database is */
export function createLock(file) {
  let known = null
  return { lock, unlock }

  /** Made when the first secret is to be kept. */
  function key(mayMake) {
    known ??= read()
    if (!known && mayMake) {
      known = randomBytes(KEY_BYTES)
      if (file) writeFileSync(file, `${known.toString('base64')}\n`, { mode: 0o600, flag: 'wx' })
    }
    return known
  }

  function read() {
    if (!file) return null
    try {
      const bytes = Buffer.from(readFileSync(file, 'utf8').trim(), 'base64')
      if (bytes.length !== KEY_BYTES) throw new Error(`${file} 里不是一把钥匙。把它换成备份里的；没有备份就删掉它，再给每个机器人换一次密钥`)
      return bytes
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
  }

  function lock(secret) {
    const nonce = randomBytes(NONCE_BYTES)
    const cipher = createCipheriv(HOW, key(true), nonce)
    const said = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])
    return Buffer.concat([nonce, cipher.getAuthTag(), said]).toString('base64')
  }

  /** @returns {string | null} null when the key is not there, or is another one than it was locked with */
  function unlock(locked) {
    const secretKey = key(false)
    if (!secretKey || !locked) return null
    const bytes = Buffer.from(locked, 'base64')
    try {
      const decipher = createDecipheriv(HOW, secretKey, bytes.subarray(0, NONCE_BYTES))
      decipher.setAuthTag(bytes.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES))
      return Buffer.concat([decipher.update(bytes.subarray(NONCE_BYTES + TAG_BYTES)), decipher.final()]).toString('utf8')
    } catch {
      return null
    }
  }
}

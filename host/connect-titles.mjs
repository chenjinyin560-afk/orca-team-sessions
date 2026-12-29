/**
 * What the terminal is called in which a computer is connected. Orca tells a plugin what its terminals are called, and not
 * what is written in them: so the title says how far it is, and why it did not work, and the panel can say it in its place.
 */
export const [LOADING, JOINING] = ['连接团队会话：正在下载小程序', '连接团队会话：正在连团队服务器']
/** It waits for whoever sits there: the program of the server is one that the plugin does not know. */
export const ASKING = '连接团队会话：等你在这个终端里确认'
export const CONNECTED = '连接团队会话：连上了'
export const FAILED = '没有连上：'
/** What it writes once the program in the background is connected and has all that it needs: before that, the server can have it already, and it can still fail. */
export const DONE = '团队会话：这台电脑已经连上'
/** Once the command has ended, the shell puts its own title there: how long the last word stays before that, in seconds. */
export const STAYS = 3

/** @param {string} title @param {NodeJS.WriteStream} [out] a file or a pipe has none */
export function setTitle(title, out = process.stdout) {
  if (out.isTTY) out.write(`\u001b]0;${title.replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ')}\u0007`)
}

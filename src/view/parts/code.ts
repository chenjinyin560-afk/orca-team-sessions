/**
 * A code to pass on. The words are on screen first; a press of its own copies them. Copying only works within a few
 * seconds of a press, which waiting for the worker may use up, so it is never done in the press that asks for the code.
 */
import { asksToTrust, fromColleague, WHAT_IT_READS } from '../../../host/whom-to-trust.mjs'
import { html } from '../lib/preact-htm.mjs'
import { linkOf, SERVER_FIELD } from '../logic/invitation'
import type { CodeKind } from '../settings/words'
import type { Code } from '../settings/acts'

/** Goes along where it is copied: from an address alone, nobody can tell it from an invitation. */
const IS_ONESELF = '这一串等于你本人，别发给别人。'
/** Older plugins ask for a name each time. */
const KEEPS_NAME = '要填名字就填你原来的，会沿用它。'

/**
 * Each kind of code has one `name`, which stands on the button that makes it, over it and before it where it is copied:
 * 邀请码 for who is not in the team, being new or having left, 登录码 for another computer of one's own, and 重新登录码 for
 * a member who cannot get in any more, whose other logins it ends. `way`: what whoever has it is to do with it; `byLink`:
 * the same where the server has a page for it, whose address stands under that; none for a code that lets a member back in, which ends their other logins: that is not to stand in the history of a browser.
 * A colleague may not have the plugin yet: without a page, which says how to install it, they get `wholeWords`, and no `way`.
 * A code that makes whoever has it somebody the team knows `lasts` less long than one for someone new.
 */
const CODES: Record<CodeKind, { name: string; whose: string; way?: string; byLink?: string; lasts: string }> = {
  colleague: { name: '邀请码', whose: '把这段发给同事', byLink: '点开这个链接，照两步做，就加入团队会话了。打不开的话，把它整个贴进 Orca 右侧的“团队会话”：', lasts: '7 天' },
  return: { name: '邀请码', whose: '把这段发给这位同事', way: `打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”，就用原来的身份回到团队。以前共享的会话已经从服务器删掉，要给同事看，自己再共享一次。${KEEPS_NAME}SSH 和 WSL 的电脑要重新连接。`, lasts: '1 小时' },
  self: { name: '登录码', whose: '在你的另一台电脑上用', way: `${IS_ONESELF}在那台电脑上打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”。${KEEPS_NAME}`, byLink: `${IS_ONESELF}在那台电脑上打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”：`, lasts: '7 天' },
  relogin: { name: '重新登录码', whose: '把这段发给这位同事', way: `打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”。${KEEPS_NAME}用了之后，原来的登录全部失效，SSH 和 WSL 的电脑要重新连接。`, lasts: '1 小时' }
}

/** @returns whether the words are on the clipboard now; a page in Orca may not use the newer way of copying */
export function copy(text: string): boolean {
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
  const before = document.activeElement as HTMLElement | null
  document.body.append(field)
  field.focus()
  field.select()
  let isCopied = false
  try {
    isCopied = document.execCommand('copy')
  } catch { /* not allowed here: it says so below */ }
  field.remove()
  before?.focus?.()
  return isCopied
}

/** All that somebody needs who has neither the plugin nor any idea of it. */
function wholeWords({ code, server, hasPage, installFrom, kind, id }: Code): string {
  const LAST = '最后一定要点“启用插件”'
  const installing = !installFrom ? `先装好最新的 Orca，再装“团队会话”这个插件，${LAST}。`
    : installFrom.isLink ? `先装好最新的 Orca，再点开这个链接，照 Orca 问的装好，${LAST}：\n${installFrom.at}`
      : `先装好最新的 Orca。在 Orca 左边点“插件”，再点右上角“添加插件”，选“从 Git URL…”，贴上下面这个地址，点“继续”，再点“安装”：\n${installFrom.at}\n${asksToTrust(installFrom.at)}${LAST}。`
  const string = hasPage ? linkOf({ code, server }) : `${SERVER_FIELD}：${server}  ${CODES[kind].name}：${code}`
  return `${fromColleague('')}叫“团队会话”，在 Orca 里看同事和 AI 的会话，一起操作。\n${WHAT_IT_READS}\n\n两步：\n\n1. ${installing}\n\n2. 点 Orca 左边的“工作区”，打开任意一个，再点开右侧的“团队会话”，把下面这一串贴进第一格，填上你的名字，点“加入”：\n${string}\n\n这一串${id ? '' : '只能用一次，'}${CODES[kind].lasts}内有效。`
}

/** `onCopied`: told whether a press on “复制” worked. */
export function CodeToPass({ code, onCopied }: { code: Code; onCopied: (done: boolean) => void }) {
  const { name, whose, way, byLink, lasts } = CODES[code.kind]
  const goesOn = code.id ? `${name} ${lasts}内有效，几个人都用这一串就行；谁拿到都能进，别发到外面。不想再让人进来，在下面点“作废”。` : `${name}只能用一次，${lasts}内有效；再生成新的，不影响已经发出去的。`
  const text = code.hasPage && byLink ? [...(code.kind === 'colleague' ? [fromColleague(code.installFrom?.at ?? ''), WHAT_IT_READS] : []), byLink, linkOf(code)].join('\n') : way === undefined ? wholeWords(code) : `${way}\n${SERVER_FIELD}：${code.server}\n${name}：${code.code}`
  /** What is shown is not all that somebody without the plugin needs. */
  const hasMore = code.kind === 'colleague' && code.hasPage
  return html`
    <div class="mt8">
      <div class="small strong">${name}：${whose}</div>
      ${code.kind === 'self' && html`<div class="small warnfg">请同事进来别用这一串，用“邀请同事”。</div>`}
      <pre class="code whole">${text}</pre>
      <div class="row gap6 mt4">
        <button class="btn sm" onClick=${() => onCopied(copy(text))}>${hasMore ? '复制这一串' : '复制'}</button>
        ${hasMore && html`<button class="btn sm" title="装什么、从哪装、贴在哪、填什么，都写在里面" onClick=${() => onCopied(copy(wholeWords(code)))}>复制整段话</button>`}
        <span class="tiny" role="status" style=${code.copied === false ? 'color:var(--p-danger)' : 'color:var(--p-ok)'}>${code.copied === null ? '' : code.copied ? '已复制' : '没有复制上。选中上面这段，自己复制'}</span>
      </div>
      <div class="tiny muted mt4">${hasMore && '没装过的同事，把整段话发给他，照着做就行。'}${goesOn}</div>
    </div>`
}

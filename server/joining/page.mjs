/**
 * The page behind an invitation: two steps, each with a small drawing of where that is in Orca. It loads nothing from
 * anywhere, and says nothing about the team: to whoever has no code that works, not even that there is one. Its one script
 * asks this server what the code is good for, which the address has where no server is told of it, and copies the address.
 */
import { randomBytes } from 'node:crypto'
import { INSTALL_FROM, accountIn } from './install-from.mjs'

/**
 * Where the plugin is installed from: an `orca://plugins/…` link to a catalog, which Orca opens by itself, or the address of
 * a page that says how. Whoever runs the server sets it; without it, the page says how it is done in Orca, from the address
 * that everybody can install it from.
 */
const PLUGIN_LINK = /^(?:orca:\/\/plugins\/|https:\/\/)[^\s"'<>]+$/.test(process.env.PLUGIN_LINK ?? '') ? process.env.PLUGIN_LINK : ''

const STYLE = `
:root { color-scheme: light dark; --bg: #f6f6f7; --card: #fff; --fg: #1d1d20; --soft: #6b6b73; --line: #dfdfe3; --main: #1d1d20; --on: #fff; }
@media (prefers-color-scheme: dark) { :root { --bg: #161618; --card: #1f1f22; --fg: #ececee; --soft: #9c9ca5; --line: #35353a; --main: #ececee; --on: #161618; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.6 system-ui, "PingFang SC", "Microsoft YaHei", sans-serif; }
main { max-width: 640px; margin: 0 auto; padding: 40px 20px 60px; }
h1 { font-size: 24px; margin: 0 0 4px; }
h2 { font-size: 17px; margin: 0; display: flex; gap: 10px; align-items: center; }
h2 span { width: 26px; height: 26px; border-radius: 50%; background: var(--main); color: var(--on); display: inline-grid; place-items: center; font-size: 14px; flex: none; }
p { margin: 8px 0 0; }
ol { margin: 10px 0 0; padding-left: 22px; }
li { margin-top: 6px; }
.address { font: 14px ui-monospace, monospace; overflow-wrap: anywhere; user-select: all; }
.soft { color: var(--soft); font-size: 14px; }
section { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 20px; margin-top: 16px; }
.button { display: inline-block; margin-top: 12px; padding: 9px 18px; border: 0; border-radius: 8px; background: var(--main); color: var(--on); font: inherit; text-decoration: none; cursor: pointer; }
.copy { display: flex; gap: 8px; margin-top: 12px; }
.copy input { flex: 1; min-width: 0; padding: 9px 10px; border: 1px solid var(--line); border-radius: 8px; background: transparent; color: inherit; font: 14px ui-monospace, monospace; }
.copy .button { margin: 0; flex: none; }
svg { display: block; width: 100%; height: auto; margin-top: 16px; }
svg .box { fill: var(--bg); stroke: var(--line); }
svg .part { fill: var(--card); stroke: var(--line); }
svg .dark { fill: var(--main); }
svg text { fill: var(--fg); font-size: 12px; font-family: inherit; }
svg .on { fill: var(--on); }
svg .small { fill: var(--soft); font-size: 10px; }
.new .known, .known .new, .over .steps, body:not(.over) .gone { display: none; }
`

/** Orca asking twice: whether the plugin is to be installed, and whether it may run. It is off until the second one is answered. */
const INSTALLING = `
<svg viewBox="0 0 560 150" role="img" aria-label="Orca 里先点“安装”，再点“启用插件”">
  <rect class="box" x=".5" y=".5" width="559" height="149" rx="8"/><text class="small" x="14" y="20">Orca</text>
  <rect class="part" x="14" y="34" width="256" height="96" rx="8"/><text x="30" y="60">安装“团队会话”</text><text class="small" x="30" y="80">问你信不信任它从哪来</text>
  <rect class="dark" x="192" y="96" width="62" height="24" rx="6"/><text class="on" x="211" y="112">安装</text>
  <rect class="part" x="290" y="34" width="256" height="96" rx="8"/><text x="306" y="60">启用“团队会话”</text><text class="small" x="306" y="80">列出它要用的权限</text>
  <rect class="dark" x="452" y="96" width="78" height="24" rx="6"/><text class="on" x="467" y="112">启用插件</text>
</svg>`

/** A plugin that was only installed is off, and shows nothing at all. */
const TURN_ON = '最后一定要<b>启用</b>（按钮写着“启用插件”或者“安装并启用”）。只装不启用，Orca 右边不会有“团队会话”。'

/** The panel on Orca's right side with the field and the button. */
const PASTING = `
<svg viewBox="0 0 560 190" role="img" aria-label="Orca 右侧的团队会话：把这一串贴进第一格，点加入">
  <rect class="box" x=".5" y=".5" width="559" height="189" rx="8"/><text class="small" x="14" y="20">Orca</text>
  <rect class="part" x="14" y="32" width="110" height="146" rx="6"/><rect class="part" x="134" y="32" width="190" height="146" rx="6"/>
  <rect class="part" x="334" y="32" width="212" height="146" rx="6"/><text x="348" y="54">团队会话</text>
  <text class="small" x="348" y="74">收到的那一串</text><rect class="box" x="348" y="80" width="184" height="22" rx="5"/><text class="small" x="355" y="95">https://…/join#…</text>
  <g class="new"><text class="small" x="348" y="116">你的名字</text><rect class="box" x="348" y="121" width="184" height="20" rx="5"/></g>
  <rect class="dark" x="348" y="149" width="54" height="22" rx="6"/><text class="on" x="363" y="164">加入</text>
</svg>`

/** What the server does not say, or what cannot be asked, leaves the page as it is for whoever is new: that is most of them. */
const SCRIPT = `
const code = location.hash.slice(1)
const is = (kind) => { document.body.className = kind ?? 'over' }
if (!code) is(null)
else fetch('api/join/whose', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) })
  .then((answer) => answer.ok && answer.json()).then((said) => said && is(said.kind), () => {})
window.onhashchange = () => location.reload()
const field = document.getElementById('link')
field.value = location.href
const button = document.getElementById('copy')
button.hidden = false
button.onclick = async () => {
  field.select()
  const isCopied = await navigator.clipboard?.writeText(field.value).then(() => true, () => false) || document.execCommand('copy')
  button.textContent = isCopied ? '已复制' : '按 Ctrl+C 复制'
}
`

const OVER = `
<h1>这个链接不能用</h1>
<p>可能已经用过、过期了，或者没有复制完整。请发链接给你的人再生成一个。</p>`

/** Whoever is new knows nobody by that name, and stops there (three of three on 12-25): so it is said whose it is, and that it stands in the address. What Orca adds of the repository it writes of every plugin that is installed from an address (`sourceInstallTrustPrompt`). The button is called as in that window of Orca's. */
export const asksToTrust = (account) => (account
  ? `Orca 会问你信不信任 <b>${account}</b>：这是做这个插件的人的账号。和上面地址里的名字一样，就点“安装”。它还会写“Orca 尚未检查此仓库”，凡是贴地址装的插件都这样写。`
  : 'Orca 问你信不信任它，确认：它会写出插件的地址，和这一页上的一样，就是对的。')

/** What nobody finds in the window where Orca asks whether to install it, and stops there. `storesSome`: an administrator has said of which repositories sessions are stored by themselves. */
const whoSees = (storesSome) => (storesSome
  ? '管理员指定了几个代码仓库，里面的 Claude 会话会自动存到服务器，加入以后在设置里看得到是哪几个。别的会话，只有你自己点了“共享”，同事才看得到；不点就一直只在你的电脑上。'
  : '只有你自己点了“共享”的会话，同事才看得到；别的一直只在你的电脑上。')

const stepsFor = ({ storesSome }) => `
<h1><span class="new">加入团队会话</span><span class="known">登录团队会话</span></h1>
<p class="soft">在 Orca 里看同事和 AI 的会话，一起操作，或者接着做。两步就好。</p>
<section>
  <h2><span>1</span>装插件</h2>
  ${PLUGIN_LINK
    ? `<a class="button" href="${PLUGIN_LINK}" rel="noreferrer">在 Orca 里安装</a><p>照 Orca 问的往下点：添加目录、安装、确认信任。${TURN_ON}</p><p>${whoSees(storesSome)}</p>${INSTALLING}<p class="soft">点了没有反应，是这台电脑还没有装 Orca，或者版本太旧：装好最新的再点一次。</p>`
    : `<ol>
    <li>点 Orca 左边的“插件”，再点右上角的“添加插件”，选“从 Git URL…”。</li>
    <li>贴上这个地址，点“继续”，再点“安装”：<br><span class="address">${INSTALL_FROM}</span><p>${whoSees(storesSome)}</p></li>
    <li>${asksToTrust(accountIn(INSTALL_FROM))}</li>
    <li>${TURN_ON}</li>
  </ol>${INSTALLING}<p class="soft">还没有装 Orca 的，先装最新的 Orca。发链接给你的人给了别的安装地址，就用他给的。</p>`}
  <p class="soft">已经装过的，跳过这一步。要更新就直接装在旧的上面，不要先卸载：卸载会把登录一起删掉。</p>
</section>
<section>
  <h2><span>2</span>把这一串贴进去</h2>
  <div class="copy"><input id="link" readonly aria-label="要贴进去的那一串" value="把浏览器地址栏里的整个地址复制下来"><button class="button" id="copy" type="button" hidden>复制</button></div>
  <p>打开 Orca 右侧的“团队会话”，贴进“收到的那一串”，<span class="new">填上你的名字，</span>点“加入”。</p>
  ${PASTING}
</section>
<p class="soft">这个链接只能用一次，过期了请发给你的人再生成一个。<span class="new">一个人一个，别转给别人用。</span><span class="known">谁拿到它，谁就能用你的身份登录，别转发。</span></p>`

/** @param {{ storesSome: boolean }} team */
export function page(response, team) {
  const nonce = randomBytes(16).toString('base64')
  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    // The address is the key: it is told to no other page, kept nowhere, and found by no search.
    'referrer-policy': 'no-referrer', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow',
    'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
    'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
  }).end(htmlOf(nonce, team))
}

const htmlOf = (nonce, team) => `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>团队会话</title><style nonce="${nonce}">${STYLE}</style></head>
<body class="new"><main class="gone">${OVER}</main><main class="steps">${stepsFor(team)}</main><script nonce="${nonce}">${SCRIPT}</script></body></html>
`

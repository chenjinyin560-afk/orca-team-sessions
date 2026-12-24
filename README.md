# 团队会话（Orca 插件）

> **先看清是哪一版。**
>
> | | 0.1.0（现在能装的） | 0.2.0（这里写的，还没发） |
> | --- | --- | --- |
> | 在 Orca 里贴地址 | 装到的就是它 | 发了以后才装得到 |
> | 能做什么 | 共享会话、跟着看、往里发话、复制、交给同事 | 加上飞书、技能和 MCP、知识、待办、几台电脑一起看、给 AI 用的命令 |
> | 测过没有 | 测过 | 写完了，还没有整个测过，先不要用 |
> | 说明 | [0.1.0 自己的说明](https://github.com/chenjinyin560-afk/orca-team-sessions/tree/v0.1.0#readme) | 这一页和下面几份 |
>
> 插件和服务器要用同一版，不要混着装。
>
> *In English: see [the end of this page](#in-english). Version 0.1.0 can be installed; this page describes 0.2.0, which is not released yet.*

[Orca](https://github.com/stablyai/orca) 是一个桌面软件，人在里面和 AI 编程助手（Claude Code、Codex、Gemini 等）一起干活，一个人和 AI 的一段对话叫一个会话。这个插件把一个团队的会话放到一处：同事能跟着看、往里发话、复制一份接着做，也能把做到一半的活交给别人。

## 给谁用

- **不写代码的人。** 小周做测试，电脑上没有装 Orca。他在飞书群里 @ 机器人：“导出功能一次最多多少行？”小李点一下头，小李的 AI 就在群里回答。
- **写代码的人。** 小李的 Claude 额度用完了，活只做了一半。他点“交给同事”，写一句还差什么；小王在自己的电脑上接着做，做完写一句结论交回来。
- **带团队的人。** 陈工把“写周报”这份做法定为人人都要有。每个人点一次“装上”，以后出了新版自动换。

## 能做什么

| 想做什么 | 怎么做 |
| --- | --- |
| 看同事在做什么 | 打开“会话 → 同事的”：谁的 AI 在运行、谁的在等人批准，都在最上面。点开就能跟着看 |
| 和同事一起操作 | 在他的会话里直接写一句发过去。他只让你看的，点“请他让我发话” |
| 把同事的会话接过来 | 点“复制会话”，用你自己的电脑、账号和 AI 从停下的地方接着做，他的那份不变 |
| 把活交给别人 | 点“交给同事”，这个会话也就给他看了。他接手、做完交回，你都会知道 |
| 看缺陷、改缺陷 | 打开“飞书 → 迭代”：改状态、写备注和评论，或者点“交给会话”让自己的 AI 去修 |
| 在飞书里问 AI | 建一个飞书机器人，拉进群。@ 它，就由你选的那个会话来答 |
| 一份做法大家用 | 在“技能”里装团队的技能和外部工具（MCP）。自己的可以提给管理员，由他发布 |
| 踩过的坑不再踩 | “知识”里一条一条写着什么时候、怎么做，大家的 AI 干活时会来查 |
| 什么都不想学 | 装上“团队助手”，直接跟 AI 说“今天有什么要我做的”。要发给别人的，AI 只写草稿，你点了才发 |

## 怎么连在一起

```mermaid
flowchart LR
  A["小李的电脑<br/>Orca 和插件"] <-->|"共享的会话、说的话"| S["团队服务器<br/>自己搭一台"]
  B["小王的电脑<br/>Orca 和插件"] <-->|"看、发话、复制"| S
  C["开发机（SSH、WSL）<br/>一个后台小程序"] <--> S
  S <-->|"机器人收话、回话"| F["飞书群和私聊"]
  A <-->|"用小李自己的登录看单、改单"| P["飞书项目"]
```

- 会话里的 AI 一直在主人自己的电脑上运行，用他自己的账号。只有每晚整理知识的那个 AI 在团队服务器上。
- 团队服务器存大家共享的会话，并在各台电脑之间传话。它由你们自己搭、自己管。
- 看缺陷、改缺陷用每个人自己的飞书项目登录，从他自己的电脑直接去飞书。

## 五分钟开始

下面是 0.2.0 的步骤。要用现在能装的 0.1.0，照[它自己的说明](https://github.com/chenjinyin560-afk/orca-team-sessions/tree/v0.1.0#readme)做，搭服务器时取它那一版的代码：`git clone -b v0.1.0 https://github.com/chenjinyin560-afk/orca-team-sessions.git`。

### 搭服务器的那一位（全队只要一位，做一次）

需要一台大家都连得到的机器，装好 Docker。

```bash
git clone https://github.com/chenjinyin560-afk/orca-team-sessions.git
cd orca-team-sessions
docker build -t team-sessions .
docker run -d --name team-sessions --restart unless-stopped \
  -p 127.0.0.1:7420:7420 -e BEHIND_PROXY=1 -v team-sessions:/data team-sessions
docker logs team-sessions
```

最后一条命令会打印一个邀请码。第一个用它加入的人就是管理员。

传的是完整的对话，所以对外要用 https。用 [Caddy](https://caddyserver.com) 的话，配置只有三行：

```
sessions.example.com {
  reverse_proxy 127.0.0.1:7420
}
```

然后像下面“其他人”那样装好插件，在加入的页面点“分开填”，填上 `https://sessions.example.com`、你的名字和那个邀请码，点“加入”。再点右上角的齿轮，在“设置和成员”里点“邀请同事”，把得到的链接发出去。一个链接给一个人。

不用 Docker、用 nginx、备份、更新，见[使用指南里管理员的部分](docs/使用指南-管理员.md)。

### 其他人

1. 装 Orca，1.4.291 或更新的版本。
2. 在 Orca 里打开“插件”，点“添加插件 → 从 Git URL…”，贴上 `https://github.com/chenjinyin560-afk/orca-team-sessions`，点“继续”。它会写明要装哪一版，点“安装”，确认你信得过它，**最后点“启用插件”**：装完默认是关着的。
3. 打开 Orca 右边的“团队会话”，把管理员发来的链接整个贴进第一格，填上你的名字，点“加入”。
4. 最上面有一张“先做一件”。挑一件点一下，就用起来了。

## 需要什么

| | 要求 |
| --- | --- |
| Orca | 1.4.291 或更新 |
| 团队服务器 | Docker；或者 Node 22.13 以上 |
| 通过 SSH 连的开发机、WSL（Windows 里的 Linux） | Node 18.17 以上的 18 版，或者 20.3 以上 |
| 飞书机器人 | 服务器能连外网（`open.feishu.cn`）。只支持飞书，不支持国际版 Lark |
| 每晚整理知识 | 服务器能连 Anthropic 或 OpenAI，有一份团队的 API key 或账号 |

## 隐私和安全

会话在这几种时候会存到团队服务器：你点了“共享”，你把它“交给同事”，你选它在飞书里回答，或者它在管理员指定的代码仓库里（只收 Claude 的会话，默认只有你自己能看内容，管理员看得到标题）。上传以前，你的电脑会先去掉认得出的密码和密钥，但不保证一个不漏，所以很敏感的会话不要这样做。

让同事“还能往里发话”，等于让他叫你的 AI 在你的电脑上动手。用飞书机器人时，问的、答的，还有 AI 等你批准的命令，都会经过飞书。有人离开团队以后，接手的人看得到他共享过的会话。能登录服务器那台机器的人，读得到上面所有的会话，那台机器只给信得过的人。

插件要的是 Orca 里最高一级的权限（Orca 写的是“完全访问”），装以前请看一眼它会读什么、传什么。

一条一条的说明在[常见问题：共享和隐私](docs/常见问题.md#共享和隐私)，完整的在[详细说明的第三节](docs/详细说明.md#三哪些内容会存到服务器)。

## 接着看

- [使用指南](docs/使用指南.md)：按你想做的事，一步一步写。
- [使用指南：管理员](docs/使用指南-管理员.md)：搭服务器、请人、离职、备份、更新。
- [常见问题](docs/常见问题.md)：打不开、发不出去、谁看得到，还有已经知道的不足。
- [详细说明](docs/详细说明.md)：每个细节，以及怎么参与开发。

## 用到的别人的代码

| 在哪里 | 来自 | 许可证 |
| --- | --- | --- |
| [host/vendor/claude-handoff](host/vendor/claude-handoff/README.md) | [claude-handoff](https://github.com/NeoAcar/claude-handoff)，去掉密码、转换路径 | [MIT](host/vendor/claude-handoff/LICENSE) |
| [host/vendor/orca-readers](host/vendor/orca-readers/README.md)、[host/vendor/orca](host/vendor/orca/README.md) | [Orca](https://github.com/stablyai/orca)，读各种 AI 工具的会话、交接用的句子 | [MIT](host/vendor/orca-readers/LICENSE) |
| [host/vendor/smol-toml](host/vendor/smol-toml/README.md) | [smol-toml](https://github.com/squirrelchat/smol-toml)，读配置文件 | [BSD-3-Clause](host/vendor/smol-toml/LICENSE) |
| [src/view/lib](src/view/lib/README.md) | [Preact](https://github.com/preactjs/preact) 和 [htm](https://github.com/developit/htm)，画界面 | [MIT](src/view/lib/LICENSE-preact.txt)、[Apache-2.0](src/view/lib/LICENSE-htm.txt) |
| [src/view/lib](src/view/lib/README.md) | [uqr](https://github.com/unjs/uqr)，画二维码 | [MIT](src/view/lib/LICENSE-uqr.txt) |
| [src/view/agents](src/view/agents/README.md) | [Orca](https://github.com/stablyai/orca)，各种 AI 工具的图标 | MIT |

这个项目自己的代码还没有选定许可证。

## In English

Team Sessions is a plugin for [Orca](https://github.com/stablyai/orca), a desktop app in which people run AI coding agents
such as Claude Code, Codex and Gemini. It brings a team's agent sessions into one place.

- Follow a colleague's shared session live, write into it, or copy it and go on with your own agent and account.
- Hand unfinished work to a colleague and get the result back.
- Read and change defects in Feishu Project, and let a Feishu bot answer in a group from a session of yours.
- Share skills, MCP servers and lessons learned. Administrators decide what is published.

You run the team server yourself (Docker, or Node 22.13+). Agents keep running on their owner's computer. A session is
stored there when its owner shares it, hands it over or has it answer in Feishu, and when it is a Claude session of a
repository that an administrator chose. Known secrets are removed before upload, which cannot catch every one. Orca
1.4.291 or later is needed; after installing, the plugin has to be switched on (启用插件).

The panel and the documentation are in Chinese.

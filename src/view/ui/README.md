# 公用部件

每一页都用这里的部件，不自己另写一份样子。缺什么，加在这里。样式都在 `ui.css`（类名以 `u-` 开头），颜色用 `panel.css` 里的 `--p-*`，它们跟着 Orca 走。各页自己的 css 只写这里没有的，不改 `u-` 的样子。

原则：正常的不加标签；一行只写认得出它的话；一件事一个按钮；出错写三样（发生了什么、为什么、现在能点什么）。

画的时候抛了错：每一页的上面、中间、下面，右边打开的，抽屉和对话框，各有一层接着（`../parts/safe.ts`，框架包好了，页面不用管）。只有那一块写“没画出来”和一个“重新打开”，别的照常。错误记进日志，只有错误和是哪一块。标签上的点、待办的行这种每一页都要问的小事用 `saidOr`。

## 列表（`list.ts`）

```ts
html`
  <${Group} title="web" whole="/home/li/work/web" note="work" count=${17} isFolded=${isFolded} onToggle=${fold} />
  <${Row} id=${key} isLine isOn=${key === open} title=${title} at=${ago(at, now)} open=${() => acts.openSession(key)}
    lead=${html`<${AgentLead} agent=${agent} isRunning=${isRunning} />`} menu=${menuOn({ kind: 'session', key, where: 'mine' }, state.menu)} />
  <${Further} count=${12} onPress=${more} />`
```

- `Row`：一行。`isLine` 是只有一行字的（会话）；不写就是标题最多两行，下面 `sub` 一两行灰字（群、缺陷、技能）。
  - `id` 是它打开的东西的名字（会话的 key，别的用 `keyOfBeside`）。右边关掉以后，焦点靠它回到这一行。
  - `below` 只在有问题时给：一句红字。解决它的按钮放 `acts`（最多两个），窄的时候自己掉到下一行。
  - `over` 是标题上面的一行小字，给认它不只看名字的（缺陷：单号、优先级、状态、处理人）。
  - 待办这种带一个标签和按钮的用 `isStacked`：标题独占整行，时间和 `sub` 同一行，`below`（标签）和 `acts` 在最后一行，放不下就整块换行；按下去会发出去的话放 `whole`，全文都在。
  - ⋯ 二选一：`menu` 是面板自己的右键菜单（会话用），`items` 是几项普通的菜单。
  - 会话的行前面放 `AgentLead`（`agent-lead.ts`）：哪种 AI 的标志，正在运行时外面一个圈在转。一行字的行，⋯ 只在指着它时出现，占时间的位置；不能指的屏幕上一直在。
  - `marks` 紧跟在标题后面的小图标（`Mark`，`mark.ts`）：它属于什么，点了就到那里。
  - `tags` 每一行都要说它现在怎样的（团队的会话）：几个小标签单独一行。这样的行之间没有线，⋯ 一直在：窄的时候在标签那一行的最右边，宽的时候在整行的中间。标签前面的小图用 `Tag` 的 `icon`。
  - `isNew` 有没看过的，标题前面一个蓝点。`isFaint` 不要紧的。
- `Group`：一组的头，会停在顶上。它和行是并排的，不要把一组包进一个 div。没有 `onToggle` 就只是一个标题。
- 行要放在 `.body` 里（框架给的滚动区就是），上下键、搜索框按下键进列表都现成。

## 详情（`detail.ts`）

`DetailHead`：标题两行、一行灰字（谁的、在哪）、按钮一排。主按钮用 `btn sm pri`，最多一个；⋯ 用 `MenuButton`。只有一个 ⋯、没有别的按钮时放 `more`，它在标题右边。`tag` 只在不正常时给。`back` 只在窄的时候看得到；`isDeeper` 是从另一个详情点进来的，一直看得到。

## 设置（`form.ts`）

- `Section` 一节：标题、一句说明、里面的字段。`Form` 是不分节的几个字段，抽屉里用。
- `Field` 一个字段：标签、控件、下面一句（`isWrong` 变红）。选一个东西用 `Picker`（`../parts/picker`），不用 `<select>`；和按钮排在一行时给它 `quiet`（只有字和小箭头）；几选一、每个带一句说明的用 `Choice`（`../parts/dialog`），外面包 `role="radiogroup"`。
- `OnOff` 一个开关。现在不能改就给 `why`，它会写在说明的位置。
- `Held` 一行写着现在的样子：左边图标，中间一句“关于我的缺陷 → 会话「…」，只告诉我”，右边“换”和开关。迭代的订阅、每晚整理、机器人都用它。不给 `onChange` 就是只读的，写别人订了什么。
- `SaveBar` 底部的“有改动还没保存 / 取消 / 保存”。先改后存的才用；一按就生效的（`Held`、`OnOff` 单独用时）不要它。`times` 是存过几次，加一就显示“已保存”两秒多。放在 `.pane` 的最后一个，或者抽屉的 `foot`。

## 抽屉

`Dialog`（`../parts/dialog`）加 `isDrawer`：从右边盖上来，宽 440，窄的时候占满。`sub` 是标题下面的一句，`foot` 是底部按钮，`filled` 是填了东西、误关时先问一句。确认一件事用不带 `isDrawer` 的 `Dialog`。

## 没有、正在读、出错（`states.ts`）

- `Waiting` 第一次读，还没有东西可画。读过一次以后再读，旧的留着，不要换成它。
- `Nothing` 空的：一句标题、一句话、一个按钮。
- 读一份东西用 `Reading`（`../parts/reading`）：第一次读画 `Waiting`（`rows` 是大概几行），没读到写原因和“重试”，读过了再读时旧的留着。自己画的时候没读到用 `NotRead`。
- `Problem` 没做成：`what`、`why`、里面放按钮。
- `Hint` 先知道一下再做（`tone="warn"` 是会让别人看到什么这一类）。
- `Tag` 一个词。正常的不加，只有团队的会话每一行都写（主人选的样子）。`Going` 正在做哪一步。`Saved` 单独用的“已保存”。

## 框架给的（`screens/frame.ts`、`shell/page.ts`）

- 选项卡横在整个面板上面，打开了什么都在。面板窄（不到 640）时只显示一边，再按一次当前的选项卡就回到列表。
- 宽的时候一直是左右两栏。右边还没打开东西时写一句“选一个……”，由 `definePage` 的 `unchosen(half)` 给；回答 `''` 就是这一块没有东西可打开，列表占满（飞书的“账号”）。那里要放的不只一句话时给 `unopened`（飞书的“项目”放选中的迭代），它回答 null 就还是那句话。
- 第二排的小切换写在 `halves` 里，框架画在列表上面。每一块都像单独一页时加 `isAcross: true`，它就横在两栏上面（飞书）。
- 右边打开着什么，归它所在的选项卡和那一块：切走就看不到，切回来还在，各页不用管。从待办点进来的，关掉回到待办。
- 打开一样东西用 `around.openBeside({ page, kind, id })`，关掉用 `closeBeside`。右边的头用 `BesideHead`（`shell/beside.ts`），它就是 `DetailHead`。
- 列表那一栏底部要一条一直看得到的（“改了 3 处 / 发布”、`SaveBar`），写成页面的 `Foot`，和 `Head`、`Body` 一样按哪一块画，没有就回答 null。
- 右边 `.body` 里的内容最宽 760，不用自己限。

## 搜索和小切换

搜索框用 `SearchBox`（`../parts/search-box`），第二排的小切换由框架画（`halves`），不要自己画一个。

## 看样子

在真浏览器里看过 220、320、420、760、1200 五种宽度和深浅两色。改了 `ui.css`、`panel.css` 或框架，请重看一遍。

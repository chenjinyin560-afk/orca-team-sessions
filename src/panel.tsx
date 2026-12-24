/** The 团队会话 panel in Orca's sidebar. */
import { Box, Button, Callout, IconButton, plugin, read, Row, set, Spinner, Stack, Tab, Tabs, Text, type OrcaNode, type PanelContext } from 'orca'
import { OwnList, TeamList } from './panel/lists'
import { Outcome } from './panel/parts'
import { Reader, ReaderFoot, ReaderHead } from './panel/reader'
import { SharingForm } from './panel/sharing'
import { inSettings, openPanel, openSettings, openTab, reading, refresh, sharing, status, tab } from './panel/state'
import { Join, Settings } from './panel/team'

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('changed', (change) => void refresh(change)))
  void openPanel()
}

export default function Panel() {
  const now = read(status)
  if (!now) return <Stack gap="md"><Outcome /><Spinner label="正在打开" /></Stack>
  if (!now.me) return <Join reason={now.problem} />
  const [target, session] = [read(sharing), read(reading)]
  if (target) return <Page head={<Back title={target.sharedId ? '共享设置' : '共享会话'} onPress={() => set(sharing, null)} />}><SharingForm target={target} /></Page>
  if (session) return <Page head={<ReaderHead session={session} />} foot={<ReaderFoot session={session} />}><Reader session={session} /></Page>
  if (read(inSettings)) return <Page head={<Back title={now.me.isAdmin ? '设置和成员' : '设置'} onPress={() => openTab(read(tab))} />}><Settings now={now} /></Page>
  return <Page head={<ListsHead />}>{read(tab) === 'mine' ? <OwnList /> : <TeamList />}</Page>
}

/** The head and the foot stay, what is between them scrolls. What the last action led to, and a lost connection, stay in sight. */
function Page({ head, foot, children }: { head: OrcaNode; foot?: OrcaNode; children: OrcaNode }) {
  const now = read(status)
  return (
    <Box height="100%" gap="sm">
      <Fixed>
        {head}
        {now && !now.online && <Callout tone="warning" title="连不上团队服务器，正在重试">看到的可能不是最新的。</Callout>}
        {now?.problem && <Callout tone="warning" title="这台电脑上的会话没有连上团队服务器">{now.problem}</Callout>}
        <Outcome />
      </Fixed>
      <Box grow minHeight={0} scroll="y"><Stack gap="md">{children}</Stack></Box>
      {foot && <Fixed>{foot}</Fixed>}
    </Box>
  )
}

/** As wide as what scrolls between them: a box that can scroll keeps room for its scrollbar. */
function Fixed({ children }: { children: OrcaNode }) {
  return <Box shrink={false} scroll="y" gap="sm">{children}</Box>
}

function ListsHead() {
  return (
    <Box direction="row" gap="sm">
      <Box grow>
        <Tabs label="团队会话" value={read(tab) === 'mine' ? 'mine' : 'team'} onChange={openTab}>
          <Tab value="team" label="团队" />
          <Tab value="mine" label="我的" />
        </Tabs>
      </Box>
      <IconButton icon="settings" label="设置和成员" variant="ghost" onPress={openSettings} />
    </Box>
  )
}

/** The way back is in the same place on every page under the lists. What is being done goes on, and says so when it is done. */
function Back({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Row gap="xs">
      <Button size="sm" variant="ghost" onPress={onPress}>← 返回</Button>
      <Text weight="semibold">{title}</Text>
    </Row>
  )
}

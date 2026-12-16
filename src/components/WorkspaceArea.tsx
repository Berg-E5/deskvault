import React, { useState } from 'react';
import {
  ArrowLeftRight,
  Columns,
  Command,
  Grid2x2,
  PictureInPicture2,
  Play,
  Plus,
  Radar,
  Radio,
  Rows,
  ShieldCheck,
  Square,
  Star,
  Terminal,
  TerminalSquare,
  X,
} from 'lucide-react';
import {
  AppSettings,
  CheckResult,
  LocalShellType,
  QuickConnectRequest,
  SessionEntry,
  SnippetItem,
  SplitLayout,
} from '../../shared/types';
import { ENV_COLOR_META } from '../utils/envColor';
import { ProtocolBadge } from './SidebarTree';
import { LocalShellView } from './sessions/LocalShellView';
import { RdpSessionView } from './sessions/RdpSessionView';
import { SftpSessionView } from './sessions/SftpSessionView';
import { SshSessionView } from './sessions/SshSessionView';
import { TelnetSessionView } from './sessions/TelnetSessionView';
import { VncSessionView } from './sessions/VncSessionView';
import { WebSessionView } from './sessions/WebSessionView';

export interface OpenTab {
  tabId: string;
  entryId: string;
  paneIndex: number;
  quickEntry?: SessionEntry;
  quickRequest?: QuickConnectRequest;
  localShell?: LocalShellType;
}

interface WorkspaceAreaProps {
  entries: SessionEntry[];
  snippets: SnippetItem[];
  appSettings?: AppSettings;
  tabs: OpenTab[];
  activeTabByPane: Record<number, string | null>;
  activePane: number;
  splitLayout: SplitLayout;
  checks: Record<string, CheckResult>;
  onSelectPane: (paneIndex: number) => void;
  onSelectTab: (paneIndex: number, tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onCloseOtherTabs: (paneIndex: number, keepTabId: string) => void;
  onCloseRightTabs: (paneIndex: number, fromTabId: string) => void;
  onReorderTabs: (dragTabId: string, targetTabId: string | null, targetPaneIndex: number) => void;
  onChangeSplitLayout: (layout: SplitLayout) => void;
  onMoveTabToPane: (tabId: string, paneIndex: number) => void;
  onConnectEntry: (entry: SessionEntry) => void;
  onCreateEntry: () => void;
  onSnippetsChanged: () => void;
  onSettingsUpdated?: (patch: Partial<AppSettings>) => void;
  onOpenLocalShell: (shell: LocalShellType) => void;
  onOpenPortForwards: () => void;
  onOpenBatchRunner: () => void;
  onOpenNetworkTools: () => void;
  onOpenCommandPalette: () => void;
}

function paneCountForLayout(layout: SplitLayout): number {
  switch (layout) {
    case '1x1':
      return 1;
    case '1x2':
    case '2x1':
      return 2;
    case '2x2':
      return 4;
  }
}

export const WorkspaceArea: React.FC<WorkspaceAreaProps> = ({
  entries,
  snippets,
  appSettings,
  tabs,
  activeTabByPane,
  activePane,
  splitLayout,
  checks,
  onSelectPane,
  onSelectTab,
  onCloseTab,
  onCloseOtherTabs,
  onCloseRightTabs,
  onReorderTabs,
  onChangeSplitLayout,
  onMoveTabToPane,
  onConnectEntry,
  onCreateEntry,
  onSnippetsChanged,
  onSettingsUpdated,
  onOpenLocalShell,
  onOpenPortForwards,
  onOpenBatchRunner,
  onOpenNetworkTools,
  onOpenCommandPalette,
}) => {
  const [broadcastTabIds, setBroadcastTabIds] = useState<Set<string>>(new Set());
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; tab: OpenTab; paneIdx: number; entry: SessionEntry | null } | null>(
    null,
  );
  const entryMap = new Map(entries.map((e) => [e.id, e]));
  const paneCount = paneCountForLayout(splitLayout);

  const toggleBroadcast = (tabId: string) => {
    setBroadcastTabIds((prev) => {
      const next = new Set(prev);
      if (next.has(tabId)) next.delete(tabId);
      else next.add(tabId);
      return next;
    });
  };

  const handleSshInput = (sourceTabId: string, data: string) => {
    if (broadcastTabIds.has(sourceTabId) && broadcastTabIds.size > 1) {
      const openIds = new Set(tabs.map((t) => t.tabId));
      for (const tid of broadcastTabIds) {
        if (openIds.has(tid)) {
          window.deskVault.ssh.write(tid, data).catch(() => {});
        }
      }
    } else {
      window.deskVault.ssh.write(sourceTabId, data).catch(() => {});
    }
  };

  const gridClass =
    splitLayout === '1x1'
      ? 'grid-cols-1 grid-rows-1'
      : splitLayout === '1x2'
        ? 'grid-cols-2 grid-rows-1'
        : splitLayout === '2x1'
          ? 'grid-cols-1 grid-rows-2'
          : 'grid-cols-2 grid-rows-2';

  const recentEntries = [...entries]
    .filter((e) => e.lastConnectedAt)
    .sort((a, b) => (b.lastConnectedAt || 0) - (a.lastConnectedAt || 0))
    .slice(0, 6);
  const favEntries = entries.filter((e) => e.favorite).slice(0, 6);

  const resolveTabEntry = (tab: OpenTab): SessionEntry | null => {
    return tab.quickEntry || entryMap.get(tab.entryId) || null;
  };

  const renderSessionContent = (tab: OpenTab, entry: SessionEntry | null, isVisible: boolean) => {
    if (tab.localShell) {
      return <LocalShellView tabId={tab.tabId} shellType={tab.localShell} visible={isVisible} />;
    }
    if (!entry) return null;
    switch (entry.protocol) {
      case 'rdp':
        return <RdpSessionView tabId={tab.tabId} entry={entry} visible={isVisible} quick={tab.quickRequest} />;
      case 'ssh':
        return (
          <SshSessionView
            tabId={tab.tabId}
            entry={entry}
            visible={isVisible}
            quick={tab.quickRequest}
            snippets={snippets}
            appSettings={appSettings}
            broadcastEnabled={broadcastTabIds.has(tab.tabId)}
            onToggleBroadcast={() => toggleBroadcast(tab.tabId)}
            onSendInput={handleSshInput}
            onSnippetsChanged={onSnippetsChanged}
            onSettingsUpdated={onSettingsUpdated}
          />
        );
      case 'sftp':
        return <SftpSessionView tabId={tab.tabId} entry={entry} />;
      case 'vnc':
        return <VncSessionView tabId={tab.tabId} entry={entry} quick={tab.quickRequest} />;
      case 'web':
        return <WebSessionView entry={entry} />;
      case 'telnet':
        return <TelnetSessionView tabId={tab.tabId} entry={entry} visible={isVisible} quick={tab.quickRequest} />;
    }
  };

  return (
    <main
      onClick={() => setTabMenu(null)}
      className="flex-1 flex flex-col min-w-0 h-full dark:bg-slate-950 bg-slate-100"
    >
      {/* Tools + Split Layout Bar */}
      <div className="h-9 px-3 flex items-center justify-between border-b dark:border-slate-800 border-slate-200 dark:bg-slate-900/60 bg-white text-xs shrink-0 gap-2">
        <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto">
          <div className="flex items-center gap-1 bg-slate-950/60 border dark:border-slate-800 border-slate-300 rounded px-1.5 py-0.5 shrink-0">
            <TerminalSquare className="w-3.5 h-3.5 text-sky-400" />
            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) {
                  onOpenLocalShell(e.target.value as LocalShellType);
                  e.target.value = '';
                }
              }}
              className="bg-transparent text-[11px] dark:text-slate-200 text-slate-700 focus:outline-none"
            >
              <option value="" className="bg-slate-900">本地终端...</option>
              <option value="powershell" className="bg-slate-900">PowerShell</option>
              <option value="cmd" className="bg-slate-900">CMD</option>
              <option value="wsl" className="bg-slate-900">WSL</option>
              <option value="gitbash" className="bg-slate-900">Git Bash</option>
            </select>
          </div>

          <button
            onClick={onOpenPortForwards}
            className="px-2 py-1 rounded dark:hover:bg-slate-800 hover:bg-slate-200 dark:text-slate-300 text-slate-700 flex items-center gap-1 shrink-0"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 text-sky-400" />
            <span>端口转发</span>
          </button>

          <button
            onClick={onOpenBatchRunner}
            className="px-2 py-1 rounded dark:hover:bg-slate-800 hover:bg-slate-200 dark:text-slate-300 text-slate-700 flex items-center gap-1 shrink-0"
          >
            <Terminal className="w-3.5 h-3.5 text-emerald-400" />
            <span>批量脚本</span>
          </button>

          <button
            onClick={onOpenNetworkTools}
            className="px-2 py-1 rounded dark:hover:bg-slate-800 hover:bg-slate-200 dark:text-slate-300 text-slate-700 flex items-center gap-1 shrink-0"
          >
            <Radar className="w-3.5 h-3.5 text-amber-400" />
            <span>网络工具</span>
          </button>

          <button
            onClick={onOpenCommandPalette}
            title="打开全局命令面板 (Ctrl+P)"
            className="px-2 py-1 rounded dark:hover:bg-slate-800 hover:bg-slate-200 dark:text-slate-400 text-slate-600 flex items-center gap-1 shrink-0"
          >
            <Command className="w-3 h-3" />
            <span className="text-[11px]">Ctrl+P</span>
          </button>

          {broadcastTabIds.size > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 text-[10px] flex items-center gap-1 shrink-0">
              <Radio className="w-3 h-3" /> 广播组 {broadcastTabIds.size}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <span className="text-[11px] text-slate-500 mr-1">分屏：</span>
          {(
            [
              ['1x1', '单屏', Square],
              ['1x2', '左右分屏', Columns],
              ['2x1', '上下分屏', Rows],
              ['2x2', '四宫格', Grid2x2],
            ] as const
          ).map(([layout, label, Icon]) => (
            <button
              key={layout}
              onClick={() => onChangeSplitLayout(layout)}
              title={label}
              className={`p-1.5 rounded ${
                splitLayout === layout
                  ? 'bg-sky-600/25 text-sky-400 ring-1 ring-sky-500/40'
                  : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
            </button>
          ))}
        </div>
      </div>

      {/* Empty Welcome Dashboard when no tabs open */}
      {tabs.length === 0 ? (
        <div className="flex-1 overflow-y-auto p-8 flex flex-col items-center justify-center">
          <div className="max-w-3xl w-full space-y-6">
            <div className="text-center space-y-2">
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-sky-500/15 border border-sky-500/30 mb-1">
                <ShieldCheck className="w-6 h-6 text-sky-400" />
              </div>
              <h2 className="text-lg font-bold dark:text-slate-100 text-slate-800">DeskVault 个人远程连接工作台</h2>
              <p className="text-xs text-slate-400">
                双击左侧会话或使用顶部「快速连接」栏秒连主机，支持拖拽分组、多屏弹出、跳板机隧道、双栏 SFTP 与 WebDAV 同步。
              </p>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                <button
                  onClick={onCreateEntry}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium shadow"
                >
                  <Plus className="w-3.5 h-3.5" />
                  新建连接
                </button>
                <button
                  onClick={() => onOpenLocalShell('powershell')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border dark:border-slate-700 border-slate-300 dark:hover:bg-slate-800 hover:bg-slate-200 dark:text-slate-200 text-slate-700 text-xs font-medium"
                >
                  <TerminalSquare className="w-3.5 h-3.5 text-sky-400" />
                  本地 PowerShell
                </button>
                <button
                  onClick={onOpenNetworkTools}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border dark:border-slate-700 border-slate-300 dark:hover:bg-slate-800 hover:bg-slate-200 dark:text-slate-200 text-slate-700 text-xs font-medium"
                >
                  <Radar className="w-3.5 h-3.5 text-amber-400" />
                  局域网发现
                </button>
                <button
                  onClick={onOpenCommandPalette}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border dark:border-slate-700 border-slate-300 dark:hover:bg-slate-800 hover:bg-slate-200 dark:text-slate-200 text-slate-700 text-xs font-medium"
                >
                  <Command className="w-3.5 h-3.5 text-emerald-400" />
                  命令面板 (Ctrl+P)
                </button>
              </div>
              <div className="grid grid-cols-3 gap-3 max-w-md mx-auto pt-3 text-center">
                <div className="rounded-xl border dark:border-slate-800 border-slate-200 dark:bg-slate-900/60 bg-white py-2.5">
                  <div className="text-base font-bold text-sky-400 font-mono">{entries.length}</div>
                  <div className="text-[10px] text-slate-500">已保存主机</div>
                </div>
                <div className="rounded-xl border dark:border-slate-800 border-slate-200 dark:bg-slate-900/60 bg-white py-2.5">
                  <div className="text-base font-bold text-amber-400 font-mono">{favEntries.length}</div>
                  <div className="text-[10px] text-slate-500">星标收藏</div>
                </div>
                <div className="rounded-xl border dark:border-slate-800 border-slate-200 dark:bg-slate-900/60 bg-white py-2.5">
                  <div className="text-base font-bold text-emerald-400 font-mono">{snippets.length}</div>
                  <div className="text-[10px] text-slate-500">快捷命令</div>
                </div>
              </div>
            </div>

            {(favEntries.length > 0 || recentEntries.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                {favEntries.length > 0 && (
                  <div className="rounded-xl border dark:border-slate-800 border-slate-200 dark:bg-slate-900/70 bg-white p-4">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-400 mb-3">
                      <Star className="w-3.5 h-3.5 fill-amber-400" /> 收藏会话
                    </div>
                    <div className="space-y-1.5">
                      {favEntries.map((e) => (
                        <button
                          key={e.id}
                          onClick={() => onConnectEntry(e)}
                          className="w-full px-2.5 py-2 rounded-lg dark:bg-slate-950/70 bg-slate-50 hover:bg-sky-600/15 flex items-center justify-between text-left text-xs transition-colors"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <ProtocolBadge protocol={e.protocol} />
                            <div className="truncate">
                              <div className="font-medium dark:text-slate-200 text-slate-800 truncate">{e.name}</div>
                              <div className="text-[10px] text-slate-500 uppercase">{e.protocol}</div>
                            </div>
                          </div>
                          <Play className="w-3 h-3 text-sky-400 shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {recentEntries.length > 0 && (
                  <div className="rounded-xl border dark:border-slate-800 border-slate-200 dark:bg-slate-900/70 bg-white p-4">
                    <div className="text-xs font-semibold text-sky-400 mb-3">最近连接</div>
                    <div className="space-y-1.5">
                      {recentEntries.map((e) => {
                        const chk = checks[e.id];
                        return (
                          <button
                            key={e.id}
                            onClick={() => onConnectEntry(e)}
                            className="w-full px-2.5 py-2 rounded-lg dark:bg-slate-950/70 bg-slate-50 hover:bg-sky-600/15 flex items-center justify-between text-left text-xs transition-colors"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <ProtocolBadge protocol={e.protocol} />
                              <div className="truncate">
                                <div className="font-medium dark:text-slate-200 text-slate-800 truncate">{e.name}</div>
                                <div className="text-[10px] text-slate-500 truncate">{e.url || `${e.host}:${e.port}`}</div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {chk && (
                                <span className={`text-[10px] ${chk.tcpOpen ? 'text-emerald-400' : 'text-rose-400'}`}>
                                  {chk.tcpOpen ? `${chk.tcpLatencyMs}ms` : '离线'}
                                </span>
                              )}
                              <Play className="w-3 h-3 text-sky-400" />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className={`flex-1 grid ${gridClass} gap-1 p-1 min-h-0`}>
          {Array.from({ length: paneCount }).map((_, paneIdx) => {
            const paneTabs = tabs.filter((t) => Math.min(t.paneIndex, paneCount - 1) === paneIdx);
            const activeTabId =
              activeTabByPane[paneIdx] && paneTabs.some((t) => t.tabId === activeTabByPane[paneIdx])
                ? activeTabByPane[paneIdx]
                : paneTabs[0]?.tabId || null;
            const isActivePane = activePane === paneIdx;

            return (
              <div
                key={paneIdx}
                onMouseDown={() => onSelectPane(paneIdx)}
                className={`flex flex-col min-h-0 min-w-0 rounded-lg overflow-hidden border ${
                  isActivePane && paneCount > 1
                    ? 'border-sky-500/70'
                    : 'dark:border-slate-800 border-slate-300'
                } dark:bg-slate-950 bg-white`}
              >
                {/* Pane Tab Strip (drag-and-drop & right-click menu enabled) */}
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const dragId = e.dataTransfer.getData('application/x-dv-tab');
                    if (dragId) onReorderTabs(dragId, null, paneIdx);
                  }}
                  className="h-8 flex items-center gap-0.5 px-1 border-b dark:border-slate-800 border-slate-200 dark:bg-slate-900 bg-slate-100 overflow-x-auto shrink-0"
                >
                  {paneTabs.map((tab) => {
                    const entry = resolveTabEntry(tab);
                    if (!entry && !tab.localShell) return null;
                    const active = tab.tabId === activeTabId;
                    const label = tab.localShell ? `本地 ${tab.localShell.toUpperCase()}` : entry!.name;
                    const envColor =
                      entry?.config.color && entry.config.color !== 'none'
                        ? ENV_COLOR_META[entry.config.color]
                        : null;
                    return (
                      <div
                        key={tab.tabId}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('application/x-dv-tab', tab.tabId);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const dragId = e.dataTransfer.getData('application/x-dv-tab');
                          if (dragId && dragId !== tab.tabId) {
                            onReorderTabs(dragId, tab.tabId, paneIdx);
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setTabMenu({ x: e.clientX, y: e.clientY, tab, paneIdx, entry });
                        }}
                        onClick={() => onSelectTab(paneIdx, tab.tabId)}
                        className={`group h-6 px-2 rounded flex items-center gap-1.5 text-xs cursor-pointer shrink-0 max-w-[220px] ${
                          envColor ? envColor.borderTopClass : ''
                        } ${
                          active
                            ? 'bg-sky-600/20 dark:text-sky-100 text-sky-900 ring-1 ring-sky-500/40'
                            : 'dark:text-slate-400 text-slate-600 dark:hover:bg-slate-800 hover:bg-slate-200'
                        }`}
                      >
                        {tab.localShell ? (
                          <TerminalSquare className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        ) : (
                          <ProtocolBadge protocol={entry!.protocol} />
                        )}
                        <span className="truncate">{label}</span>
                        {broadcastTabIds.has(tab.tabId) && <Radio className="w-2.5 h-2.5 text-rose-400 shrink-0" />}
                        {!tab.quickRequest && !tab.localShell && entry && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              window.deskVault.window.popout(entry.id);
                            }}
                            title="弹出到独立窗口"
                            className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-slate-700 text-slate-400"
                          >
                            <PictureInPicture2 className="w-3 h-3" />
                          </button>
                        )}
                        {paneCount > 1 && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onMoveTabToPane(tab.tabId, (paneIdx + 1) % paneCount);
                            }}
                            title="移动到下一个分屏窗格"
                            className="opacity-0 group-hover:opacity-100 text-[10px] px-1 rounded hover:bg-slate-700 text-slate-400"
                          >
                            →
                          </button>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setBroadcastTabIds((prev) => {
                              const next = new Set(prev);
                              next.delete(tab.tabId);
                              return next;
                            });
                            onCloseTab(tab.tabId);
                          }}
                          className="p-0.5 rounded hover:bg-rose-500/20 hover:text-rose-400"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                  {paneTabs.length === 0 && (
                    <span className="text-[11px] text-slate-500 px-2">
                      窗格 #{paneIdx + 1}（点击此窗格后双击左侧会话打开）
                    </span>
                  )}
                </div>

                {/* Pane Viewport */}
                <div className="flex-1 relative min-h-0">
                  {paneTabs.map((tab) => {
                    const entry = resolveTabEntry(tab);
                    if (!entry && !tab.localShell) return null;
                    const isVisible = tab.tabId === activeTabId;
                    return (
                      <div key={tab.tabId} className={isVisible ? 'h-full w-full' : 'hidden'}>
                        {renderSessionContent(tab, entry, isVisible)}
                      </div>
                    );
                  })}
                  {paneTabs.length === 0 && (
                    <div className="h-full w-full flex items-center justify-center text-xs text-slate-500">
                      空分屏窗格 #{paneIdx + 1}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {/* Tab Right-Click Context Menu */}
      {tabMenu && (
        <div
          style={{
            left: Math.min(tabMenu.x, window.innerWidth - 190),
            top: Math.min(tabMenu.y, window.innerHeight - 200),
          }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-44 rounded-lg border border-slate-700 bg-slate-900 shadow-2xl py-1 text-xs text-slate-200"
        >
          {tabMenu.entry && !tabMenu.tab.quickRequest && (
            <>
              <button
                onClick={() => {
                  onConnectEntry(tabMenu.entry!);
                  setTabMenu(null);
                }}
                className="w-full px-3 py-1.5 hover:bg-slate-800 text-left"
              >
                复制新标签连接
              </button>
              <button
                onClick={() => {
                  window.deskVault.window.popout(tabMenu.entry!.id);
                  setTabMenu(null);
                }}
                className="w-full px-3 py-1.5 hover:bg-slate-800 text-left"
              >
                独立窗口弹出
              </button>
              <div className="my-1 border-t border-slate-800" />
            </>
          )}
          <button
            onClick={() => {
              onCloseOtherTabs(tabMenu.paneIdx, tabMenu.tab.tabId);
              setTabMenu(null);
            }}
            className="w-full px-3 py-1.5 hover:bg-slate-800 text-left"
          >
            关闭其他标签
          </button>
          <button
            onClick={() => {
              onCloseRightTabs(tabMenu.paneIdx, tabMenu.tab.tabId);
              setTabMenu(null);
            }}
            className="w-full px-3 py-1.5 hover:bg-slate-800 text-left"
          >
            关闭右侧标签
          </button>
          <button
            onClick={() => {
              onCloseTab(tabMenu.tab.tabId);
              setTabMenu(null);
            }}
            className="w-full px-3 py-1.5 hover:bg-rose-600/20 text-rose-400 text-left"
          >
            关闭当前标签
          </button>
        </div>
      )}
    </main>
  );
};

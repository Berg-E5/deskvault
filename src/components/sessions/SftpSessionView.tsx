import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Columns,
  Download,
  File,
  FileEdit,
  FilePlus,
  Folder,
  FolderDown,
  FolderPlus,
  FolderUp,
  HardDrive,
  Laptop,
  Link2,
  Pencil,
  RefreshCw,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import { LocalFileEntry, SessionEntry, SftpFileEntry, TransferProgressPayload } from '../../../shared/types';
import { CodeEditorModal } from './CodeEditorModal';

interface SftpSessionViewProps {
  tabId: string;
  entry: SessionEntry;
  compact?: boolean;
  sharedConnection?: boolean;
  externalPath?: string | null;
  followTerminal?: boolean;
  onToggleFollowTerminal?: () => void;
  onCdTerminal?: (remotePath: string) => void;
  onPathChange?: (remotePath: string) => void;
}

const TEXT_FILE_RE =
  /\.(txt|md|log|conf|cnf|cfg|ini|env|json|yaml|yml|xml|toml|sh|bash|zsh|py|js|ts|tsx|jsx|css|html|sql|service|nginx|properties|csv|go|rs|java|c|cpp|h|php|rb)$/i;

function isLikelyTextFile(name: string): boolean {
  return (
    TEXT_FILE_RE.test(name) ||
    /^(Dockerfile|Makefile|hosts|passwd|fstab|crontab|authorized_keys|\.bashrc|\.zshrc|\.profile|\.env.*)$/i.test(name)
  );
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export const SftpSessionView: React.FC<SftpSessionViewProps> = ({
  tabId,
  entry,
  compact,
  sharedConnection,
  externalPath,
  followTerminal,
  onToggleFollowTerminal,
  onCdTerminal,
  onPathChange,
}) => {
  const [dualPane, setDualPane] = useState(!compact);
  const [currentPath, setCurrentPath] = useState('/');
  const [pathInput, setPathInput] = useState('/');
  const [files, setFiles] = useState<SftpFileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dragOver, setDragOver] = useState(false);

  // Local pane state
  const [localPath, setLocalPath] = useState('');
  const [localPathInput, setLocalPathInput] = useState('');
  const [localDrives, setLocalDrives] = useState<string[]>([]);
  const [localFiles, setLocalFiles] = useState<LocalFileEntry[]>([]);

  // Inline remote text editor
  const [editorState, setEditorState] = useState<{ path: string; name: string; content: string; saving: boolean } | null>(
    null,
  );
  const [transfer, setTransfer] = useState<TransferProgressPayload | null>(null);

  useEffect(() => {
    return window.deskVault.sftp.onProgress((p) => {
      if (p.tabId !== tabId) return;
      setTransfer(p);
      if (p.done) {
        window.setTimeout(() => {
          setTransfer((cur) => (cur?.transferId === p.transferId ? null : cur));
        }, 3000);
      }
    });
  }, [tabId]);

  const loadLocal = useCallback(async (dirPath?: string) => {
    try {
      const res = await window.deskVault.sftp.listLocal(dirPath);
      setLocalPath(res.currentPath);
      setLocalPathInput(res.currentPath);
      setLocalDrives(res.drives);
      setLocalFiles(res.files);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const loadDir = useCallback(
    async (targetPath: string) => {
      setLoading(true);
      setError('');
      try {
        const list = await window.deskVault.sftp.list(tabId, targetPath);
        setCurrentPath(targetPath);
        setPathInput(targetPath);
        setFiles(list);
        onPathChange?.(targetPath);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [tabId],
  );

  const initConnect = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const startPath = await window.deskVault.sftp.open(tabId, entry.id);
      await loadDir(startPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setLoading(false);
    }
  }, [tabId, entry.id, loadDir]);

  useEffect(() => {
    initConnect();
    if (!compact) loadLocal();
    return () => {
      if (!sharedConnection) {
        window.deskVault.ssh.close(tabId).catch(() => {});
      }
    };
  }, [initConnect, loadLocal, tabId, compact, sharedConnection]);

  useEffect(() => {
    if (externalPath && externalPath !== currentPath && !loading) {
      loadDir(externalPath);
    }
  }, [externalPath]);

  useEffect(() => {
    if (dualPane && !localPath) loadLocal();
  }, [dualPane, localPath, loadLocal]);

  const goUpRemote = () => {
    if (currentPath === '/' || !currentPath) return;
    const parts = currentPath.split('/').filter(Boolean);
    parts.pop();
    loadDir(parts.length ? `/${parts.join('/')}` : '/');
  };

  const goUpLocal = () => {
    if (!localPath) return;
    const normalized = localPath.replace(/[\\/]+$/, '');
    const lastSep = Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/'));
    if (lastSep <= 2 && normalized.includes(':')) {
      loadLocal(`${normalized.slice(0, 2)}\\`);
    } else if (lastSep > 0) {
      loadLocal(normalized.slice(0, lastSep));
    }
  };

  const handleUpload = async (localPaths?: string[]) => {
    try {
      setNotice('正在上传文件...');
      const res = await window.deskVault.sftp.upload(tabId, currentPath, localPaths);
      if (res.uploaded.length > 0) {
        setNotice(`已上传 ${res.uploaded.length} 个文件到 ${currentPath}`);
        await loadDir(currentPath);
      } else {
        setNotice('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setNotice('');
    }
  };

  const handleDownload = async (item: SftpFileEntry, toLocalPane = false) => {
    try {
      setNotice(`正在下载 ${item.name}...`);
      const res = await window.deskVault.sftp.download(tabId, item.path, toLocalPane && localPath ? localPath : undefined);
      setNotice(res.canceled ? '' : `已保存到 ${res.localPath}`);
      if (toLocalPane && localPath) await loadLocal(localPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setNotice('');
    }
  };

  const handleOpenTextEditor = async (item: SftpFileEntry) => {
    try {
      setNotice(`正在读取 ${item.name}...`);
      const content = await window.deskVault.sftp.readText(tabId, item.path);
      setEditorState({ path: item.path, name: item.name, content, saving: false });
      setNotice('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setNotice('');
    }
  };

  const handleSaveTextEditor = async (updatedContent: string) => {
    if (!editorState) return;
    setEditorState({ ...editorState, content: updatedContent, saving: true });
    try {
      await window.deskVault.sftp.writeText(tabId, editorState.path, updatedContent);
      setNotice(`已保存远程文件：${editorState.path}`);
      setEditorState(null);
      await loadDir(currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setEditorState((s) => (s ? { ...s, saving: false } : null));
    }
  };

  const handleUploadFolder = async (localDir?: string) => {
    try {
      const res = await window.deskVault.sftp.uploadFolder(tabId, currentPath, localDir);
      if (!res.canceled) {
        setNotice(`文件夹上传完成：共 ${res.uploadedCount} 个文件`);
        await loadDir(currentPath);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDownloadFolder = async (remoteFolder: SftpFileEntry, toLocalPane = false) => {
    try {
      const res = await window.deskVault.sftp.downloadFolder(
        tabId,
        remoteFolder.path,
        toLocalPane && localPath ? localPath : undefined,
      );
      if (!res.canceled) {
        setNotice(`文件夹下载完成：共 ${res.downloadedCount} 个文件 → ${res.localPath}`);
        if (toLocalPane && localPath) await loadLocal(localPath);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleMkdir = async () => {
    const name = window.prompt('请输入新建目录名称：');
    if (!name || !name.trim()) return;
    const cleanBase = currentPath.endsWith('/') ? currentPath.slice(0, -1) : currentPath;
    try {
      await window.deskVault.sftp.mkdir(tabId, `${cleanBase}/${name.trim()}`);
      await loadDir(currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleNewFile = async () => {
    const name = window.prompt('请输入新建文件名（如 test.conf）：');
    if (!name || !name.trim()) return;
    const cleanBase = currentPath.endsWith('/') ? currentPath.slice(0, -1) : currentPath;
    const full = `${cleanBase}/${name.trim()}`;
    try {
      await window.deskVault.sftp.writeText(tabId, full, '');
      await loadDir(currentPath);
      setEditorState({ path: full, name: name.trim(), content: '', saving: false });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRename = async (item: SftpFileEntry) => {
    const nextName = window.prompt('重命名为：', item.name);
    if (!nextName || !nextName.trim() || nextName === item.name) return;
    const cleanBase = currentPath.endsWith('/') ? currentPath.slice(0, -1) : currentPath;
    try {
      await window.deskVault.sftp.rename(tabId, item.path, `${cleanBase}/${nextName.trim()}`);
      await loadDir(currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDelete = async (item: SftpFileEntry) => {
    if (!window.confirm(`确认删除远程${item.isDirectory ? '空目录' : '文件'}「${item.name}」？`)) return;
    try {
      await window.deskVault.sftp.delete(tabId, item.path, item.isDirectory);
      await loadDir(currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const dropped = Array.from(e.dataTransfer.files)
      .map((f) => (f as File & { path?: string }).path)
      .filter((p): p is string => Boolean(p));
    if (dropped.length > 0) {
      handleUpload(dropped);
    }
  };

  return (
    <div
      className={`h-full w-full flex flex-col bg-slate-950 text-slate-100 relative ${dragOver ? 'ring-2 ring-inset ring-sky-500' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      {/* Top Status / Error Banner */}
      {(error || notice) && (
        <div
          className={`px-3 py-1.5 text-xs border-b border-slate-800 flex items-center justify-between shrink-0 ${
            error ? 'bg-rose-500/10 text-rose-300' : 'bg-sky-500/10 text-sky-300'
          }`}
        >
          <span className="truncate">{error || notice}</span>
          {error && (
            <button onClick={initConnect} className="underline ml-2 shrink-0">
              重连
            </button>
          )}
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        {/* Left Pane: Local File Browser */}
        {dualPane && !compact && (
          <div className="w-[44%] border-r border-slate-800 flex flex-col min-w-0">
            <div className="h-9 px-2 flex items-center gap-1.5 border-b border-slate-800 bg-slate-900/80 text-xs shrink-0">
              <Laptop className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span className="text-[11px] font-semibold text-slate-300 shrink-0">本地</span>
              {localDrives.length > 0 && (
                <select
                  value={localDrives.find((d) => localPath.toUpperCase().startsWith(d.toUpperCase())) || localDrives[0]}
                  onChange={(e) => loadLocal(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[11px]"
                >
                  {localDrives.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              )}
              <button onClick={goUpLocal} title="上一级" className="p-1 rounded hover:bg-slate-800 text-slate-300">
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  loadLocal(localPathInput.trim());
                }}
                className="flex-1 min-w-0"
              >
                <input
                  value={localPathInput}
                  onChange={(e) => setLocalPathInput(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-0.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
                />
              </form>
              <button onClick={() => loadLocal(localPath)} className="p-1 rounded hover:bg-slate-800 text-slate-300">
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="sticky top-0 bg-slate-900/95 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-1.5 px-2.5 font-medium">本地文件</th>
                    <th className="py-1.5 px-2 font-medium w-16 text-right">大小</th>
                    <th className="py-1.5 px-2 font-medium w-10 text-right">传</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {localFiles.map((item) => (
                    <tr
                      key={item.path}
                      onDoubleClick={() => (item.isDirectory ? loadLocal(item.path) : handleUpload([item.path]))}
                      className="hover:bg-slate-800/50 cursor-pointer group"
                    >
                      <td className="py-1.5 px-2.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {item.isDirectory ? (
                            <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          ) : (
                            <File className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          )}
                          <span className="truncate text-slate-200">{item.name}</span>
                        </div>
                      </td>
                      <td className="py-1.5 px-2 text-right text-slate-500 font-mono text-[11px]">
                        {item.isDirectory ? '-' : formatSize(item.size)}
                      </td>
                      <td className="py-1.5 px-2 text-right">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (item.isDirectory) handleUploadFolder(item.path);
                            else handleUpload([item.path]);
                          }}
                          title={item.isDirectory ? '递归上传整个文件夹到右侧远程目录' : '上传到右侧远程目录'}
                          className="p-1 rounded hover:bg-sky-600/30 text-sky-400"
                        >
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Right Pane: Remote SFTP */}
        <div className="flex-1 flex flex-col min-w-0">
          <div className="h-9 px-2.5 flex items-center gap-1.5 border-b border-slate-800 bg-slate-900/90 text-xs shrink-0">
            <HardDrive className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-[11px] font-semibold text-slate-300 shrink-0">远程</span>
            <button onClick={goUpRemote} title="上一级" className="p-1 rounded hover:bg-slate-800 text-slate-300">
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadDir(pathInput.trim() || '/');
              }}
              className="flex-1 min-w-0"
            >
              <input
                value={pathInput}
                onChange={(e) => setPathInput(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-0.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
              />
            </form>
            <button onClick={() => loadDir(currentPath)} title="刷新" className="p-1 rounded hover:bg-slate-800 text-slate-300">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button onClick={handleMkdir} title="新建文件夹" className="p-1 rounded hover:bg-slate-800 text-slate-300">
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
            <button onClick={handleNewFile} title="新建文件并在线编辑" className="p-1 rounded hover:bg-slate-800 text-slate-300">
              <FilePlus className="w-3.5 h-3.5" />
            </button>
            {onToggleFollowTerminal && (
              <button
                onClick={onToggleFollowTerminal}
                title="跟随终端 cd 目录自动切换"
                className={`px-1.5 py-0.5 rounded flex items-center gap-1 text-[11px] shrink-0 ${
                  followTerminal ? 'bg-emerald-500/20 text-emerald-300' : 'hover:bg-slate-800 text-slate-400'
                }`}
              >
                <Link2 className="w-3 h-3" />
                <span>跟随终端</span>
              </button>
            )}
            {onCdTerminal && (
              <button
                onClick={() => onCdTerminal(currentPath)}
                title="让上方 SSH 终端 cd 到当前目录"
                className="p-1 rounded hover:bg-slate-800 text-sky-300 shrink-0"
              >
                <Terminal className="w-3.5 h-3.5" />
              </button>
            )}
            {!compact && (
              <button
                onClick={() => setDualPane((v) => !v)}
                title="切换本地+远程双栏视图"
                className={`p-1 rounded ${dualPane ? 'bg-sky-600/25 text-sky-300' : 'hover:bg-slate-800 text-slate-300'}`}
              >
                <Columns className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              onClick={() => handleUploadFolder()}
              title="递归上传整个本地文件夹"
              className="p-1 rounded hover:bg-slate-800 text-emerald-400 shrink-0"
            >
              <FolderUp className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => handleUpload()}
              title="选择文件上传（也可直接拖拽文件至此）"
              className="px-2 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white flex items-center gap-1 shrink-0"
            >
              <Upload className="w-3 h-3" />
              {!compact && <span>上传</span>}
            </button>
          </div>

          <div className="flex-1 overflow-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="sticky top-0 bg-slate-900/95 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-1.5 px-3 font-medium">远程名称</th>
                  <th className="py-1.5 px-2 font-medium w-20 text-right">大小</th>
                  {!compact && <th className="py-1.5 px-2 font-medium w-14">权限</th>}
                  <th className="py-1.5 px-2 font-medium w-32 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {files.map((item) => (
                  <tr
                    key={item.path}
                    onDoubleClick={() => {
                      if (item.isDirectory) loadDir(item.path);
                      else if (isLikelyTextFile(item.name) && item.size < 1024 * 1024) handleOpenTextEditor(item);
                      else handleDownload(item, dualPane);
                    }}
                    className="hover:bg-slate-800/50 cursor-pointer group"
                  >
                    <td className="py-1.5 px-3">
                      <div className="flex items-center gap-2 min-w-0">
                        {item.isDirectory ? (
                          <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        ) : (
                          <File className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="truncate text-slate-200">{item.name}</span>
                      </div>
                    </td>
                    <td className="py-1.5 px-2 text-right text-slate-400 font-mono text-[11px]">
                      {item.isDirectory ? '-' : formatSize(item.size)}
                    </td>
                    {!compact && <td className="py-1.5 px-2 text-slate-500 font-mono text-[11px]">{item.permissions}</td>}
                    <td className="py-1.5 px-2 text-right">
                      <div className="inline-flex items-center gap-0.5 opacity-80 group-hover:opacity-100">
                        {item.isDirectory && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDownloadFolder(item, dualPane && !compact);
                            }}
                            title="递归下载整个文件夹"
                            className="p-1 rounded hover:bg-slate-700 text-sky-300"
                          >
                            <FolderDown className="w-3 h-3" />
                          </button>
                        )}
                        {!item.isDirectory && dualPane && !compact && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDownload(item, true);
                            }}
                            title="直接下载到左侧当前本地目录"
                            className="p-1 rounded hover:bg-slate-700 text-emerald-400"
                          >
                            <ArrowLeft className="w-3 h-3" />
                          </button>
                        )}
                        {!item.isDirectory && (
                          <>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenTextEditor(item);
                              }}
                              title="在线编辑文本文件"
                              className="p-1 rounded hover:bg-slate-700 text-amber-300"
                            >
                              <FileEdit className="w-3 h-3" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDownload(item, false);
                              }}
                              title="另存为..."
                              className="p-1 rounded hover:bg-slate-700 text-sky-300"
                            >
                              <Download className="w-3 h-3" />
                            </button>
                          </>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRename(item);
                          }}
                          title="重命名"
                          className="p-1 rounded hover:bg-slate-700 text-slate-300"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(item);
                          }}
                          title="删除"
                          className="p-1 rounded hover:bg-slate-700 text-rose-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!loading && files.length === 0 && (
                  <tr>
                    <td colSpan={compact ? 3 : 4} className="py-8 text-center text-slate-500">
                      空目录（可直接拖入本地文件上传）
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Live Transfer Progress Queue Bar */}
      {transfer && (
        <div className="px-3 py-1.5 border-t border-slate-800 bg-slate-900/95 text-[11px] flex items-center gap-3 shrink-0">
          <span className="font-medium text-sky-300 shrink-0">
            {transfer.direction === 'upload' ? '上传中' : '下载中'} ({transfer.completedFiles}/{transfer.totalFiles})
          </span>
          <span className="truncate text-slate-300 flex-1 font-mono">{transfer.fileName}</span>
          <div className="w-32 h-1.5 rounded-full bg-slate-800 overflow-hidden shrink-0">
            <div
              className="h-full bg-sky-500 transition-all"
              style={{
                width: `${transfer.totalBytes > 0 ? Math.min(100, Math.round((transfer.bytesTransferred / transfer.totalBytes) * 100)) : transfer.done ? 100 : 20}%`,
              }}
            />
          </div>
          <span className="font-mono text-emerald-400 shrink-0">
            {transfer.done ? '完成' : `${formatSize(transfer.speedBytesPerSec)}/s`}
          </span>
        </div>
      )}

      {/* Upgraded Syntax-Highlighted Remote Code Editor */}
      {editorState && (
        <CodeEditorModal
          remotePath={editorState.path}
          initialContent={editorState.content}
          saving={editorState.saving}
          onSave={handleSaveTextEditor}
          onClose={() => setEditorState(null)}
        />
      )}
    </div>
  );
};

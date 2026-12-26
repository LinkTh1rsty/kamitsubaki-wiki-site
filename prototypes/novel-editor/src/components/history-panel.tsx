import { useMemo, useState } from 'react';
import {
  BookmarkPlus, Check, ChevronDown, Cloud, CloudUpload, FileText, GitCompare,
  HardDrive, History, RefreshCw, RotateCcw, Trash2,
} from 'lucide-react';
import { editorHost } from '@/lib/editor-host';
import { Button } from './ui/button';
import {
  computeCompactDiff,
  snapshotReasonLabel,
  stripFrontmatterBody,
  type SnapshotReason,
  type VaultDraftRecord,
  type VaultSnapshot,
} from '@/lib/draft-vault';
import type { CloudDraftDetail, CloudDraftSummary, CloudSyncStatus } from '@/lib/cloud-sync';

type HistorySubTab = 'timeline' | 'drafts';

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 45) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  const days = Math.floor(diffSec / 86400);
  if (days < 7) return `${days} 天前`;
  return new Date(timestamp).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
}

function formatClock(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function dayGroupLabel(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOf(now) - startOf(date)) / 86_400_000);
  if (diffDays === 0) return '今天';
  if (diffDays === 1) return '昨天';
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function reasonTone(reason: SnapshotReason): 'manual' | 'major' | 'safety' | 'auto' {
  if (reason === 'manual') return 'manual';
  if (reason === 'major-edit') return 'major';
  if (reason === 'before-restore' || reason === 'before-merge' || reason === 'before-source') {
    return 'safety';
  }
  return 'auto';
}

function countBodyChars(source: string): number {
  return stripFrontmatterBody(source).replace(/\s+/g, '').length;
}

export function HistoryPanel({
  currentSource,
  currentDocKey,
  currentCloudPath,
  syncStatus,
  signedIn,
  lastSavedAt,
  lastSyncedAt,
  cloudVersion,
  conflictDraft,
  snapshots,
  localDrafts,
  cloudDrafts,
  onCreateCheckpoint,
  onSyncNow,
  onRestoreSnapshot,
  onResolveConflictUseLocal,
  onResolveConflictUseCloud,
  onOpenLocalDraft,
  onDeleteLocalDraft,
  onOpenCloudDraft,
  onDeleteCloudDraft,
  onRefreshCloudDrafts,
  loginHref,
}: {
  currentSource: string;
  currentDocKey: string;
  currentCloudPath?: string;
  syncStatus: CloudSyncStatus;
  signedIn: boolean;
  lastSavedAt: number | null;
  lastSyncedAt: number | null;
  cloudVersion: number;
  conflictDraft: CloudDraftDetail | null;
  snapshots: VaultSnapshot[];
  localDrafts: VaultDraftRecord[];
  cloudDrafts: CloudDraftSummary[];
  onCreateCheckpoint: () => void;
  onSyncNow: () => void;
  onRestoreSnapshot: (snapshot: VaultSnapshot) => void;
  onResolveConflictUseLocal: () => void;
  onResolveConflictUseCloud: () => void;
  onOpenLocalDraft: (draft: VaultDraftRecord) => void;
  onDeleteLocalDraft: (docKey: string) => void;
  onOpenCloudDraft: (draft: CloudDraftSummary) => void;
  onDeleteCloudDraft?: (draft: CloudDraftSummary) => Promise<void> | void;
  onRefreshCloudDrafts?: () => void;
  loginHref?: string;
}) {
  const [subTab, setSubTab] = useState<HistorySubTab>('timeline');
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<number | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  const currentCharCount = useMemo(() => countBodyChars(currentSource), [currentSource]);

  const selectedSnapshot = useMemo(
    () => snapshots.find((item) => item.id === selectedSnapshotId) || null,
    [snapshots, selectedSnapshotId],
  );

  const snapshotDiff = useMemo(
    () => (selectedSnapshot ? computeCompactDiff(selectedSnapshot.source, currentSource, 120) : []),
    [selectedSnapshot, currentSource],
  );

  const snapshotDiffSummary = useMemo(() => {
    let added = 0;
    let removed = 0;
    for (const line of snapshotDiff) {
      if (line.type === 'added') added++;
      else if (line.type === 'removed') removed++;
    }
    return { added, removed };
  }, [snapshotDiff]);

  const conflictDiff = useMemo(
    () => (conflictDraft ? computeCompactDiff(conflictDraft.content, currentSource, 120) : []),
    [conflictDraft, currentSource],
  );

  const groupedSnapshots = useMemo(() => {
    const groups: { label: string; items: VaultSnapshot[] }[] = [];
    for (const snap of snapshots) {
      const label = dayGroupLabel(snap.createdAt);
      const last = groups[groups.length - 1];
      if (last && last.label === label) {
        last.items.push(snap);
      } else {
        groups.push({ label, items: [snap] });
      }
    }
    return groups;
  }, [snapshots]);

  const totalDrafts = cloudDrafts.length + localDrafts.length;

  const syncMeta = useMemo(() => {
    if (syncStatus === 'conflict') {
      return {
        tone: 'error',
        title: '云端版本冲突',
        detail: '检测到另一设备更新了此草稿，请先对比确认',
      };
    }
    if (syncStatus === 'saving') {
      return {
        tone: 'syncing',
        title: '正在同步云端…',
        detail: lastSavedAt ? `本机已保存 ${formatClock(lastSavedAt)}` : '正在写入云端草稿',
      };
    }
    if (syncStatus === 'synced' && lastSyncedAt) {
      return {
        tone: 'ok',
        title: cloudVersion > 0 ? `云端已同步 · v${cloudVersion}` : '云端已同步',
        detail: `${formatClock(lastSyncedAt)} · 跨设备随时续写`,
      };
    }
    if (syncStatus === 'offline') {
      return {
        tone: 'warn',
        title: '离线本地保护',
        detail: '修改已存入本机，恢复网络后自动续传',
      };
    }
    if (signedIn) {
      return {
        tone: 'idle',
        title: cloudVersion > 0 ? `本地 + 云端 · v${cloudVersion}` : '本地 + 云端草稿',
        detail: lastSavedAt
          ? `本机保存 ${formatClock(lastSavedAt)} · 停顿自动云同步`
          : '编辑会自动保存并静默同步至云端',
      };
    }
    return {
      tone: 'idle',
      title: '本地安全草稿库',
      detail: lastSavedAt
        ? `最近保存 ${formatClock(lastSavedAt)} · 仅当前浏览器`
        : '未登录时快照与草稿仅存于本机',
    };
  }, [syncStatus, signedIn, lastSavedAt, lastSyncedAt, cloudVersion]);

  const handleConfirmDeleteLocal = (docKey: string) => {
    setConfirmDeleteKey(null);
    onDeleteLocalDraft(docKey);
  };

  const handleConfirmDeleteCloud = async (draft: CloudDraftSummary) => {
    if (!onDeleteCloudDraft) return;
    const key = `cloud:${draft.path}`;
    setDeletingKey(key);
    try {
      await onDeleteCloudDraft(draft);
    } finally {
      setDeletingKey(null);
      setConfirmDeleteKey(null);
    }
  };

  return (
    <div className="wiki-history-panel">
      {/* Compact sync & checkpoint bar */}
      <section className="wiki-sync-strip" data-tone={syncMeta.tone}>
        <div className="wiki-sync-strip-top">
          <div className="wiki-sync-status-line">
            <span className="wiki-sync-dot" aria-hidden="true" />
            <strong className="wiki-sync-title">{syncMeta.title}</strong>
          </div>
          <div className="wiki-sync-strip-actions">
            {signedIn ? (
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                disabled={syncStatus === 'saving'}
                onClick={onSyncNow}
                title="立即同步到云端"
                aria-label="立即同步到云端"
              >
                <CloudUpload className={syncStatus === 'saving' ? 'size-3.5 animate-pulse' : 'size-3.5'} />
              </Button>
            ) : loginHref ? (
              <a
                className="wiki-sync-login-link"
                href={loginHref}
                target={editorHost()?.embedded ? '_top' : undefined}
              >
                开启云同步
              </a>
            ) : null}
          </div>
        </div>
        <div className="wiki-sync-strip-bottom">
          <span className="wiki-sync-detail tabular-nums">{syncMeta.detail}</span>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="shrink-0"
            onClick={() => {
              onCreateCheckpoint();
              setSubTab('timeline');
            }}
          >
            <BookmarkPlus className="size-3.5" data-icon="inline-start" />
            拍下快照
          </Button>
        </div>
      </section>

      {/* Cloud conflict comparison (always pinned on top) */}
      {syncStatus === 'conflict' && conflictDraft ? (
        <section className="wiki-history-conflict">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-destructive">
            <GitCompare className="size-3.5" aria-hidden="true" />
            云端草稿（v{conflictDraft.version}）与当前本机版本有差异
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            不会静默覆盖任何一方。切换前系统都会自动为当前版本拍一份本地时光机备份。
          </p>
          {conflictDiff.length > 0 ? (
            <ul className="wiki-mini-diff">
              {conflictDiff.slice(0, 40).map((line, index) => (
                <li key={index} data-type={line.type}>
                  <span>{line.type === 'added' ? '+' : line.type === 'removed' ? '−' : ' '}</span>
                  <code>{line.text || ' '}</code>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="xs" onClick={onResolveConflictUseLocal}>
              <Check className="size-3" data-icon="inline-start" />
              保留本机并覆盖云端
            </Button>
            <Button type="button" size="xs" variant="outline" onClick={onResolveConflictUseCloud}>
              <RotateCcw className="size-3" data-icon="inline-start" />
              载入云端（先备份本机）
            </Button>
          </div>
        </section>
      ) : null}

      {/* Segmented switcher: Timeline vs Drafts */}
      <div className="wiki-history-tabs" role="tablist" aria-label="历史与草稿视图">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'timeline'}
          data-active={subTab === 'timeline' || undefined}
          className="wiki-history-tab"
          onClick={() => setSubTab('timeline')}
        >
          <History className="size-3.5" aria-hidden="true" />
          <span>本文时光机</span>
          <span className="wiki-history-tab-count tabular-nums">{snapshots.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'drafts'}
          data-active={subTab === 'drafts' || undefined}
          className="wiki-history-tab"
          onClick={() => setSubTab('drafts')}
        >
          <Cloud className="size-3.5" aria-hidden="true" />
          <span>全部草稿</span>
          <span className="wiki-history-tab-count tabular-nums">{totalDrafts}</span>
        </button>
      </div>

      {/* Tab 1: Vertical Time Machine */}
      {subTab === 'timeline' ? (
        <section className="wiki-tl-wrap" aria-label="本文版本时间轴">
          <ol className="wiki-tl-list">
            {/* Live HEAD node */}
            <li className="wiki-tl-item wiki-tl-item--now">
              <span className="wiki-tl-rail" aria-hidden="true">
                <span className="wiki-tl-dot wiki-tl-dot--now" />
              </span>
              <div className="wiki-tl-now-card">
                <div className="wiki-tl-now-head">
                  <strong>当前正在编辑</strong>
                  <span className="wiki-tl-live-pill">实时</span>
                </div>
                <div className="wiki-tl-meta tabular-nums">
                  <span>{currentCharCount.toLocaleString('zh-CN')} 字</span>
                  {lastSavedAt ? (
                    <>
                      <span className="wiki-tl-sep">·</span>
                      <span>更新于 {formatClock(lastSavedAt)}</span>
                    </>
                  ) : null}
                </div>
              </div>
            </li>

            {snapshots.length === 0 ? (
              <li className="wiki-tl-empty-item">
                <span className="wiki-tl-rail" aria-hidden="true">
                  <span className="wiki-tl-dot wiki-tl-dot--empty" />
                </span>
                <p className="wiki-tl-empty-text">
                  编辑后每 60 秒或大幅修改时会自动生成节点；点击上方「拍下快照」可随时记录里程碑，支持一键对比与无损回滚。
                </p>
              </li>
            ) : (
              groupedSnapshots.map((group) => (
                <li key={group.label} className="wiki-tl-group">
                  {groupedSnapshots.length > 1 || group.label !== '今天' ? (
                    <div className="wiki-tl-day-label">{group.label}</div>
                  ) : null}
                  <ol className="wiki-tl-group-list">
                    {group.items.map((snap) => {
                      const expanded = selectedSnapshotId === snap.id;
                      const tone = reasonTone(snap.reason);
                      const delta = currentCharCount - snap.charCount;
                      const sameAsCurrent = snap.source === currentSource;
                      return (
                        <li
                          key={snap.id}
                          className="wiki-tl-item"
                          data-tone={tone}
                          data-expanded={expanded || undefined}
                        >
                          <span className="wiki-tl-rail" aria-hidden="true">
                            <span className={`wiki-tl-dot wiki-tl-dot--${tone}`} />
                          </span>
                          <div className="wiki-tl-card">
                            <button
                              type="button"
                              className="wiki-tl-trigger"
                              aria-expanded={expanded}
                              onClick={() => setSelectedSnapshotId(expanded ? null : (snap.id ?? null))}
                            >
                              <div className="wiki-tl-row-top">
                                <span className="wiki-tl-label">
                                  <strong>{snapshotReasonLabel(snap.reason)}</strong>
                                  {tone === 'manual' ? <em className="wiki-tl-tag">里程碑</em> : null}
                                </span>
                                <span className="wiki-tl-time-wrap">
                                  <time
                                    className="wiki-tl-rel tabular-nums"
                                    title={new Date(snap.createdAt).toLocaleString('zh-CN')}
                                  >
                                    {formatRelativeTime(snap.createdAt)}
                                  </time>
                                  <ChevronDown className="wiki-tl-chevron size-3.5" aria-hidden="true" />
                                </span>
                              </div>
                              <div className="wiki-tl-row-bottom tabular-nums">
                                <span>{formatClock(snap.createdAt)}</span>
                                <span className="wiki-tl-sep">·</span>
                                <span>{snap.charCount.toLocaleString('zh-CN')} 字</span>
                                {sameAsCurrent ? (
                                  <span className="wiki-tl-delta" data-sign="zero">同当前</span>
                                ) : delta !== 0 ? (
                                  <span
                                    className="wiki-tl-delta"
                                    data-sign={delta > 0 ? 'pos' : 'neg'}
                                    title="当前正文相比此快照的字数变化"
                                  >
                                    当前 {delta > 0 ? `+${delta}` : delta} 字
                                  </span>
                                ) : (
                                  <span className="wiki-tl-delta" data-sign="edited">内容已变动</span>
                                )}
                              </div>
                            </button>

                            {expanded ? (
                              <div className="wiki-tl-detail">
                                {snapshotDiff.length === 0 ? (
                                  <p className="text-[11px] text-muted-foreground">
                                    与当前正在编辑的正文完全一致。
                                  </p>
                                ) : (
                                  <>
                                    <div className="wiki-tl-diff-head tabular-nums">
                                      <span>相比此快照的变动</span>
                                      <span className="wiki-tl-diff-stats">
                                        {snapshotDiffSummary.added > 0 ? (
                                          <em data-kind="add">+{snapshotDiffSummary.added}</em>
                                        ) : null}
                                        {snapshotDiffSummary.removed > 0 ? (
                                          <em data-kind="del">−{snapshotDiffSummary.removed}</em>
                                        ) : null}
                                      </span>
                                    </div>
                                    <ul className="wiki-mini-diff">
                                      {snapshotDiff.slice(0, 50).map((line, idx) => (
                                        <li key={idx} data-type={line.type}>
                                          <span>{line.type === 'added' ? '+' : line.type === 'removed' ? '−' : ' '}</span>
                                          <code>{line.text || ' '}</code>
                                        </li>
                                      ))}
                                    </ul>
                                  </>
                                )}
                                <div className="flex justify-end pt-1">
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="secondary"
                                    disabled={snapshotDiff.length === 0}
                                    onClick={() => onRestoreSnapshot(snap)}
                                  >
                                    <RotateCcw className="size-3" data-icon="inline-start" />
                                    恢复到此版本（自动备份当前）
                                  </Button>
                                </div>
                              </div>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </li>
              ))
            )}
          </ol>
        </section>
      ) : (
        /* Tab 2: Cloud & Local drafts switcher */
        <div className="wiki-drafts-view">
          <section className="wiki-history-section">
            <div className="wiki-history-section-head">
              <span className="inline-flex items-center gap-1.5">
                <Cloud className="size-3.5 text-emerald-500" aria-hidden="true" />
                云端词条草稿 ({cloudDrafts.length})
              </span>
              {signedIn && onRefreshCloudDrafts ? (
                <button
                  type="button"
                  className="wiki-history-head-btn"
                  onClick={onRefreshCloudDrafts}
                  title="刷新云端草稿列表"
                  aria-label="刷新云端草稿列表"
                >
                  <RefreshCw className="size-3" />
                </button>
              ) : null}
            </div>
            {cloudDrafts.length === 0 ? (
              <p className="wiki-draft-empty">
                {signedIn ? '暂无云端词条草稿；编辑任意词条后会自动云同步到这里。' : '登录后即可在不同设备间同步词条草稿。'}
              </p>
            ) : (
              <div className="wiki-draft-mini-list">
                {cloudDrafts.map((draft) => {
                  const isCurrent = Boolean(
                    currentCloudPath && (draft.path === currentCloudPath || draft.path === `draft:${currentDocKey}`),
                  );
                  const delKey = `cloud:${draft.path}`;
                  const confirming = confirmDeleteKey === delKey;
                  return (
                    <div key={draft.path} className="wiki-draft-mini-row" data-current={isCurrent || undefined}>
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        onClick={() => {
                          setConfirmDeleteKey(null);
                          onOpenCloudDraft(draft);
                        }}
                      >
                        <FileText className="size-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <strong className="truncate text-xs font-medium">{draft.title}</strong>
                            {isCurrent ? <em className="wiki-draft-current-pill">当前</em> : null}
                          </span>
                          <small className="block truncate text-[11px] text-muted-foreground tabular-nums">
                            v{draft.version} · {formatRelativeTime(draft.updated)}
                          </small>
                        </span>
                      </button>
                      {!isCurrent && onDeleteCloudDraft ? (
                        confirming ? (
                          <div className="wiki-draft-confirm">
                            <button
                              type="button"
                              className="wiki-draft-confirm-yes"
                              disabled={deletingKey === delKey}
                              onClick={() => void handleConfirmDeleteCloud(draft)}
                            >
                              删除
                            </button>
                            <button
                              type="button"
                              className="wiki-draft-confirm-no"
                              onClick={() => setConfirmDeleteKey(null)}
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            aria-label={`删除云端草稿 ${draft.title}`}
                            onClick={() => setConfirmDeleteKey(delKey)}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        )
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="wiki-history-section">
            <div className="wiki-history-section-head">
              <span className="inline-flex items-center gap-1.5">
                <HardDrive className="size-3.5" aria-hidden="true" />
                本机草稿箱 ({localDrafts.length})
              </span>
            </div>
            {localDrafts.length === 0 ? (
              <p className="wiki-draft-empty">当前浏览器还没有保存其他本机草稿。</p>
            ) : (
              <div className="wiki-draft-mini-list">
                {localDrafts.map((draft) => {
                  const isCurrent = draft.key === currentDocKey;
                  const delKey = `local:${draft.key}`;
                  const confirming = confirmDeleteKey === delKey;
                  return (
                    <div key={draft.key} className="wiki-draft-mini-row" data-current={isCurrent || undefined}>
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        onClick={() => {
                          setConfirmDeleteKey(null);
                          onOpenLocalDraft(draft);
                        }}
                      >
                        <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <strong className="truncate text-xs font-medium">{draft.title}</strong>
                            {isCurrent ? <em className="wiki-draft-current-pill">当前</em> : null}
                          </span>
                          <small className="block truncate text-[11px] text-muted-foreground tabular-nums">
                            {formatRelativeTime(draft.savedAt)} · {new Date(draft.savedAt).toLocaleString('zh-CN', {
                              month: 'numeric',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </small>
                        </span>
                      </button>
                      {!isCurrent ? (
                        confirming ? (
                          <div className="wiki-draft-confirm">
                            <button
                              type="button"
                              className="wiki-draft-confirm-yes"
                              onClick={() => handleConfirmDeleteLocal(draft.key)}
                            >
                              删除
                            </button>
                            <button
                              type="button"
                              className="wiki-draft-confirm-no"
                              onClick={() => setConfirmDeleteKey(null)}
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            aria-label={`删除本机草稿 ${draft.title}`}
                            onClick={() => setConfirmDeleteKey(delKey)}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        )
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

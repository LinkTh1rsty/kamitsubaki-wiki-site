import { useMemo, useState } from 'react';
import {
  BookmarkPlus, Check, Cloud, CloudUpload, FileText, GitCompare, HardDrive,
  History, RotateCcw, Trash2,
} from 'lucide-react';
import { editorHost } from '@/lib/editor-host';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import {
  computeCompactDiff,
  snapshotReasonLabel,
  type VaultDraftRecord,
  type VaultSnapshot,
} from '@/lib/draft-vault';
import type { CloudDraftDetail, CloudDraftSummary, CloudSyncStatus } from '@/lib/cloud-sync';

export function HistoryPanel({
  currentSource,
  currentDocKey,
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
  loginHref,
}: {
  currentSource: string;
  currentDocKey: string;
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
  loginHref?: string;
}) {
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<number | null>(null);

  const selectedSnapshot = useMemo(
    () => snapshots.find((item) => item.id === selectedSnapshotId) || null,
    [snapshots, selectedSnapshotId],
  );

  const snapshotDiff = useMemo(
    () => (selectedSnapshot ? computeCompactDiff(selectedSnapshot.source, currentSource, 120) : []),
    [selectedSnapshot, currentSource],
  );

  const conflictDiff = useMemo(
    () => (conflictDraft ? computeCompactDiff(conflictDraft.content, currentSource, 120) : []),
    [conflictDraft, currentSource],
  );

  return (
    <div className="wiki-history-panel">
      {/* Sync status card */}
      <section className="wiki-history-card">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium">
            <Cloud className="size-3.5 text-primary" aria-hidden="true" />
            {signedIn ? '本地 + 云端草稿双保险' : '本地安全草稿库'}
          </span>
          {cloudVersion > 0 ? (
            <Badge variant="secondary" className="tabular-nums text-[11px]">
              云端 v{cloudVersion}
            </Badge>
          ) : null}
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {syncStatus === 'synced' && lastSyncedAt
            ? `最近云同步：${new Date(lastSyncedAt).toLocaleTimeString('zh-CN')} · 换设备登录可继续编辑。`
            : syncStatus === 'conflict'
              ? '检测到另一设备更新了云端草稿，请先在下方对比并决定保留哪一版。'
              : syncStatus === 'offline'
                ? '当前离线，修改已安全写入本地浏览器存储，恢复网络后自动续传云端。'
                : signedIn
                  ? lastSavedAt
                    ? `最近本地保存：${new Date(lastSavedAt).toLocaleTimeString('zh-CN')} · 停顿 3.5 秒后自动静默同步云端。`
                    : '编辑修改会自动存入本机并同步至你的云端草稿。'
                  : '当前未登录：正文与历史快照安全保存在当前浏览器本地存储中。'}
        </p>
        <div className="flex flex-wrap gap-1.5 pt-1">
          <Button type="button" size="xs" variant="secondary" onClick={onCreateCheckpoint}>
            <BookmarkPlus className="size-3.5" data-icon="inline-start" />
            保存当前版本
          </Button>
          {signedIn ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={syncStatus === 'saving'}
              onClick={onSyncNow}
            >
              <CloudUpload className="size-3.5" data-icon="inline-start" />
              立即同步云端
            </Button>
          ) : loginHref ? (
            <Button type="button" size="xs" variant="outline" asChild>
              <a href={loginHref} target={editorHost()?.embedded ? '_top' : undefined}>登录开启云同步</a>
            </Button>
          ) : null}
        </div>
      </section>

      {/* Cloud conflict comparison */}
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
              保留当前本机并同步覆盖云端
            </Button>
            <Button type="button" size="xs" variant="outline" onClick={onResolveConflictUseCloud}>
              <RotateCcw className="size-3" data-icon="inline-start" />
              载入云端版本（先备份本机）
            </Button>
          </div>
        </section>
      ) : null}

      {/* Time Machine snapshots */}
      <section className="wiki-history-section">
        <div className="wiki-history-section-head">
          <span className="inline-flex items-center gap-1.5">
            <History className="size-3.5" aria-hidden="true" />
            本文时光机快照 ({snapshots.length})
          </span>
        </div>
        {snapshots.length === 0 ? (
          <p className="text-xs text-muted-foreground leading-relaxed">
            开始编辑后，系统会每隔 60 秒或大幅改写时自动留下安全快照；随时可对比差异并无损回滚。
          </p>
        ) : (
          <div className="wiki-snapshot-list">
            {snapshots.map((snap) => {
              const expanded = selectedSnapshotId === snap.id;
              return (
                <div key={snap.id} className="wiki-snapshot-item" data-expanded={expanded || undefined}>
                  <button
                    type="button"
                    className="wiki-snapshot-row"
                    onClick={() => setSelectedSnapshotId(expanded ? null : (snap.id ?? null))}
                  >
                    <span className="min-w-0 flex-1 text-left">
                      <strong className="block truncate text-xs font-medium">
                        {snapshotReasonLabel(snap.reason)}
                      </strong>
                      <small className="block text-[11px] text-muted-foreground tabular-nums">
                        {new Date(snap.createdAt).toLocaleString('zh-CN', {
                          month: 'numeric',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}{' '}
                        · {snap.charCount} 字
                      </small>
                    </span>
                  </button>
                  {expanded ? (
                    <div className="wiki-snapshot-detail">
                      {snapshotDiff.length === 0 ? (
                        <p className="text-[11px] text-muted-foreground">与当前正在编辑的正文完全一致。</p>
                      ) : (
                        <>
                          <p className="text-[11px] text-muted-foreground">
                            相比此快照的当前变动（绿色为新增，红色为删除）：
                          </p>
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
                          恢复到此快照（自动备份当前）
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Cloud & Local drafts switcher */}
      {cloudDrafts.length > 0 ? (
        <section className="wiki-history-section">
          <div className="wiki-history-section-head">
            <span className="inline-flex items-center gap-1.5">
              <Cloud className="size-3.5 text-emerald-500" aria-hidden="true" />
              全部云端词条草稿 ({cloudDrafts.length})
            </span>
          </div>
          <div className="wiki-draft-mini-list">
            {cloudDrafts.map((draft) => (
              <button
                key={draft.path}
                type="button"
                className="wiki-draft-mini-row"
                onClick={() => onOpenCloudDraft(draft)}
              >
                <FileText className="size-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
                <span className="min-w-0 flex-1 text-left">
                  <strong className="block truncate text-xs font-medium">{draft.title}</strong>
                  <small className="block truncate text-[11px] text-muted-foreground tabular-nums">
                    v{draft.version} · {new Date(draft.updated).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </small>
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {localDrafts.length > 0 ? (
        <section className="wiki-history-section">
          <div className="wiki-history-section-head">
            <span className="inline-flex items-center gap-1.5">
              <HardDrive className="size-3.5" aria-hidden="true" />
              本机草稿箱 ({localDrafts.length})
            </span>
          </div>
          <div className="wiki-draft-mini-list">
            {localDrafts.map((draft) => {
              const isCurrent = draft.key === currentDocKey;
              return (
                <div key={draft.key} className="wiki-draft-mini-row" data-current={isCurrent || undefined}>
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    onClick={() => onOpenLocalDraft(draft)}
                  >
                    <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate text-xs font-medium">
                        {draft.title}
                        {isCurrent ? ' · 当前' : ''}
                      </strong>
                      <small className="block truncate text-[11px] text-muted-foreground tabular-nums">
                        {new Date(draft.savedAt).toLocaleString('zh-CN', {
                          month: 'numeric',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </small>
                    </span>
                  </button>
                  {!isCurrent ? (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`删除本机草稿 ${draft.title}`}
                      onClick={() => onDeleteLocalDraft(draft.key)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { AlertCircle, Check, Cloud, CloudOff, GitCompare, HardDrive, Loader2 } from 'lucide-react';
import type { CloudSyncStatus } from '@/lib/cloud-sync';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';

function formatRelativeTime(timestamp: number | null, now: number): string {
  if (!timestamp) return '';
  const diffSec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSec < 10) return '刚刚';
  if (diffSec < 60) return `${diffSec} 秒前`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  return new Date(timestamp).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
}

export function SyncStatusPill({
  syncStatus,
  lastSavedAt,
  lastSyncedAt,
  storageError,
  snapshotCount,
  onClick,
}: {
  syncStatus: CloudSyncStatus;
  lastSavedAt: number | null;
  lastSyncedAt: number | null;
  storageError?: string;
  snapshotCount: number;
  onClick: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  let tone: 'ok' | 'working' | 'muted' | 'warn' | 'error' = 'muted';
  let label = '已就绪';
  let detail = '点击查看本地时光机快照与云端草稿记录';
  let icon = <Check className="size-3" aria-hidden="true" />;

  if (storageError) {
    tone = 'error';
    label = '保存异常';
    detail = storageError;
    icon = <AlertCircle className="size-3" aria-hidden="true" />;
  } else if (syncStatus === 'conflict') {
    tone = 'error';
    label = '云端有新版本';
    detail = '另一设备或标签页更新了草稿，点击展开安全对比与合并';
    icon = <GitCompare className="size-3" aria-hidden="true" />;
  } else if (syncStatus === 'saving') {
    tone = 'working';
    label = '正在同步…';
    detail = '正在将修改安全写入本机金库与云端草稿';
    icon = <Loader2 className="size-3 animate-spin" aria-hidden="true" />;
  } else if (syncStatus === 'synced') {
    tone = 'ok';
    const rel = formatRelativeTime(lastSyncedAt || lastSavedAt, now);
    label = rel ? `已同步云端 · ${rel}` : '已同步云端';
    detail = `已自动保存至本机与云端（时光机共 ${snapshotCount} 份快照），点击回溯历史`;
    icon = <Cloud className="size-3" aria-hidden="true" />;
  } else if (syncStatus === 'offline') {
    tone = 'warn';
    const rel = formatRelativeTime(lastSavedAt, now);
    label = rel ? `离线暂存本机 · ${rel}` : '离线暂存本机';
    detail = '当前离线或网络波动，正文已安全存于本机金库，恢复网络后自动续传';
    icon = <CloudOff className="size-3" aria-hidden="true" />;
  } else if (syncStatus === 'error') {
    tone = 'warn';
    label = '仅存本机（同步待重试）';
    detail = '云端同步暂时失败，本机已安全保留最新内容与快照，点击立即重试';
    icon = <HardDrive className="size-3" aria-hidden="true" />;
  } else if (syncStatus === 'local-only') {
    tone = 'muted';
    const rel = formatRelativeTime(lastSavedAt, now);
    label = rel ? `已存本机 · ${rel}` : '已存本机';
    detail = `已保存在当前浏览器安全金库（${snapshotCount} 份时光机快照）；登录账号即可开启跨设备云端自动同步`;
    icon = <HardDrive className="size-3" aria-hidden="true" />;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="wiki-sync-pill"
          data-tone={tone}
          onClick={onClick}
          role="status"
          aria-live="polite"
        >
          <span className="wiki-sync-dot" aria-hidden="true" />
          {icon}
          <span className="wiki-sync-label">{label}</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="start" className="max-w-72 leading-relaxed">
        {detail}
      </TooltipContent>
    </Tooltip>
  );
}

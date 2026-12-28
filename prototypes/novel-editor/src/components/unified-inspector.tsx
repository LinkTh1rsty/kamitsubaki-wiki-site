import type { Editor } from '@tiptap/core';
import { Clock, Images, Languages, PanelRightClose, SlidersHorizontal } from 'lucide-react';
import { Button } from './ui/button';
import { PropertiesPanel } from './properties-panel';
import { MediaPanelContent } from './media-drawer';
import { HistoryPanel } from './history-panel';
import { TranslationReferencePanel } from './translation-reference-panel';
import { translationReferenceTargets } from '../../../../src/lib/editorTranslationReference.mjs';
import type { WikiMetadata } from '@/lib/wiki-document';
import type { VaultDraftRecord, VaultSnapshot } from '@/lib/draft-vault';
import type { CloudDraftDetail, CloudDraftSummary, CloudSyncStatus } from '@/lib/cloud-sync';

export type InspectorTab = 'properties' | 'media' | 'history' | 'reference';

/**
 * Right-hand Studio Inspector Panel.
 * Dedicated to document metadata, media assets & rights, Time Machine / cloud sync history,
 * and (for published multi-locale entries) side-by-side translation reference.
 */
export function UnifiedInspector({
  activeTab,
  onTabChange,
  onClose,
  editor,
  metadata,
  onMetadataChange,
  locked,
  pending,
  onNavigate,
  mediaCount,
  mediaWarn,
  mediaFocusUrl,
  currentSource,
  currentDocKey,
  currentPath,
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
  onOpenLocalePath,
  loginHref,
  recordRevisionKey,
  focusField,
  documentImages,
}: {
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  onClose: () => void;
  editor: Editor | null;
  metadata: WikiMetadata;
  onMetadataChange: (next: WikiMetadata) => void;
  locked: boolean;
  pending: boolean;
  onNavigate: (position: number) => void;
  mediaCount: number;
  mediaWarn: boolean;
  mediaFocusUrl: string;
  currentSource: string;
  currentDocKey: string;
  currentPath: string;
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
  onOpenLocalePath?: (path: string) => void;
  loginHref?: string;
  recordRevisionKey: string;
  focusField?: { field: string; seq: number } | null;
  documentImages?: { url: string; label: string }[];
}) {
  const hasTranslationRef = translationReferenceTargets(currentPath).length > 0;
  const resolvedTab: InspectorTab =
    activeTab === 'reference' && !hasTranslationRef ? 'properties' : activeTab;

  const tabs: {
    id: InspectorTab;
    label: string;
    icon: React.ReactNode;
    badge?: string | number;
    alert?: boolean;
  }[] = [
    { id: 'properties', label: '属性', icon: <SlidersHorizontal className="size-3.5" aria-hidden="true" /> },
    {
      id: 'media',
      label: '配图',
      icon: <Images className="size-3.5" aria-hidden="true" />,
      badge: mediaCount > 0 ? mediaCount : undefined,
      alert: mediaWarn,
    },
    {
      id: 'history',
      label: '历史',
      icon: <Clock className="size-3.5" aria-hidden="true" />,
      badge: snapshots.length > 0 ? snapshots.length : undefined,
      alert: syncStatus === 'conflict',
    },
    ...(hasTranslationRef
      ? [{ id: 'reference' as const, label: '对照', icon: <Languages className="size-3.5" aria-hidden="true" /> }]
      : []),
  ];

  return (
    <aside className="wiki-unified-inspector" aria-label="右侧写作检查器">
      <div className="wiki-inspector-bar">
        <div className="wiki-inspector-tabs" role="tablist" aria-label="检查器分区">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={resolvedTab === tab.id}
              data-active={resolvedTab === tab.id || undefined}
              className="wiki-inspector-tab"
              onClick={() => onTabChange(tab.id)}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.badge !== undefined ? <span className="wiki-inspector-count">{tab.badge}</span> : null}
              {tab.alert ? <span className="wiki-inspector-alert-dot" aria-hidden="true" /> : null}
            </button>
          ))}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="收起右侧检查器"
          title="收起右侧检查器"
          onClick={onClose}
        >
          <PanelRightClose className="size-3.5" />
        </Button>
      </div>

      <div className="wiki-inspector-body">
        {resolvedTab === 'properties' ? (
          <PropertiesPanel
            key={recordRevisionKey}
            metadata={metadata}
            onChange={onMetadataChange}
            pending={pending}
            locked={locked}
            embeddedInInspector
            focusField={focusField}
            documentImages={documentImages}
          />
        ) : null}

        {resolvedTab === 'media' ? (
          <MediaPanelContent
            active={resolvedTab === 'media'}
            editor={editor}
            metadata={metadata}
            focusUrl={mediaFocusUrl}
            onNavigate={onNavigate}
          />
        ) : null}

        {resolvedTab === 'history' ? (
          <HistoryPanel
            currentSource={currentSource}
            currentDocKey={currentDocKey}
            currentCloudPath={currentCloudPath}
            syncStatus={syncStatus}
            signedIn={signedIn}
            lastSavedAt={lastSavedAt}
            lastSyncedAt={lastSyncedAt}
            cloudVersion={cloudVersion}
            conflictDraft={conflictDraft}
            snapshots={snapshots}
            localDrafts={localDrafts}
            cloudDrafts={cloudDrafts}
            onCreateCheckpoint={onCreateCheckpoint}
            onSyncNow={onSyncNow}
            onRestoreSnapshot={onRestoreSnapshot}
            onResolveConflictUseLocal={onResolveConflictUseLocal}
            onResolveConflictUseCloud={onResolveConflictUseCloud}
            onOpenLocalDraft={onOpenLocalDraft}
            onDeleteLocalDraft={onDeleteLocalDraft}
            onOpenCloudDraft={onOpenCloudDraft}
            onDeleteCloudDraft={onDeleteCloudDraft}
            onRefreshCloudDrafts={onRefreshCloudDrafts}
            loginHref={loginHref}
          />
        ) : null}

        {resolvedTab === 'reference' ? (
          <TranslationReferencePanel
            currentPath={currentPath}
            expectedEntityId={metadata.id ? String(metadata.id) : undefined}
            onOpenLocalePath={onOpenLocalePath}
          />
        ) : null}
      </div>
    </aside>
  );
}

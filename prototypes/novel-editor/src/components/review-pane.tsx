import {HelpTip} from './help-tip';
import {workbenchText as t} from '@/lib/workbench-copy';
import {editorHost, localEditorHost, previewAssetUrl} from '@/lib/editor-host';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Cloud, ExternalLink, Loader2, RefreshCw, Send, XCircle, Clock, CopyCheck, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Button } from './ui/button';
import { Alert, AlertDescription } from './ui/alert';
import { Badge } from './ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from './ui/tabs';
import { FieldGroup } from './ui/field';
import { TextField } from './form-fields';
import { MediaRightsFields } from './media-rights-fields';
import { LocalReviewService, buildEntryMediaRef, type ReviewSnapshot, type ReviewState, type ReviewSubmission } from '@/lib/review-service';
import { isPrivateEntryAssetUrl, type ReviewAttachment } from '@/lib/review-attachments';
import type { ArticleImage } from '@/lib/article-document';
import { diffLines, submissionLabels } from '../../../../src/lib/editorPrDemo.mjs';
import { importMarkdown } from '../../../../src/lib/visualEditor.mjs';
import {
  formatMissingMediaFields,
  loadLastMediaRights,
  missingMediaRefFields,
  rememberLastMediaRights,
} from '../../../../src/lib/mediaRightsPresets.mjs';
import { ReviewConflictPanel } from './review-conflict';
import type { ReviewResolution } from '@/lib/review-service';
import { PreviewPane } from './reader-preview';
import { CatalogContext } from './entity-picker';
import { metadataChanges } from '@/lib/metadata-changes';

function ChangePreview({ before, after }: { before: string; after: string }) {
  const { entries, locale } = useContext(CatalogContext);
  const changes = useMemo(() => {
    try {
      const a = before ? importMarkdown(before, 'projects') as any : { meta: {}, originalBody: '' };
      const b = importMarkdown(after, 'projects') as any;
      const fields = metadataChanges(a.meta, b.meta, id => (entries.find(entry => entry.id === id && entry.locale === locale) || entries.find(entry => entry.id === id))?.title);
      return { a, b, fields, lines: diffLines(a.originalBody, b.originalBody) };
    } catch { return null; }
  }, [before, after, entries, locale]);
  const [expanded, setExpanded] = useState(false);
  const [effectOpen, setEffectOpen] = useState(false);
  if (!changes) return <p>{t("无法自动整理差异，请返回正文检查内容。")}</p>;
  if (!changes.fields.length && !changes.lines.length) return <p className="wiki-review-empty">{t("与比较版本的内容相同，尚无新的修改。")}</p>;
  return <div className="wiki-review-changes">
    {changes.fields.length ? <section><h3>{t("词条属性 ·")}{changes.fields.length} {t("项调整")}</h3><dl>{changes.fields.map(field => <div key={field.key}><dt>{field.label}</dt><dd><del>{field.before}</del><span aria-hidden="true"> → </span><ins>{field.after}</ins></dd></div>)}</dl></section> : null}
    {changes.lines.length ? <section><h3>{t("正文 ·")}{changes.lines.filter(line => line.type === 'added').length} {t("行新增，")}{changes.lines.filter(line => line.type === 'removed').length} {t("行移除")}</h3><details className="wiki-review-effect" onToggle={event => setEffectOpen(event.currentTarget.open)}><summary>{t("查看修改后的阅读效果")}</summary>{effectOpen ? <PreviewPane source={after} title={t("修改后的正文")} compact /> : null}</details><details className="wiki-review-raw"><summary>{t("查看 Markdown 差异（可选）")}</summary><p className="wiki-review-help">{t("红色为移除，绿色为新增。保留的原文不会重复列出。")}</p><ol className="wiki-review-lines">{(expanded ? changes.lines : changes.lines.slice(0, 12)).map((line, index) => <li key={index} data-change={line.type}><span className="wiki-review-line-mark" aria-label={line.type === 'added' ? t("新增") : t("移除")}>{line.type === 'added' ? '+' : '−'}</span><span>{line.text || '（空行）'}</span></li>)}</ol>{changes.lines.length > 12 ? <Button variant="ghost" onClick={() => setExpanded(!expanded)}>{expanded ? t("收起正文差异") : `查看全部 ${changes.lines.length} 行差异`}</Button> : null}</details></section> : null}
  </div>;
}

function isModernEntryAttachment(asset: ReviewAttachment): boolean {
  return Boolean(
    isPrivateEntryAssetUrl(asset.url) ||
    asset.staged?.storage === 'r2' ||
    asset.gallery?.galleryId ||
    (!localEditorHost() && asset.url.startsWith('/images/novel-prototype/')),
  );
}

function defaultEntryNote(asset: ReviewAttachment): ArticleImage {
  const built = buildEntryMediaRef(asset);
  if (built) return built;
  return {
    alt: asset.alt || '',
    caption: '',
    author: '',
    sourceTitle: '',
    sourceUrl: /^https?:\/\//.test(asset.source || '') ? asset.source : '',
    rightsBasis: '',
    rightsEvidence: '',
    syncToGallery: false,
  };
}

export default function ReviewPane({ snapshot, initialTab = 'check', initialSubmissionId, onBack, onRestore, onSubmitted, onReconcile }: { snapshot: ReviewSnapshot; initialTab?: 'check' | 'records'; initialSubmissionId?: string; onBack: () => void; onRestore: (source: string, base: string | undefined) => void; onSubmitted: (result: ReviewSubmission) => void; onReconcile: (source: string, base: string, resolution: ReviewResolution) => void }) {
  const [service] = useState(() => new LocalReviewService());
  const [state, setState] = useState<ReviewState | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const mounted = useRef(true);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const [summary, setSummary] = useState('');
  const [source, setSource] = useState('');
  const [imageSources, setImageSources] = useState<Record<string, string>>({});
  const [entryMediaNotes, setEntryMediaNotes] = useState<Record<string, ArticleImage>>({});
  const [tab, setTab] = useState<string>(initialTab);
  const [item, setItem] = useState<ReviewSubmission | null>(null);
  const [withdrawConfirm, setWithdrawConfirm] = useState(false);
  const [restoreConfirm, setRestoreConfirm] = useState(false);

  const modernAttachments = useMemo(
    () => (snapshot.attachments || []).filter(isModernEntryAttachment),
    [snapshot.attachments],
  );
  const legacyAttachments = useMemo(
    () => (snapshot.attachments || []).filter(asset => !isModernEntryAttachment(asset)),
    [snapshot.attachments],
  );

  useEffect(() => {
    if (!state) return;
    const notes = service.notes(state.account.id, snapshot.path);
    setSummary(notes.summary);
    setSource(notes.source);
    setImageSources(notes.imageSources || {});
    const merged: Record<string, ArticleImage> = {};
    for (const asset of modernAttachments) {
      const base = defaultEntryNote(asset);
      const saved = notes.entryMediaNotes?.[asset.url];
      merged[asset.url] = saved
        ? {
            ...base,
            ...saved,
            alt: saved.alt || base.alt,
            author: saved.author || base.author,
            sourceTitle: saved.sourceTitle || base.sourceTitle,
            sourceUrl: saved.sourceUrl || base.sourceUrl,
            rightsBasis: saved.rightsBasis || base.rightsBasis,
            rightsEvidence: saved.rightsEvidence || base.rightsEvidence,
            syncToGallery: saved.syncToGallery ?? base.syncToGallery ?? false,
          }
        : base;
    }
    setEntryMediaNotes(merged);
  }, [state?.account.id, snapshot.path, service, modernAttachments]);

  const updateNotes = (
    nextSummary: string,
    nextSource: string,
    nextImages = imageSources,
    nextEntryMedia = entryMediaNotes,
  ) => {
    setSummary(nextSummary);
    setSource(nextSource);
    if (!state) return;
    try {
      service.saveNotes(state.account.id, snapshot.path, {
        summary: nextSummary,
        source: nextSource,
        imageSources: nextImages,
        entryMediaNotes: nextEntryMedia,
      });
    } catch (error: any) {
      setError(error.message);
    }
  };

  const updateEntryMediaNote = (url: string, nextNote: ArticleImage) => {
    const next = { ...entryMediaNotes, [url]: nextNote };
    setEntryMediaNotes(next);
    updateNotes(summary, source, imageSources, next);
  };

  const scopeKey = `entry-review:${snapshot.path}`;
  const missingMediaReport = useMemo(() => {
    const issues: { index: number; url: string; labels: string[] }[] = [];
    modernAttachments.forEach((asset, index) => {
      const note = entryMediaNotes[asset.url] || defaultEntryNote(asset);
      const missing = missingMediaRefFields(note, { locale: editorHost()?.locale || 'zh' });
      if (missing.length) {
        issues.push({
          index: index + 1,
          url: asset.url,
          labels: formatMissingMediaFields(missing, editorHost()?.locale || 'zh'),
        });
      }
    });
    return issues;
  }, [modernAttachments, entryMediaNotes]);

  const applyRightsToIncomplete = () => {
    let template = loadLastMediaRights(scopeKey);
    if (!template) {
      for (const asset of modernAttachments) {
        if (asset.gallery?.galleryId) continue;
        const note = entryMediaNotes[asset.url];
        if (note && note.author && note.sourceTitle && note.rightsBasis) {
          template = note;
          break;
        }
      }
    }
    if (!template) {
      setError('请先为任意一张新图片填写作者、来源和使用依据，即可一键批量应用到其余未填图片。');
      return;
    }
    const next = { ...entryMediaNotes };
    let count = 0;
    for (const asset of modernAttachments) {
      if (asset.gallery?.galleryId) continue;
      const current = next[asset.url] || defaultEntryNote(asset);
      if (missingMediaRefFields(current).length > 0) {
        next[asset.url] = {
          ...current,
          author: current.author || template.author || '',
          sourceTitle: current.sourceTitle || template.sourceTitle || '',
          sourceUrl: current.sourceUrl || template.sourceUrl || '',
          rightsBasis: current.rightsBasis || template.rightsBasis || '',
          rightsEvidence: current.rightsEvidence || template.rightsEvidence || '',
        };
        count += 1;
      }
    }
    if (count > 0) {
      rememberLastMediaRights(scopeKey, template);
      setEntryMediaNotes(next);
      updateNotes(summary, source, imageSources, next);
      setError('');
      setMessage(`已将来源信息一键批量填充到 ${count} 张待补配图。`);
    }
  };

  const snapshotIdentity = `${snapshot.path}|${snapshot.create ? '1' : '0'}|${snapshot.resolution?.submissionId || ''}|${snapshot.resolution?.currentSha || ''}`;
  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    setLoading(true);
    service.load(snapshotRef.current, controller.signal).then(async result => {
      if (controller.signal.aborted) return;
      setState(result);
      setError('');
      if (result.recovered) {
        setItem(result.recovered);
        setTab('records');
        setMessage(t('已恢复上次提交结果，内容已保存到投稿记录。'));
        onSubmitted(result.recovered);
      } else if (initialSubmissionId) {
        try {
          const detail = await service.detail(result.account, initialSubmissionId);
          if (!controller.signal.aborted) {
            setItem(detail);
            setTab('records');
          }
        } catch {
          if (!controller.signal.aborted && initialTab === 'records') setTab('records');
        }
      }
    }).catch(error => { if (error.name !== 'AbortError') setError(error.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { mounted.current = false; controller.abort(); };
  }, [snapshotIdentity, initialSubmissionId, service]);
  async function action(fn: () => Promise<void>) {
    if (locked.current) return; locked.current = true; setBusy(true); setError(''); setMessage('');
    try { await fn(); } catch (error: any) { if (mounted.current) { setError(error.message); setState(current => current ? { ...current, pending: service.pending(current.account.id, snapshot.path) } : current); } }
    finally { locked.current = false; if (mounted.current) setBusy(false); }
  }
  const reconnect = () => action(async () => { const selected=item||state?.selected;const refreshed=state&&selected?await service.refresh(state.account,selected.id):null;const next = await service.load(snapshot); if (mounted.current) { setState(next); setItem(next.recovered || refreshed || null); if (next.recovered) { setTab('records'); onSubmitted(next.recovered); } setMessage(next.recovered ? t("已恢复上次提交结果，之后新增的本地修改也会保留。") : t("已重新连接，请检查当前版本后继续。")); } });
  const receipt = (result: ReviewSubmission) => { if (!mounted.current) return; setState(current => current ? { ...current, selected: result, pending: null, page: { ...current.page, submissions: [result, ...current.page.submissions.filter(entry => entry.id !== result.id)] } } : current); setItem(result); setTab('records'); setMessage(t('已提交审核，内容已保存。审核通过和网站上线会分别显示结果。')); onSubmitted(result); };
  const updateRecord = (result: ReviewSubmission) => {
    if (!mounted.current) return;
    setItem(result);
    setState(current => current ? { ...current, selected: current.selected?.id === result.id ? ['open', 'changes'].includes(result.status) ? result : null : current.selected, page: { ...current.page, submissions: current.page.submissions.map(entry => entry.id === result.id ? result : entry) } } : current);
  };
  const labels = submissionLabels as Record<string, string>;
  const current = item || state?.selected;
  const hasLocalImages = snapshot.attachments?.some(asset => asset.url.startsWith('/images/novel-prototype/'));
  const canSubmit = state && !state.conflict && !state.pending && (!state.selected || state.selected.sync !== 'pending') && (Boolean(snapshot.resolution?.submissionId) || snapshot.content !== (state.selected?.content || state.base.content));
  return <section className="wiki-review-pane" aria-label={t("修改检查与投稿")}>
    <header className="wiki-review-heading"><div><Button variant="ghost" onClick={onBack} disabled={busy}><ArrowLeft />{t("返回正文")}</Button><h2>{t("修改检查与投稿")}<HelpTip label="审核与上线" text="提交后会创建纯 Markdown GitHub PR，新图片私有暂存在 R2，待维护者审核配图后自动公开并回写正式链接至 PR。"/></h2><p>{t("先检查内容与随稿配图版权，再填写修改说明。你的正文始终有本地草稿。")}</p></div><Badge variant="secondary">{localEditorHost()?t("本地测试"):t("账号投稿")}</Badge></header>
    {localEditorHost()?<p className="wiki-review-local-note">{t("此原型使用本机测试账号和审核服务，提交不会写入线上仓库。")}</p>:null}
    {loading && !state ? <p role="status" className="wiki-review-loading"><Loader2 className="animate-spin" />{t("正在连接投稿服务…")}</p> : null}
    {error && !state ? <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert> : null}
    {!loading && !state ? <Button variant="outline" disabled={busy} onClick={reconnect}><RefreshCw />{t("重新连接")}</Button> : null}
    {state ? <><div className="wiki-review-account"><span>{state.account.name}</span><span role="status" className="wiki-review-inline-status" aria-live="polite" data-error={Boolean(error)}>{error?<span role="alert">{error}</span>:busy||loading?<><Loader2 className="animate-spin"/>{t("正在处理…")}</>:message?<><Check/>{message}</>:null}</span><Button variant="ghost" disabled={busy} onClick={reconnect}><RefreshCw />{t("刷新状态")}</Button></div>
    {state.pending ? <Alert><AlertDescription><p>{t("上次提交的结果还未确认。重试会继续同一次提交，避免产生重复投稿。")}</p><Button variant="outline" disabled={busy} onClick={() => action(async () => receipt(await service.retryPending(state)))}>{t("重试上次提交")}</Button></AlertDescription></Alert> : null}
    <Tabs value={tab} onValueChange={setTab}><TabsList className="wiki-review-tabs"><TabsTrigger value="check">{t("检查修改")}</TabsTrigger><TabsTrigger value="records">{t("草稿与投稿记录")}</TabsTrigger></TabsList>
      <TabsContent value="check">
        {state.conflict ? <Alert variant="destructive"><AlertDescription><p>{t("原文已更新，请核对其他人的改动。你的修改仍保存在本地，暂时不能直接提交。")}</p><details><summary>{t("查看原文更新了什么")}</summary><ChangePreview before={snapshot.baseContent || ''} after={state.base.content} /></details></AlertDescription></Alert> : null}
        {state.conflict ? <ReviewConflictPanel service={service} state={state} disabled={busy || Boolean(state.pending)} onApply={onReconcile} /> : <ChangePreview before={state.selected?.content || snapshot.baseContent || state.base.content} after={snapshot.content} />}
        <form className="wiki-review-submit" onSubmit={event => {
          event.preventDefault();
          if (missingMediaReport.length) {
            setError(`请先补全随稿配图信息：${missingMediaReport.map(m => `图片 ${m.index} 缺少 ${m.labels.join('、')}`).join('；')}。`);
            return;
          }
          action(async () => receipt(await service.submit(state, summary, source, imageSources, modernAttachments.length ? entryMediaNotes : undefined)));
        }}><FieldGroup>
          {modernAttachments.length ? (
            <section className="wiki-review-attachments space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3>随稿配图（R2 私有暂存）· {modernAttachments.length} 张</h3>
                  <p className="wiki-review-help">
                    新图片已私有暂存在站内 R2，不会写入 Git 仓库。审核通过后由维护者一键公开到正式图床并自动回写链接到 PR。
                  </p>
                </div>
                {missingMediaReport.length > 0 && modernAttachments.length > 1 ? (
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={applyRightsToIncomplete}>
                    <CopyCheck className="size-3.5" data-icon="inline-start" />
                    一键批量套用来源
                  </Button>
                ) : null}
              </div>

              {missingMediaReport.length > 0 ? (
                <Alert variant="destructive">
                  <AlertTriangle className="size-4" />
                  <AlertDescription>
                    提审前请补全以下图片信息：{missingMediaReport.map(m => `图片 ${m.index}（缺 ${m.labels.join('、')}）`).join('；')}
                  </AlertDescription>
                </Alert>
              ) : (
                <div className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="size-4" />
                  所有随稿配图的说明、来源与使用依据均已完备。
                </div>
              )}

              {modernAttachments.map((attachment, index) => {
                const note = entryMediaNotes[attachment.url] || defaultEntryNote(attachment);
                const isGallery = Boolean(attachment.gallery?.galleryId);
                return (
                  <section className="rounded-lg border p-3 space-y-3" key={attachment.url}>
                    <div className="wiki-review-attachment">
                      <img src={previewAssetUrl(attachment.originalUrl || attachment.url)} alt={note.alt || `图片 ${index + 1}`} />
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <strong>图片 {index + 1}</strong>
                          {isGallery ? <Badge variant="secondary">公共图库复用</Badge> : <Badge variant="outline">R2 私有暂存</Badge>}
                          {note.width && note.height ? <span className="text-xs text-muted-foreground">{note.width}×{note.height}</span> : null}
                        </div>
                        <p className="text-xs text-muted-foreground">{note.caption ? `图注：${note.caption}` : '未填写图注（可选）'}</p>
                      </div>
                    </div>
                    <MediaRightsFields
                      value={note}
                      onChange={next => updateEntryMediaNote(attachment.url, next)}
                      scopeKey={scopeKey}
                      locale={editorHost()?.locale || 'zh'}
                      authorName={state.account.name}
                      documentTitle={snapshot.title}
                      disabled={busy}
                      readonlyGallery={isGallery}
                      showAltField
                      showSyncToGallery
                      compact
                    />
                  </section>
                );
              })}
            </section>
          ) : null}

          {legacyAttachments.length ? <section className="wiki-review-attachments"><h3>{t("旧版仓库附件图片 ·")}{legacyAttachments.length} {t("张")}</h3><p className="wiki-review-help">{t("以下为旧版本 PR 保留的附件图片，可继续核对来源。")}</p>{legacyAttachments.map((attachment, index) => <div className="wiki-review-attachment" key={attachment.url}><img src={previewAssetUrl(attachment.originalUrl || attachment.url)} alt={attachment.alt || `旧附件 ${index + 1}`} /><TextField label={`旧附件 ${index + 1} 的来源 · 必填`} value={imageSources[attachment.url] ?? attachment.source} required disabled={busy} placeholder={t("原始链接或明确的授权说明")} onChange={value => { const next = { ...imageSources, [attachment.url]: value }; setImageSources(next); updateNotes(summary, source, next); }} description={attachment.alt || '说明这张图片来自哪里，方便维护者核对。'} /></div>)}</section> : null}

          <TextField label={t("这次修改了什么 · 必填")} value={summary} onChange={value => updateNotes(value, source)} required multiline description={t("200 字以内，帮助维护者快速理解修改。例如：补充最新所属组织，并更新官方资料链接。")} placeholder={t("说明新增、修正或补充的内容")} disabled={busy} />
          <TextField label={t("核对资料的原始链接（可选）")} value={source} onChange={value => updateNotes(summary, value)} description={t("例如官方公告、作品发布页。正文引用的资料也可在词条属性中填写。")} placeholder="https://…" disabled={busy} />
        </FieldGroup>{hasLocalImages ? <p className="wiki-review-help mt-4">{t("含未暂存本机图片的草稿已保存在浏览器中；提交时会自动上传至 R2 私有暂存。")}</p> : null}<div className="wiki-review-actions"><Button type="button" variant="outline" disabled={busy || state.conflict || Boolean(hasLocalImages)} onClick={() => action(async () => { const result = await service.saveDraft(state, modernAttachments.length ? entryMediaNotes : undefined); if (mounted.current) { setState({ ...state, draft: { ...snapshot, version: result.version, baseSha: state.base.sha, baseContent: state.base.content } }); setMessage(`服务端草稿已保存，第 ${result.version} 版。仍未提交审核。`); } })}><Cloud />{t("保存服务端草稿")}</Button><Button type="submit" disabled={busy || !canSubmit || !summary.trim() || missingMediaReport.length > 0}>{busy ? <Loader2 className="animate-spin" /> : <Send />}{state.selected ? t("更新这份投稿") : t("提交审核")}</Button></div></form>
      </TabsContent>
      <TabsContent value="records"><section className="wiki-review-draft"><h3>{t("当前词条的服务端草稿")}</h3>{state.draft ? <><p>{state.draft.title} {t("· 第")}{state.draft.version} {t("版")}</p>{restoreConfirm ? <div className="wiki-review-confirm"><p>{t("载入后可用正文工具栏的撤销恢复当前版本。本地填写内容已保存。")}</p><Button disabled={busy} onClick={() => onRestore(state.draft!.content, state.draft!.baseContent)}>{t("确认载入草稿")}</Button><Button variant="ghost" onClick={() => setRestoreConfirm(false)}>{t("取消")}</Button></div> : <Button variant="outline" disabled={busy} onClick={() => setRestoreConfirm(true)}>{t("继续编辑服务端草稿")}</Button>}</> : <p className="wiki-review-help">{t("还没有服务端草稿。可先在“检查修改”中保存。")}</p>}</section>
        <section><h3>{t("这个账号的投稿记录")}</h3><div className="wiki-review-records">{state.page.submissions.map(entry => <Button variant={current?.id === entry.id ? 'secondary' : 'ghost'} className="wiki-review-record" key={entry.id} disabled={busy} onClick={() => action(async () => { const detail = await service.detail(state.account, entry.id); if (mounted.current) { setItem(detail); setWithdrawConfirm(false); } })}><strong>{entry.title}</strong><span>{labels[entry.status] || '处理中'} {t("· 第")}{entry.revision} {t("次提交")}</span></Button>)}</div>{!state.page.submissions.length ? <p className="wiki-review-help">{t("这个账号还没有投稿。保存草稿与提交审核是两个步骤。")}</p> : null}{state.page.nextBefore !== null ? <Button variant="outline" disabled={busy} onClick={() => action(async () => { const next = await service.page(state.account, state.page.nextBefore!, state.page.nextId); if (mounted.current) setState({ ...state, page: { ...next, submissions: [...state.page.submissions, ...next.submissions.filter(entry => !state.page.submissions.some(prior => prior.id === entry.id))] } }); })}>{t("载入更早记录")}</Button> : null}</section>
        {current ? <section className="wiki-review-detail">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3>{current.title}</h3>
            <div className="flex flex-wrap items-center gap-2">
              {current.number && current.url ? <a className="inline-flex items-center gap-1 text-xs underline" href={current.url} target="_blank" rel="noopener noreferrer">GitHub PR #{current.number}<ExternalLink className="size-3" /></a> : null}
              {editorHost() ? <a className="inline-flex items-center gap-1 text-xs underline" href={`/${editorHost()!.locale}/contribute/review/?kind=entries&resource=${encodeURIComponent(current.id)}`}>{t("查看审核时间轴")}<ExternalLink className="size-3" /></a> : null}
            </div>
          </div>
          <p>{labels[current.status] || '处理中'} · {current.sync === 'synced' ? t("审核记录已同步") : current.sync === 'conflict' ? t("原文冲突，需要核对") : current.sync === 'paused' ? t("同步暂停，可重试") : t("正在同步审核记录")}{current.checks ? ` · CI ${current.checks === 'passed' ? '通过' : current.checks === 'failed' ? '未通过' : '检查中'}` : ''}</p>
          <p>{current.summary}</p>
          {Number(current.pendingMediaCount || 0) > 0 ? (
            <Alert>
              <AlertDescription>
                此投稿包含 {current.pendingMediaCount} 张 R2 私有暂存随稿配图。维护者在管理后台审核配图通过后，系统会自动公开图片并向 PR 追加正式图片链接 Commit。
              </AlertDescription>
            </Alert>
          ) : null}
          {current.syncError ? <Alert variant="destructive"><AlertDescription><p>{current.syncError}</p>{current.syncErrorDetail?.requestId ? <p className="mt-1 text-xs opacity-80">GitHub Request ID: {current.syncErrorDetail.requestId}</p> : null}</AlertDescription></Alert> : null}
          {current.checkRuns?.length ? (
            <section className="space-y-1.5 rounded-md border p-3 text-xs">
              <h4 className="font-medium">{t("GitHub CI 检查项")}</h4>
              <ul className="space-y-1">
                {current.checkRuns.map((run, index) => {
                  const passed = ['success', 'neutral', 'skipped'].includes(run.conclusion || '');
                  const failed = Boolean(run.conclusion && !passed);
                  return (
                    <li key={run.name + index} className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5">
                        {passed ? <Check className="size-3.5 text-emerald-500" /> : failed ? <XCircle className="size-3.5 text-destructive" /> : <Clock className="size-3.5 text-amber-500" />}
                        <span>{run.name}</span>
                        {run.summary ? <span className="text-muted-foreground">— {run.summary}</span> : null}
                      </span>
                      {run.url && !/^https:\/\/dash\.cloudflare\.com(?:\/|$)/i.test(run.url) ? <a className="inline-flex items-center gap-1 underline" href={run.url} target="_blank" rel="noopener noreferrer">{t("日志")}<ExternalLink className="size-3" /></a> : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
          <div className="wiki-review-actions"><Button variant="outline" disabled={busy} onClick={() => action(async () => { const fresh = await service.refresh(state.account, current.id); updateRecord(fresh); })}>{t("查看最新结果")}</Button>{current.sync === 'pending' || current.sync === 'paused' ? <Button variant="outline" disabled={busy} onClick={() => action(async () => { await service.retry(state.account, current); setMessage('已请求重试同步，稍后可查看最新结果。'); })}>{t("重试同步")}</Button> : null}{['open', 'changes'].includes(current.status) ? <Button variant="ghost" disabled={busy || current.sync === 'pending'} onClick={() => setWithdrawConfirm(true)}>{t("撤回投稿")}</Button> : null}</div>
          {withdrawConfirm ? <div className="wiki-review-confirm"><p>{t("撤回后会关闭这份投稿，正文和记录会保留。")}</p><Button variant="destructive" disabled={busy} onClick={() => action(async () => { const result = await service.withdraw(state.account, current); if (mounted.current) { updateRecord(result); setWithdrawConfirm(false); setMessage('已请求撤回，正文和记录仍保留。'); } })}>{t("确认撤回")}</Button><Button variant="ghost" onClick={() => setWithdrawConfirm(false)}>{t("保留投稿")}</Button></div> : null}
          {(() => {
            const visibleComments = (current.comments || []).filter(comment => {
              const author = String(comment.author || '').trim().toLowerCase();
              const body = String(comment.body || '');
              return !['cloudflare-workers-and-pages[bot]', 'cloudflare-pages[bot]', 'cloudflare-workers[bot]', 'vercel[bot]', 'netlify[bot]'].includes(author)
                && !(author.endsWith('[bot]') && (/dash\.cloudflare\.com\//i.test(body) || /cloudflare\s*pages/i.test(body) || body.includes('<!-- wiki-cf-preview -->')));
            });
            return visibleComments.length ? <section><h4>{t("维护者反馈")}</h4>{visibleComments.map((comment, index) => <article className="wiki-review-comment" key={comment.id || index}><small>{comment.author || '维护者'}{comment.url ? <> · <a className="underline" href={comment.url} target="_blank" rel="noopener noreferrer">GitHub</a></> : null}</small><p>{comment.body}</p></article>)}</section> : null;
          })()}
        </section> : null}
      </TabsContent>
    </Tabs>{localEditorHost()?<details className="wiki-review-testing"><summary>{t("本地账号测试")}</summary><p>{t("切换测试作者可检查草稿和投稿隔离，当前正文会保留。")}</p><Button variant="outline" disabled={busy} onClick={() => action(async () => { await service.switchAccount(state.account); const next = await service.load(snapshot); if (mounted.current) { setState(next); setItem(null); setRestoreConfirm(false); setWithdrawConfirm(false); setMessage('已切换测试账号，请检查该账号的草稿和投稿。'); } })}>{t("切换为")}{state.account.id === 'alice' ? t("作者 Bob") : t("作者 Alice")}</Button></details>:null}</> : null}
  </section>;
}

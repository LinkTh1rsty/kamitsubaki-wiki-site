import { Extension } from '@tiptap/core';
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

const EDGE_THRESHOLD_PX = 64;
const MAX_STEP_PX = 18;
const MIN_STEP_PX = 4;

/**
 * Notion-grade left block gutter:
 * - `+` Quick Insert button (inserts a fresh paragraph below and opens `/` slash menu)
 * - `⋮⋮` 6-dot Drag Handle + Click-to-open Block Action Menu (turn into, move up/down, duplicate, delete)
 * - Viewport edge smooth auto-scrolling during native ProseMirror drags.
 */
function findTopLevelBlockAtY(view: EditorView, clientY: number): { pos: number; dom: HTMLElement } | null {
  const doc = view.state.doc;
  let offset = 0;
  let best: { pos: number; dom: HTMLElement; dist: number } | null = null;
  for (let i = 0; i < doc.childCount; i++) {
    const child = doc.child(i);
    const dom = view.nodeDOM(offset);
    if (dom instanceof HTMLElement) {
      const rect = dom.getBoundingClientRect();
      if (clientY >= rect.top - 4 && clientY <= rect.bottom + 4) {
        return { pos: offset, dom };
      }
      const dist = Math.min(Math.abs(clientY - rect.top), Math.abs(clientY - rect.bottom));
      if (!best || dist < best.dist) {
        best = { pos: offset, dom, dist };
      }
    }
    offset += child.nodeSize;
  }
  return best ? { pos: best.pos, dom: best.dom } : null;
}

function findTopLevelPos(view: EditorView, targetPos: number): number | null {
  if (targetPos < 0 || targetPos > view.state.doc.content.size) return null;
  try {
    const $pos = view.state.doc.resolve(targetPos);
    if ($pos.depth >= 1) return $pos.before(1);
    const nodeAfter = view.state.doc.nodeAt(targetPos);
    if (nodeAfter) return targetPos;
  } catch {
    // Ignore out-of-range coordinates.
  }
  return null;
}

function getTopLevelIndex(view: EditorView, pos: number): number {
  let offset = 0;
  for (let i = 0; i < view.state.doc.childCount; i++) {
    if (offset === pos) return i;
    offset += view.state.doc.child(i).nodeSize;
  }
  return -1;
}

function getTopLevelPosByIndex(view: EditorView, idx: number): number {
  let offset = 0;
  for (let i = 0; i < idx && i < view.state.doc.childCount; i++) {
    offset += view.state.doc.child(i).nodeSize;
  }
  return offset;
}

export function bindEditorBlockDragHandle(view: EditorView) {
  const host = view.dom.parentElement;
  if (!host) return () => {};
  const viewport = view.dom.closest<HTMLElement>('.wiki-writing-scroll');

  const gutter = document.createElement('div');
  gutter.className = 'wiki-block-gutter';
  gutter.style.position = 'absolute';
  gutter.style.opacity = '0';

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'wiki-block-add-btn';
  addBtn.setAttribute('aria-label', '在下方插入内容块');
  addBtn.setAttribute('title', '点击插入新内容块（/ 菜单）');
  addBtn.innerHTML =
    '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">' +
    '<path d="M8 3.2v9.6M3.2 8h9.6"/></svg>';

  const handle = document.createElement('div');
  handle.className = 'wiki-block-drag-handle';
  handle.setAttribute('data-drag-handle', '');
  handle.setAttribute('draggable', 'true');
  handle.setAttribute('role', 'button');
  handle.setAttribute('tabindex', '-1');
  handle.setAttribute('aria-label', '拖动排序或点击打开块操作菜单');
  handle.setAttribute('title', '拖动排序 · 点击打开块菜单');
  handle.innerHTML =
    '<svg viewBox="0 0 12 16" width="12" height="16" fill="currentColor" aria-hidden="true">' +
    '<circle cx="3.5" cy="3.5" r="1.25"/><circle cx="8.5" cy="3.5" r="1.25"/>' +
    '<circle cx="3.5" cy="8" r="1.25"/><circle cx="8.5" cy="8" r="1.25"/>' +
    '<circle cx="3.5" cy="12.5" r="1.25"/><circle cx="8.5" cy="12.5" r="1.25"/>' +
    '</svg>';

  gutter.appendChild(addBtn);
  gutter.appendChild(handle);
  host.appendChild(gutter);

  if (viewport) {
    viewport.setAttribute('data-auto-scrollable', 'true');
  }

  let hoveredPos: number | null = null;
  let dragging = false;
  let pointerY: number | null = null;
  let pointerInsideViewport = false;
  let rafId: number | null = null;
  let activeMenu: HTMLDivElement | null = null;

  const closeMenu = () => {
    if (activeMenu) {
      activeMenu.remove();
      activeMenu = null;
    }
  };

  const positionHandle = (pos: number, dom: HTMLElement) => {
    const hostRect = host.getBoundingClientRect();
    const blockRect = dom.getBoundingClientRect();
    const top = blockRect.top - hostRect.top + Math.min(4, Math.max(0, (blockRect.height - 24) / 2));
    const left = blockRect.left - hostRect.left - 50;
    gutter.style.top = `${Math.round(top)}px`;
    gutter.style.left = `${Math.round(left)}px`;
    gutter.style.opacity = '1';
    hoveredPos = pos;
  };

  const hideHandle = () => {
    if (!dragging && !activeMenu) {
      gutter.style.opacity = '0';
    }
  };

  const stopAutoScroll = () => {
    pointerY = null;
    pointerInsideViewport = false;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const computeScrollDelta = (y: number, rect: DOMRect): number => {
    if (rect.height <= 0) return 0;
    const distTop = y - rect.top;
    const distBottom = rect.bottom - y;
    if (distTop >= 0 && distTop < EDGE_THRESHOLD_PX) {
      const ratio = 1 - distTop / EDGE_THRESHOLD_PX;
      return -Math.round(MIN_STEP_PX + ratio * (MAX_STEP_PX - MIN_STEP_PX));
    }
    if (distBottom >= 0 && distBottom < EDGE_THRESHOLD_PX) {
      const ratio = 1 - distBottom / EDGE_THRESHOLD_PX;
      return Math.round(MIN_STEP_PX + ratio * (MAX_STEP_PX - MIN_STEP_PX));
    }
    return 0;
  };

  const tickAutoScroll = () => {
    rafId = null;
    if (!dragging || !view.dragging || !viewport || !pointerInsideViewport || pointerY === null) {
      return;
    }
    const rect = viewport.getBoundingClientRect();
    const delta = computeScrollDelta(pointerY, rect);
    if (delta !== 0) {
      viewport.scrollBy({ top: delta, left: 0 });
      rafId = requestAnimationFrame(tickAutoScroll);
    }
  };

  const openBlockMenu = (pos: number) => {
    closeMenu();
    const node = view.state.doc.nodeAt(pos);
    if (!node) return;
    const idx = getTopLevelIndex(view, pos);
    const total = view.state.doc.childCount;
    const isTextConvertible = ['paragraph', 'heading', 'blockquote', 'codeBlock'].includes(node.type.name);

    const menu = document.createElement('div');
    menu.className = 'wiki-block-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', '内容块操作');

    const appendSection = (title: string) => {
      const head = document.createElement('div');
      head.className = 'wiki-block-menu-label';
      head.textContent = title;
      menu.appendChild(head);
    };

    const appendItem = (label: string, onSelect: () => void, options?: { disabled?: boolean; destructive?: boolean }) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'menuitem';
      btn.className = 'wiki-block-menu-item';
      if (options?.destructive) btn.dataset.destructive = 'true';
      if (options?.disabled) btn.disabled = true;
      btn.textContent = label;
      btn.addEventListener('mousedown', (e) => e.preventDefault());
      btn.addEventListener('click', () => {
        closeMenu();
        onSelect();
      });
      menu.appendChild(btn);
    };

    const convertTextBlock = (target: 'paragraph' | 'h2' | 'h3' | 'blockquote' | 'codeBlock') => {
      const current = view.state.doc.nodeAt(pos);
      if (!current) return;
      const schema = view.state.schema;
      const text = current.textContent;
      let nextNode = null;
      if (target === 'paragraph') {
        nextNode = schema.nodes.paragraph.create(null, text ? schema.text(text) : undefined);
      } else if (target === 'h2') {
        nextNode = schema.nodes.heading.create({ level: 2 }, text ? schema.text(text) : undefined);
      } else if (target === 'h3') {
        nextNode = schema.nodes.heading.create({ level: 3 }, text ? schema.text(text) : undefined);
      } else if (target === 'blockquote') {
        const inner = schema.nodes.paragraph.create(null, text ? schema.text(text) : undefined);
        nextNode = schema.nodes.blockquote.create(null, inner);
      } else if (target === 'codeBlock') {
        nextNode = schema.nodes.codeBlock.create(null, text ? schema.text(text) : undefined);
      }
      if (!nextNode) return;
      const tr = view.state.tr.replaceWith(pos, pos + current.nodeSize, nextNode);
      view.dispatch(tr);
      view.focus();
    };

    const moveBlock = (delta: -1 | 1) => {
      const targetIdx = idx + delta;
      if (idx < 0 || targetIdx < 0 || targetIdx >= total) return;
      const current = view.state.doc.child(idx);
      const sibling = view.state.doc.child(targetIdx);
      const firstIdx = Math.min(idx, targetIdx);
      const firstPos = getTopLevelPosByIndex(view, firstIdx);
      const firstNode = view.state.doc.child(firstIdx);
      const secondNode = view.state.doc.child(firstIdx + 1);
      const tr = view.state.tr.replaceWith(
        firstPos,
        firstPos + firstNode.nodeSize + secondNode.nodeSize,
        [secondNode, firstNode],
      );
      const nextPos = delta < 0 ? firstPos : firstPos + sibling.nodeSize;
      try {
        tr.setSelection(NodeSelection.create(tr.doc, nextPos));
      } catch {
        // Fallback to default selection.
      }
      view.dispatch(tr.scrollIntoView());
      view.focus();
      void current;
    };

    const duplicateBlock = () => {
      const current = view.state.doc.nodeAt(pos);
      if (!current) return;
      const copy = current.type.create(current.attrs, current.content, current.marks);
      const tr = view.state.tr.insert(pos + current.nodeSize, copy);
      view.dispatch(tr.scrollIntoView());
      view.focus();
    };

    const deleteBlock = () => {
      const current = view.state.doc.nodeAt(pos);
      if (!current) return;
      const tr = view.state.tr.delete(pos, pos + current.nodeSize);
      view.dispatch(tr);
      view.focus();
    };

    if (isTextConvertible) {
      appendSection('转换为');
      appendItem('正文段落', () => convertTextBlock('paragraph'), { disabled: node.type.name === 'paragraph' });
      appendItem('章节标题 (H2)', () => convertTextBlock('h2'), { disabled: node.type.name === 'heading' && node.attrs.level === 2 });
      appendItem('小节标题 (H3)', () => convertTextBlock('h3'), { disabled: node.type.name === 'heading' && node.attrs.level === 3 });
      appendItem('引用资料', () => convertTextBlock('blockquote'), { disabled: node.type.name === 'blockquote' });
      appendItem('代码块', () => convertTextBlock('codeBlock'), { disabled: node.type.name === 'codeBlock' });
      const sep = document.createElement('div');
      sep.className = 'wiki-block-menu-sep';
      menu.appendChild(sep);
    }

    appendSection('块操作');
    appendItem('上移一块', () => moveBlock(-1), { disabled: idx <= 0 });
    appendItem('下移一块', () => moveBlock(1), { disabled: idx < 0 || idx >= total - 1 });
    appendItem('复制此块', duplicateBlock);
    appendItem('删除此块', deleteBlock, { destructive: true });

    const rect = handle.getBoundingClientRect();
    menu.style.position = 'fixed';
    menu.style.left = `${Math.max(12, Math.min(window.innerWidth - 196, Math.round(rect.left)))}px`;
    menu.style.top = `${Math.max(12, Math.min(window.innerHeight - 280, Math.round(rect.bottom + 6)))}px`;
    menu.style.zIndex = '70';
    document.body.appendChild(menu);
    activeMenu = menu;
  };

  const onAddClick = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    closeMenu();
    if (!view.editable || hoveredPos === null) return;
    const node = view.state.doc.nodeAt(hoveredPos);
    if (!node) return;
    const schema = view.state.schema;
    if (node.type.name === 'paragraph' && node.content.size === 0) {
      const tr = view.state.tr.insertText('/', hoveredPos + 1);
      tr.setSelection(TextSelection.create(tr.doc, hoveredPos + 2));
      view.dispatch(tr);
      view.focus();
      return;
    }
    const insertAt = hoveredPos + node.nodeSize;
    const p = schema.nodes.paragraph.create(null, schema.text('/'));
    const tr = view.state.tr.insert(insertAt, p);
    tr.setSelection(TextSelection.create(tr.doc, insertAt + 2));
    view.dispatch(tr.scrollIntoView());
    view.focus();
  };

  const onHandleClick = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!view.editable || dragging || hoveredPos === null) return;
    if (activeMenu) {
      closeMenu();
      return;
    }
    openBlockMenu(hoveredPos);
  };

  const onMouseMove = (event: MouseEvent) => {
    if (!view.editable || dragging || activeMenu) return;
    const hit = findTopLevelBlockAtY(view, event.clientY);
    if (!hit) {
      hideHandle();
      return;
    }
    positionHandle(hit.pos, hit.dom);
  };

  const onMouseLeave = (event: MouseEvent) => {
    const related = event.relatedTarget as Node | null;
    if (related && (related === gutter || gutter.contains(related) || (activeMenu && activeMenu.contains(related)))) {
      return;
    }
    hideHandle();
  };

  const onDocumentMouseDown = (event: MouseEvent) => {
    if (!activeMenu) return;
    const target = event.target as Node | null;
    if (target && (activeMenu.contains(target) || handle.contains(target))) return;
    closeMenu();
    hideHandle();
  };

  const onDocumentKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && activeMenu) {
      closeMenu();
      view.focus();
    }
  };

  const onDragStart = (event: DragEvent) => {
    closeMenu();
    if (!view.editable) {
      event.preventDefault();
      return;
    }
    let pos = hoveredPos;
    if (pos === null) {
      const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
      if (coords) pos = findTopLevelPos(view, coords.pos);
    }
    if (pos === null) {
      const hit = findTopLevelBlockAtY(view, event.clientY);
      pos = hit?.pos ?? null;
    }
    if (pos === null && view.state.doc.childCount > 0) {
      pos = 0;
    }
    if (pos === null) {
      event.preventDefault();
      return;
    }

    const node = view.state.doc.nodeAt(pos);
    if (!node) {
      event.preventDefault();
      return;
    }

    const selection = NodeSelection.create(view.state.doc, pos);
    view.dispatch(view.state.tr.setSelection(selection));
    const slice = selection.content();
    (view as any).dragging = { slice, move: true };
    dragging = true;

    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', node.textContent || '');
      const dom = view.nodeDOM(pos);
      if (dom instanceof HTMLElement && typeof event.dataTransfer.setDragImage === 'function') {
        try {
          event.dataTransfer.setDragImage(dom, 0, 0);
        } catch {
          // Ignore environments without drag image support (e.g. jsdom).
        }
      }
    }
  };

  const onDocumentDragOver = (event: DragEvent) => {
    if (!dragging || !view.dragging || !viewport) return;
    const target = event.target instanceof Node ? event.target : null;
    const inside = Boolean(target && viewport.contains(target));
    pointerInsideViewport = inside;
    if (!inside) {
      pointerY = null;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      return;
    }
    pointerY = event.clientY;
    const rect = viewport.getBoundingClientRect();
    const delta = computeScrollDelta(pointerY, rect);
    if (delta !== 0 && rafId === null) {
      rafId = requestAnimationFrame(tickAutoScroll);
    } else if (delta === 0 && rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const onDragFinish = () => {
    dragging = false;
    stopAutoScroll();
    hideHandle();
  };

  host.addEventListener('mousemove', onMouseMove);
  host.addEventListener('mouseleave', onMouseLeave);
  addBtn.addEventListener('mousedown', (e) => e.preventDefault());
  addBtn.addEventListener('click', onAddClick);
  handle.addEventListener('click', onHandleClick);
  handle.addEventListener('dragstart', onDragStart);
  handle.addEventListener('dragend', onDragFinish);
  document.addEventListener('mousedown', onDocumentMouseDown, true);
  document.addEventListener('keydown', onDocumentKeyDown, true);
  document.addEventListener('dragover', onDocumentDragOver, true);
  document.addEventListener('drop', onDragFinish, true);
  document.addEventListener('dragend', onDragFinish, true);

  return () => {
    closeMenu();
    stopAutoScroll();
    host.removeEventListener('mousemove', onMouseMove);
    host.removeEventListener('mouseleave', onMouseLeave);
    addBtn.removeEventListener('click', onAddClick);
    handle.removeEventListener('click', onHandleClick);
    handle.removeEventListener('dragstart', onDragStart);
    handle.removeEventListener('dragend', onDragFinish);
    document.removeEventListener('mousedown', onDocumentMouseDown, true);
    document.removeEventListener('keydown', onDocumentKeyDown, true);
    document.removeEventListener('dragover', onDocumentDragOver, true);
    document.removeEventListener('drop', onDragFinish, true);
    document.removeEventListener('dragend', onDragFinish, true);
    gutter.remove();
    if (viewport) {
      viewport.removeAttribute('data-auto-scrollable');
    }
  };
}

export const BlockDragHandle = Extension.create({
  name: 'wikiBlockDragHandle',
  priority: 90,
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('wikiBlockDragHandle'),
        view: (view) => ({
          destroy: bindEditorBlockDragHandle(view),
        }),
      }),
    ];
  },
});

export { BlockDragHandle as WikiDragScrolling };

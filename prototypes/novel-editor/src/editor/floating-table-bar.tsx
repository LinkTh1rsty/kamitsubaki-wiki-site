import { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { CellSelection, selectedRect, deleteCellSelection } from '@tiptap/pm/tables';
import { computePosition, flip, offset, shift } from '@floating-ui/dom';
import { ChevronDown, CornerDownLeft, Table2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { alignTableColumns, exitTable, selectTableAxis } from './table-controls';

function TableActionMenu({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="xs" className="h-7 px-2 text-xs">
          {label}
          <ChevronDown className="size-3" data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="min-w-40">
        <DropdownMenuGroup>{children}</DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Floating table controls anchored cleanly above the active <table> via Floating UI,
 * replacing the old top bar that jumped in and pushed the canvas down.
 */
export function FloatingTableBar({ editor, version }: { editor: Editor | null; version: number }) {
  const barRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ x: number; y: number } | null>(null);

  const active = Boolean(editor && !editor.isDestroyed && editor.isActive('table'));

  let rectInfo: { top: number; left: number; height: number; width: number } | null = null;
  if (active && editor) {
    try {
      const r = selectedRect(editor.state);
      rectInfo = { top: r.top, left: r.left, height: r.map.height, width: r.map.width };
    } catch {
      rectInfo = null;
    }
  }

  useEffect(() => {
    if (!active || !editor || !barRef.current) {
      setCoords((prev) => (prev === null ? prev : null));
      return;
    }
    const update = () => {
      if (!barRef.current || editor.isDestroyed) return;
      let tableEl: HTMLElement | null = null;
      try {
        const { tableStart } = selectedRect(editor.state);
        const dom = editor.view.nodeDOM(tableStart - 1);
        tableEl = dom instanceof HTMLElement ? dom.querySelector('table') || dom : null;
      } catch {
        tableEl = null;
      }
      if (!tableEl) {
        setCoords((prev) => (prev === null ? prev : null));
        return;
      }
      void computePosition(tableEl, barRef.current, {
        placement: 'top-start',
        strategy: 'fixed',
        middleware: [offset(8), flip({ padding: 12 }), shift({ padding: 12 })],
      }).then(({ x, y }) => {
        const nx = Math.round(x);
        const ny = Math.round(y);
        setCoords((prev) => (prev && prev.x === nx && prev.y === ny ? prev : { x: nx, y: ny }));
      });
    };

    update();
    const scrollParent = editor.view.dom.closest('.wiki-writing-scroll');
    scrollParent?.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    return () => {
      scrollParent?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [active, editor, version]);

  if (!active || !editor || !rectInfo) return null;

  return (
    <div
      ref={barRef}
      className="wiki-floating-table-bar"
      role="toolbar"
      aria-label="当前表格操作"
      style={{
        position: 'fixed',
        left: coords ? coords.x : -9999,
        top: coords ? coords.y : -9999,
        visibility: coords ? 'visible' : 'hidden',
      }}
    >
      <span className="wiki-table-pill-loc tabular-nums">
        <Table2 className="size-3.5" aria-hidden="true" />
        {rectInfo.top + 1}:{rectInfo.left + 1}
        <small>
          ({rectInfo.height}×{rectInfo.width})
        </small>
      </span>
      <TableActionMenu label="行">
        <DropdownMenuItem onSelect={() => selectTableAxis(editor, 'row')}>选择整行</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => editor.chain().focus().addRowBefore().run()}>上方插行</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => editor.chain().focus().addRowAfter().run()}>下方插行</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => editor.chain().focus().toggleHeaderRow().run()}>切换首行表头</DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onSelect={() => editor.chain().focus().deleteRow().run()}>删除当前行</DropdownMenuItem>
      </TableActionMenu>
      <TableActionMenu label="列">
        <DropdownMenuItem onSelect={() => selectTableAxis(editor, 'column')}>选择整列</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => editor.chain().focus().addColumnBefore().run()}>左侧插列</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => editor.chain().focus().addColumnAfter().run()}>右侧插列</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => editor.chain().focus().toggleHeaderColumn().run()}>切换首列表头</DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onSelect={() => editor.chain().focus().deleteColumn().run()}>删除当前列</DropdownMenuItem>
      </TableActionMenu>
      <TableActionMenu label="对齐">
        {[
          ['left', '左对齐'],
          ['center', '居中'],
          ['right', '右对齐'],
        ].map(([value, label]) => (
          <DropdownMenuItem key={value} onSelect={() => alignTableColumns(editor, value)}>
            {label}所选列
          </DropdownMenuItem>
        ))}
      </TableActionMenu>
      <TableActionMenu label="单元格">
        <DropdownMenuItem disabled={!editor.can().mergeCells()} onSelect={() => editor.chain().focus().mergeCells().run()}>合并单元格</DropdownMenuItem>
        <DropdownMenuItem disabled={!editor.can().splitCell()} onSelect={() => editor.chain().focus().splitCell().run()}>拆分单元格</DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            if (!(editor.state.selection instanceof CellSelection)) selectTableAxis(editor, 'cell');
            deleteCellSelection(editor.state, editor.view.dispatch);
            editor.view.focus();
          }}
        >
          清空单元格
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => selectTableAxis(editor, 'table')}>全选表格</DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onSelect={() => editor.chain().focus().deleteTable().run()}>删除表格</DropdownMenuItem>
      </TableActionMenu>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="h-7 px-2 text-xs"
        title="跳出表格并在下方继续输入"
        onClick={() => exitTable(editor)}
      >
        <CornerDownLeft className="size-3" data-icon="inline-start" />
        下方续写
      </Button>
    </div>
  );
}

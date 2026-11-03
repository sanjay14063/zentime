import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { useDialog } from '../contexts/DialogContext';
import { filterSlashCommands, findSlashQuery } from '../services/taskSlashCommands';
import './TaskRichTextEditor.css';

const extensions = [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    bulletList: { keepMarks: true },
    orderedList: { keepMarks: true },
  }),
  Link.configure({
    openOnClick: false,
    HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' },
  }),
  TaskList,
  TaskItem.configure({ nested: false }),
];

function clampMenuPosition(coords, itemCount = 7) {
  const width = 260;
  const estimatedHeight = Math.min(280, 14 + itemCount * 36);
  const pad = 8;
  let top = coords.bottom + 6;
  let left = coords.left;
  if (typeof window === 'undefined') return { top, left };
  if (top + estimatedHeight > window.innerHeight - pad) {
    top = Math.max(pad, coords.top - estimatedHeight - 6);
  }
  left = Math.min(Math.max(pad, left), window.innerWidth - width - pad);
  return { top, left };
}

export default function TaskRichTextEditor({
  value = '',
  onChange,
  onBlur,
  placeholder = 'Describe this task…',
  readOnly = false,
  autoFocus = false,
}) {
  const saveTimerRef = useRef(null);
  const lastEmittedRef = useRef(value);
  const editorRef = useRef(null);
  const slashRef = useRef({ open: false, index: 0, from: 0, to: 0, items: [], coords: null, query: '' });
  const { prompt } = useDialog();
  const [slashMenu, setSlashMenu] = useState(null);
  const [isEmpty, setIsEmpty] = useState(!value);

  const closeSlashMenu = useCallback(() => {
    slashRef.current = { open: false, index: 0, from: 0, to: 0, items: [], coords: null, query: '' };
    setSlashMenu(null);
  }, []);

  const runSlashCommand = useCallback(async (editor, commandId, range) => {
    const chain = editor.chain().focus().deleteRange(range);
    switch (commandId) {
      case 'heading':
        chain.toggleHeading({ level: 2 }).run();
        break;
      case 'bullet':
        chain.toggleBulletList().run();
        break;
      case 'numbered':
        chain.toggleOrderedList().run();
        break;
      case 'checklist':
        chain.toggleTaskList().run();
        break;
      case 'divider':
        chain.setHorizontalRule().run();
        break;
      case 'link': {
        chain.run();
        const url = await prompt({
          title: 'Add link',
          label: 'URL',
          defaultValue: 'https://',
          placeholder: 'https://',
          confirmLabel: 'Apply',
        });
        if (url) editor.chain().focus().setLink({ href: url }).run();
        break;
      }
      default:
        chain.setParagraph().run();
    }
  }, [prompt]);

  const editor = useEditor({
    immediatelyRender: false,
    extensions,
    content: value || '',
    editable: !readOnly,
    autofocus: autoFocus ? 'end' : false,
    editorProps: {
      attributes: {
        class: 'task-rich-editor__content',
        'aria-label': 'Task description',
        role: 'textbox',
      },
      handleKeyDown: (_view, event) => {
        const menu = slashRef.current;
        if (event.key === 'Escape' && menu.open) {
          closeSlashMenu();
          return true;
        }
        if (!menu.open) return false;
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          const next = (menu.index + 1) % Math.max(menu.items.length, 1);
          slashRef.current = { ...menu, index: next };
          setSlashMenu({ ...slashRef.current });
          return true;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          const next = (menu.index - 1 + menu.items.length) % Math.max(menu.items.length, 1);
          slashRef.current = { ...menu, index: next };
          setSlashMenu({ ...slashRef.current });
          return true;
        }
        if (event.key === 'Enter' && menu.items[menu.index]) {
          event.preventDefault();
          const command = menu.items[menu.index];
          const range = { from: menu.from, to: menu.to };
          closeSlashMenu();
          const activeEditor = editorRef.current;
          if (activeEditor) runSlashCommand(activeEditor, command.id, range);
          return true;
        }
        return false;
      },
    },
    onCreate: ({ editor: ed }) => {
      setIsEmpty(ed.isEmpty);
    },
    onUpdate: ({ editor: ed }) => {
      setIsEmpty(ed.isEmpty);
      const html = ed.getHTML();
      const normalized = html === '<p></p>' || html === '<p><br></p>' ? '' : html;
      lastEmittedRef.current = normalized;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        onChange?.(normalized);
      }, 400);

      const { from } = ed.state.selection;
      const textBefore = ed.state.doc.textBetween(Math.max(0, from - 80), from, '\n', '\0');
      const slash = findSlashQuery(textBefore);
      if (!slash) {
        if (slashRef.current.open) closeSlashMenu();
        return;
      }
      const items = filterSlashCommands(slash.query);
      if (items.length === 0) {
        closeSlashMenu();
        return;
      }
      const slashFrom = from - (slash.query.length + 1);
      let coords = { top: 0, bottom: 0, left: 0 };
      try {
        coords = ed.view.coordsAtPos(from);
      } catch {
        coords = ed.view.coordsAtPos(Math.max(1, from - 1));
      }
      const queryChanged = slashRef.current.query !== slash.query;
      slashRef.current = {
        open: true,
        index: !slashRef.current.open || queryChanged
          ? 0
          : Math.min(slashRef.current.index, items.length - 1),
        from: slashFrom,
        to: from,
        items,
        query: slash.query,
        coords: clampMenuPosition(coords, items.length),
      };
      setSlashMenu({ ...slashRef.current });
    },
    onBlur: ({ editor: ed, event }) => {
      if (event?.relatedTarget?.closest?.('.task-slash-menu')) return;
      closeSlashMenu();
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const html = ed.getHTML();
      const normalized = html === '<p></p>' || html === '<p><br></p>' ? '' : html;
      onChange?.(normalized);
      onBlur?.(normalized);
    },
  });

  editorRef.current = editor;

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!readOnly);
  }, [editor, readOnly]);

  useEffect(() => {
    if (!editor || value === lastEmittedRef.current) return;
    const current = editor.getHTML();
    const normalizedCurrent = current === '<p></p>' || current === '<p><br></p>' ? '' : current;
    if (normalizedCurrent !== value) {
      try {
        editor.commands.setContent(value || '', { emitUpdate: false });
      } catch {
        editor.commands.setContent(value || '', false);
      }
      lastEmittedRef.current = value;
      setIsEmpty(editor.isEmpty);
    }
  }, [editor, value]);

  useEffect(
    () => () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    },
    []
  );

  const applySlash = async (commandId) => {
    if (!editor || !slashMenu) return;
    const range = { from: slashMenu.from, to: slashMenu.to };
    closeSlashMenu();
    await runSlashCommand(editor, commandId, range);
  };

  if (!editor) return null;

  return (
    <div className={`task-rich-editor${readOnly ? ' task-rich-editor--readonly' : ''}`}>
      <div className={`task-rich-editor__field${isEmpty ? ' is-empty' : ''}`} data-placeholder={placeholder}>
        <EditorContent editor={editor} className="task-rich-editor__surface" />
      </div>
      {!readOnly && (
        <p className="task-rich-editor__hint">Type / for commands</p>
      )}
      {slashMenu?.open && slashMenu.items.length > 0 && createPortal(
        <div
          className="task-slash-menu"
          role="listbox"
          aria-label="Formatting commands"
          style={{
            top: slashMenu.coords?.top ?? 0,
            left: slashMenu.coords?.left ?? 0,
          }}
        >
          {slashMenu.items.map((item, index) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={index === slashMenu.index}
              className={`task-slash-menu__item${index === slashMenu.index ? ' is-active' : ''}`}
              onMouseDown={(event) => {
                event.preventDefault();
                applySlash(item.id);
              }}
            >
              <span>{item.label}</span>
              <em>{item.hint}</em>
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}

import React, { useCallback, useEffect, useRef } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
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

/**
 * Lightweight rich-text editor for task descriptions.
 */
export default function TaskRichTextEditor({
  value = '',
  onChange,
  onBlur,
  placeholder = 'Add notes, context, or links…',
  readOnly = false,
  autoFocus = false,
}) {
  const saveTimerRef = useRef(null);
  const lastEmittedRef = useRef(value);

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
      },
    },
    onUpdate: ({ editor: ed }) => {
      const html = ed.getHTML();
      const normalized = html === '<p></p>' ? '' : html;
      lastEmittedRef.current = normalized;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        onChange?.(normalized);
      }, 400);
    },
    onBlur: ({ editor: ed }) => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const html = ed.getHTML();
      const normalized = html === '<p></p>' ? '' : html;
      onChange?.(normalized);
      onBlur?.(normalized);
    },
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!readOnly);
  }, [editor, readOnly]);

  useEffect(() => {
    if (!editor || value === lastEmittedRef.current) return;
    const current = editor.getHTML();
    const normalizedCurrent = current === '<p></p>' ? '' : current;
    if (normalizedCurrent !== value) {
      editor.commands.setContent(value || '', false);
      lastEmittedRef.current = value;
    }
  }, [editor, value]);

  useEffect(
    () => () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    },
    []
  );

  const setLink = useCallback(() => {
    if (!editor) return;
    const previous = editor.getAttributes('link').href;
    const url = window.prompt('Link URL', previous || 'https://');
    if (url === null) return;
    if (url === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
  }, [editor]);

  if (!editor) return null;

  const btn = (label, active, onClick, text) => (
    <button
      type="button"
      className={`task-rich-editor__btn${active ? ' is-active' : ''}`}
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      {text}
    </button>
  );

  return (
    <div className={`task-rich-editor${readOnly ? ' task-rich-editor--readonly' : ''}`}>
      {!readOnly && (
        <div className="task-rich-editor__toolbar" role="toolbar" aria-label="Formatting">
          {btn('Heading', editor.isActive('heading', { level: 2 }), () => editor.chain().focus().toggleHeading({ level: 2 }).run(), 'H')}
          {btn('Bold', editor.isActive('bold'), () => editor.chain().focus().toggleBold().run(), 'B')}
          {btn('Italic', editor.isActive('italic'), () => editor.chain().focus().toggleItalic().run(), 'I')}
          {btn('Bullet list', editor.isActive('bulletList'), () => editor.chain().focus().toggleBulletList().run(), '•')}
          {btn('Numbered list', editor.isActive('orderedList'), () => editor.chain().focus().toggleOrderedList().run(), '1.')}
          {btn('Checklist', editor.isActive('taskList'), () => editor.chain().focus().toggleTaskList().run(), '☑')}
          {btn('Link', editor.isActive('link'), setLink, '🔗')}
        </div>
      )}
      <EditorContent editor={editor} className="task-rich-editor__surface" data-placeholder={placeholder} />
    </div>
  );
}

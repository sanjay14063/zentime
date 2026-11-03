export const SLASH_COMMANDS = [
  { id: 'text', group: 'Text', label: 'Text', hint: 'Plain paragraph', keywords: ['text', 'paragraph'] },
  { id: 'bullet', group: 'Text', label: 'Bullet list', hint: '• List', keywords: ['bullet', 'list', 'ul'] },
  { id: 'numbered', group: 'Text', label: 'Numbered list', hint: '1. List', keywords: ['numbered', 'ordered', 'ol'] },
  { id: 'checklist', group: 'Text', label: 'Checklist', hint: '☐ Item', keywords: ['checklist', 'check', 'todo', 'task'] },
  { id: 'heading', group: 'Formatting', label: 'Heading', hint: 'Section title', keywords: ['heading', 'title', 'h2'] },
  { id: 'divider', group: 'Formatting', label: 'Divider', hint: 'Horizontal rule', keywords: ['divider', 'line', 'rule', 'hr'] },
  { id: 'link', group: 'Insert', label: 'Link', hint: 'Add a URL', keywords: ['link', 'url', 'href'] },
];

export function filterSlashCommands(query = '') {
  const needle = String(query).trim().toLowerCase();
  if (!needle) return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter((command) => {
    const haystack = [command.label, command.hint, ...(command.keywords || [])]
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });
}

export function findSlashQuery(textBeforeCursor = '') {
  const text = String(textBeforeCursor);
  const match = text.match(/(^|\s)\/([^\s]*)$/);
  if (!match) return null;
  return {
    query: match[2] || '',
    fromOffset: text.length - match[0].length + match[1].length,
  };
}

import React from 'react';
import { SHORTCUT_CATEGORIES } from '../../keyboard/shortcuts';

const KeyboardShortcutsPanel = () => (
  <div style={{ maxWidth: 640 }}>
    <h2 style={{ fontSize: '18px', fontWeight: 600, margin: '0 0 var(--spacing-1)', color: 'var(--text-color-dark)' }}>
      Keyboard shortcuts
    </h2>
    <p style={{ fontSize: '13px', color: 'var(--text-color-light)', margin: '0 0 var(--spacing-5)' }}>
      Shortcuts are disabled while typing in inputs or editable fields.
    </p>

    {SHORTCUT_CATEGORIES.map((category) => (
      <section key={category.id} style={{ marginBottom: 'var(--spacing-5)' }}>
        <h3
          style={{
            fontSize: '11px',
            fontWeight: 600,
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            color: 'var(--text-color-light)',
            margin: '0 0 var(--spacing-2)',
          }}
        >
          {category.label}
        </h3>
        <div
          style={{
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-color)',
            backgroundColor: 'var(--secondary-bg)',
            overflow: 'hidden',
          }}
        >
          {category.items.map((item, idx) => (
            <div
              key={item.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 'var(--spacing-3)',
                padding: 'var(--spacing-2) var(--spacing-3)',
                borderTop: idx === 0 ? 'none' : '1px solid var(--border-color)',
                fontSize: '13px',
              }}
            >
              <span style={{ color: 'var(--text-color)' }}>{item.description}</span>
              <kbd className="zen-kbd">{item.keys}</kbd>
            </div>
          ))}
        </div>
      </section>
    ))}
  </div>
);

export default KeyboardShortcutsPanel;

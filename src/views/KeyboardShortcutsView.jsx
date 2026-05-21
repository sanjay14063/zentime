import React from 'react';
import { Link } from 'react-router-dom';
import { SHORTCUT_CATEGORIES } from '../keyboard/shortcuts';

const KeyboardShortcutsView = () => {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: '100%',
        backgroundColor: 'var(--bg-color)',
        maxWidth: '720px',
      }}
    >
      <div style={{ marginBottom: 'var(--spacing-6)' }}>
        <Link
          to="/settings"
          style={{
            fontSize: '14px',
            color: 'var(--primary-color)',
            textDecoration: 'none',
            marginBottom: 'var(--spacing-3)',
            display: 'inline-block',
          }}
        >
          ← Back to Settings
        </Link>
        <h1
          style={{
            fontSize: '28px',
            fontWeight: 700,
            color: 'var(--text-color-dark)',
            margin: 'var(--spacing-2) 0',
            letterSpacing: '-0.03em',
          }}
        >
          Keyboard shortcuts
        </h1>
        <p
          style={{
            fontSize: '15px',
            color: 'var(--text-color-light)',
            margin: 0,
          }}
        >
          Shortcuts are disabled while typing in inputs, text areas, or other editable fields.
        </p>
      </div>

      {SHORTCUT_CATEGORIES.map((category) => (
        <section
          key={category.id}
          style={{
            marginBottom: 'var(--spacing-8)',
          }}
        >
          <h2
            style={{
              fontSize: '14px',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              color: 'var(--text-color-light)',
              margin: '0 0 var(--spacing-3) 0',
            }}
          >
            {category.label}
          </h2>
          <div
            style={{
              borderRadius: 'var(--radius-lg)',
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
                  gap: 'var(--spacing-4)',
                  padding: 'var(--spacing-3) var(--spacing-4)',
                  borderTop: idx === 0 ? 'none' : '1px solid var(--border-color)',
                }}
              >
                <span
                  style={{
                    fontSize: '14px',
                    color: 'var(--text-color)',
                  }}
                >
                  {item.description}
                </span>
                <kbd
                  style={{
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, monospace',
                    fontSize: '13px',
                    fontWeight: 600,
                    padding: '6px 10px',
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--tertiary-bg)',
                    border: '1px solid var(--border-color)',
                    color: 'var(--text-color-dark)',
                    flexShrink: 0,
                  }}
                >
                  {item.keys}
                </kbd>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
};

export default KeyboardShortcutsView;

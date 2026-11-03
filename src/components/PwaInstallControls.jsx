import React, { Component } from 'react';
import { usePwaInstall } from '../hooks/usePwaInstall';
import './PwaInstall.css';

export function PwaInstallControls({ className = '' }) {
  const { installed, canPrompt, presentation, install } = usePwaInstall();

  if (installed || !presentation.visible) return null;

  return (
    <div className={`pwa-install ${className}`.trim()}>
      <h3 className="pwa-install__title">Install ZenTime</h3>
      {presentation.mode === 'prompt' && (
        <>
          <p className="pwa-install__copy">
            Install the app for a standalone window and faster access.
          </p>
          <button
            type="button"
            className="pwa-install__button"
            onClick={() => install()}
            disabled={!canPrompt}
          >
            Install ZenTime
          </button>
        </>
      )}
      {presentation.mode === 'ios' && (
        <p className="pwa-install__copy">{presentation.instruction}</p>
      )}
      {presentation.mode === 'manual' && (
        <p className="pwa-install__copy">{presentation.instruction}</p>
      )}
    </div>
  );
}

export function PwaInstallHost() {
  return (
    <PwaInstallErrorBoundary>
      <PwaInstallHostInner />
    </PwaInstallErrorBoundary>
  );
}

class PwaInstallErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    console.error('PwaInstallHost failed:', error);
  }

  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

function PwaInstallHostInner() {
  const {
    installed,
    canPrompt,
    showInstallIntentUi,
    presentation,
    install,
    dismissIntent,
  } = usePwaInstall();

  if (installed || !showInstallIntentUi || !presentation.visible) return null;

  return (
    <div className="pwa-install-banner" role="region" aria-label="Install ZenTime">
      <div className="pwa-install-banner__body">
        <strong>Install ZenTime</strong>
        {presentation.mode === 'prompt' ? (
          <p>This browser can install ZenTime as an app. Continue when you are ready.</p>
        ) : (
          <p>{presentation.instruction}</p>
        )}
      </div>
      <div className="pwa-install-banner__actions">
        {canPrompt && (
          <button type="button" className="pwa-install__button" onClick={() => install()}>
            Install ZenTime
          </button>
        )}
        <button type="button" className="pwa-install-banner__dismiss" onClick={dismissIntent}>
          Not now
        </button>
      </div>
    </div>
  );
}

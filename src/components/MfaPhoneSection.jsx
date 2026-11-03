import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  multiFactor,
  PhoneAuthProvider,
  PhoneMultiFactorGenerator,
  RecaptchaVerifier,
} from 'firebase/auth';
import { auth } from '../firebase/config';
import { useDialog } from '../contexts/DialogContext';

function formatAuthError(err) {
  if (!err) return 'Something went wrong.';
  if (err.code === 'auth/invalid-verification-code') return 'Invalid verification code.';
  if (err.code === 'auth/credential-already-in-use') return 'This phone number is already linked to another account.';
  if (err.code === 'auth/invalid-phone-number') return 'Invalid phone number. Use E.164 format (e.g. +15551234567).';
  if (err.code === 'auth/requires-recent-login') return 'Please sign out and sign in again, then retry.';
  return err.message || String(err);
}

/**
 * Phone MFA enrollment / disable for email–password Firebase users.
 */
export default function MfaPhoneSection({ user, isPasswordUser, showMessage }) {
  const { confirm } = useDialog();
  const [phoneNumber, setPhoneNumber] = useState('');
  const [verificationId, setVerificationId] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [factors, setFactors] = useState([]);
  const recaptchaVerifier = useRef(null);

  const refreshFactors = useCallback(() => {
    if (!user) {
      setFactors([]);
      return;
    }
    try {
      setFactors(multiFactor(user).enrolledFactors || []);
    } catch {
      setFactors([]);
    }
  }, [user]);

  useEffect(() => {
    refreshFactors();
  }, [refreshFactors]);

  useEffect(() => {
    return () => {
      if (recaptchaVerifier.current) {
        try {
          recaptchaVerifier.current.clear();
        } catch {
          // ignore
        }
        recaptchaVerifier.current = null;
      }
    };
  }, []);

  const getVerifier = () => {
    if (!recaptchaVerifier.current) {
      recaptchaVerifier.current = new RecaptchaVerifier(auth, 'mfa-recaptcha-container', {
        size: 'invisible',
      });
    }
    return recaptchaVerifier.current;
  };

  const handleSendCode = async (e) => {
    e.preventDefault();
    if (!user || !isPasswordUser) return;
    setBusy(true);
    try {
      const session = await multiFactor(user).getSession();
      const phoneOptions = {
        phoneNumber: phoneNumber.trim(),
        session,
      };
      const provider = new PhoneAuthProvider(auth);
      const vId = await provider.verifyPhoneNumber(phoneOptions, getVerifier());
      setVerificationId(vId);
      showMessage('success', 'SMS sent. Enter the code below.');
    } catch (err) {
      console.error(err);
      showMessage('error', formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyEnroll = async (e) => {
    e.preventDefault();
    if (!user || !verificationId || !verificationCode.trim()) return;
    setBusy(true);
    try {
      const cred = PhoneAuthProvider.credential(verificationId, verificationCode.trim());
      const assertion = PhoneMultiFactorGenerator.assertion(cred);
      await multiFactor(user).enroll(assertion, 'Phone');
      setVerificationId('');
      setVerificationCode('');
      setPhoneNumber('');
      refreshFactors();
      showMessage('success', 'Two-step verification is enabled.');
    } catch (err) {
      console.error(err);
      showMessage('error', formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUnenroll = async (factor) => {
    if (!user || !factor?.uid) return;
    const confirmed = await confirm({
      title: 'Remove verification method?',
      message: 'Remove this verification method from your account?',
      confirmLabel: 'Remove',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await multiFactor(user).unenroll(factor);
      refreshFactors();
      showMessage('success', 'MFA method removed.');
    } catch (err) {
      console.error(err);
      showMessage('error', formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  if (!isPasswordUser) {
    return (
      <p style={{ fontSize: '14px', color: 'var(--text-color-light)', margin: 0 }}>
        SMS two-step verification is available when you sign in with email and password (not
        Google-only accounts).
      </p>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--spacing-4)' }}>
      <div id="mfa-recaptcha-container" />

      <div
        style={{
          padding: 'var(--spacing-4)',
          borderRadius: 'var(--radius-md)',
          backgroundColor: 'var(--bg-color)',
          border: '1px solid var(--border-color)',
        }}
      >
        <div style={{ marginBottom: 'var(--spacing-3)' }}>
          <span
            style={{
              fontSize: '12px',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              color: 'var(--text-color-light)',
            }}
          >
            Status
          </span>
          <p style={{ fontSize: '15px', color: 'var(--text-color-dark)', margin: 'var(--spacing-1) 0 0 0' }}>
            {factors.length > 0
              ? `Enabled (${factors.length} method${factors.length > 1 ? 's' : ''})`
              : 'Disabled'}
          </p>
        </div>

        {factors.length > 0 && (
          <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 var(--spacing-4) 0' }}>
            {factors.map((f) => (
              <li
                key={f.uid}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 'var(--spacing-3)',
                  padding: 'var(--spacing-2) 0',
                  borderTop: '1px solid var(--border-color)',
                  fontSize: '14px',
                }}
              >
                <span>{f.displayName || f.factorId || 'Phone'}</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleUnenroll(f)}
                  style={{
                    padding: 'var(--spacing-1) var(--spacing-3)',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                    background: 'transparent',
                    color: 'var(--text-color)',
                    cursor: busy ? 'not-allowed' : 'pointer',
                    fontSize: '13px',
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}

        <h3
          style={{
            fontSize: '15px',
            fontWeight: 600,
            color: 'var(--text-color-dark)',
            margin: '0 0 var(--spacing-3) 0',
          }}
        >
          {factors.length > 0 ? 'Add another phone' : 'Enable with phone'}
        </h3>
        <form onSubmit={handleSendCode} style={{ marginBottom: 'var(--spacing-3)' }}>
          <label
            style={{
              display: 'block',
              fontSize: '13px',
              color: 'var(--text-color-light)',
              marginBottom: 'var(--spacing-1)',
            }}
          >
            Phone (E.164, e.g. +15551234567)
          </label>
          <div style={{ display: 'flex', gap: 'var(--spacing-2)', flexWrap: 'wrap' }}>
            <input
              type="tel"
              value={phoneNumber}
              onChange={(ev) => setPhoneNumber(ev.target.value)}
              placeholder="+15551234567"
              disabled={busy}
              style={{
                flex: 1,
                minWidth: '200px',
                padding: 'var(--spacing-2) var(--spacing-3)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--input-border)',
                backgroundColor: 'var(--input-bg)',
                color: 'var(--text-color)',
                fontSize: '14px',
              }}
            />
            <button
              type="submit"
              disabled={busy || !phoneNumber.trim()}
              style={{
                padding: 'var(--spacing-2) var(--spacing-4)',
                borderRadius: 'var(--radius-md)',
                border: 'none',
                backgroundColor: 'var(--primary-color)',
                color: 'white',
                fontSize: '14px',
                fontWeight: 500,
                cursor: busy ? 'not-allowed' : 'pointer',
                opacity: busy ? 0.7 : 1,
              }}
            >
              Send code
            </button>
          </div>
        </form>

        {verificationId ? (
          <form onSubmit={handleVerifyEnroll}>
            <label
              style={{
                display: 'block',
                fontSize: '13px',
                color: 'var(--text-color-light)',
                marginBottom: 'var(--spacing-1)',
              }}
            >
              SMS code
            </label>
            <div style={{ display: 'flex', gap: 'var(--spacing-2)', flexWrap: 'wrap' }}>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={verificationCode}
                onChange={(ev) => setVerificationCode(ev.target.value)}
                disabled={busy}
                style={{
                  flex: 1,
                  minWidth: '120px',
                  padding: 'var(--spacing-2) var(--spacing-3)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--input-border)',
                  backgroundColor: 'var(--input-bg)',
                  color: 'var(--text-color)',
                  fontSize: '14px',
                }}
              />
              <button
                type="submit"
                disabled={busy || !verificationCode.trim()}
                style={{
                  padding: 'var(--spacing-2) var(--spacing-4)',
                  borderRadius: 'var(--radius-md)',
                  border: 'none',
                  backgroundColor: 'var(--primary-color)',
                  color: 'white',
                  fontSize: '14px',
                  fontWeight: 500,
                  cursor: busy ? 'not-allowed' : 'pointer',
                }}
              >
                Verify & enable
              </button>
            </div>
          </form>
        ) : null}
      </div>
    </div>
  );
}

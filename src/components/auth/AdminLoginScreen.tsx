'use client';

import React, { useState } from 'react';
import {
  ShieldCheck,
  LogIn,
  Loader2,
  AlertTriangle,
  ShieldAlert,
  Info,
  ExternalLink,
  Lock
} from 'lucide-react';
import { signInWithGoogle, signOutFirebase } from '../../lib/firebaseClient';

export interface AuthenticatedAdminUser {
  uid: string;
  email: string;
  name: string | null;
  picture: string | null;
}

interface AdminLoginScreenProps {
  setupRequired: boolean;
  setupMessage?: string;
  missingVars?: string[];
  setupCode?: string;
  initialAccessDenied?: string | null;
  initialSessionNotice?: string | null;
  onAuthenticated: (user: AuthenticatedAdminUser) => void;
}

export const AdminLoginScreen: React.FC<AdminLoginScreenProps> = ({
  setupRequired,
  setupMessage,
  missingVars = [],
  setupCode,
  initialAccessDenied,
  initialSessionNotice,
  onAuthenticated,
}) => {
  const [signingIn, setSigningIn] = useState(false);
  const [statusPhase, setStatusPhase] = useState<string>('');
  const [cancelledMessage, setCancelledMessage] = useState<string | null>(null);
  const [accessDeniedMessage, setAccessDeniedMessage] = useState<string | null>(
    initialAccessDenied || null
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(
    initialSessionNotice || null
  );
  const [showStandaloneHint, setShowStandaloneHint] = useState(false);

  const handleGoogleSignIn = async () => {
    if (setupRequired) {
      return;
    }

    setSigningIn(true);
    setStatusPhase('Opening Google sign-in...');
    setCancelledMessage(null);
    setAccessDeniedMessage(null);
    setErrorMessage(null);
    setShowStandaloneHint(false);

    try {
      const { idToken } = await signInWithGoogle();
      setStatusPhase('Verifying administrator authorization...');

      const res = await fetch('/api/auth/verify', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
        cache: 'no-store',
      });

      const contentType = res.headers.get('content-type') || '';
      const isJson = contentType.toLowerCase().includes('application/json');
      const data = isJson ? await res.json().catch(() => null) : null;

      if (!isJson || !data) {
        await signOutFirebase();
        setErrorMessage(
          `Verification endpoint returned an invalid non-JSON response (HTTP ${res.status}).`
        );
        return;
      }

      if (!res.ok) {
        await signOutFirebase();
        if (res.status === 403) {
          setAccessDeniedMessage(
            data.error ||
              'Access denied: This Google account is not authorized as the pharmacy administrator.'
          );
        } else {
          setErrorMessage(
            data.error || `Authentication failed (HTTP ${res.status}). Please try again.`
          );
        }
        return;
      }

      if (data.authenticated && data.user) {
        onAuthenticated(data.user);
      } else {
        await signOutFirebase();
        setErrorMessage(
          data.error || `Authorization could not be verified (HTTP ${res.status}).`
        );
      }
    } catch (err: any) {
      await signOutFirebase();
      const code = String(err?.code || '');

      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        setCancelledMessage(
          'Google sign-in was cancelled before completion. Click "Sign in with Google" whenever you are ready.'
        );
      } else if (code === 'auth/popup-blocked') {
        setErrorMessage(
          'The sign-in popup was blocked by your browser or embedded preview frame.'
        );
        setShowStandaloneHint(true);
      } else if (code === 'auth/unauthorized-domain') {
        setErrorMessage(
          'This preview domain is not currently listed under Authorized Domains in Firebase Authentication.'
        );
        setShowStandaloneHint(true);
      } else {
        setErrorMessage(
          err?.message || 'Unable to complete Google sign-in. Please try again.'
        );
      }
    } finally {
      setSigningIn(false);
      setStatusPhase('');
    }
  };

  const buttonDisabled = signingIn || setupRequired;

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4 sm:p-6 relative overflow-hidden">
      {/* Subtle architectural background glow */}
      <div className="absolute -top-40 -right-40 w-96 h-96 bg-emerald-600/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-sky-600/10 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200/90 overflow-hidden relative z-10">
        {/* Top Banner */}
        <div className="bg-slate-900 px-6 py-7 text-white border-b border-slate-800">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-lg shadow-emerald-950/50 shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-white">
                RxCare Pharmacy System
              </h1>
              <p className="text-xs text-emerald-400 font-medium">
                Pharmacist / Administrator Portal
              </p>
            </div>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Sign in with your authorized Google administrator account to access inventory, suppliers, employees, and stock movement records.
          </p>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {/* Server Configuration Incomplete / Mismatch */}
          {setupRequired && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-950 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Authentication Setup Incomplete</span>
                </div>
                {setupCode && (
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-200">
                    {setupCode}
                  </span>
                )}
              </div>

              <p className="leading-relaxed text-amber-900 break-words">
                {setupMessage ||
                  'Required server authentication configuration is incomplete.'}
              </p>

              {missingVars.length > 0 && (
                <div className="pt-1 space-y-1">
                  <p className="text-[11px] font-semibold text-amber-900">
                    Missing server-only environment variable{missingVars.length > 1 ? 's' : ''}:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {missingVars.map((envVar) => (
                      <code
                        key={envVar}
                        className="px-2 py-0.5 rounded-md bg-white border border-amber-200 font-mono text-[11px] font-semibold text-amber-950"
                      >
                        {envVar}
                      </code>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Access Denied (403) */}
          {accessDeniedMessage && (
            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-xs text-rose-900 space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-rose-900">
                <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                <span>Access Denied</span>
              </div>
              <p className="leading-relaxed">{accessDeniedMessage}</p>
            </div>
          )}

          {/* Sign-In Cancelled */}
          {cancelledMessage && (
            <div className="bg-slate-100 border border-slate-200 rounded-2xl p-4 text-xs text-slate-800 space-y-1">
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <Info className="w-4 h-4 text-slate-600 shrink-0" />
                <span>Sign-in Cancelled</span>
              </div>
              <p className="leading-relaxed">{cancelledMessage}</p>
            </div>
          )}

          {/* General / Auth Error */}
          {errorMessage && (
            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-xs text-rose-900 space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-rose-900">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>Sign-in Error</span>
              </div>
              <p className="leading-relaxed break-words">{errorMessage}</p>
            </div>
          )}

          {/* Standalone Preview Hint */}
          {showStandaloneHint && (
            <div className="bg-sky-50 border border-sky-200 rounded-2xl p-4 text-xs text-sky-900 space-y-1.5">
              <div className="flex items-center gap-2 font-bold">
                <ExternalLink className="w-4 h-4 text-sky-600 shrink-0" />
                <span>Embedded Preview Restriction</span>
              </div>
              <p className="leading-relaxed">
                If embedded preview frames block Google sign-in popups, open the application using its standalone preview URL in a new browser tab.
              </p>
            </div>
          )}

          {/* Sign In Button */}
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={buttonDisabled}
            className={`w-full py-3.5 px-4 rounded-2xl text-sm font-semibold shadow-lg transition-all flex items-center justify-center gap-2.5 ${
              setupRequired
                ? 'bg-slate-200 text-slate-500 cursor-not-allowed shadow-none'
                : 'bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white cursor-pointer'
            }`}
          >
            {signingIn ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                <span>{statusPhase || 'Signing in...'}</span>
              </>
            ) : setupRequired ? (
              <>
                <Lock className="w-4 h-4 text-slate-400" />
                <span>Google sign-in disabled until setup completes</span>
              </>
            ) : (
              <>
                <LogIn className="w-4 h-4 text-emerald-400" />
                <span>Sign in with Google</span>
              </>
            )}
          </button>

          <div className="pt-3 border-t border-slate-100 flex items-start gap-2.5 text-[11px] text-slate-500 leading-relaxed">
            <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
            <span>
              Protected by Firebase Google Sign-In and server-verified ID tokens (Authorization Bearer). Access is restricted strictly to the configured administrator Google account; immediate server-side token revocation is not active on this tier.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

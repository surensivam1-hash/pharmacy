'use client';

import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  onIdTokenChanged,
  Auth,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

function getFirebaseClientApp(): FirebaseApp {
  return getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
}

export function getFirebaseClientAuth(): Auth {
  const app = getFirebaseClientApp();
  return getAuth(app);
}

/**
 * Waits until Firebase Auth has finished restoring persisted client auth state
 * (e.g., on page refresh) before evaluating authenticated routes.
 */
export async function waitForFirebaseAuthReady(): Promise<User | null> {
  const auth = getFirebaseClientAuth();
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
    return auth.currentUser;
  }

  return new Promise((resolve) => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      unsubscribe();
      resolve(user);
    });
  });
}

export async function signInWithGoogle(): Promise<{ user: User; idToken: string }> {
  const auth = getFirebaseClientAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    prompt: 'select_account',
  });

  const result = await signInWithPopup(auth, provider);
  const idToken = await result.user.getIdToken(true);
  return { user: result.user, idToken };
}

export async function getFreshIdToken(forceRefresh = false): Promise<string | null> {
  const auth = getFirebaseClientAuth();
  if (!auth.currentUser) {
    return null;
  }
  return auth.currentUser.getIdToken(forceRefresh);
}

/**
 * Performs a same-origin fetch attaching the active Firebase ID token in the
 * Authorization: Bearer header. Automatically retries once with a forced SDK
 * token refresh if the server returns HTTP 401.
 */
export async function authenticatedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const auth = getFirebaseClientAuth();
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }

  const sendWithToken = async (forceRefresh: boolean) => {
    const token = await getFreshIdToken(forceRefresh);
    const headers = new Headers(init.headers);
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    return fetch(input, {
      ...init,
      headers,
      cache: 'no-store',
    });
  };

  const firstResponse = await sendWithToken(false);
  if (firstResponse.status === 401 && auth.currentUser) {
    return sendWithToken(true);
  }
  return firstResponse;
}

export function subscribeToAuthChanges(
  onUserChange: (user: User | null) => void
): () => void {
  const auth = getFirebaseClientAuth();
  return onIdTokenChanged(auth, onUserChange);
}

export async function signOutFirebase(): Promise<void> {
  try {
    const auth = getFirebaseClientAuth();
    await signOut(auth);
  } catch {
    // Ignore client sign-out cleanup errors
  }
}

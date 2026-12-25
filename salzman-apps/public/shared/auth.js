import {
  initializeApp,
  initializeAuth,
  browserLocalPersistence,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  signOut,
  createAblyClient
} from './vendor.js';

const firebaseConfig = {
  apiKey: "YOUR_SALZMANAPPS_API_KEY",
  authDomain: "firebaseapp.com",
  projectId: "salzmanapps",
  storageBucket: "salzmanapps.firebasestorage.app",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID"
};

let auth = null;
let currentUser = null;
let ablyClient = null;
let onUserChange = null;
let isSigningUp = false;
let activeGameType = 'pinochle';

// Initialize Firebase Auth, Ably callback wiring, and auth state observer
export function initAuth(userCallback, gameType = 'pinochle') {
  onUserChange = userCallback;
  activeGameType = gameType;
  if (auth) return;

  const app = initializeApp(firebaseConfig);
  auth = initializeAuth(app, { persistence: browserLocalPersistence });
  onAuthStateChanged(auth, handleAuthChange);
}

// Handle Firebase auth state changes (ignored mid-signup until profile update finishes)
function handleAuthChange(user) {
  if (isSigningUp) return;
  currentUser = user;
  if (user) {
    onUserChange?.(user, getOrCreateAblyClient());
  } else {
    closeAblyClient();
    onUserChange?.(null, null);
  }
}

// Return existing singleton Ably Realtime client or create one wired to authCallback
function getOrCreateAblyClient() {
  if (!ablyClient && currentUser) {
    ablyClient = createAblyClient({
      authCallback: handleAuthCallback,
      autoConnect: false
    });
  }
  return ablyClient;
}

// Fetch a signed Ably TokenRequest from the Cloudflare Worker using the Firebase ID token
async function handleAuthCallback(tokenParams, callback) {
  try {
    if (!currentUser) {
      callback(new Error('Not signed in'), null);
      return;
    }
    const idToken = await currentUser.getIdToken();
    const res = await fetch('/api/ably-token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${idToken}`
      },
      body: JSON.stringify({ gameType: activeGameType })
    });

    if (!res.ok) {
      const errText = await res.text();
      callback(new Error(`Token request failed (${res.status}): ${errText}`), null);
      return;
    }

    const tokenRequest = await res.json();
    callback(null, tokenRequest);
  } catch (err) {
    callback(err, null);
  }
}

// Close and clear the singleton Ably client
export function closeAblyClient() {
  if (ablyClient) {
    try {
      ablyClient.close();
    } catch {}
    ablyClient = null;
  }
}

// Create a new email/password account and set initial displayName and optional photoURL settings
export async function signUpUser(displayName, email, password, photoURL) {
  isSigningUp = true;
  try {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    const cleanName = displayName.trim();
    const updates = {};
    if (cleanName) updates.displayName = cleanName;
    if (photoURL !== undefined) updates.photoURL = photoURL;

    if (Object.keys(updates).length) {
      try {
        await updateProfile(credential.user, updates);
      } catch {}
    }

    currentUser = credential.user;
    onUserChange?.(credential.user, getOrCreateAblyClient());
    return credential.user;
  } finally {
    isSigningUp = false;
  }
}

// Sign in an existing user with email and password
export async function signInUser(email, password) {
  const credential = await signInWithEmailAndPassword(auth, email, password);
  return credential.user;
}

// Send a password reset email
export async function resetUserPassword(email) {
  await sendPasswordResetEmail(auth, email);
}

// Update current user's displayName and optional photoURL settings, then notify UI
export async function updateUserProfile(displayName, photoURL) {
  if (!currentUser) throw new Error('Not signed in');
  const cleanName = displayName.trim();
  if (!cleanName) throw new Error('Display name required');

  const updates = { displayName: cleanName };
  if (photoURL !== undefined) updates.photoURL = photoURL;

  await updateProfile(currentUser, updates);
  onUserChange?.(currentUser, getOrCreateAblyClient());
  return currentUser;
}

// Sign out of Firebase and close Ably immediately
export async function signOutUser() {
  closeAblyClient();
  await signOut(auth);
}

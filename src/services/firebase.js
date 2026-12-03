import { initializeApp } from 'firebase/app'
import { getAuth, connectAuthEmulator } from 'firebase/auth'
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore'
import { getFunctions } from 'firebase/functions'

// TODO: replace with your project's config
// Firebase console > Project settings > General > Your apps > SDK setup and config
const firebaseConfig = {
  apiKey: "AIzaSyBYi1nMh6DKoc6HLMK4vItJCL8KGfrfZIs",
  authDomain: "bethelworkoutapp.firebaseapp.com",
  projectId: "bethelworkoutapp",
  storageBucket: "bethelworkoutapp.firebasestorage.app",
  messagingSenderId: "1046503768148",
  appId: "1:1046503768148:web:d96fa567d3ec5171e4edc1"
};

const useEmulators =
  import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true'

const app = initializeApp(
  useEmulators
    ? {
        apiKey: 'demo-api-key',
        authDomain: 'demo-bethelworkout.firebaseapp.com',
        projectId: 'demo-bethelworkout',
        appId: 'demo-app'
      }
    : firebaseConfig
)

export const auth = getAuth(app)
export const db = getFirestore(app)
export const functions = getFunctions(app)

if (useEmulators) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099')
  connectFirestoreEmulator(db, '127.0.0.1', 8081)

  console.log('Firebase emulator mode enabled')
}

import { initializeApp } from 'firebase/app'
import { getFirestore } from 'firebase/firestore'
import { getAuth, initializeAuth, browserLocalPersistence } from 'firebase/auth'

const firebaseConfig = {
  apiKey: 'AIzaSyCFQSRuuFrxDPoWyqk-UWyUFM6ZlBHKG8Q',
  authDomain: 'guere211291.firebaseapp.com',
  projectId: 'guere211291',
  storageBucket: 'guere211291.firebasestorage.app',
  messagingSenderId: '44253735822',
  appId: '1:44253735822:web:46898d27056750f2fe52df'
}

export const app = initializeApp(firebaseConfig)
export const db = getFirestore(app)
export const auth = initializeAuth(app, { persistence: browserLocalPersistence })

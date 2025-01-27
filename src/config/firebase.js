import { initializeApp } from "firebase/app";
import { getFireStore } from "firebase/firestore";
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
} from "firebase/auth";

const firebaseConfig = {
  apiKey:
    "AIzaSyDhz_5pKbYHuxifwk96z4phhWUHgV2IZfw",
  authDomain:
    "ai-powered-assistant-6f09d.firebaseapp.com",
  projectId: "ai-powered-assistant-6f09d",
  storageBucket:
    "ai-powered-assistant-6f09d.firebasestorage.app",
  messagingSenderId: "139617789458",
  appId:
    "1:139617789458:web:52ec53639681fa3aa5dacb",
};

// Initialize Firebase

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

setPersistence(
  auth,
  browserLocalPersistence
).catch((err) => {
  console.log("Auth Persistence error..", err);
});

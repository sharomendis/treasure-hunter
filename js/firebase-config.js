// Firebase project keys 

export const firebaseConfig = {
  apiKey: "AIzaSyB6a2Q9v53ppiWFXC3R8qN0KEt9yH9949A",
  authDomain: "treasure-hunter-cbd8f.firebaseapp.com",
  projectId: "treasure-hunter-cbd8f",
  storageBucket: "treasure-hunter-cbd8f.firebasestorage.app",
  messagingSenderId: "554147091056",
  appId: "1:554147091056:web:58184a9059e0ab5de8dab5",
  measurementId: "G-9128QK3MT8"
};

export const FIREBASE_ENABLED = !firebaseConfig.apiKey.startsWith("PASTE");


export const API_URL = location.port === "3000" ? "" : null;

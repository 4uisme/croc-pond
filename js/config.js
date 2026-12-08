// 線上帳號與排行榜設定（Firebase 專案 croco-tiles 裡的網頁應用程式「croc-pond」）
// 這些值本來就是給前端公開使用的；資料安全由 firestore.rules 把關。
// 把 FIREBASE_CONFIG 改成 null，遊戲就會改用「本機模式」（資料只存在瀏覽器）。
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBpcmgN7KzaCtaCbzXAIKJH9cHWmG1lsFM',
  authDomain: 'croco-tiles.firebaseapp.com',
  projectId: 'croco-tiles',
  storageBucket: 'croco-tiles.firebasestorage.app',
  messagingSenderId: '776654700064',
  appId: '1:776654700064:web:1b80abb7d22b1b40cec645',
};

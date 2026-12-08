# 🐊 鱷魚池塘：喝水大作戰

六角形邏輯拼圖網頁遊戲。把 5 塊透明拼塊擺上盤面，讓大象和長頸鹿都喝得到水，而且不能靠近鱷魚。

**線上遊玩：https://4uisme.github.io/croc-pond/**

## 規則

1. 🐊 鱷魚一定要待在水（藍色格子）裡。
2. 🐘 大象、🦒 長頸鹿要站在陸地上，面向的格子要是水（虛線末端的水滴就是喝水位置）。大象喝旁邊一格，長頸鹿脖子長，喝隔一格。
3. 相連的藍色格子是同一個池塘，有鱷魚的池塘誰都不敢喝。
4. 🌿 草只能在陸地上，石頭放哪都行。拼塊不能重疊或超出盤面。
5. 🔒 有鎖的拼塊是題目給的。每關都只有一種正確答案。

共 60 關，分成入門、初級、進階、大師四級（題目先鎖好 3、2、1、0 塊）。在時間內完成拿 3 顆星，用提示最多 1 顆星。

## 帳號與排行榜

- 玩之前要先選一種身分：**訪客**（只要取暱稱）或用暱稱＋密碼**建立帳號**。訪客沒有密碼，登出或換裝置後就回不來；排行榜上會標示「訪客」。
- 排行榜依序比較：過關數 → 星星數 → 各關最佳時間加總。也可以看單關最快紀錄。

### 資料存在哪裡

帳號和成績存在 Firebase 專案 **croco-tiles**（網頁應用程式「croc-pond」）：

- **Authentication**：一般帳號用「電子郵件/密碼」（由暱稱自動換算成一個假的電子郵件，玩家看不到），訪客用「匿名」登入。
- **Firestore**：只用 `crocpond_` 開頭的集合，和同一個專案裡的其他遊戲資料分開：
  - `crocpond_names/{暱稱小寫}`：暱稱登記，確保不重複
  - `crocpond_players/{uid}`：每位玩家各關最佳成績與總計
  - `crocpond_levels/{關卡}/scores/{uid}`：單關最快排行
- 安全規則在 [`firestore.rules`](firestore.rules)，要貼進 Firebase 控制台 → Firestore → 規則（和其他遊戲的規則放在同一個 `match /databases/{database}/documents` 裡）。

把 [`js/config.js`](js/config.js) 的 `FIREBASE_CONFIG` 改成 `null`，遊戲會改用本機模式（資料只存在瀏覽器）。

## 專案結構

```
index.html          頁面
css/style.css       樣式
js/core.js          規則、拼塊、檢查與解題器（瀏覽器與 Node 共用）
js/levels.js        60 關資料（由產生器產生）
js/app.js           畫面、拖放、計時、星星
js/backend.js       Firebase 線上／localStorage 本機 兩種後端
js/config.js        Firebase 設定
firestore.rules     Firestore 安全規則
tools/generate.mjs  關卡產生器
```

重新產生關卡：`node tools/generate.mjs [seed] > js/levels.js`。產生器會隨機產生池塘配置，用解題器列出所有解，挑出答案唯一的關卡並依難度排序。

本地測試：`python3 -m http.server`，打開 http://localhost:8000 。

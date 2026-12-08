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

### 啟用線上排行榜（約 5 分鐘）

沒有設定時，遊戲會用「本機模式」：帳號和成績只存在各自的瀏覽器裡。要讓所有人共用同一個排行榜：

1. 到 [supabase.com](https://supabase.com) 免費註冊並建立一個新專案（Region 選 Singapore 或 Tokyo 會比較快）。
2. 打開專案的 **SQL Editor**，把 [`supabase/schema.sql`](supabase/schema.sql) 整份貼上後按 **Run**（之後更新版本時再跑一次即可，舊資料會保留）。
3. 到 **Project Settings → API**（或 Data API），複製 **Project URL** 和 **anon public** key。
4. 編輯 [`js/config.js`](js/config.js)，把兩個值填進去，commit 推上 GitHub，等 1 分鐘 Pages 更新就完成了。

anon key 本來就是設計給前端公開用的。資料表都已經用 RLS 鎖起來，前端只能透過 `guest_login`、`register`、`login`、`submit_score`、`leaderboard` 這些函式存取，密碼用 bcrypt 加密儲存。

## 專案結構

```
index.html          頁面
css/style.css       樣式
js/core.js          規則、拼塊、檢查與解題器（瀏覽器與 Node 共用）
js/levels.js        60 關資料（由產生器產生）
js/app.js           畫面、拖放、計時、星星
js/backend.js       Supabase 線上／localStorage 本機 兩種後端
js/config.js        Supabase 設定
supabase/schema.sql 資料庫結構與 RPC 函式
tools/generate.mjs  關卡產生器
```

重新產生關卡：`node tools/generate.mjs [seed] > js/levels.js`。產生器會隨機產生池塘配置，用解題器列出所有解，挑出答案唯一的關卡並依難度排序。

本地測試：`python3 -m http.server`，打開 http://localhost:8000 。

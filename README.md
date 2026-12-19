# 🍼 BabyCare 育兒幫手

給全家使用的餵奶・換尿布記錄 PWA（漸進式網頁 App）。不用安裝、不用 Apple 開發者帳號，用 iPhone Safari 加入主畫面就能像 App 一樣使用，三位家人（你、老婆、姊姊）共享同一份資料、即時同步。

## 功能

- **餵奶記錄**：母乳（親餵分鐘數）、配方奶（mL）、益生菌（mL 可留空）、副食品
- **尿布記錄**：濕、大便、乾
- **寶寶成長**：出生日期／時間、預產期、妊娠週數，自動計算天數、月數、校正年齡
- **多人同步**：三人輸入同一組「家庭代碼」，就能看到並更新同一份記錄
- **統計圖表**：近 7 天餵奶次數、總奶量、尿布次數與每日趨勢

## 設定步驟（約 10 分鐘）

### 1. 註冊 Supabase（免費）

1. 到 [supabase.com](https://supabase.com) 用 email 註冊，建立一個新組織
2. 建立一個新專案（New project），區域選 **Southeast Asia (Singapore)** 離臺灣最近，記錄資料庫名稱、密碼（之後不會用到）
3. 等 1–2 分鐘專案初始化完成

### 2. 建立資料表

1. 到專案左側的 **SQL Editor**
2. 把 `supabase/setup.sql` 的內容整段複製、貼上，點 **Run** 執行
3. 看到 `Success. No rows returned` 就成功了

### 3. 填入你的專案資訊

1. 到 **Project Settings → API**
2. 複製 **Project URL** 和 **anon / public** key
3. 打開 `config.js`，把它們貼進對應的位置：

```js
window.APP_CONFIG = {
  SUPABASE_URL: "https://xxxx.supabase.co",   // 貼上你的 URL
  SUPABASE_ANON_KEY: "eyJ..."                // 貼上你的 anon key
};
```

### 4. 部署上線（選一種）

**方法 A：Netlify Drop（最簡單，免註冊帳號也行）**

1. 到 [app.netlify.com/drop](https://app.netlify.com/drop)
2. 把整個 `baby-tracker` 資料夾拖進去
3. 幾秒後會得到一個網址（如 `https://xxx.netlify.app`），可以在 Netlify 後台改成自訂子網域

**方法 B：GitHub Pages**

1. 建立一個 GitHub 倉庫，把 `baby-tracker` 資料夾內容 push 上去
2. 到倉庫 Settings → Pages，開啟 Pages
3. 網址會是 `https://你的用戶名.github.io/倉庫名/`

**方法 C：Vercel**：連 GitHub 倉庫一鍵部署，同上述。

> 🔒 **安全性說明**：真正保護資料的是**家庭代碼**（沒輸入代碼時，任何人都看不到、也寫不進去）。`config.js` 的 anon key 本來就是公開的客戶端金鑰，網頁本身任何人都連得到。所以請使用**隨機、不易猜**的代碼（不要直接用生日、姓氏等好猜的組合），網址只傳給家人。

### 5. 家人開始使用

1. 把網址傳給老婆和姊姊（或用 QR code）
2. 三人各自打開網址，取一個同一組的「家庭代碼」（例如 `SKY-7K9Q`），各自輸入
3. 之後任何一人新增的記錄，其他人在「今天」頁下拉重新整理（或等 60 秒自動同步）就會看到
4. iPhone 建議加入主畫面：Safari → 分享 → **加到主畫面**，就能全螢幕開啟

## 常見問題

- **資料安全嗎？** 資料存在你自己註冊的 Supabase 專案，只有輸入正確家庭代碼的裝置能讀寫。Supabase 免費方案每個月有 500 MB 資料庫與流量，對文字記錄來說非常夠用。
- **Supabase 免費方案會過期嗎？** 會。免費專案**連續 7 天沒有任何請求**會被暫停。遇到時登入 Supabase 後台，在專案列表按 **Restore** 即可恢復，資料不會消失。
- **可以換家庭代碼嗎？** 可以，到「設定」頁登出（清除代碼）就能加入別的家庭。
- **多人同時編輯會衝突嗎？** 不太可能，但設計上是「每人記錄自己寶寶的事件」，衝突機率極低。

## 技術說明

- 純 HTML/CSS/JS（vanilla JS，無 build step），用 [Supabase JS SDK](https://supabase.com/docs/reference/javascript)
- 所有資料操作透過 Supabase **RPC 函數**（SECURITY DEFINER），在資料庫端驗證家庭代碼
- 資料表：`families`、`babies`、`feed_logs`、`diaper_logs`（詳見 `supabase/setup.sql`）
- 圖示：`icons/`（PNG + SVG），PWA manifest 在 `manifest.webmanifest`

## 檔案結構

```
baby-tracker/
├── index.html          # 主頁面
├── styles.css          # 樣式（mobile-first）
├── app.js              # 全部邏輯
├── config.js           # ← 填入你的 Supabase URL/key
├── manifest.webmanifest  # PWA 設定
├── icons/              # App 圖示
├── supabase/
│   └── setup.sql       # ← 貼到 SQL Editor 執行
└── README.md           # 本文件
```

# 捷運美食地圖 eatingMap

在自繪的台北捷運路線示意圖上，記錄每一站附近好吃的店。點車站就能看到、新增、刪除這一站的店家，並一鍵用 Google Maps 搜尋。

| 手機：依類型篩選（麵食） | 手機：車站面板 |
|---|---|
| ![手機路線圖](docs/mobile-map.jpg) | ![手機車站面板](docs/mobile-station.jpg) |

![桌機深色模式](docs/desktop-dark.jpg)

## 功能

- **自繪路線示意圖**：六條路線（淡水信義、板南、松山新店、中和新蘆、文湖、環狀），轉乘站共用一點；可拖曳、雙指或滾輪縮放，也能用鍵盤 Tab＋Enter 操作。
- **找站**：輸入站名的一部分（例如「中山」）即可跳到該站；也能依路線列出全部車站。
- **店家記錄**：店名、類型、價位（$～$$$$）、評分（1–5 星）、想去／去過（可記日期）、備註；可以編輯與刪除。轉乘站（例如台北車站 R10／BL12）各線共用同一份清單；有記錄店家的車站在圖上會變成實心圓點（單線站用路線色、轉乘站用深色）。
- **依類型篩選**：選「麵食」等類型，地圖只標出有這類店的站、其他站變淡，清單與面板也跟著篩選。
- **深色模式**：預設跟隨系統，也可用右上按鈕切換自動／淺色／深色。
- **手機優先**：手機與平板用底部面板，桌機用右側欄；375px 寬也不會橫向捲動。
- **示範模式**：連不到後端時（例如 GitHub Pages），自動改存在瀏覽器裡，可從右上選單匯出／匯入 JSON 備份。

## 快速開始（Docker）

需要 [Docker](https://docs.docker.com/get-docker/)（含 Docker Compose）。

```bash
cp .env.example .env
docker compose up -d --build
```

打開 <http://localhost:3080>。資料存在 Docker volume `mongo-data`，重開機或 `docker compose down` 都不會消失（`docker compose down -v` 才會刪除）。

### 開發模式

掛載原始碼，改後端存檔會自動重啟，改前端重新整理即可：

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

開發模式會把 MongoDB 開在 `127.0.0.1:27017` 方便除錯；正式的 `docker-compose.yml` 不對外開 MongoDB。

### 不用 Docker

需要 Node.js 22 以上和一個 MongoDB：

```bash
cd server
npm install
MONGO_URL=mongodb://localhost:27017 PORT=3080 npm start
```

### 測試

```bash
cd server && npm install && npm test
```

## 設定（.env）

| 變數 | 預設 | 說明 |
|---|---|---|
| `PORT` | `3080` | 瀏覽器連的 port |
| `DB_NAME` | `eatingmap` | MongoDB 資料庫名稱 |

## 專案結構

```text
eatingMap/
├─ docker-compose.yml       # app＋mongo
├─ docker-compose.dev.yml   # 開發用覆蓋設定
├─ Dockerfile
├─ public/                  # 前端（Express 提供；也可直接放 GitHub Pages）
│  ├─ index.html
│  ├─ css/app.css
│  └─ js/
│     ├─ app.js             # 畫面與互動
│     ├─ map.js             # SVG 路線圖、拖曳與縮放
│     ├─ stations.js        # 站點與路線資料（前後端共用）
│     ├─ schema.js          # 欄位規則與驗證（前後端共用）
│     └─ store-api.js       # API 與瀏覽器儲存兩種資料來源
└─ server/                  # Express 5＋MongoDB 驅動 v6
   ├─ src/
   └─ test/
```

## API

| 方法 | 路徑 | 說明 |
|---|---|---|
| GET | `/api/health` | 健康檢查 |
| GET | `/api/stores?station=台北車站` | 某站的店家（新的在前） |
| GET | `/api/stores/counts?category=麵食` | 各站店家數（可依類型） |
| POST | `/api/stores` | 新增，body：`{ station, name, category?, price?, rating?, status?, visitedOn?, note? }` |
| PATCH | `/api/stores/:id` | 部分更新（車站不能改） |
| DELETE | `/api/stores/:id` | 刪除 |

驗證規則（`public/js/schema.js`，前後端共用）：站名必須是 `stations.js` 裡的站；店名 1–40 字；備註最多 200 字；類型須在選項內；價位 0–4、評分 0–5（0 表示未填）；狀態 `visited`（預設）或 `want`，去過日期為 `YYYY-MM-DD` 且只在去過時保留；同一站不能有同名店家（不分大小寫）。錯誤一律回 `{ "error": "訊息" }`。

## 部署到 GitHub Pages（示範模式）

`.github/workflows/pages.yml` 會把 `public/` 發布到 GitHub Pages。到 repo 的 **Settings → Pages → Build and deployment → Source** 選 **GitHub Actions** 後，push 到 `main` 就會自動部署。Pages 上沒有後端，會以示範模式運作。

## 關於路線圖

路線圖是本專案自己畫的簡化示意圖，只表達站序與轉乘關係，不是實際地理比例，也沒有使用台北捷運官方路線圖素材。路線代號與顏色依一般慣用標示。

## 從舊版升級

舊版（2022）以 `{ station: "r", station_number: 10 }` 存店家，新版改以實體車站名稱存（`{ station: "台北車站" }`），舊資料不會自動轉換。

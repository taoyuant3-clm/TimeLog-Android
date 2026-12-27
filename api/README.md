# 時記曆 API

手機、網頁版和這個 API 共用同一個私人倉庫 `timelog-data`。API 寫入後，已開啟的手機和網頁約半分鐘內自動更新。

## 登入

二選一：

- 設環境變數 `TIMELOG_TOKEN`：GitHub fine-grained 密鑰，只選 `timelog-data`，權限 Contents: Read and write。
- 不設密鑰：改用 `git`，沿用該環境已有的 GitHub 權限（Claude 的 GitHub App 要有 `timelog-data` 的存取權）。

密鑰不要寫進任何檔案或對話。

## 用法

只需 Python 3.9 以上，不用安裝套件。輸出為 JSON。時間是台北當地時間。

```sh
python3 timelog.py list 2027-01-04 2027-01-10          # 查詢一段日子，重複事項會展開
python3 timelog.py list 2027-01-01 2027-12-31 --text 週會
python3 timelog.py add --title "週會" --start 2027-01-05T14:30 --end 2027-01-05T15:30 --label 會議 --location "會議室" --remind 30
python3 timelog.py add --title "展覽" --start 2027-04-15 --end 2027-04-17 --remind 09:00   # 全日，最後一天也算
python3 timelog.py get <uid>
python3 timelog.py update <uid> --start 2027-01-06T10:00  # 只改時間，長度不變
python3 timelog.py delete <uid>                          # 90 天內可在 App「最近刪除」還原
python3 timelog.py labels
echo '[{"title":"A","start":"2027-01-05","uid":"plan-a"}]' | python3 timelog.py add-json   # 一次多項
```

| 欄位 | 說明 |
|---|---|
| `start` / `end` | `YYYY-MM-DD` 為全日；`YYYY-MM-DDTHH:MM` 為定時 |
| `label` | 標籤名稱（`labels` 可查）或 0–11 |
| `repeat` | `none` `daily` `weekdays` `weekly` `biweekly` `monthly` `yearly` |
| `remind` | 開始前幾分鐘；全日事項用 `09:00` 表示當天時間；`none` 取消 |
| `pending` | 日期待定。`start` 填預計月份內任何一天（建議月底），會列在該月份的月曆下方。命令列用 `--pending`；日期定了用 `update <uid> --start … --no-pending` |
| `uid` | 可自訂。同一 `uid` 再新增會變成更新，所以重跑不會重複 |

## 資料格式（自行開發時用）

倉庫內 `data.json`：`{"app":"timelog","version":3,"labels":[…],"labelsUpdated":ms,"events":[…],"deleted":[{"uid","at","event"}]}`，附件在 `att/`；超過 8 MB 的切成 `att/<檔名>.parts/001of012` 等多塊。直接修改時要：

1. 帶上讀取時的 blob `sha` 寫入（`PUT /contents/data.json`），409 就重讀再做。
2. 每次修改把該項 `updated` 設為 `max(現在, 原值+1)`。
3. 刪除時把整項移到 `deleted`，`at` 要大於 `updated`。

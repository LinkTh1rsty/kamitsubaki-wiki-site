---
book: repowiki
chapter: community-events-and-nearby
locale: ja
order: 8
title: "コミュニティ活動・公式カレンダー・近隣マップ"
summary: "ライブ情報の状態判定とキャッシュからカレンダーやコミュニティルートまでを追い、フォークの地図アダプター、グループ一覧、位置情報のプライバシー設計を説明します。"
---

> 公式カレンダーは `/v1/events` を利用します。コミュニティ活動には独立したバックエンドがあり、動的な詳細ページと sitemap を提供します。近隣マップ、同一オリジンの地図プロキシ、グループ管理は個人フォークの拡張です。

## 活動・イベントのデータ経路

### モジュールの責務

| モジュール | 責務 | インターフェースと依存関係 |
| --- | --- | --- |
| `src/lib/liveEventsClient.js` | ペイロードの正規化、東京の日付キーと状態の算出、キャッシュ管理 | `Intl`、`URL`、呼び出し側のストレージ |
| `src/lib/calendarMonth.js` | UTC の日付処理、月表示と予定一覧のマウント | `@fullcalendar/core`、`daygrid`、`list` |
| `src/lib/activityCenterState.mjs` | URL 状態の解析、日付範囲の算出、過去の活動の抽出 | `readActivityState`、`activityRange`、`transitionActivity`、`pastActivities` |
| `src/lib/activityClient.js` | 活動の取得・キャッシュ、カードと ICS リンクの生成、表示計測 | `getActivities`、`cachedActivities`、`activityCard`、`nextDeadline`、`trackActivity`、`observeActivities` |
| `src/scripts/liveEvents.js` | ライブを定期取得し、閲覧者と東京の時刻で最大 4 件表示 | `liveEventsClient.js`、`loadingStatus.mjs` |
| `src/scripts/eventsCalendar.js` と `src/scripts/communityCalendar.js` | 公式イベントとコミュニティ予定を読み込み、グリッドと一覧を同期 | `CalendarMonth.astro`、`calendarMonth.css`、`calendarMonthRange` |
| `src/scripts/activityCenter.js` | 活動センターを制御し、取得元、月、表示形式、選択日、絞り込み、通信状態を管理 | `initActivityCenter`、FullCalendar、`activityClient.js` |
| `functions/_shared/communityPage.mjs` | 詳細 SSR、代替テンプレート、Markdown とリンクの処理、SEO、sitemap | `micromark`、`gfm()`、`activityPresentation.mjs`、`traditionalChinese.mjs` |

### イベントの構造と時刻に基づく状態

`normalizeEventsPayload(payload)` は配列または `{events: [...]}` を受け付けます。別の構造では `TypeError` を投げ、不正な行を除外して `Date.parse(startAt)` の昇順で返します。

| 入力 | 正規化ルール |
| --- | --- |
| `id`、`title` | ID は文字列化し、省略時は開始時刻とインデックスを組み合わせる。タイトルの前後の空白を除き、空なら行を除外 |
| `artist`、`location` | 文字列の前後の空白を除き、ほかの値は空文字列にする |
| `startAt`、`endAt` | `startAt` を解析できなければ行を除外し、解析できない `endAt` は `undefined` とする |
| `allDay`、`status` | 真偽値の `true` のみ終日扱い。`live`、`upcoming`、`ended`、`cancelled` を保持し、それ以外は `upcoming` |
| `url` | `isSafeHttpUrl()` は `http:` と `https:` を許可し、不正な値を空にする |

`resolveEventStatus(event, now)` は最初に `cancelled` を維持し、開始時刻が不正なら `upcoming` を返します。終日イベントは `getJapanDateKey` で東京の今日と比較し、未来・当日・過去を `upcoming`・`live`・`ended` に割り当てます。時刻付きイベントは開始前が `upcoming`、`[startAt, liveUntil)` が `live`、以降が `ended` です。`liveUntil` は有効な `endAt`、または開始から `LIVE_STATUS_DEFAULT_DURATION_MS`（6 時間）後です。活動カードには別に `ongoing`、`ended`、`cancelled`、`postponed` のバッジがあります。日程の `kind` は `timed`、`allDay`、`undated` のいずれかで、日付表示とカレンダー出力に影響します。

### 時刻処理とキャッシュ

`LIVE_EVENTS_TIME_ZONE` は `Asia/Tokyo` です。`getJapanDateKey` は `Intl.DateTimeFormat('en-CA')` の日付部分から `YYYY-MM-DD` を組み立て、`getEventDateKey` はそれを `startAt` に適用します。`formatEventTime` は東京の `HH:mm` または `allDayLabel` を表示します。`formatEventDateTime` は月日を含み、タイムゾーンを指定できます。`getVisitorTimeZone` の既定値は `UTC` で、`formatUtcOffset` は `GMT±HH:MM` を返します。`buildEventsUrl` は末尾スラッシュを除いて `/v1/events` を追加し、空でないクエリ値を渡します。

| 項目 | ライブキャッシュ | 活動センターキャッシュ |
| --- | --- | --- |
| キー | `kamitsubaki-live-events:v1` とエンコード済みの `apiBase`、`locale`、`date`。末尾スラッシュの有無は影響しない | `activity-center:v1:*` |
| 書き込み | `writeLiveEventsCache` は `{version: 1, savedAt, events}` を保存し、失敗時は `false` | `getActivities` が取得成功後にスナップショットを保存。最大 24 件、保持期間は最大 24 時間 |
| 読み込みと代替処理 | `readLiveEventsCache` はバージョン・時刻・イベント行を検証し、破損、欠落またはアクセス不可なら `null` | `AbortError` 以外ではスナップショットを試し、ヒット時に `{stale: true, available: true, fetchedAt}` を返す |

1. ウィジェットはキャッシュを読んでから API に問い合わせます。成功時は正規化して表示を更新し、失敗時はスナップショットを使います。ヒットしなければ一覧を消してエラーを表示します。
2. `finally` で `LIVE_EVENTS_POLL_INTERVAL`（30 秒）の定期取得を再設定します。ページが非表示の間は停止します。

### カレンダー描画

日付計算の基準は UTC 正午の `T12:00:00Z` です。`addCalendarDays` は 86400000 ミリ秒単位で加減して ISO 日付を返し、`shiftCalendarMonth` は月初に `setUTCMonth` を適用します。`calendarMonthRange` は既定で当月を対象とし、`includeOutside` が真なら `weekStartsOn` に合わせて前に広げ、両端を含む 42 日分の `{from,to}` を返します。

1. `CalendarMonth.astro` は公式用に `[data-events-calendar-grid]`、コミュニティ用に `[data-calendar-grid]` を出力します。活動センター固有の `[data-activity-native]` は `activityCenter.js` がマウントします。
2. `eventsCalendar.js` が `from/to` のデータを取得し、正規化したイベントを東京の日付キーで `{id, startDate, endDate}` に変換します。グリッドと一覧は選択日を共有します。
3. `renderCalendarMonth` は core と daygrid を遅延読み込みし、`generation` の変更またはコンテナの取り外しを検知したら終了します。日付ごとに `groupId` または `id` でまとめ、`aria-pressed` と `aria-label` 付きのボタン、最大 2 件のプレビュー、残件数 `+N` を描画します。
4. 月表示は `timeZone:'UTC'` と `initialView:'dayGridMonth'` を使います。ツールバー、標準の曜日見出し、ナビゲーション、編集を無効にし、6 週を維持します。更新は `batchRendering`、`setOption`、`gotoDate` を使います。破棄時は `generation` を進め、`IntersectionObserver` を切断し、Calendar と WeakMap の項目を破棄します。
5. `renderCalendarAgenda` は独立した `agendaInstances` を持ち、`selected` の有無に応じて `listDay` または `listMonth` を選びます。同日同グループの項目を終日イベントにまとめ、`extendedProps` の `{group, day}` を `renderEntry` に渡します。

### 活動センターの状態と検索範囲

| フィールド | 制約 |
| --- | --- |
| `source`、`month` | `official` または `community`。既定値はオプションによる。月は有効な `YYYY-MM` が必要で、無効なら当月を使用 |
| `view`、`range` | `calendar` または `agenda`。モバイルの既定は予定一覧。`next`、`deadline`、`past` を受け付け、既定値は `month` |
| `date`、`deadlines`、`pastOffsetDays` | `date` は `YYYY-MM-DD` 形式のみ。`deadlines=0` で締切を非表示。オフセットは 0～36500 の安全な整数とし、365 の倍数に切り下げ |

| モード | 検索の日付範囲 |
| --- | --- |
| `past` | `today-365-pastOffsetDays` から `today-pastOffsetDays-(pastOffsetDays?1:0)`。前の期間へ進むたびに隣の期間を選択 |
| キーワード付きの `month` | `today-270` から `today+90`。キーワードでの絞り込みはバックエンド |
| `next`、`deadline` | `today` から `today+29` |
| 既定の `month` | 月初以前の直近の月曜から `from+41` まで |

`transitionActivity` は状態のコピーを返します。`calendar` は月表示へ戻し、`agenda` は選択日を維持し、`today` は今日を選択します。`prev` と `next-month` は月を移動し、`older` は上限まで過去へのオフセットを 365 増やします。ほかの範囲では予定一覧へ戻し、オフセットをゼロにします。`pastActivities` は日付なし、中止、延期を除外します。終日は終了日で判定し、時刻付きは `endAt` と日程のタイムゾーンを使います。ID で重複を除いて終了日を範囲で絞り込み、終了日・時刻の降順と ID の昇順で並べます。

### コミュニティ詳細と動的 sitemap

`functions/[locale]/community/activities/[id].js` は `apply` と `read` を `env.ASSETS.fetch` に、それ以外を `renderCommunityPage(context, 'activity')` に渡します。シリーズの `series/[id].js` では `read` を静的アセットとして配信します。

| 段階 | 契約 |
| --- | --- |
| パラメーターと API | 対応 5 言語、ID は ASCII 小文字・数字・ハイフンで最大 100 文字。接続先は `COMMUNITY_API_URL`、`PUBLIC_COMMUNITY_API_URL`、`https://api.kamitsubaki.wiki` の順 |
| 取得と代替表示 | `Accept: application/json` と 10 秒のタイムアウトで取得し、`kind` と `title` を検証する。404 は一覧へのリンク、503 は再試行リンクも表示 |
| 本文とメタデータ | `micromark`、`gfm()`、`gfmHtml()` では危険な HTML とプロトコルを無効にする。外部リンクに `noopener noreferrer` を付与し、活動リンクは `safeActivityUrl` で確認する。繁体字は `convertChineseValue` を使う。テンプレートの `data-community-document`、`data-community-content`、canonical、OG、Twitter、hreflang、`WebPage` JSON-LD を更新 |
| 日程点とリンク | 時刻付きのシリーズ日程は `startAt` を `data-community-local-time` に入れる。`doc.links`、`doc.sourceUrl`、`doc.organizerUrl` と利用できるシリーズへのリンクをまとめる。`data.points` が空でなく日程が `undated` 以外の活動に個別 ICS を出力 |

`articleSitemap` は `/api/articles/sitemap` を最大 100 ページ取得します。記事 ID は最大 120 文字、原文言語は `zh`、`ja`、`en` で、不正な行は除外します。中国語の記事は中国語 3 ロケールへ展開します。`communitySitemap` は `/api/community-activities/sitemap` を最大 200 ページ取得し、100 文字以内の ID と `activity` または `series` の種別を検証して各行を 5 言語に展開します。どちらも `offset` でページ送りし、`nextOffset === null` で終了します。次のオフセットは現在値より大きい整数です。有効な更新日付を `lastmod` に使います。失敗時はキャッシュなしの 503 を返し、正常なコミュニティ XML は 30 秒キャッシュします。

### 活動 API とトラブルシューティング

| エンドポイント | 契約 |
| --- | --- |
| `/v1/events` | GET。 `from`、`to`、`date`、`locale`。配列または `{events: [...]}` |
| `/api/activity-center` と `/api/activity-center/metrics` | GET は期間、キーワード、場所などで絞り、`{items, points, undated, cache}` を返す。表示・クリック計測は POST と `credentials:'omit'`、`keepalive:true` |
| `/api/community-activities/items/{id}` と `/api/community-activities/series/{id}` | GET で活動またはシリーズの詳細を取得 |
| `/api/activity-center/official/items/{id}/calendar.ics`、`/api/community-activities/items/{id}/calendar.ics`、`/api/community-activities/calendar.ics` | GET。言語または絞り込み条件に応じ、公式の単体、コミュニティの単体または一括の購読を生成 |

月のセルが空なら日付範囲と `entries` を確認してください。月を切り替えても古い日付が出る場合は `gotoDate` と `generation` を確認します。ライブ状態にはタイムゾーンと `endAt`、活動 API 障害にはステータスコード、`COMMUNITY_API_URL`、キャッシュの `fetchedAt`、sitemap のオフセットを調べます。ライブウィジェットはポーリングを使用します。SSE の解析は `src/lib/aiStream.mjs` と観測者サイドバーが担当します。[エッジ関数と API](/ja/docs/repowiki/edge-functions-and-apis/)を参照してください。

## 場所選択と近隣マップ

### 場所ディレクトリ

`src/lib/communityLocationPicker.js` は Tom Select をラップし、`createCommunityLocationPicker` を公開します。`/api/community-activities/locations` から国・地域、行政区、都市、タイムゾーンを取得し、`ready`、`set`、`read`、`destroy` を返します。国・地域を選ぶと下位候補が変わり、都市のキーワード検索では `city:64500` のような ID を記録します。最大 64 件のキャッシュ、15 秒のタイムアウト、検索頻度の制御を使い、古い応答は `generation` と `cityGeneration` で破棄します。障害時は入力を保持して再試行を表示します。`locationPrecision` は `catalog`、`manual`、`pending` を区別します。フォークのコミュニティグループ編集画面もこの選択部品を使います。

### 近隣マップの座標とプライバシー（フォーク）

クライアントは地図の表示範囲とマーカーを WGS84 で保持します。高徳アダプターは SDK 境界で GCJ-02 に変換します。`coords.mjs` は Krasovsky 1940 でオフセットを求め、逆変換では最大 4 回反復し、範囲外の座標はそのまま返します。緯度・経度の範囲も検証します。共有では geohash セル（`CELL_PRECISION=7`、約 153 メートル）を送ります。サーバーにはセル、中心、精度、時刻、取得元を保存します。公開概要は `cell`、`center`、`distanceM`、`accuracyM`、`updatedAt`、`approximate`、`online` を含みます。距離は量子化した精度で表示し、端末の生座標はクライアントに留めます。

`encodeGeohash` と `decodeGeohashCenter` がセルの符号化と中心の復号を担います。`geohashNeighbors` は 3×3 の近傍を求め、`candidatePrefixes` は半径に応じて 4・5・6 桁の接頭辞を選びます。`nearby_shares` の接頭辞と時刻のインデックスで候補を絞り、`haversineMeters` で距離を算出します。`/api/nearby/*` は取得時に半径で絞り、共有時には同 API にセルを送信します。

### 地図アダプターと同一オリジンプロキシ（フォーク）

`src/lib/nearby/map/index.mjs` の `createMapController(options)` は `PROVIDER_MODULES`（`amap`、`tianditu`、`google`）から地図を読み込みます。自動モードでは設定順に試行します。主な設定は `container`、`theme`、`view`、`providers`、`timeoutMs`（既定値 8000）、`storage`、`labels`、コールバック、`language`、`region` です。`MapControllerError` は `code`、`provider`、`reason`、`cause`、`providersTried`、`skippedProviders` を返し、実行中の障害では別のアダプターに切り替えます。

| インターフェース | 動作 |
| --- | --- |
| `getView`、`setView`、`fitBounds` | WGS84 の中心とズームを読み書き。単一点では中心を合わせ、ズームを制限 |
| `setTheme`、`renderMarkers`、`setActiveCell` | テーマを同期し、マーカーとクラスタの差分を投影に反映し、セルを強調 |
| `setManualPickMode`、`switchProvider`、`destroy` | 手動選択は WGS84 を返す。切り替え時に準備状態と帰属表示を更新。破棄時にアニメーション、監視、SDK リスナーを解除 |
| `amap.mjs` | `webapi.amap.com` から V2 SDK を取得し、`lngLatToContainer` で投影、`setMapStyle` でテーマを変更。移動、ズーム、ドラッグ、サイズ変更を統一通知 |
| `google.mjs`、`tianditu.mjs` | Google は `loading=async` と `OverlayView` を使い、`gm_authFailure` をコントローラーに通知。天地図はタイルレイヤーを利用 |

高徳は共有の `inflightLoad` で初めに `AMAP_READY_PATH` を確認します。204 の後に `window._AMapSecurityConfig.serviceHost` を設定して SDK を読み込みます。Pages の `functions/_AMapService/[[path]].js` は `src/lib/nearby/amapService.mjs` の `handleAmapService` に処理を委譲します。プロキシは同一オリジンの GET、許可リスト内のパス、`AMAP_JS_KEY` に一致する単一のキーを要求します。サーバーは `AMAP_SECURITY_CODE` から `jscode` を設定し、リダイレクトを手動処理し、8 秒でタイムアウトします。応答 Cookie を除去し、`no-store` を返します。ヘルスチェックは準備状態だけを検証します。ブラウザーは `PUBLIC_AMAP_KEY` を使用し、従来の `PUBLIC_AMAP_SECURITY_CODE` はビルド時に `excludeLegacyMapSecret` が除去します。

### グループ一覧とレビュー（フォーク）

`src/lib/communityGroups/` の `client.mjs` は `/api/community-groups` のベース URL を組み立てます。`http.mjs` は CORS、ルーティング、認証、エラー、DB の可用性を処理し、`service.mjs` に SQL を集約します。`list` は状態、NFKC 検索、件数、カーソルを処理します。`facets` は国・地域、行政区、都市で集計し、`getItem` は公開レコードを取得します。編集は `save`、レビューは `reviewList`、`reviewDetail`、`decide`、`reply` を利用し、書き込み時にバージョン確認と重複排除を行います。

`community_groups` テーブルは `status`、`source_locale`、`translations_json`、プラットフォームと招待の識別子、参加方法、場所階層、タグ、関連エンティティ、確認時刻を持ちます。状態は `published`、`stale`、`archived` です。ナビゲーションは `facets` の国・地域 → 行政区 → 都市を使います。行政区データは `public/maps/community-groups/cn.json` と `jp.json` にあります。改訂、レビューの版、イベント、メッセージ、通報は補助テーブルに格納します。通報プロキシは短時間有効な HMAC 識別子を使い、サービスが重複除外とレート制御を行って `stale_reports_count` を更新します。エラーには `version_conflict`、`duplicate_group`、`rate_limited`、`origin_not_allowed`、`unauthorized` があります。

### 実行設定と障害調査（フォーク）

`nearby-service/worker.mjs` は D1 を使い、地図リクエストを `handleAmapService` に渡します。グループは `COMMUNITY_GROUPS_DB` を使い、省略時に `NEARBY_DB` へフォールバックします。`scripts/nearby-dev-server.mjs` は HTTP ハンドラーとアダプターを共有し、`node:sqlite` を使います。既定は `127.0.0.1:8788` と `.local/nearby-dev.sqlite` です。起動時に `NEARBY_DEV_HOST`、`NEARBY_DEV_PORT`、`NEARBY_DEV_DATABASE` を読み取り、`nearby-service/migrations/0001_nearby.sql` を適用し、グループ用スキーマを初期化します。`pnpm nearby:dev` で起動し、`pnpm nearby:dev:seed` でサンプルを読み込みます。Astro は `NEARBY_DEV_SERVER=1` で地図リクエストをプロキシします。

| 症状 | 調べる箇所 |
| --- | --- |
| プロキシが 403/503 | 接続先、サイトのオリジン、`AMAP_JS_KEY` とサーバー側 `AMAP_SECURITY_CODE` を確認。準備完了時は 204 |
| 地図が空白、または座標ずれ | コンテナ寸法、`providersTried`、SDK 認証、代替アダプターを確認。座標変換はアダプター境界で実行 |
| グループが空、または起動に失敗 | 場所ディレクトリ、公開済み改訂、SQLite 移行、D1 ID とバインディング名を確認。別オリジンは `NEARBY_ALLOWED_ORIGINS` |

本番とローカルのビルド設定については、[ビルドと品質ツールチェーン](/ja/docs/repowiki/build-and-quality-toolchain/)を参照してください。

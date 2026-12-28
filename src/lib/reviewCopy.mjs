const common={
 zh:{title:'我的审查记录',intro:'查看审核时间轴、回复讨论，并在请求修改后提交新修订。',back:'我的投稿',backToList:'返回审查列表',loading:'正在读取…',login:'登录后查看本人的审查记录',failure:'读取失败，请重试。',retry:'重新读取',empty:'暂无审查记录',open:'查看时间轴',discussion:'讨论与意见',timelineHeading:'审核时间轴',versions:'修订历史',reply:'回复',send:'提交回复',draft:'修改后重新提交',submit:'提交新修订',submitted:'新修订已进入审核，旧版本与意见已保留。',body:'正文',name:'标题',note:'已提交版本只读。重提会形成新修订和新轮次。',saved:'回复已保存',change:'账号已变化，请重新读取。',status:'状态',source:'查看提交内容',summary:'简介',needsChangesTitle:'审核组已退回修改，请按以下建议调整后重新提交',guidanceTitle:'审核进度与沟通说明'},
 en:{title:'My reviews',intro:'Follow the review timeline, reply to feedback, and submit new revisions when changes are requested.',back:'My submissions',backToList:'Back to review list',loading:'Loading…',login:'Sign in to view your reviews',failure:'Unable to load. Please retry.',retry:'Reload',empty:'No reviews yet',open:'Open timeline',discussion:'Discussion and feedback',timelineHeading:'Review timeline',versions:'Revision history',reply:'Reply',send:'Post reply',draft:'Revise and resubmit',submit:'Submit new revision',submitted:'New revision submitted. Previous revisions and feedback are preserved.',body:'Body',name:'Title',note:'Submitted revisions are read-only. Resubmission creates a new revision and round.',saved:'Reply saved',change:'Account changed. Please reload.',status:'Status',source:'View submission',summary:'Summary',needsChangesTitle:'Changes were requested — update your draft based on the notes below and resubmit',guidanceTitle:'Review progress & notes'},
 ja:{title:'自分の審査記録',intro:'審査タイムラインを確認して返信し、修正依頼後に新しい版を提出できます。',back:'自分の投稿',backToList:'審査一覧に戻る',loading:'読み込み中…',login:'ログインして自分の審査を確認',failure:'読み込めません。再試行してください。',retry:'再読み込み',empty:'審査記録はありません',open:'タイムラインを見る',discussion:'議論と意見',timelineHeading:'審査タイムライン',versions:'版の履歴',reply:'返信',send:'返信を送信',draft:'修正して再提出',submit:'新しい版を提出',submitted:'新しい版を提出しました。以前の版と意見は保持されます。',body:'本文',name:'タイトル',note:'提出済みの版は読み取り専用です。再提出は新しい版と審査回を作成します。',saved:'返信を保存しました',change:'アカウントが変更されました。再読み込みしてください。',status:'状態',source:'提出内容を見る',summary:'概要',needsChangesTitle:'修正が依頼されています。以下の意見をもとに修正して再提出してください',guidanceTitle:'審査の進捗とご案内'},
 'zh-tw':{title:'我的審查記錄',intro:'查看審核時間軸、回覆討論，並在請求修改後提交新修訂。',back:'我的投稿',backToList:'返回審查列表',loading:'正在讀取…',login:'登入後查看本人的審查記錄',failure:'讀取失敗，請重試。',retry:'重新讀取',empty:'暫無審查記錄',open:'查看時間軸',discussion:'討論與意見',timelineHeading:'審核時間軸',versions:'修訂歷史',reply:'回覆',send:'提交回覆',draft:'修改後重新提交',submit:'提交新修訂',submitted:'新修訂已進入審核，舊版本與意見已保留。',body:'正文',name:'標題',note:'已提交版本唯讀。重提會形成新修訂和新輪次。',saved:'回覆已儲存',change:'帳號已變更，請重新讀取。',status:'狀態',source:'查看提交內容',summary:'簡介',needsChangesTitle:'審核組已退回修改，請依以下建議調整後重新提交',guidanceTitle:'審核進度與溝通說明'},
 'zh-hk':{title:'我的審查記錄',intro:'查看審核時間軸、回覆討論，並在請求修改後提交新修訂。',back:'我的投稿',backToList:'返回審查列表',loading:'正在讀取…',login:'登入後查看本人的審查記錄',failure:'讀取失敗，請重試。',retry:'重新讀取',empty:'暫無審查記錄',open:'查看時間軸',discussion:'討論與意見',timelineHeading:'審核時間軸',versions:'修訂歷史',reply:'回覆',send:'提交回覆',draft:'修改後重新提交',submit:'提交新修訂',submitted:'新修訂已進入審核，舊版本與意見已保留。',body:'正文',name:'標題',note:'已提交版本唯讀。重提會形成新修訂和新輪次。',saved:'回覆已儲存',change:'帳戶已變更，請重新讀取。',status:'狀態',source:'查看提交內容',summary:'簡介',needsChangesTitle:'審核組已退回修改，請按以下建議調整後重新提交',guidanceTitle:'審核進度與溝通說明'}
};
const states={zh:{pending:'待审核',rejected:'请求修改',approved:'已通过',draft:'草稿'},en:{pending:'Pending review',rejected:'Changes requested',approved:'Approved',draft:'Draft'},ja:{pending:'審査待ち',rejected:'修正依頼',approved:'承認済み',draft:'下書き'},'zh-tw':{pending:'待審核',rejected:'請求修改',approved:'已通過',draft:'草稿'},'zh-hk':{pending:'待審核',rejected:'請求修改',approved:'已通過',draft:'草稿'}};
const recovery={zh:{unrecorded:'提交时间未记录',discard:'放弃尚未提交的回复或修改并重新读取？'},en:{unrecorded:'Submission time not recorded',discard:'Discard unsent replies or changes and reload?'},ja:{unrecorded:'提出日時は未記録です',discard:'未送信の返信や変更を破棄して再読み込みしますか？'},'zh-tw':{unrecorded:'提交時間未記錄',discard:'放棄尚未提交的回覆或修改並重新讀取？'},'zh-hk':{unrecorded:'提交時間未記錄',discard:'放棄尚未提交的回覆或修改並重新讀取？'}};
const githubStates={
 zh:{open:'待审核',changes:'请求修改',closed:'已关闭',merged:'已合并 · 等待公开',published:'已公开',failed:'已合并 · 公开失败',paused:'同步已暂停',conflict:'需要处理版本冲突'},
 en:{open:'Pending review',changes:'Changes requested',closed:'Closed',merged:'Merged · awaiting publication',published:'Published',failed:'Merged · publication failed',paused:'Sync paused',conflict:'Version conflict'},
 ja:{open:'審査待ち',changes:'修正依頼',closed:'終了',merged:'マージ済み・公開待ち',published:'公開済み',failed:'マージ済み・公開失敗',paused:'同期停止中',conflict:'版の競合'},
 'zh-tw':{open:'待審核',changes:'請求修改',closed:'已關閉',merged:'已合併 · 等待公開',published:'已公開',failed:'已合併 · 公開失敗',paused:'同步已暫停',conflict:'需要處理版本衝突'},
 'zh-hk':{open:'待審核',changes:'請求修改',closed:'已關閉',merged:'已合併 · 等待公開',published:'已公開',failed:'已合併 · 公開失敗',paused:'同步已暫停',conflict:'需要處理版本衝突'}
};
const timelineExtra={
 zh:{
  kinds:{articles:'文章',entries:'词条',timeline:'时间轴',gallery:'图库',sets:'设定组',community:'企划',groups:'同好群'},
  roles:{author:'作者',reviewer:'审核员',github:'GitHub PR'},
  threadState:{open:'讨论中',resolved:'已解决'},
  reviewState:{APPROVED:'已批准',CHANGES_REQUESTED:'请求修改',COMMENTED:'评论',DISMISSED:'已撤回评审'},
  events:{submitted:'提交了审核',approved:'批准通过',rejected:'退回修改',changes:'请求修改',withdrawn:'撤回了投稿',merged:'已合并主干',published:'已公开上线',resubmitted:'提交了新修订',comment:'发表了意见',fallback:'更新了审核记录'},
  roundSubmitted:'第 {n} 轮提交',
  viewSnapshot:'展开查看本轮提交正文快照',
  quoteHead:'引用正文',
  githubCommentView:'在 GitHub 查看 ↗',
  githubCommentReadonly:'同步自 GitHub PR（只读）',
  noTimelineItems:'尚无审核动态，你可以在下方补充说明或等待审核员反馈。',
  emptyHint:'你提交的文章、词条、时间轴、图库、企划与同好群审核记录都会集中显示在这里。',
  goCreator:'前往创作者中心',
  goContribute:'发起新投稿',
  snapshot:{
   summary:'简介 / 摘要',category:'分类',locale:'语言',related:'关联词条',date:'日期',tracks:'叙事轨道',eventTypes:'事件类型',importance:'重要度',sources:'参考来源',author:'作者 / 署名',sourceTitle:'出处名称',sourceUrl:'来源链接',rightsBasis:'使用依据',rightsEvidence:'授权说明',character:'关联人物',form:'形态 / 分类',tags:'标签',organizer:'主办方',mode:'参与方式',location:'地点',timeZone:'时区',schedule:'活动日程',links:'参与链接',platform:'平台',groupCode:'群号 / ID',inviteUrl:'邀请链接',joinMode:'加群方式',sizeTier:'人数规模',path:'文件路径',rawFields:'查看原始字段',body:'正文内容',
   rights:{official:'官方公开素材',original:'原创投稿',authorized:'已获授权'},
   modes:{online:'线上',offline:'线下',hybrid:'线上＋线下'}
  },
  github:{
   title:'GitHub PR 同步与自动化检查',
   openPr:'打开 GitHub PR ↗',
   openPreview:'打开变更预览 ↗',
   syncNow:'同步最新状态',
   syncing:'正在同步…',
   synced:'已同步最新 GitHub 状态',
   retrySync:'重试同步',
   branch:'分支',
   path:'文件',
   changedFields:'变更字段',
   lastSynced:'最近同步',
   checksSummaryPass:'全部 {ok}/{total} 项自动化检查已通过',
   checksSummaryFail:'{fail} 项检查未通过 · 共 {total} 项',
   checksSummaryPending:'自动化检查运行中（已通过 {ok}/{total}）',
   checksEmpty:'尚未收到 GitHub Actions 检查记录，可点击上方按钮手动刷新。',
   checkPass:'通过',
   checkFail:'失败',
   checkRunning:'运行中',
   viewLogs:'查看日志 ↗',
   syncErrorTitle:'GitHub 同步出现异常',
   requestId:'请求编号'
  },
  steps:{
   pr:[
    {label:'提交稿件',caption:'第 {rounds} 轮'},
    {label:'同步 GitHub PR',pending:'正在同步分支与 PR',error:'同步受阻，需重试或处理冲突',ready:'分支与 PR 已就绪'},
    {label:'审阅与 CI 校验',done:'评审与检查已通过',warning:'需按反馈或检查结果调整',current:'等待维护者审阅与校验'},
    {label:'合并与部署上线',done:'已发布至主站',merging:'已合入主干，等待构建发布',failed:'构建部署失败，维护者排查中',upcoming:'合并后自动部署上线'}
   ],
   site:[
    {label:'投稿已提交',caption:'第 {rounds} 轮'},
    {label:'编务审阅',pending:'正在核查正文与来源',rejected:'已给出修改意见',done:'审阅已完成'},
    {label:'审核决议',rejected:'请按意见修改后重提',approved:'已批准公开',upcoming:'等待通过或退回修改'},
    {label:'公开上线',approved:'已在主站公开',upcoming:'批准后立即公开'}
   ]
  }
 },
 en:{
  kinds:{articles:'Article',entries:'Entry',timeline:'Timeline',gallery:'Gallery',sets:'Design set',community:'Project',groups:'Fan group'},
  roles:{author:'Author',reviewer:'Reviewer',github:'GitHub PR'},
  threadState:{open:'Open',resolved:'Resolved'},
  reviewState:{APPROVED:'Approved',CHANGES_REQUESTED:'Changes requested',COMMENTED:'Commented',DISMISSED:'Dismissed'},
  events:{submitted:'submitted for review',approved:'approved this submission',rejected:'requested changes',changes:'requested changes',withdrawn:'withdrew this submission',merged:'merged into main',published:'published live',resubmitted:'submitted a new revision',comment:'commented',fallback:'updated the review'},
  roundSubmitted:'Round {n} submission',
  viewSnapshot:'Inspect submitted snapshot for round {n}',
  quoteHead:'Quoted passage',
  githubCommentView:'View on GitHub ↗',
  githubCommentReadonly:'Synced from GitHub PR (read-only)',
  noTimelineItems:'No review activity yet. Add notes below or wait for reviewer feedback.',
  emptyHint:'All review timelines for your articles, wiki entries, chronicle events, gallery uploads, fan projects, and fan groups appear here.',
  goCreator:'Open Creator Center',
  goContribute:'Start a contribution',
  snapshot:{
   summary:'Summary',category:'Category',locale:'Locale',related:'Related entries',date:'Date',tracks:'Tracks',eventTypes:'Event types',importance:'Importance',sources:'Sources',author:'Creator',sourceTitle:'Source',sourceUrl:'Source URL',rightsBasis:'Basis for use',rightsEvidence:'Authorization',character:'Character',form:'Form',tags:'Tags',organizer:'Organizer',mode:'Format',location:'Location',timeZone:'Time zone',schedule:'Schedule',links:'Links',platform:'Platform',groupCode:'Group code',inviteUrl:'Invite link',joinMode:'Join mode',sizeTier:'Group size',path:'File path',rawFields:'Inspect raw fields',body:'Body',
   rights:{official:'Official public material',original:'Original work',authorized:'Authorized use'},
   modes:{online:'Online',offline:'In person',hybrid:'Online + in person'}
  },
  github:{
   title:'GitHub PR sync & automated checks',
   openPr:'Open GitHub PR ↗',
   openPreview:'Open preview ↗',
   syncNow:'Sync status',
   syncing:'Syncing…',
   synced:'Synced latest GitHub status',
   retrySync:'Retry sync',
   branch:'Branch',
   path:'Path',
   changedFields:'Changed fields',
   lastSynced:'Last synced',
   checksSummaryPass:'All {ok}/{total} checks passed',
   checksSummaryFail:'{fail} of {total} checks failed',
   checksSummaryPending:'Checks running ({ok}/{total} passed)',
   checksEmpty:'No GitHub Actions check runs recorded yet. Click Sync status to refresh.',
   checkPass:'Passed',
   checkFail:'Failed',
   checkRunning:'Running',
   viewLogs:'Details ↗',
   syncErrorTitle:'GitHub sync error',
   requestId:'Request ID'
  },
  steps:{
   pr:[
    {label:'Draft submitted',caption:'Round {rounds}'},
    {label:'GitHub PR sync',pending:'Syncing branch & PR',error:'Sync needs retry or conflict fix',ready:'Branch & PR ready'},
    {label:'Review & CI checks',done:'Review & checks passed',warning:'Action needed from feedback or CI',current:'Awaiting review & CI checks'},
    {label:'Merge & publish',done:'Published on site',merging:'Merged, awaiting deploy',failed:'Deploy failed — investigating',upcoming:'Auto-deploys after merge'}
   ],
   site:[
    {label:'Submitted',caption:'Round {rounds}'},
    {label:'Editorial review',pending:'Checking content & sources',rejected:'Feedback provided',done:'Review complete'},
    {label:'Decision',rejected:'Revise & resubmit',approved:'Approved for publication',upcoming:'Awaiting decision'},
    {label:'Published',approved:'Live on site',upcoming:'Publishes upon approval'}
   ]
  }
 },
 ja:{
  kinds:{articles:'記事',entries:'項目',timeline:'年表',gallery:'ギャラリー',sets:'設定資料',community:'企画',groups:'グループ'},
  roles:{author:'投稿者',reviewer:'審査員',github:'GitHub PR'},
  threadState:{open:'議論中',resolved:'解決済み'},
  reviewState:{APPROVED:'承認済み',CHANGES_REQUESTED:'修正依頼',COMMENTED:'コメント',DISMISSED:'取り下げ'},
  events:{submitted:'審査に提出しました',approved:'承認しました',rejected:'修正を依頼しました',changes:'修正を依頼しました',withdrawn:'投稿を取り下げました',merged:'メインにマージされました',published:'公開されました',resubmitted:'新しい版を提出しました',comment:'コメントしました',fallback:'審査記録を更新しました'},
  roundSubmitted:'第 {n} 回提出',
  viewSnapshot:'第 {n} 回提出のスナップショットを見る',
  quoteHead:'引用箇所',
  githubCommentView:'GitHub で見る ↗',
  githubCommentReadonly:'GitHub PR から同期（読み取り専用）',
  noTimelineItems:'まだ審査履歴はありません。下から補足情報を投稿できます。',
  emptyHint:'記事・項目・年表・ギャラリー・企画・ファングループの審査タイムラインがここにまとまります。',
  goCreator:'クリエイターセンターへ',
  goContribute:'新しく投稿する',
  snapshot:{
   summary:'概要',category:'カテゴリ',locale:'言語',related:'関連項目',date:'日付',tracks:'軌道',eventTypes:'種類',importance:'重要度',sources:'出典',author:'作者',sourceTitle:'出典名',sourceUrl:'出典 URL',rightsBasis:'利用根拠',rightsEvidence:'許可の説明',character:'人物',form:'形態',tags:'タグ',organizer:'主催',mode:'開催形式',location:'場所',timeZone:'タイムゾーン',schedule:'日程',links:'関連リンク',platform:'プラットフォーム',groupCode:'グループ番号',inviteUrl:'招待リンク',joinMode:'参加方法',sizeTier:'規模',path:'ファイルパス',rawFields:'生データを確認',body:'本文',
   rights:{official:'公式公開素材',original:'オリジナル',authorized:'許可済み'},
   modes:{online:'オンライン',offline:'オフライン',hybrid:'ハイブリッド'}
  },
  github:{
   title:'GitHub PR 同期と自動チェック',
   openPr:'GitHub PR を開く ↗',
   openPreview:'変更プレビューを開く ↗',
   syncNow:'最新状態に同期',
   syncing:'同期中…',
   synced:'GitHub の最新状態を同期しました',
   retrySync:'同期を再試行',
   branch:'ブランチ',
   path:'ファイル',
   changedFields:'変更項目',
   lastSynced:'最終同期',
   checksSummaryPass:'すべての自動チェック ({ok}/{total}) に合格',
   checksSummaryFail:'{fail} 件のチェックが失敗（全 {total} 件）',
   checksSummaryPending:'自動チェック実行中（{ok}/{total} 合格）',
   checksEmpty:'GitHub Actions のチェック結果はまだありません。上のボタンから更新できます。',
   checkPass:'合格',
   checkFail:'失敗',
   checkRunning:'実行中',
   viewLogs:'ログを見る ↗',
   syncErrorTitle:'GitHub 同期エラー',
   requestId:'リクエスト ID'
  },
  steps:{
   pr:[
    {label:'原稿を提出',caption:'第 {rounds} 回'},
    {label:'GitHub PR 同期',pending:'ブランチと PR を同期中',error:'再試行または競合解消が必要',ready:'PR 準備完了'},
    {label:'審査・CI チェック',done:'審査とチェックに合格',warning:'指摘またはチェック失敗の対応が必要',current:'審査とチェックを待機中'},
    {label:'マージ・公開',done:'サイトに公開済み',merging:'マージ済み・反映待ち',failed:'公開デプロイに失敗',upcoming:'マージ後に自動公開'}
   ],
   site:[
    {label:'提出済み',caption:'第 {rounds} 回'},
    {label:'編集審査',pending:'本文と出典を確認中',rejected:'修正意見を記載済み',done:'審査完了'},
    {label:'審査結果',rejected:'修正して再提出してください',approved:'公開を承認',upcoming:'承認または差し戻し待ち'},
    {label:'公開済み',approved:'サイトに公開済み',upcoming:'承認後すぐに公開'}
   ]
  }
 },
 'zh-tw':{
  kinds:{articles:'文章',entries:'詞條',timeline:'時間軸',gallery:'圖庫',sets:'設定組',community:'企劃',groups:'同好群'},
  roles:{author:'作者',reviewer:'審核員',github:'GitHub PR'},
  threadState:{open:'討論中',resolved:'已解決'},
  reviewState:{APPROVED:'已核准',CHANGES_REQUESTED:'請求修改',COMMENTED:'評論',DISMISSED:'已撤回評審'},
  events:{submitted:'提交了審核',approved:'核准通過',rejected:'退回修改',changes:'請求修改',withdrawn:'撤回了投稿',merged:'已合併主幹',published:'已公開上線',resubmitted:'提交了新修訂',comment:'發表了意見',fallback:'更新了審核記錄'},
  roundSubmitted:'第 {n} 輪提交',
  viewSnapshot:'展開查看本輪提交正文快照',
  quoteHead:'引用正文',
  githubCommentView:'在 GitHub 查看 ↗',
  githubCommentReadonly:'同步自 GitHub PR（唯讀）',
  noTimelineItems:'尚無審核動態，你可以在下方補充說明或等待審核員回饋。',
  emptyHint:'你提交的文章、詞條、時間軸、圖庫、企劃與同好群審核記錄都會集中顯示在這裡。',
  goCreator:'前往創作者中心',
  goContribute:'發起新投稿',
  snapshot:{
   summary:'簡介 / 摘要',category:'分類',locale:'語言',related:'關聯詞條',date:'日期',tracks:'敘事軌道',eventTypes:'事件類型',importance:'重要度',sources:'參考來源',author:'作者 / 署名',sourceTitle:'出處名稱',sourceUrl:'來源連結',rightsBasis:'使用依據',rightsEvidence:'授權說明',character:'關聯人物',form:'形態 / 分類',tags:'標籤',organizer:'主辦方',mode:'參與方式',location:'地點',timeZone:'時區',schedule:'活動日程',links:'參與連結',platform:'平台',groupCode:'群號 / ID',inviteUrl:'邀請連結',joinMode:'加群方式',sizeTier:'人數規模',path:'檔案路徑',rawFields:'查看原始欄位',body:'正文內容',
   rights:{official:'官方公開素材',original:'原創投稿',authorized:'已獲授權'},
   modes:{online:'線上',offline:'線下',hybrid:'線上＋線下'}
  },
  github:{
   title:'GitHub PR 同步與自動化檢查',
   openPr:'開啟 GitHub PR ↗',
   openPreview:'開啟變更預覽 ↗',
   syncNow:'同步最新狀態',
   syncing:'正在同步…',
   synced:'已同步最新 GitHub 狀態',
   retrySync:'重試同步',
   branch:'分支',
   path:'檔案',
   changedFields:'變更欄位',
   lastSynced:'最近同步',
   checksSummaryPass:'全部 {ok}/{total} 項自動化檢查已通過',
   checksSummaryFail:'{fail} 項檢查未通過 · 共 {total} 項',
   checksSummaryPending:'自動化檢查執行中（已通過 {ok}/{total}）',
   checksEmpty:'尚未收到 GitHub Actions 檢查記錄，可點擊上方按鈕手動重新整理。',
   checkPass:'通過',
   checkFail:'失敗',
   checkRunning:'執行中',
   viewLogs:'查看日誌 ↗',
   syncErrorTitle:'GitHub 同步出現異常',
   requestId:'請求編號'
  },
  steps:{
   pr:[
    {label:'提交稿件',caption:'第 {rounds} 輪'},
    {label:'同步 GitHub PR',pending:'正在同步分支與 PR',error:'同步受阻，需重試或處理衝突',ready:'分支與 PR 已就緒'},
    {label:'審閱與 CI 校驗',done:'評審與檢查已通過',warning:'需依回饋或檢查結果調整',current:'等待維護者審閱與校驗'},
    {label:'合併與部署上線',done:'已發布至主站',merging:'已合入主幹，等待建置發布',failed:'建置部署失敗，維護者排查中',upcoming:'合併後自動部署上線'}
   ],
   site:[
    {label:'投稿已提交',caption:'第 {rounds} 輪'},
    {label:'編務審閱',pending:'正在核查正文與來源',rejected:'已給出修改意見',done:'審閱已完成'},
    {label:'審核決議',rejected:'請依意見修改後重提',approved:'已核准公開',upcoming:'等待通過或退回修改'},
    {label:'公開上線',approved:'已在主站公開',upcoming:'核准後立即公開'}
   ]
  }
 },
 'zh-hk':{
  kinds:{articles:'文章',entries:'詞條',timeline:'時間軸',gallery:'圖庫',sets:'設定組',community:'企劃',groups:'同好群'},
  roles:{author:'作者',reviewer:'審核員',github:'GitHub PR'},
  threadState:{open:'討論中',resolved:'已解決'},
  reviewState:{APPROVED:'已批准',CHANGES_REQUESTED:'請求修改',COMMENTED:'評論',DISMISSED:'已撤回評審'},
  events:{submitted:'提交了審核',approved:'批准通過',rejected:'退回修改',changes:'請求修改',withdrawn:'撤回了投稿',merged:'已合併主幹',published:'已公開上線',resubmitted:'提交了新修訂',comment:'發表了意見',fallback:'更新了審核記錄'},
  roundSubmitted:'第 {n} 輪提交',
  viewSnapshot:'展開查看本輪提交正文快照',
  quoteHead:'引用正文',
  githubCommentView:'在 GitHub 查看 ↗',
  githubCommentReadonly:'同步自 GitHub PR（唯讀）',
  noTimelineItems:'尚無審核動態，你可以在下方補充說明或等待審核員回饋。',
  emptyHint:'你提交的文章、詞條、時間軸、圖庫、企劃與同好群審核記錄都會集中顯示在這裏。',
  goCreator:'前往創作者中心',
  goContribute:'發起新投稿',
  snapshot:{
   summary:'簡介 / 摘要',category:'分類',locale:'語言',related:'關聯詞條',date:'日期',tracks:'敘事軌道',eventTypes:'事件類型',importance:'重要度',sources:'參考來源',author:'作者 / 署名',sourceTitle:'出處名稱',sourceUrl:'來源連結',rightsBasis:'使用依據',rightsEvidence:'授權說明',character:'關聯人物',form:'形態 / 分類',tags:'標籤',organizer:'主辦方',mode:'參與方式',location:'地點',timeZone:'時區',schedule:'活動日程',links:'參與連結',platform:'平台',groupCode:'群號 / ID',inviteUrl:'邀請連結',joinMode:'加群方式',sizeTier:'人數規模',path:'檔案路徑',rawFields:'查看原始欄位',body:'正文內容',
   rights:{official:'官方公開素材',original:'原創投稿',authorized:'已獲授權'},
   modes:{online:'線上',offline:'線下',hybrid:'線上＋線下'}
  },
  github:{
   title:'GitHub PR 同步與自動化檢查',
   openPr:'開啟 GitHub PR ↗',
   openPreview:'開啟變更預覽 ↗',
   syncNow:'同步最新狀態',
   syncing:'正在同步…',
   synced:'已同步最新 GitHub 狀態',
   retrySync:'重試同步',
   branch:'分支',
   path:'檔案',
   changedFields:'變更欄位',
   lastSynced:'最近同步',
   checksSummaryPass:'全部 {ok}/{total} 項自動化檢查已通過',
   checksSummaryFail:'{fail} 項檢查未通過 · 共 {total} 項',
   checksSummaryPending:'自動化檢查執行中（已通過 {ok}/{total}）',
   checksEmpty:'尚未收到 GitHub Actions 檢查記錄，可點擊上方按鈕手動重新整理。',
   checkPass:'通過',
   checkFail:'失敗',
   checkRunning:'執行中',
   viewLogs:'查看日誌 ↗',
   syncErrorTitle:'GitHub 同步出現異常',
   requestId:'請求編號'
  },
  steps:{
   pr:[
    {label:'提交稿件',caption:'第 {rounds} 輪'},
    {label:'同步 GitHub PR',pending:'正在同步分支與 PR',error:'同步受阻，需重試或處理衝突',ready:'分支與 PR 已就緒'},
    {label:'審閱與 CI 校驗',done:'評審與檢查已通過',warning:'需按回饋或檢查結果調整',current:'等待維護者審閱與校驗'},
    {label:'合併與部署上線',done:'已發佈至主站',merging:'已合入主幹，等待建置發佈',failed:'建置部署失敗，維護者排查中',upcoming:'合併後自動部署上線'}
   ],
   site:[
    {label:'投稿已提交',caption:'第 {rounds} 輪'},
    {label:'編務審閱',pending:'正在核查正文與來源',rejected:'已給出修改意見',done:'審閱已完成'},
    {label:'審核決議',rejected:'請按意見修改後重提',approved:'已批准公開',upcoming:'等待通過或退回修改'},
    {label:'公開上線',approved:'已在主站公開',upcoming:'批准後立即公開'}
   ]
  }
 }
};
export const reviewCopy=locale=>({
 ...common[locale]||common.zh,
 ...recovery[locale]||recovery.zh,
 ...timelineExtra[locale]||timelineExtra.zh,
 newDiscussion:({zh:'补充说明或发起讨论',en:'Add information or start a discussion',ja:'補足情報や新しい議論を投稿','zh-tw':'補充說明或發起討論','zh-hk':'補充說明或發起討論'})[locale]||'补充说明或发起讨论',
 states:{...(states[locale]||states.zh),...(githubStates[locale]||githubStates.zh),withdrawn:({zh:'已撤回',en:'Withdrawn',ja:'撤回済み','zh-tw':'已撤回','zh-hk':'已撤回'})[locale]||'已撤回'},
 more:({zh:'加载更多',en:'Load more',ja:'さらに読み込む','zh-tw':'載入更多','zh-hk':'載入更多'})[locale]||'加载更多'
});

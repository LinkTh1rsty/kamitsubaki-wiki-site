import {resolveLocaleCopy} from './i18n.mjs';
export const creatorCenterCopy=locale=>{
 const base=resolveLocaleCopy({
 zh:{withdrawHelp:'撤回会停止尚未通过部分的审核，保留正文和意见；已公开内容不受影响。',deleteHelp:'删除会永久移除本站投稿记录。词条会先关闭 GitHub PR，GitHub 上的历史仍保留。已通过或公开的内容不能作为普通投稿删除。',title:'创作者中心',intro:'处理审核意见，继续草稿，管理每一份投稿。',back:'我的空间',create:'新建投稿',entry:'词条',article:'文章',gallery:'图库',setCountUnit:'套设定',attention:'需要处理',review:'审核与发布',published:'已公开',draft:'云端草稿',local:'本机草稿',localNote:'此处显示本机保存的编辑副本；云端状态以投稿记录为准。',todo:'接下来要处理',todoEmpty:'目前没有需要处理的投稿。',dashboard:'贡献进度',recent:'最近投稿',records:'全部投稿',search:'搜索投稿标题',type:'类型',state:'状态',all:'全部',updated:'最近更新',action:'下一步',open:'查看详情',reviewProgress:'查看审核进度',continue:'继续编辑',deleteDraft:'删除草稿',deleteDraftPrompt:'永久删除「{title}」？这份未提交的草稿将无法恢复。',deleteGalleryDraftPrompt:'永久删除「{title}」？这份未提交的草稿及其私有暂存图片将无法恢复。',deleteLocalCopy:'移除本机副本',deleteLocalGalleryPrompt:'移除「{title}」的本机副本？尚未私有暂存的本机图片将无法恢复，云端草稿仍保留。',localGalleryDeleted:'本机草稿已移除。',cancel:'取消',deleted:'草稿已删除。',untitled:'未命名草稿',revise:'修改后重投',viewPublic:'查看公开内容',newEntry:'编辑词条',newArticle:'投稿文章',newGallery:'投稿图片',photoRecord:'照片',classificationRecord:'分类建议',photoCountUnit:'张',photoCountPlural:'张',loading:'正在读取投稿…',empty:'没有符合条件的投稿。',error:'暂时无法读取，请重试。',retry:'重试',refresh:'刷新',previous:'上一页',next:'下一页',close:'返回列表',notifications:'审核提醒',unread:'未读',noNotifications:'暂时没有审核提醒。',login:'登录后查看投稿',signIn:'登录账号',loginHint:'登录后在这里查看投稿、审核意见和进度。',feedback:'审核意见',noFeedback:'还没有审核意见。',images:'图片审核',recordId:'记录编号',syncing:'正在同步 GitHub',partial:'部分图片已公开',status:{attention:'需要处理',review:'审核与发布',published:'已公开',draft:'草稿'},phase:{superseded:'历史稿件 · 已提交新版本',draft:'云端草稿',pending_review:'待审核',changes_requested:'需要修改',approved_syncing:'审核通过 · 等待公开',partially_public:'部分公开',published:'已公开',hidden:'已下架'},imageStatus:{pending:'待审核',approved:'审核通过',rejected:'已退回'},events:{returned:'审核退回',rejected:'审核退回',approved:'审核已通过',reviewed:'审核已有结果',published:'内容已公开',comment:'收到新意见',discussion_reply:'讨论新回复','sync-failed':'同步需要处理'}},
 en:{withdrawHelp:'Withdrawal stops review of unapproved content and keeps the text and feedback. Published content stays available.',deleteHelp:'Deletion permanently removes the submission record. Entry PRs are closed first; GitHub history remains. Approved or published content cannot be deleted as an ordinary submission.',title:'Creator center',intro:'Resolve feedback, resume drafts, and manage your contributions.',back:'My space',create:'New contribution',entry:'Entry',article:'Article',gallery:'Gallery',setCountUnit:'sets',attention:'Needs action',review:'Review & publication',published:'Published',draft:'Cloud drafts',local:'Local drafts',localNote:'Editing copies saved in this browser. Check contribution records for cloud status.',todo:'Next to handle',todoEmpty:'Nothing needs your attention right now.',dashboard:'Contribution progress',recent:'Recent contributions',records:'All contributions',search:'Search titles',type:'Type',state:'Status',all:'All',updated:'Updated',action:'Next step',open:'View details',reviewProgress:'View review progress',continue:'Continue editing',deleteDraft:'Delete draft',deleteDraftPrompt:'Permanently delete “{title}”? This unsubmitted draft cannot be restored.',deleteGalleryDraftPrompt:'Permanently delete “{title}”? This unsubmitted draft and its private staged images cannot be restored.',deleteLocalCopy:'Remove local copy',deleteLocalGalleryPrompt:'Remove the local copy of “{title}”? Photos not privately staged cannot be restored. The cloud draft remains.',localGalleryDeleted:'Local draft removed.',cancel:'Cancel',deleted:'Draft deleted.',untitled:'Untitled draft',revise:'Revise and resubmit',viewPublic:'View published content',newEntry:'Edit an entry',newArticle:'Write an article',newGallery:'Contribute images',photoRecord:'Photo',classificationRecord:'Classification suggestion',photoCountUnit:'photo',photoCountPlural:'photos',loading:'Loading contributions…',empty:'No matching contributions.',error:'Unable to load. Please retry.',retry:'Retry',refresh:'Refresh',previous:'Previous',next:'Next',close:'Back to list',notifications:'Review updates',unread:'Unread',noNotifications:'No review updates yet.',login:'Sign in to view contributions',signIn:'Sign in',loginHint:'Sign in to see your submissions, reviews and progress here.',feedback:'Review feedback',noFeedback:'No review feedback yet.',images:'Image review',recordId:'Record ID',syncing:'Syncing to GitHub',partial:'Some images published',status:{attention:'Needs action',review:'Review & publication',published:'Published',draft:'Draft'},phase:{superseded:'Earlier submission · newer version submitted',draft:'Cloud draft',pending_review:'Pending review',changes_requested:'Changes requested',approved_syncing:'Approved · awaiting publication',partially_public:'Partially published',published:'Published',hidden:'Unpublished'},imageStatus:{pending:'Pending',approved:'Approved',rejected:'Returned'},events:{returned:'Returned for changes',rejected:'Returned for changes',approved:'Approved',reviewed:'Review updated',published:'Published',comment:'New feedback',discussion_reply:'New discussion reply','sync-failed':'Sync needs attention'}},
 ja:{withdrawHelp:'取り下げると未承認部分の審査を停止し、本文と意見を残します。公開済みの内容には影響しません。',deleteHelp:'削除すると投稿記録を完全に削除します。項目の GitHub PR は先に閉じられ、GitHub の履歴は残ります。承認・公開済みの内容は通常の投稿として削除できません。',title:'クリエイターセンター',intro:'審査の意見に対応し、下書きを続け、投稿を管理します。',back:'マイスペース',create:'新規投稿',entry:'項目',article:'記事',gallery:'ギャラリー',setCountUnit:'件の設定',attention:'対応が必要',review:'審査・公開待ち',published:'公開済み',draft:'クラウド下書き',local:'端末の下書き',localNote:'このブラウザーの編集用コピーです。クラウド上の状態は投稿記録で確認してください。',todo:'次に対応すること',todoEmpty:'対応が必要な投稿はありません。',dashboard:'投稿の進捗',recent:'最近の投稿',records:'すべての投稿',search:'タイトルで検索',type:'種類',state:'状態',all:'すべて',updated:'更新日時',action:'次の操作',open:'詳細を見る',reviewProgress:'審査の進捗を見る',continue:'編集を続ける',deleteDraft:'下書きを削除',deleteDraftPrompt:'「{title}」を完全に削除しますか？未提出の下書きは復元できません。',deleteGalleryDraftPrompt:'「{title}」を完全に削除しますか？未提出の下書きと非公開の一時画像は復元できません。',deleteLocalCopy:'端末内のコピーを削除',deleteLocalGalleryPrompt:'「{title}」の端末内コピーを削除しますか？非公開で一時保存していない画像は復元できません。クラウドの下書きは残ります。',localGalleryDeleted:'端末内の下書きを削除しました。',cancel:'キャンセル',deleted:'下書きを削除しました。',untitled:'無題の下書き',revise:'修正して再提出',viewPublic:'公開ページを見る',newEntry:'項目を編集',newArticle:'記事を投稿',newGallery:'画像を投稿',photoRecord:'画像',classificationRecord:'分類案',photoCountUnit:'枚',photoCountPlural:'枚',loading:'投稿を読み込み中…',empty:'該当する投稿はありません。',error:'読み込めません。再試行してください。',retry:'再試行',refresh:'更新',previous:'前へ',next:'次へ',close:'一覧に戻る',notifications:'審査のお知らせ',unread:'未読',noNotifications:'審査のお知らせはありません。',login:'ログインして投稿を見る',signIn:'ログイン',loginHint:'ログインすると投稿・審査結果・進捗をここで確認できます。',feedback:'審査の意見',noFeedback:'審査の意見はまだありません。',images:'画像の審査',recordId:'記録 ID',syncing:'GitHub に同期中',partial:'一部の画像を承認',status:{attention:'対応が必要',review:'審査・公開待ち',published:'公開済み',draft:'下書き'},phase:{superseded:'過去の投稿・新しい版を提出済み',draft:'クラウド下書き',pending_review:'審査待ち',changes_requested:'修正が必要',approved_syncing:'承認済み・公開待ち',partially_public:'一部公開',published:'公開済み',hidden:'非公開'},imageStatus:{pending:'審査待ち',approved:'承認済み',rejected:'差し戻し'},events:{returned:'修正依頼',rejected:'差し戻し',approved:'承認済み',reviewed:'審査結果',published:'公開済み',comment:'新しい意見',discussion_reply:'議論に新しい返信','sync-failed':'同期への対応が必要'}}
 },locale);
 const timeline=resolveLocaleCopy({zh:{timeline:'时间轴',newTimeline:'投稿事件',guestStart:'从一个明确的投稿任务开始',guestGuide:'阅读投稿指南'},ja:{timeline:'年表',newTimeline:'出来事を投稿',guestStart:'投稿する内容を選びましょう',guestGuide:'投稿ガイドを読む'},en:{timeline:'Timeline',newTimeline:'Submit an event',guestStart:'Choose what you want to contribute',guestGuide:'Read the contribution guide'}},locale);
 const controls=resolveLocaleCopy({
  zh:{withdrawn:'已撤回',withdraw:'撤回投稿',withdrawPrompt:'撤回「{title}」？尚未通过的部分会退出审核；已公开内容仍会保留。',withdrawPending:'正在撤回投稿…',withdrawSuccess:'撤回请求已提交；审核队列和投稿状态正在更新。',deleteSubmission:'删除投稿',deletionQueued:'正在关闭 GitHub 投稿；关闭成功后会自动删除本站记录。',deleteEntrySubmissionPrompt:'删除「{title}」？将先关闭 GitHub PR，再永久删除本站投稿记录。GitHub 上的历史仍会保留。',deleteSubmissionPrompt:'永久删除「{title}」？这份投稿及其审核记录、私有暂存图片将无法恢复。',deletingDraft:'正在删除草稿…',deletingSubmission:'正在删除投稿…',deletedSubmission:'投稿已永久删除。',viewFeedback:'查看审核意见',deleteUnavailable:'已有通过或公开内容，不能删除整份投稿。'},
  ja:{withdrawn:'取り下げ済み',withdraw:'投稿を取り下げる',withdrawPrompt:'「{title}」を取り下げますか？未承認の内容は審査から外れ、公開済みの内容は残ります。',withdrawPending:'投稿を取り下げています…',withdrawSuccess:'取り下げを受け付けました。審査状況を更新しています。',deleteSubmission:'投稿を削除',deletionQueued:'GitHub の投稿を終了し、その後サイトの記録を削除します。',deleteEntrySubmissionPrompt:'「{title}」を削除しますか？GitHub PR を終了してからサイトの投稿記録を完全に削除します。GitHub の履歴は残ります。',deleteSubmissionPrompt:'「{title}」を完全に削除しますか？審査履歴と非公開画像は復元できません。',deletingDraft:'下書きを削除しています…',deletingSubmission:'投稿を削除しています…',deletedSubmission:'投稿を完全に削除しました。',viewFeedback:'審査の意見を見る',deleteUnavailable:'承認済みまたは公開済みの内容があるため、投稿全体は削除できません。'},
  en:{withdrawn:'Withdrawn',withdraw:'Withdraw submission',withdrawPrompt:'Withdraw “{title}”? Unapproved work leaves review; published content stays visible.',withdrawPending:'Withdrawing submission…',withdrawSuccess:'Withdrawal requested. Review and contribution status are updating.',deleteSubmission:'Delete submission',deletionQueued:'Closing the GitHub submission. Its site record will be deleted after closure.',deleteEntrySubmissionPrompt:'Delete “{title}”? Its GitHub PR will be closed before permanently deleting the site record. GitHub history is retained.',deleteSubmissionPrompt:'Permanently delete “{title}”? Its review history and private staged photos cannot be recovered.',deletingDraft:'Deleting draft…',deletingSubmission:'Deleting submission…',deletedSubmission:'Submission permanently deleted.',viewFeedback:'Read review feedback',deleteUnavailable:'This submission includes approved or published content and cannot be deleted as a whole.'}
 },locale);
 const gallery=resolveLocaleCopy({
  zh:{returnedPhotoHint:'请按上方逐图意见修改，再重新提交相应图片或分类建议。'},
  ja:{returnedPhotoHint:'画像ごとの理由を確認し、該当する画像または分類を再投稿してください。'},
  en:{returnedPhotoHint:'Review each image’s feedback and resubmit the affected photo or classification.'}
 },locale);
 const flow=resolveLocaleCopy({
  zh:{deleting:'正在关闭并删除',syncing:'正在同步 GitHub',publish_failed:'已合并 · 公开失败',refreshStatus:'刷新状态',retrySync:'重试同步',viewTimeline:'查看审核时间轴',prLink:'查看 GitHub PR ↗',checksTitle:'自动化检查（CI Checks）',checksPass:'通过',checksFail:'失败',checksPending:'运行中',syncDiag:'同步诊断信息',requestId:'请求编号'},
  ja:{deleting:'クローズ・削除中',syncing:'GitHub と同期中',publish_failed:'マージ済み・公開失敗',refreshStatus:'状態を更新',retrySync:'同期を再試行',viewTimeline:'審査タイムラインを見る',prLink:'GitHub PR を開く ↗',checksTitle:'自動チェック (CI)',checksPass:'成功',checksFail:'失敗',checksPending:'実行中',syncDiag:'同期診断情報',requestId:'リクエスト ID'},
  en:{deleting:'Closing and deleting',syncing:'Syncing with GitHub',publish_failed:'Merged · publication failed',refreshStatus:'Refresh status',retrySync:'Retry sync',viewTimeline:'Open review timeline',prLink:'View GitHub PR ↗',checksTitle:'Automated checks (CI)',checksPass:'Passed',checksFail:'Failed',checksPending:'Running',syncDiag:'Sync diagnostics',requestId:'Request ID'}
 },locale);
 const guide=resolveLocaleCopy({
  zh:{
   localEmpty:'当前浏览器没有未同步的本机草稿。',
   clearFilter:'清除筛选',
   filterActive:'当前筛选',
   guideLink:'贡献说明书',
   radarLink:'词条补全雷达',
   radarTitle:'初次投稿？先看看大家正缺什么',
   radarHint:'补全雷达会列出当前待完善的词条缺口，挑一处小补充最容易上手。',
   imageFirstTip:'配图提示：给词条添加新图片时，请先在「图片库」上传并通过审核，再在词条编辑器里插入引用。',
   flowHeading:'投稿怎么流转',
   flowSteps:[
    {step:'01',icon:'square-pen',title:'选任务写草稿',desc:'随时保存，提交前不会送审或公开'},
    {step:'02',icon:'git-commit-horizontal',title:'附来源提交审核',desc:'标明出处依据，进入对应审稿队列'},
    {step:'03',icon:'message-circle',title:'看意见与沟通',desc:'如有退回批注，在此查看并修改重投'},
    {step:'04',icon:'check',title:'通过并上线',desc:'词条走 PR 合并部署，其余通过即公开'},
   ],
   createHeading:'选择你想投稿的内容',
   createIntro:'不同类型对应各自的编辑器与审核流程，均可先存草稿，随时回来接着写。',
   emptyGuideTitle:'还没有投稿记录',
   emptyGuideHint:'可以从上方的任务卡片任选一项开始，或者打开「词条补全雷达」找一个顺手的资料缺口。',
   taskCards:{
    entry:{channel:'GitHub PR',summary:'新增或完善艺人、歌曲、专辑、企划等百科正文资料。',route:'编辑 → PR 审核 → 合并部署'},
    article:{channel:'站内审核',summary:'发布考据、乐评、演出 Repo、访谈翻译等专栏长文，可关联词条。',route:'存草稿 → 后台审核 → 公开'},
    gallery:{channel:'逐图审核',summary:'上传演出/周边照片或创建角色设定组，核对来源后全站词条可复用。',route:'传图填来源 → 逐图审核 → 公开图库'},
    timeline:{channel:'维护者审核',summary:'记录演唱会、发布日、联动等历程事件，支持精确或模糊日期。',route:'填事件与出处 → 审核 → 发布年表'},
    community:{channel:'企划审核',summary:'登记聚会、应援、合唱/接力等观测者共创企划，上线企划日历。',route:'填日程与来源 → 审核 → 企划日历'},
    community_group:{channel:'地图审阅',summary:'提交或更新地区/同城观测者交流群，审阅后展示在观测地图中。',route:'填地区与群信息 → 审阅 → 观测地图'},
   },
  },
  en:{
   localEmpty:'No unsynced local drafts in this browser.',
   clearFilter:'Clear filter',
   filterActive:'Filtered',
   guideLink:'Contribution guide',
   radarLink:'Completion radar',
   radarTitle:'New to contributing? See what the wiki needs most',
   radarHint:'Completion radar highlights missing details across entries—great for a quick first contribution.',
   imageFirstTip:'Tip for entry images: upload new images to the Image Library and wait for approval before inserting them into an entry.',
   flowHeading:'How submissions move',
   flowSteps:[
    {step:'01',icon:'square-pen',title:'Pick & draft',desc:'Save drafts anytime; nothing goes public early'},
    {step:'02',icon:'git-commit-horizontal',title:'Submit with sources',desc:'Include verifiable references for review'},
    {step:'03',icon:'message-circle',title:'Review & revise',desc:'Read feedback and resubmit right from here'},
    {step:'04',icon:'check',title:'Publish live',desc:'Entries deploy via PR; other types publish on approval'},
   ],
   createHeading:'Choose what you want to contribute',
   createIntro:'Each type opens its dedicated editor and review lane. Save drafts anytime and resume here.',
   emptyGuideTitle:'No submissions yet',
   emptyGuideHint:'Pick any card above to start your first draft, or browse Completion Radar for an easy gap to fill.',
   taskCards:{
    entry:{channel:'GitHub PR',summary:'Create or update wiki entries for artists, songs, albums, and projects.',route:'Edit → PR review → Merge & deploy'},
    article:{channel:'Editorial review',summary:'Write analyses, live reports, essays, or translations and link related entries.',route:'Draft → Review → Publish'},
    gallery:{channel:'Per-image review',summary:'Upload photos or character design sets with credits; approved images work across entries.',route:'Upload & credit → Review → Public library'},
    timeline:{channel:'Maintainer review',summary:'Add concerts, releases, and milestones with exact or approximate dates and sources.',route:'Event & source → Review → Chronicle'},
    community:{channel:'Project review',summary:'List fan meetups, support campaigns, and creative projects on the community calendar.',route:'Schedule & source → Review → Calendar'},
    community_group:{channel:'Map review',summary:'Submit or update a regional fan group to appear on the Observer Map after review.',route:'Region & info → Review → Observer map'},
   },
  },
  ja:{
   localEmpty:'このブラウザーに未同期の端末下書きはありません。',
   clearFilter:'絞り込みを解除',
   filterActive:'絞り込み中',
   guideLink:'投稿マニュアル',
   radarLink:'補完レーダー',
   radarTitle:'初めての投稿ですか？不足している情報をチェック',
   radarHint:'補完レーダーでは情報が不足している項目を一覧で確認でき、最初の一歩に最適です。',
   imageFirstTip:'画像のヒント：項目に新しい画像を入れる場合は、先に「画像ライブラリ」へ投稿して承認された画像を挿入してください。',
   flowHeading:'投稿から公開までの流れ',
   flowSteps:[
    {step:'01',icon:'square-pen',title:'種類を選んで下書き',desc:'途中保存が可能。提出前は公開されません'},
    {step:'02',icon:'git-commit-horizontal',title:'出典を添えて提出',desc:'確認できる出典を付けて審査へ送ります'},
    {step:'03',icon:'message-circle',title:'審査コメントを確認',desc:'差し戻し時もここで理由を見て修正・再提出'},
    {step:'04',icon:'check',title:'承認後に公開',desc:'項目は PR マージ後、他は承認後すぐに反映'},
   ],
   createHeading:'投稿する内容を選ぶ',
   createIntro:'種類ごとに専用の編集画面と審査ルートがあります。下書き保存していつでも再開できます。',
   emptyGuideTitle:'まだ投稿記録がありません',
   emptyGuideHint:'上のカードから投稿を始めるか、「補完レーダー」で最初の一歩に合う項目を探してみてください。',
   taskCards:{
    entry:{channel:'GitHub PR',summary:'アーティスト・楽曲・アルバム・企画などの百科項目を新規作成・修正します。',route:'編集 → PR 審査 → マージ・反映'},
    article:{channel:'サイト内審査',summary:'考察、ライブレポ、インタビュー翻訳などの記事を投稿し関連項目と紐づけます。',route:'下書き → 審査 → 公開'},
    gallery:{channel:'画像ごと審査',summary:'写真や設定資料セットを出典付きで投稿。承認後は各項目でも再利用できます。',route:'画像・出典 → 審査 → 公開ライブラリ'},
    timeline:{channel:'管理者審査',summary:'ライブやリリースなどの出来事を日付精度・出典付きで年表に追加します。',route:'出来事・出典 → 審査 → 年表公開'},
    community:{channel:'企画審査',summary:'オフ会や応援企画・創作企画を登録し、承認後に企画カレンダーへ掲載します。',route:'日程・出典 → 審査 → カレンダー'},
    community_group:{channel:'マップ審査',summary:'地域のファングループを登録・更新し、審査後に観測マップへ掲載します。',route:'地域・情報 → 審査 → 観測マップ'},
   },
  },
 },locale);
 return {...base,...timeline,...controls,...gallery,...flow,...guide,community:resolveLocaleCopy({zh:'观测者企划',ja:'観測者企画',en:'Observer Projects'},locale),community_group:resolveLocaleCopy({zh:'地区同好群',ja:'地域ファングループ',en:'Regional Fan Groups'},locale),newCommunityGroup:resolveLocaleCopy({zh:'登记地区同好群',ja:'地域ファングループを登録',en:'Submit a fan group'},locale),phase:{...base.phase,...flow,withdrawn:controls.withdrawn},status:{...base.status,withdrawn:controls.withdrawn},imageStatus:{...base.imageStatus,withdrawn:controls.withdrawn}};
};

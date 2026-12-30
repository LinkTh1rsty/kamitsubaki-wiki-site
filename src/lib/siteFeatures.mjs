import {resolveLocaleCopy} from './i18n.mjs';
import {passportFeatureTitle,passportFeatureSummary} from './observerPassportCopy.mjs';
import {passport3dFeatureTitle,passport3dFeatureSummary} from './observerPassport3dCopy.mjs';
import {dailyChallengeTitle,dailyChallengeSummary} from './dailyChallengeCopy.mjs';
import {musicAtlasPath} from './musicAtlas.mjs';
import {musicAtlasTitle,musicAtlasSummary} from './musicAtlasCopy.mjs';
const text=(zh,en,ja)=>({zh,en,ja});
export const siteFeatures=[
 {id:'database',group:'main',path:'/database/',title:text('百科','Encyclopedia','百科'),summary:text('人物、团体、项目与音乐作品','People, groups, projects and music','人物・グループ・企画・音楽')},
 {id:'articles',group:'main',path:'/articles/',title:text('文章专栏','Articles','記事'),summary:text('考据、观点与观测记录','Research, perspectives and observations','考察・視点・観測記録')},
 {id:'observer',group:'main',path:'/observer/',title:text('AI 观测台','Observer Studio','AI 観測スタジオ'),summary:text('全屏三栏档案研究、多轮对话与证据对照','Full-screen archive research workspace with live citations','全画面アーカイブ研究・履歴管理・出典対照')},
 {id:'community',group:'main',path:'/community/activities/',title:text('观测者企划','Observer Projects','観測者企画'),summary:text('社群活动日历、应援与同人企划','Fan events, support and creative projects','ファンイベント・応援・創作企画')},
 {id:'explore',group:'main',path:'/explore/',title:text('探索','Explore','探索'),summary:text('时间轴、图库、观测地图与互动体验','Timeline, archive, observer map and interactive labs','年代記・画像・観測マップと体験コンテンツ')},
 {id:'contribute',group:'main',path:'/contribute/',title:text('参与共建','Contribute','貢献'),summary:text('编辑词条、投稿文章与图片','Edit records, contribute articles and images','項目・記事・画像を投稿')},
 {id:'docs',group:'main',path:'/docs/',title:text('文档中心','Documents','ドキュメント'),summary:text('网站、贡献与开发说明书','Site, contribution, and development manuals','サイト・投稿・開発の説明書')},
 {id:'chronicle',group:'explore',section:'archive',path:'/chronicle/',title:text('纪元时间轴','Chronicle','年代記'),summary:text('四个纪元，交汇的历史','Four eras, connected histories','四つの時代、交差する歴史')},
 {id:'gallery',group:'explore',section:'archive',path:'/gallery/',title:text('图片档案','Image archive','画像アーカイブ'),summary:text('公开照片、设定图与视觉资料','Public photos, setting art and visual sources','公開写真・設定画・ビジュアル資料')},
 {id:'relations',group:'explore',section:'connections',path:'/explore/relations/',title:text('关联网络','Connections','関係図'),summary:text('人物、作品与项目之间的联系','People, works and projects connected','人物・作品・企画のつながり')},
 {id:'world',group:'explore',section:'connections',path:'/explore/world/',title:text('世界观导览','World guide','世界観ガイド'),summary:text('故事与世界的阅读入口','Find your way through stories and worlds','物語と世界を読む')},
 {id:'music-atlas',group:'explore',section:'connections',path:musicAtlasPath,title:musicAtlasTitle,summary:musicAtlasSummary},
 {id:'game',group:'labs',path:'/games/memory-corridor',beta:true,title:text('记忆回廊','Memory Corridor','記憶回廊'),summary:text('在像素世界里探索神椿','Explore Kamitsubaki in pixels','ピクセルの神椿を探索')},
 {id:'chat',group:'labs',path:'https://chat.kamitsubaki.wiki/',beta:true,title:text('角色对话','Character chat','キャラクター対話'),summary:text('与角色展开 AI 对话','AI conversations with characters','キャラクターとの AI 対話')},
 {id:'passport3d',group:'labs',path:'/passport/',beta:true,title:passport3dFeatureTitle,summary:passport3dFeatureSummary},
 {id:'passport',group:'labs',path:'/labs/passport/',beta:true,title:passportFeatureTitle,summary:passportFeatureSummary},
 {id:'daily',group:'labs',path:'/labs/daily/',beta:true,title:dailyChallengeTitle,summary:dailyChallengeSummary},
 {id:'nearby',group:'labs',path:'/nearby/',beta:true,title:text('观测地图','Observer map','観測マップ'),summary:text('查找地区同好群与线下活动，或在地图上看到附近的观测者','Find regional fan groups and offline events, or see nearby observers on a map','地域のファングループやオフラインイベントを探し、近くの観測者を地図で見つける')},
 {id:'profiles',group:'labs',path:'/u/',beta:true,title:text('观测者主页','Observer Profiles','観測者プロフィール'),summary:text('凭 6 位观测号或 @用户名串门拜访，欣赏同好的展示架与公开歌单','Visit fellow observers by 6-digit Observer ID or @username','6桁の観測者番号や @ユーザー名 で他の観測者のショーケースを訪問')},
];
export function featuresFor(locale,group){const companionLocale=locale.startsWith('zh')?'zh':locale;return siteFeatures.filter(item=>!group||item.group===group).map(item=>({...item,title:resolveLocaleCopy(item.title,locale),summary:resolveLocaleCopy(item.summary,locale),href:item.id==='chat'?`${item.path.replace(/\/$/,'')}/${companionLocale}/`:item.path.startsWith('https:')?item.path:`/${locale}${item.path}`}));}

import * as OpenCC from 'opencc-js/t2cn';

const openccApi = OpenCC.default || OpenCC;
const traditionalToSimplified = openccApi.Converter({ from: 't', to: 'cn' });

// Deterministic Japanese shinjitai & CJK variant -> Simplified Chinese map.
// Keeps Simplified Chinese characters intact (fixing the 64-char corruption and
// 绪/緖 split caused by running OpenCC jp->t over Chinese text) while shrinking
// the client bundle from opencc-js/full (1.15 MiB) to opencc-js/t2cn (103 KB).
const JP_VARIANT_PAIRS =
  '両两亀龟亜亚仏佛伝传価价倹俭児儿円圆処处剣剑剤剂労劳勧劝勲勋単单厳严唖哑営营噛啮団团囲围図图圧压塁垒塩盐壊坏売卖変变奨奖嬢娘実实寛宽対对専专尭尧巌岩巻卷帯带帰归庁厅広广廃废弐贰弾弹従从徴征応应悩恼悪恶懐怀戦战択择拠据拡扩捜搜揺摇摂摄撃击撹搅斉齐斎斋暁晓暦历栄荣桜樱桟栈検检楽乐様样権权歓欢歯齿歳岁歴历気气沢泽浄净浜滨涙泪済济渓溪満满滝泷瀬濑焼烧犠牺猟猎獣兽畳叠発发県县穏稳竜龙粛肃糸丝経经絵绘継继続续総总縁缘縄绳縦纵繊纤繍绣聴听脳脑臓脏艶艳荘庄薬药蛍萤蝋蜡覚觉覧览観观訳译読读譲让豊丰賛赞転转軽轻辺边逓递遅迟醤酱醸酿釈释鉄铁銭钱鋳铸錬炼関关険险隠隐雑杂霊灵頼赖顕显駅驿駆驱騒骚験验髪发鴎鸥鶏鸡鹸碱麹曲麺面齢龄' +
  '乗乘仮假剰剩効效勅敕収收圏圈増增壌壤壱壹巣巢弁辨徳德恵惠戻戾払拂抜拔拝拜挙举挿插掲揭掻搔晩晚曽曾歩步毎每渇渴渉涉渋涩痩瘦砕碎稲稻穂穗穣穰粋粹蔵藏薫薰覇霸郷乡酔醉鉱矿闘斗陥陷髄髓黒黑黙默' +
  '芸艺戸户緖绪敍叙衞卫戯戏戱戏竝并';

const JP_VARIANT_MAP = new Map();
const pairChars = Array.from(JP_VARIANT_PAIRS);
for (let index = 0; index < pairChars.length; index += 2) {
  JP_VARIANT_MAP.set(pairChars[index], pairChars[index + 1]);
}

function normalizeJapaneseVariants(value) {
  let result = '';
  for (const character of value) {
    result += JP_VARIANT_MAP.get(character) ?? character;
  }
  return result;
}

function katakanaToHiragana(value) {
  return value.replace(/[\u30a1-\u30f6]/gu, (character) =>
    String.fromCharCode(character.charCodeAt(0) - 0x60)
  );
}

export function foldCjkChar(character) {
  if (!character) return '';
  const normalized = String(character).normalize('NFKC').toLocaleLowerCase();
  const canonical = traditionalToSimplified(normalizeJapaneseVariants(normalized));
  return katakanaToHiragana(canonical);
}

export function foldCjkSearchText(value) {
  const normalized = String(value || '')
    .normalize('NFKC')
    .toLocaleLowerCase();
  const canonicalCjk = traditionalToSimplified(normalizeJapaneseVariants(normalized));

  return katakanaToHiragana(canonicalCjk)
    .replace(/\s+/gu, ' ')
    .trim();
}

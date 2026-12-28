import { defaultSchema } from 'rehype-sanitize';

const allowedDivClasses = [
  'wiki-fact-grid',
  'wiki-fact-card',
  'wiki-fact-card__label',
  'wiki-fact-card__value',
  'wiki-embed-stack',
  'wiki-image-grid__items',
  'my-lyric-controls',
  'my-lyric-box',
  'lyric-line',
  'jp-lyric',
  'cn-lyric',
  'trans-lyric',
];

const allowedFigureClasses = [
  'wiki-figure',
  'wiki-figure--compact',
  'wiki-figure--wide',
  'wiki-figure--float-right',
  'wiki-image-grid',
  'wiki-image-grid--cols-2',
  'wiki-image-grid--cols-3',
  'wiki-image-grid--cols-4',
  'wiki-image-grid__item',
];

const allowedSpanClasses = ['wiki-spoiler', 'lrc-tag', 'wiki-figure__credit'];
const allowedLyricButtonClasses = ['sync-play-btn', 'sync-reset-btn'];

export const wikiHtmlSchema = {
  ...defaultSchema,
  clobberPrefix: 'wiki-content-',
  tagNames: [
    ...defaultSchema.tagNames,
    'abbr',
    'button',
    'cite',
    'figcaption',
    'figure',
    'mark',
    'small',
    'time',
    'u',
    'wiki-speech',
    'wiki-media-embed',
    'wiki-media-switcher',
  ],
  strip: [...(defaultSchema.strip || []), 'style', 'iframe', 'object', 'embed', 'form'],
  attributes: {
    ...defaultSchema.attributes,
    code: [
      ...(defaultSchema.attributes?.code || []).filter(attribute => !(Array.isArray(attribute) && attribute[0] === 'className')),
      ['className', /^language-./, 'math-inline', 'math-display'],
    ],
    div: [
      ...(defaultSchema.attributes?.div || []),
      ['className', ...allowedDivClasses],
      'dataMediaEmbedStack',
    ],
    span: [
      ['className', ...allowedSpanClasses],
      'dataTime',
      'hidden',
      'lang',
    ],
    figure: [
      ['className', ...allowedFigureClasses],
    ],
    rt: [['className', 'furi', 'roma']],
    button: [
      ['type', 'button'],
      ['className', ...allowedLyricButtonClasses],
      ['dataLyricAction', 'ruby', 'translation', 'phonetic', 'sync-lyrics', 'sync-play-pause', 'sync-reset'],
      'dataShowLabel',
      'dataHideLabel',
      'dataPrimaryLabel',
      'dataAlternateLabel',
      'ariaPressed',
      'hidden',
    ],
    img: [
      ...(defaultSchema.attributes?.img || []),
      'alt',
      'title',
      ['loading', 'lazy', 'eager'],
      ['decoding', 'async', 'sync', 'auto'],
    ],
    'wiki-speech': ['dataRole'],
    'wiki-media-embed': ['dataProvider', 'dataTarget', 'dataCaption'],
    'wiki-media-switcher': ['dataLabel'],
  },
};

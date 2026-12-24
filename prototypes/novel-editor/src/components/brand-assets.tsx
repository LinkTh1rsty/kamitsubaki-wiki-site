import {
  BookOpen,
  Building2,
  Calendar,
  Compass,
  Cpu,
  Disc3,
  FileText,
  Globe,
  Mic2,
  Music2,
  Sparkles,
  UserRound,
  Users,
} from 'lucide-react';
import {
  siApplemusic,
  siBilibili,
  siInstagram,
  siNeteasecloudmusic,
  siNiconico,
  siPiapro,
  siPixiv,
  siSinaweibo,
  siSpotify,
  siSteam,
  siTiktok,
  siWikipedia,
  siX,
  siYoutube,
} from '../../../../src/lib/platformIcons.mjs';
import { brandIcons } from '../../../../src/lib/brandIcons.mjs';
import longLightLogoUrl from '../../../../public/brand/kamitsubakiwiki-long-light.svg';
import longDarkLogoUrl from '../../../../public/brand/kamitsubakiwiki-long-dark.svg';
import sealLightLogoUrl from '../../../../public/brand/main-logo-light.svg';
import sealDarkLogoUrl from '../../../../public/brand/main-logo-dark.svg';

export type InterfaceAccent = 'mono' | 'blue' | 'violet' | 'amber';

export const INTERFACE_ACCENTS: {
  id: InterfaceAccent;
  label: string;
  swatchLight: string;
  swatchDark: string;
  dualMono?: boolean;
}[] = [
  { id: 'blue', label: '观测冰蓝', swatchLight: '#2563eb', swatchDark: '#60a5fa' },
  { id: 'violet', label: '神椿紫罗兰', swatchLight: '#7c3aed', swatchDark: '#c084fc' },
  { id: 'amber', label: '琥珀金', swatchLight: '#b45309', swatchDark: '#fbbf24' },
  { id: 'mono', label: '极简黑白', swatchLight: '#18181b', swatchDark: '#e4e4e7', dualMono: true },
];

const BRAND_ASSETS = {
  'kamitsubakiwiki-long-light.svg': longLightLogoUrl,
  'kamitsubakiwiki-long-dark.svg': longDarkLogoUrl,
  'main-logo-light.svg': sealLightLogoUrl,
  'main-logo-dark.svg': sealDarkLogoUrl,
} as const;

function brandAssetUrl(filename: keyof typeof BRAND_ASSETS): string {
  return BRAND_ASSETS[filename] || `/brand/${filename}`;
}

/** Crisp horizontal Kamitsubaki Wiki official lockup logo (seal + wordmark, high-legibility). */
export function KamitsubakiBrandWordmark({
  height = 28,
  className = '',
}: {
  height?: number;
  className?: string;
}) {
  return (
    <span
      className={`wiki-brand-wordmark ${className}`.trim()}
      style={{ height }}
      aria-label="神椿 Wiki"
    >
      <img
        src={brandAssetUrl('kamitsubakiwiki-long-light.svg')}
        alt="神椿 Wiki"
        style={{ height }}
        className="wiki-brand-logo-light"
        draggable={false}
      />
      <img
        src={brandAssetUrl('kamitsubakiwiki-long-dark.svg')}
        alt="神椿 Wiki"
        style={{ height }}
        className="wiki-brand-logo-dark"
        draggable={false}
      />
    </span>
  );
}

/** Official octagonal Kamitsubaki Wiki seal logo (auto-switches light/dark). */
export function KamitsubakiSealLogo({
  size = 32,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={`wiki-brand-seal ${className}`.trim()}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <img
        src={brandAssetUrl('main-logo-light.svg')}
        alt=""
        width={size}
        height={size}
        className="wiki-brand-logo-light"
        draggable={false}
      />
      <img
        src={brandAssetUrl('main-logo-dark.svg')}
        alt=""
        width={size}
        height={size}
        className="wiki-brand-logo-dark"
        draggable={false}
      />
    </span>
  );
}

/** Subtle horizontal Kamitsubaki Wiki wordmark watermark for canvas footer / preview / review. */
export function KamitsubakiLongWatermark({
  className = '',
  maxWidth = 220,
}: {
  className?: string;
  maxWidth?: number;
}) {
  return (
    <div className={`wiki-brand-watermark ${className}`.trim()} aria-hidden="true">
      <img
        src={brandAssetUrl('kamitsubakiwiki-long-light.svg')}
        alt=""
        style={{ maxWidth }}
        className="wiki-brand-logo-light"
        loading="lazy"
        draggable={false}
      />
      <img
        src={brandAssetUrl('kamitsubakiwiki-long-dark.svg')}
        alt=""
        style={{ maxWidth }}
        className="wiki-brand-logo-dark"
        loading="lazy"
        draggable={false}
      />
    </div>
  );
}

/** Distinct icon for each of the 11 Kamitsubaki Wiki entity & collection types. */
export function EntityTypeIcon({
  type,
  className = 'size-3.5',
}: {
  type?: string;
  className?: string;
}) {
  switch (type) {
    case 'virtual-avatar':
    case 'artists':
      return <Mic2 className={className} aria-hidden="true" />;
    case 'person':
    case 'people':
      return <UserRound className={className} aria-hidden="true" />;
    case 'unit':
    case 'units':
      return <Users className={className} aria-hidden="true" />;
    case 'software-voice':
    case 'isotopes':
      return <Cpu className={className} aria-hidden="true" />;
    case 'work-track':
    case 'songs':
      return <Music2 className={className} aria-hidden="true" />;
    case 'work-release':
    case 'releases':
      return <Disc3 className={className} aria-hidden="true" />;
    case 'project':
    case 'projects':
      return <Compass className={className} aria-hidden="true" />;
    case 'organization':
    case 'organizations':
      return <Building2 className={className} aria-hidden="true" />;
    case 'live-event':
    case 'lives':
      return <Calendar className={className} aria-hidden="true" />;
    case 'lore-concept':
    case 'lore':
      return <Sparkles className={className} aria-hidden="true" />;
    case 'editorial-article':
    case 'articles':
    case 'logs':
      return <BookOpen className={className} aria-hidden="true" />;
    default:
      return <FileText className={className} aria-hidden="true" />;
  }
}

const PLATFORM_MAP: Record<string, { path: string; title: string; color?: string }> = {
  youtube: { path: siYoutube.path, title: 'YouTube', color: '#FF0000' },
  bilibili: { path: siBilibili.path, title: 'Bilibili', color: '#00A1D6' },
  spotify: { path: siSpotify.path, title: 'Spotify', color: '#1ED760' },
  'apple-music': { path: siApplemusic.path, title: 'Apple Music', color: '#FA243C' },
  netease: { path: siNeteasecloudmusic.path, title: '网易云音乐', color: '#D43C33' },
  'netease-music': { path: siNeteasecloudmusic.path, title: '网易云音乐', color: '#D43C33' },
  niconico: { path: siNiconico.path, title: 'niconico' },
  x: { path: siX.path, title: 'X' },
  twitter: { path: siX.path, title: 'X' },
  instagram: { path: siInstagram.path, title: 'Instagram', color: '#FF0069' },
  weibo: { path: siSinaweibo.path, title: '微博', color: '#E6162D' },
  pixiv: { path: siPixiv.path, title: 'pixiv', color: '#0096FA' },
  piapro: { path: siPiapro.path, title: 'Piapro', color: '#E4007B' },
  steam: { path: siSteam.path, title: 'Steam' },
  tiktok: { path: siTiktok.path, title: 'TikTok' },
  wikipedia: { path: siWikipedia.path, title: 'Wikipedia' },
  github: { path: brandIcons.github.path, title: 'GitHub' },
  discord: { path: brandIcons.discord.path, title: 'Discord' },
  qq: { path: brandIcons.qq.path, title: 'QQ' },
  'qq-music': { path: brandIcons.qq.path, title: 'QQ 音乐', color: '#31C27C' },
};

export function inferPlatformFromUrl(url?: string, explicitPlatform?: string): string {
  if (explicitPlatform && explicitPlatform !== 'official-site' && explicitPlatform !== 'other') {
    return explicitPlatform.toLowerCase();
  }
  const value = String(url || '').toLowerCase();
  if (!value) return explicitPlatform || 'official-site';
  if (value.includes('youtu.be') || value.includes('youtube.com')) return 'youtube';
  if (value.includes('bilibili.com') || value.includes('b23.tv')) return 'bilibili';
  if (value.includes('spotify.com')) return 'spotify';
  if (value.includes('music.apple.com')) return 'apple-music';
  if (value.includes('music.163.com')) return 'netease';
  if (value.includes('y.qq.com')) return 'qq-music';
  if (value.includes('x.com') || value.includes('twitter.com')) return 'x';
  if (value.includes('nicovideo.jp')) return 'niconico';
  if (value.includes('instagram.com')) return 'instagram';
  if (value.includes('weibo.com')) return 'weibo';
  if (value.includes('pixiv.net')) return 'pixiv';
  if (value.includes('tiktok.com')) return 'tiktok';
  if (value.includes('github.com')) return 'github';
  if (value.includes('discord.gg') || value.includes('discord.com')) return 'discord';
  return explicitPlatform || 'official-site';
}

/** Official platform SVG brand icon (YouTube, Bilibili, Spotify, Apple Music, NetEase, X, etc.). */
export function PlatformBadgeIcon({
  platform,
  url,
  className = 'size-3.5',
  colored = false,
}: {
  platform?: string;
  url?: string;
  className?: string;
  colored?: boolean;
}) {
  const key = inferPlatformFromUrl(url, platform);
  const spec = PLATFORM_MAP[key];
  if (!spec) {
    return <Globe className={className} aria-hidden="true" />;
  }
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="currentColor"
      style={colored && spec.color ? { color: spec.color } : undefined}
      aria-hidden="true"
      focusable="false"
    >
      <path d={spec.path} />
    </svg>
  );
}

/** Unmistakable Ruby / Furigana icon showing small kana dots above base kanji glyph. */
export function RubyGlyphIcon({ className = 'size-[15px]' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="8" cy="4.2" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="12" cy="4.2" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="16" cy="4.2" r="1.15" fill="currentColor" stroke="none" />
      <path d="M5 9h14" />
      <path d="M12 9v11" />
      <path d="M7.5 13.5h9" />
      <path d="M6.5 19.5c2.2-1 4-2.8 5.5-5.5 1.5 2.7 3.3 4.5 5.5 5.5" />
    </svg>
  );
}

export interface EntityIndexSection {
  level: number;
  title: string;
  anchor: string;
  excerpt: string;
}

export interface EntityIndexEntry {
  id: string;
  title: string;
  aliases: string[];
  identityAliases?: string[];
  path: string;
  url: string;
  locale: string;
  kind: string;
  entityId: string;
  translationKey: string;
  subtitle?: string;
  year?: string;
  artists?: string[];
  relatedIds?: string[];
  description: string;
  headings: string[];
  sections?: EntityIndexSection[];
  image?: string;
  titleKey: string;
  aliasKey: string;
  descriptionKey: string;
  headingKey: string;
  text: string;
}

export function buildEntityIndex(locale: string, origin?: string): Promise<EntityIndexEntry[]>;

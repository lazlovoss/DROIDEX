import { isChinese, translate, translateTemplate } from '../../i18n/language';
import type { ProviderKind, SkillCatalog, SkillEntry, SkillPlace } from '@droidex/protocol';

import { PROVIDER_LABELS } from '../providers/providerIdentity';

export const SHARED_FOLDER = '~/.agents/skills';

export interface SkillSection {
  id: string;
  title: string;
  description?: string;
  skills: SkillEntry[];
}

export const harnessNames = (kinds: readonly ProviderKind[]) =>
  new Intl.ListFormat(isChinese() ? 'zh-CN' : 'en').format(
    kinds.map((kind) => PROVIDER_LABELS[kind]),
  );

const placesOf = ({ copies }: SkillEntry): SkillPlace[] => copies.flatMap(({ places }) => places);

/** Each skill once, under the nearest folder it is in: the project, then the shared one. */
function sectionOf(skill: SkillEntry): ProviderKind | 'project' | 'shared' | 'other' {
  const places = placesOf(skill);
  if (places.some(({ scope }) => scope === 'project')) return 'project';
  if (isShared(skill)) return 'shared';
  return places.find(({ owner }) => owner)?.owner ?? 'other';
}

export function skillSections(
  skills: readonly SkillEntry[],
  harnesses: SkillCatalog['harnesses'],
): SkillSection[] {
  const leftOut = harnesses.filter(({ readsShared }) => !readsShared).map(({ harness }) => harness);
  const sections: SkillSection[] = [
    { id: 'project', title: translate('This project'), skills: [] },
    {
      id: 'shared',
      title: translate('Shared'),
      description: leftOut.length
        ? leftOut.length === 1
          ? translateTemplate('In {0}, which {1} does not read.', [
              SHARED_FOLDER,
              harnessNames(leftOut),
            ])
          : translateTemplate('In {0}, which {1} do not read.', [
              SHARED_FOLDER,
              harnessNames(leftOut),
            ])
        : translateTemplate('In {0}.', [SHARED_FOLDER]),
      skills: [],
    },
    ...harnesses.map(({ harness }) => ({
      id: harness,
      title: PROVIDER_LABELS[harness],
      skills: [],
    })),
    { id: 'other', title: translate('Other folders'), skills: [] },
  ];
  for (const skill of skills)
    sections.find(({ id }) => id === sectionOf(skill))?.skills.push(skill);
  return sections.filter((section) => section.skills.length > 0);
}

export const isShared = (skill: SkillEntry) =>
  placesOf(skill).some(({ scope }) => scope === 'shared');

export const isDuplicate = ({ copies }: SkillEntry) => copies.length > 1;

/** `3 copies`, or `3 different copies` where their SKILL.md files are not the same. */
export function copyCount({ copies, differs }: SkillEntry): string | undefined {
  if (copies.length < 2) return undefined;
  return differs
    ? translateTemplate('{0} different copies', [String(copies.length)])
    : translateTemplate('{0} copies', [String(copies.length)]);
}

/** Every word of the search is in the name or the description. */
export function searchSkills(skills: readonly SkillEntry[], query: string): SkillEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return skills.filter(({ name, description }) => {
    const text = `${name} ${description}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

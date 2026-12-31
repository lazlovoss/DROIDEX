import type { ArtifactRecord } from '@droidex/protocol';
import { isChinese, translate } from '../../i18n/language';
import { PROVIDER_LABELS } from '../providers/providerIdentity';

function artifactAuthor(artifact: ArtifactRecord): string {
  if (artifact.authorKind === 'user') return translate('You');
  if (artifact.provider) return PROVIDER_LABELS[artifact.provider];
  if (artifact.designLink) return translate('Canvas');
  if (artifact.tags.includes('chat')) return translate('Chat');
  if (artifact.tags.includes('project')) return translate('Project');
  if (artifact.tags.includes('output')) return translate('Session output');
  if (artifact.tags.includes('workspace')) return translate('Workspace');
  if (artifact.tags.includes('image')) return translate('Generated image');
  return translate('Agent');
}

/** Who made it and where: the author, then the chat or project it came from. */
export function artifactByline(artifact: ArtifactRecord, projectTitle?: string) {
  const author = artifactAuthor(artifact);
  const context = [artifact.threadTitle, projectTitle, artifact.modelId].find(
    (label) => label && label !== artifact.title && label !== author,
  );
  const details = Array.from(
    new Set(
      [
        artifact.title,
        [author, artifact.modelId].filter(Boolean).join(' · '),
        projectTitle,
        artifact.threadTitle,
        new Date(artifact.updatedAt).toLocaleString(isChinese() ? 'zh-CN' : undefined),
      ].filter(Boolean),
    ),
  ).join('\n');
  return {
    author,
    provider: artifact.authorKind === 'agent' ? artifact.provider : undefined,
    context,
    details,
  };
}

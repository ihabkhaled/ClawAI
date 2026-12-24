import { LimitUnit } from '../../../common/enums';
import { ProjectReason } from '../enums/project.enum';
import { ProjectError } from '../errors/project.error';
import { projectManifestSchema } from '../schema/project-manifest.schema';
import type { ProjectLimits, ProjectManifest } from '../types/project.types';

/** Also used after phase A, so an oversized project is refused before any file is paid for. */
export function parseProjectManifest(text: string, limits: ProjectLimits): ProjectManifest {
  const size = Buffer.byteLength(text, 'utf8');
  if (size > limits.maxManifestBytes) {
    throw ProjectError.limit(limits.maxManifestBytes, size, LimitUnit.BYTES);
  }
  let json: unknown;
  try {
    // A model often wraps the object in a code fence; only the object is read.
    json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch {
    throw new ProjectError(ProjectReason.MANIFEST_INVALID);
  }
  const parsed = projectManifestSchema.safeParse(json);
  if (!parsed.success) {
    throw new ProjectError(ProjectReason.MANIFEST_INVALID);
  }
  if (parsed.data.files.length > limits.maxFiles) {
    throw ProjectError.limit(limits.maxFiles, parsed.data.files.length, LimitUnit.FILES);
  }
  return parsed.data;
}

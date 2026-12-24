import { VIDEO_PROJECT_EXPORT_VERSION } from '../constants/video-project.constants';
import type {
  VideoExportProject,
  VideoExportProjectInput,
  VideoExportShot,
  VideoExportShotInput,
  VideoProjectExport,
} from '../types/video-project.types';

function exportShot(shot: VideoExportShotInput): VideoExportShot {
  return {
    sceneId: shot.sceneId,
    position: shot.position,
    kind: shot.kind,
    status: shot.status,
    seconds: shot.seconds,
    height: shot.height,
    prompt: shot.prompt,
    chargedMicroUsd: shot.chargedMicroUsd,
    outputFileId: shot.outputFileId,
    createdAt: shot.createdAt.toISOString(),
  };
}

function exportProject(project: VideoExportProjectInput): VideoExportProject {
  return {
    id: project.id,
    status: project.status,
    step: project.step,
    kind: project.kind,
    spec: project.spec,
    shape: project.shape,
    height: project.height,
    fps: project.fps,
    targetSeconds: project.targetSeconds,
    language: project.language,
    quotedMicroUsd: project.quotedMicroUsd,
    chargedMicroUsd: project.chargedMicroUsd,
    refundedMicroUsd: project.refundedMicroUsd,
    outputFileId: project.outputFileId,
    outputMs: project.outputMs,
    createdAt: project.createdAt.toISOString(),
    completedAt: project.completedAt === null ? null : project.completedAt.toISOString(),
    shots: [...project.shots].sort((a, b) => a.position - b.position).map(exportShot),
  };
}

export function buildVideoProjectExport(
  projects: readonly VideoExportProjectInput[],
  now: Date,
): VideoProjectExport {
  return {
    version: VIDEO_PROJECT_EXPORT_VERSION,
    exportedAt: now.toISOString(),
    projects: projects.map(exportProject),
  };
}

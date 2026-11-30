import { ProductFeature } from '@claw/shared-types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import {
  THREAD_EXPORT_FILES,
  THREAD_REVISION_TERMINAL_STATUSES,
} from '@/constants/thread-publication.constants';
import { ThreadPublicationExportFormat } from '@/enums/thread-publication-export-format.enum';
import { ThreadRevisionField } from '@/enums/thread-revision-field.enum';
import { useFeatureAccess } from '@/hooks/feature-access/use-feature-access';
import { useThreadEditorFocus } from '@/hooks/threads/use-thread-editor-focus';
import { useThreadPublications } from '@/hooks/threads/use-thread-publications';
import { useTranslation } from '@/lib/i18n';
import { threadPublicationsRepository } from '@/repositories/threads/thread-publications.repository';
import type { ThreadExportFile } from '@/types/thread-export.types';
import type {
  ThreadEditorSuggestion,
  ThreadPublicationDetailController,
} from '@/types/thread-publication.types';
import {
  buildThreadHtmlDocument,
  buildThreadTextDocument,
} from '@/utilities/thread-document-export.utility';
import { threadExportBody } from '@/utilities/thread-export-download.utility';
import { isThreadPublishable } from '@/utilities/thread-publish-eligibility.utility';
import { createThreadRevisionRequest } from '@/utilities/thread-revision-request.utility';
import { threadStatePollMs } from '@/utilities/thread-state-poll.utility';

/**
 * Everything the owner does with one publication after generation starts: follow
 * progress, cancel, edit a capped revision, approve and publish, unpublish and
 * export. The list page and the create modal never carry any of it.
 */
export function useThreadPublicationDetail(
  publicationId: string,
): ThreadPublicationDetailController {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: publications = [] } = useThreadPublications();
  const access = useFeatureAccess(ProductFeature.THREAD_GENERATION);
  const [editingRevision, setEditingRevision] = useState(false);
  const [editorSuggestion, setEditorSuggestion] = useState<ThreadEditorSuggestion | null>(null);
  useThreadEditorFocus(editingRevision);
  const [revisionMarkdown, setRevisionMarkdown] = useState('');
  const [revisionCapUsd, setRevisionCapUsd] = useState('');
  const [revisionRequestIds, setRevisionRequestIds] = useState({
    idempotencyKey: '',
    correlationId: '',
  });
  const [activeRevisionId, setActiveRevisionId] = useState('');
  const selectedPublication = publications.find(({ id }) => id === publicationId);
  const generation = useQuery({
    queryKey: ['thread-publications', publicationId, 'generation-state'],
    queryFn: () => threadPublicationsRepository.getGenerationState(publicationId),
    enabled: publicationId !== '',
    refetchInterval: (query) => threadStatePollMs(query.state.data),
  });
  // After a reload the id comes from the server, so a running review stays visible.
  const reviewRevisionId = activeRevisionId || (generation.data?.pendingRevisionId ?? '');
  const revisionReview = useQuery({
    queryKey: ['thread-publications', publicationId, 'revisions', reviewRevisionId],
    queryFn: () =>
      threadPublicationsRepository.getRevisionReviewState(publicationId, reviewRevisionId),
    enabled: publicationId !== '' && reviewRevisionId !== '',
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return query.state.data?.ready || THREAD_REVISION_TERMINAL_STATUSES.includes(status ?? '')
        ? false
        : 3000;
    },
  });
  const cancel = useMutation({
    mutationFn: () => threadPublicationsRepository.cancelGeneration(publicationId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['thread-publications', publicationId, 'generation-state'],
      });
    },
  });
  const publish = useMutation({
    mutationFn: () => threadPublicationsRepository.publish(publicationId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['thread-publications', 'mine'] });
      await queryClient.invalidateQueries({
        queryKey: ['thread-publications', publicationId, 'generation-state'],
      });
    },
  });
  const editRevision = useMutation({
    mutationFn: () => {
      const draft = generation.data?.draft;
      if (!draft) {
        throw new Error('The draft is unavailable');
      }
      const request = createThreadRevisionRequest({
        markdown: revisionMarkdown,
        citations: draft.citations,
        spendCapUsd: Number(revisionCapUsd),
        idempotencyKey: revisionRequestIds.idempotencyKey,
        correlationId: revisionRequestIds.correlationId,
      });
      return threadPublicationsRepository.editRevision(publicationId, request);
    },
    onSuccess: async ({ revisionId }) => {
      setActiveRevisionId(revisionId);
      setEditingRevision(false);
      setEditorSuggestion(null);
      setRevisionRequestIds({ idempotencyKey: '', correlationId: '' });
      publish.reset();
      await queryClient.invalidateQueries({ queryKey: ['thread-publications', 'mine'] });
      // A blocked edit changes what was flagged, and a passing one clears it.
      await queryClient.invalidateQueries({
        queryKey: ['thread-publications', publicationId, 'generation-state'],
      });
    },
  });
  const unpublish = useMutation({
    mutationFn: () => threadPublicationsRepository.unpublish(publicationId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['thread-publications', 'mine'] });
      await queryClient.invalidateQueries({
        queryKey: ['thread-publications', publicationId, 'generation-state'],
      });
    },
  });

  const publicUrl =
    selectedPublication?.status === 'PUBLISHED' && typeof window !== 'undefined'
      ? `${window.location.origin}/threads/${encodeURIComponent(selectedPublication.slug)}`
      : null;

  async function buildExportFile(format: ThreadPublicationExportFormat): Promise<ThreadExportFile> {
    const file = THREAD_EXPORT_FILES[format];
    const name = `thread-${publicationId}.${file.extension}`;
    if (
      format === ThreadPublicationExportFormat.Html ||
      format === ThreadPublicationExportFormat.Text
    ) {
      const draft = generation.data?.draft;
      if (!draft) {
        throw new Error('The draft is not ready to export yet');
      }
      const source = {
        title: selectedPublication?.title ?? publicationId,
        markdown: draft.markdown,
        citations: draft.citations,
        url: publicUrl,
        language: document.documentElement.lang || 'en',
      };
      const sourcesLabel = t('chat.threadCitations');
      const content =
        format === ThreadPublicationExportFormat.Html
          ? buildThreadHtmlDocument(source, sourcesLabel)
          : buildThreadTextDocument(source, sourcesLabel);
      return { format, name, mime: file.mime, content };
    }
    const result = await threadPublicationsRepository.export(publicationId, format);
    return { format, name, mime: file.mime, content: threadExportBody(result.content) };
  }

  const revisionIsTerminal = Boolean(
    revisionReview.data?.ready ||
    THREAD_REVISION_TERMINAL_STATUSES.includes(revisionReview.data?.status ?? ''),
  );

  function getRevisionReviewMessage(): string {
    if (revisionReview.isPending) {
      return t('common.loading');
    }
    if (revisionReview.data?.ready) {
      return t('chat.threadRevisionReady');
    }
    if (THREAD_REVISION_TERMINAL_STATUSES.includes(revisionReview.data?.status ?? '')) {
      return t('chat.threadRevisionNeedsChanges');
    }
    return t('chat.threadRevisionPending');
  }

  function startEditing(): void {
    editRevision.reset();
    setActiveRevisionId('');
    setRevisionMarkdown(generation.data?.draft?.markdown ?? '');
    setRevisionRequestIds({
      idempotencyKey: crypto.randomUUID(),
      correlationId: crypto.randomUUID(),
    });
    setEditingRevision(true);
  }

  function startEditingFromSuggestion(suggestion: ThreadEditorSuggestion): void {
    setEditorSuggestion(suggestion);
    startEditing();
  }

  function changeRevisionField(field: ThreadRevisionField, value: string): void {
    if (field === ThreadRevisionField.Markdown) {
      setRevisionMarkdown(value);
    } else {
      setRevisionCapUsd(value);
    }
    setRevisionRequestIds({
      idempotencyKey: crypto.randomUUID(),
      correlationId: crypto.randomUUID(),
    });
  }

  function startRevisionFromChangeRequest(revisionId: string): void {
    setActiveRevisionId(revisionId);
    publish.reset();
  }

  return {
    access,
    publicationId,
    selectedPublication,
    generation,
    revisionReview,
    cancel,
    publish,
    editRevision,
    unpublish,
    buildExportFile,
    publicUrl,
    editingRevision,
    setEditingRevision,
    revisionMarkdown,
    revisionCapUsd,
    activeRevisionId: reviewRevisionId,
    hasDraft: Boolean(generation.data?.draft),
    generationFailed: generation.data?.status === 'FAILED',
    generationCancelled: generation.data?.status === 'CANCELLED',
    publicationReady: isThreadPublishable(generation.data),
    revisionIsTerminal,
    revisionReviewMessage: getRevisionReviewMessage(),
    startEditing,
    startEditingFromSuggestion,
    editorSuggestion,
    dismissEditorSuggestion: () => setEditorSuggestion(null),
    changeRevisionField,
    startRevisionFromChangeRequest,
  };
}

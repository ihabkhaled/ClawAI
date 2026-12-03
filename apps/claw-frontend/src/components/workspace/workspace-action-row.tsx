import { CheckCircle, XCircle } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  WORKSPACE_ACTION_TYPE_LABEL,
  WORKSPACE_UPLOAD_ACTION_TYPES,
} from '@/constants/workspace-action.constants';
import { WorkspaceActionStatus } from '@/enums/workspace-action-status.enum';
import type { WorkspaceActionRowProps } from '@/types/component.types';
import { localizeUploadErrorText } from '@/utilities/file-upload-error.utility';
import { formatPayloadPreview } from '@/utilities/workspace-action-payload.utility';

import { WorkspaceActionStatusBadge } from './workspace-action-status-badge';

export function WorkspaceActionRow({
  action,
  onApprove,
  onReject,
  isApproving,
  t,
}: WorkspaceActionRowProps): React.ReactElement {
  const isPending = action.status === WorkspaceActionStatus.PENDING_APPROVAL;
  const typeLabel = WORKSPACE_ACTION_TYPE_LABEL[action.actionType] ?? action.actionType;
  const payloadPreview = formatPayloadPreview(action.payload);

  return (
    <div className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <WorkspaceActionStatusBadge status={action.status} t={t} />
          <span className="text-sm font-medium">{typeLabel}</span>
        </div>
        <p className="text-muted-foreground mt-1 text-xs">
          {t('workspaceActions.connector')}: {action.connector.name}
        </p>
        {payloadPreview !== null ? (
          <details className="text-muted-foreground mt-2 text-xs">
            <summary className="hover:text-foreground cursor-pointer select-none">
              {t('workspaceActions.viewPayload')}
            </summary>
            <pre className="bg-muted/50 touch:text-xs touch:max-h-none touch:overflow-visible mt-2 max-h-48 overflow-auto rounded border p-2 font-mono text-[11px]">
              {payloadPreview}
            </pre>
          </details>
        ) : null}
        {action.errorMessage !== null ? (
          <p className="text-destructive mt-1 text-xs">
            {localizeUploadErrorText(
              action.errorMessage,
              t,
              WORKSPACE_UPLOAD_ACTION_TYPES.has(action.actionType),
            )}
          </p>
        ) : null}
        {action.rejectionReason !== null ? (
          <p className="text-muted-foreground mt-1 text-xs">
            {t('workspaceActions.rejectionReason')}: {action.rejectionReason}
          </p>
        ) : null}
        <p className="text-muted-foreground mt-1 text-xs">
          {t('workspaceActions.requestedAt', {
            value: new Date(action.requestedAt).toLocaleString(),
          })}
          {action.reviewedAt !== null
            ? ` · ${t('workspaceActions.reviewedAt', { value: new Date(action.reviewedAt).toLocaleString() })}`
            : ''}
          {action.executedAt !== null
            ? ` · ${t('workspaceActions.executedAt', { value: new Date(action.executedAt).toLocaleString() })}`
            : ''}
        </p>
      </div>

      {isPending ? (
        <div className="flex shrink-0 gap-2">
          <Button
            size="sm"
            variant="default"
            onClick={() => onApprove(action.id)}
            disabled={isApproving}
          >
            <CheckCircle className="me-1 h-3.5 w-3.5" />
            {t('workspaceActions.approve')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => onReject(action)}>
            <XCircle className="me-1 h-3.5 w-3.5" />
            {t('workspaceActions.reject')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

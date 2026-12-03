import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { WorkspaceActionRow } from '@/components/workspace/workspace-action-row';
import { WorkspaceActionStatus } from '@/enums/workspace-action-status.enum';
import { WorkspaceActionType } from '@/enums/workspace-action-type.enum';
import { WorkspaceConnectorStatus } from '@/enums/workspace-connector-status.enum';
import { WorkspaceProvider } from '@/enums/workspace-provider.enum';
import type { WorkspaceAction } from '@/types/workspace.types';

function failedUpload(
  errorMessage: string | null,
  actionType: WorkspaceActionType = WorkspaceActionType.UPLOAD_DRIVE,
): WorkspaceAction {
  return {
    id: 'action-1',
    userId: 'user-1',
    connectorId: 'connector-1',
    actionType,
    status: WorkspaceActionStatus.FAILED,
    payload: {},
    result: null,
    errorMessage,
    rejectionReason: null,
    requestedAt: '2026-12-03T10:00:00.000Z',
    reviewedAt: null,
    executedAt: null,
    expiresAt: null,
    reviewedBy: null,
    generatedBy: null,
    draftHistory: [],
    sourceObjectId: null,
    sourceFetchedAt: null,
    bulkGroupId: null,
    connector: {
      id: 'connector-1',
      name: 'Drive',
      provider: WorkspaceProvider.GOOGLE_DRIVE,
      status: WorkspaceConnectorStatus.CONNECTED,
    },
  };
}

function renderRow(
  errorMessage: string | null,
  actionType: WorkspaceActionType = WorkspaceActionType.UPLOAD_DRIVE,
): void {
  render(
    <WorkspaceActionRow
      action={failedUpload(errorMessage, actionType)}
      onApprove={vi.fn()}
      onReject={vi.fn()}
      isApproving={false}
      t={(key) => `t:${key}`}
    />,
  );
}

describe('WorkspaceActionRow failed upload', () => {
  it('shows the localized sentence when the security scan refused the file', () => {
    renderRow(
      'FILE_SECURITY_CHECK_FAILED: the file was refused by the security scan and nothing was sent',
    );
    expect(screen.getByText('t:mediaUi.uploadRefusal.rejected')).toBeInTheDocument();
    expect(screen.queryByText(/nothing was sent/u)).toBeNull();
  });

  it('shows the try-again sentence when the scanner could not run', () => {
    renderRow(
      'ANTIVIRUS_UNAVAILABLE (503): the security scan could not run, nothing was sent, try again in a minute',
    );
    expect(screen.getByText('t:files.antivirusUnavailable')).toBeInTheDocument();
  });

  // What the adapters really store for a provider refusal: English, and for Graph the provider's own body.
  it.each([
    [WorkspaceActionType.UPLOAD_DRIVE, 'Drive upload failed: HTTP 403'],
    [WorkspaceActionType.UPLOAD_ONEDRIVE, 'Microsoft Graph 403 {"error":{"message":"Denied"}}'],
    [WorkspaceActionType.UPLOAD_SHAREPOINT, 'Microsoft Graph 409 {"error":{"message":"Taken"}}'],
  ])('shows the generic upload sentence, not the provider text, on %s', (type, stored) => {
    renderRow(stored, type);
    expect(screen.getByText('t:files.fileUploadFailed')).toBeInTheDocument();
    expect(screen.queryByText(stored)).toBeNull();
  });

  it('keeps a provider error of a non-upload action as it was', () => {
    renderRow('Microsoft Graph 403 Denied', WorkspaceActionType.SEND_SLACK_MESSAGE);
    expect(screen.getByText('Microsoft Graph 403 Denied')).toBeInTheDocument();
  });

  it.each([
    WorkspaceActionType.UPLOAD_DRIVE,
    WorkspaceActionType.UPLOAD_ONEDRIVE,
    WorkspaceActionType.UPLOAD_SHAREPOINT,
  ])('shows the generic upload sentence, not server text, for an unmapped code on %s', (type) => {
    renderRow('SOMETHING_NEW: tenant acme-internal is over quota', type);
    expect(screen.getByText('t:files.fileUploadFailed')).toBeInTheDocument();
    expect(screen.queryByText(/acme-internal/u)).toBeNull();
  });

  it('leaves a non-upload action alone: an unmapped code is shown as it was', () => {
    renderRow('SOMETHING_NEW: could not post', WorkspaceActionType.SEND_SLACK_MESSAGE);
    expect(screen.getByText('SOMETHING_NEW: could not post')).toBeInTheDocument();
  });

  it('shows no error line when there is none', () => {
    renderRow(null);
    expect(screen.queryByText(/^t:mediaUi\.uploadRefusal/u)).toBeNull();
  });
});

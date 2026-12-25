import { useState } from 'react';

import { useTranslation } from '@/lib/i18n';
import type {
  PluginOAuthAppView,
  PutPluginOAuthAppVariables,
} from '@/types/plugin-oauth-apps.types';
import { oauthAppErrorKey } from '@/utilities/plugin-oauth-app-form.utility';
import { publishableDrafts } from '@/utilities/plugin-publish-ready.utility';

import { useAdminOAuthApps } from './use-admin-oauth-apps';
import { usePluginConnections } from './use-plugin-connections';

/** The OAuth apps tab: the list, which dialog is open, the setup state of each platform and the bulk publish. */
export function useAdminOAuthAppsTab() {
  const { t } = useTranslation();
  const { query, save, remove, publish, entries } = useAdminOAuthApps();
  const [picked, setPicked] = useState<readonly string[]>([]);
  const drafts = publishableDrafts(entries.data ?? []);
  // A platform that got published leaves the list, so it leaves the selection with it.
  const selected = drafts.filter((draft) => picked.includes(draft.slug)).map((draft) => draft.slug);
  const platforms = usePluginConnections();
  const [editing, setEditing] = useState<PluginOAuthAppView | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<PluginOAuthAppView | null>(null);
  const { mutate: saveApp, reset: resetSave } = save;
  const { mutate: removeApp } = remove;

  const closeDialog = (): void => {
    setEditing(null);
    setCreating(false);
    resetSave();
  };

  return {
    t,
    apps: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    retry: () => {
      void query.refetch();
    },
    platforms: platforms.data ?? [],
    dialogOpen: creating || editing !== null,
    editing,
    startCreate: () => {
      setCreating(true);
    },
    startEdit: setEditing,
    closeDialog,
    isSaving: save.isPending,
    saveErrorKey: save.error === null ? null : oauthAppErrorKey(save.error),
    save: (variables: PutPluginOAuthAppVariables): void => {
      saveApp(variables, { onSuccess: closeDialog });
    },
    deleting,
    askDelete: setDeleting,
    cancelDelete: () => {
      setDeleting(null);
    },
    confirmDelete: (): void => {
      if (deleting !== null) {
        removeApp(deleting.name, {
          onSuccess: () => {
            setDeleting(null);
          },
        });
      }
    },
    isDeleting: remove.isPending,
    deleteFailed: remove.isError,
    drafts,
    selected,
    togglePicked: (slug: string, checked: boolean): void => {
      setPicked((current) =>
        checked ? [...current, slug] : current.filter((item) => item !== slug),
      );
    },
    publish: () => {
      if (selected.length > 0) {
        publish.mutate(selected);
      }
    },
    isPublishing: publish.isPending,
    publishResult: publish.data ?? null,
    publishFailed: publish.isError,
  };
}

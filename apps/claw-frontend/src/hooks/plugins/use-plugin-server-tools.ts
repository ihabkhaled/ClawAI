import { useEffect, useRef, useState } from 'react';

import { PluginServerStatus } from '@/enums/plugin-server-status.enum';
import { useTranslation } from '@/lib/i18n';
import type {
  PluginServerDiscovery,
  PluginServerTool,
  PluginServerView,
  UsePluginServerToolsReturn,
} from '@/types/plugin-servers.types';
import { pluginServerErrorKey } from '@/utilities/plugin-servers.utility';

import { useApprovePluginServer } from './use-approve-plugin-server';
import { useDiscoverPluginServer } from './use-discover-plugin-server';
import { useUpdatePluginServer } from './use-update-plugin-server';

/**
 * The tools of one server: read them, let the user switch each one on or off, then save the
 * choice. A server waiting for review is approved with the same click, for exactly the list shown.
 */
export function usePluginServerTools(
  server: PluginServerView,
  onSaved: () => void,
): UsePluginServerToolsReturn {
  const { t } = useTranslation();
  const discover = useDiscoverPluginServer();
  const update = useUpdatePluginServer();
  const approve = useApprovePluginServer();
  const [tools, setTools] = useState<PluginServerTool[]>(server.tools);
  const { mutate: runDiscover } = discover;
  const started = useRef<string | null>(null);

  useEffect(() => {
    if (started.current === server.id) {
      return;
    }
    started.current = server.id;
    runDiscover(server.id, { onSuccess: (found: PluginServerDiscovery) => setTools(found.tools) });
  }, [server.id, runDiscover]);

  const needsReview = (discover.data?.status || server.status) === PluginServerStatus.NeedsReview;
  const toolsHash = discover.data?.toolsHash ?? server.toolsHash;
  const failure = discover.error ?? update.error ?? approve.error;
  return {
    tools,
    needsReview,
    isDiscovering: discover.isPending,
    isSaving: update.isPending || approve.isPending,
    errorMessage: failure === null ? null : t(pluginServerErrorKey(failure)),
    toggle: (name, enabled) => {
      setTools((current) =>
        current.map((tool) => (tool.name === name ? { ...tool, enabled } : tool)),
      );
    },
    rediscover: () => {
      approve.reset();
      runDiscover(server.id, { onSuccess: (found) => setTools(found.tools) });
    },
    save: () => {
      const choice = tools.map(({ name, enabled, riskLevel }) => ({ name, enabled, riskLevel }));
      update.mutate(
        { id: server.id, body: { tools: choice } },
        {
          onSuccess: () => {
            if (needsReview && toolsHash !== null) {
              approve.mutate({ id: server.id, toolsHash }, { onSuccess: onSaved });
            } else {
              onSaved();
            }
          },
        },
      );
    },
  };
}

import { useCallback, useMemo, useState } from 'react';

import { Permission } from '@/enums/permission.enum';
import { PluginConnectionsFilter } from '@/enums/plugin-connections-filter.enum';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useTranslation } from '@/lib/i18n';
import type {
  PluginConnectedMessage,
  UsePluginConnectionsPageReturn,
} from '@/types/plugin-connections.types';
import {
  connectionCategories,
  filterConnections,
  groupConnections,
} from '@/utilities/plugin-connections.utility';

import { usePluginConnectedSignal } from './use-plugin-connected-signal';
import { usePluginConnections } from './use-plugin-connections';

/**
 * Everything the connections page needs: the platforms with this user's state, the search, the
 * category and "connected only" filters (kept in the page, nothing to share), and a refresh when
 * the sign-in tab says it finished. A platform whose app an admin has not set up is hidden from
 * an ordinary user and shown to an admin, who can fix it; a user who is already connected still sees
 * it (as the server lists it), or the account could never be disconnected.
 */
export function usePluginConnectionsPage(): UsePluginConnectionsPageReturn {
  const { t } = useTranslation();
  const { can } = usePermissions();
  const isAdmin = can(Permission.PLUGINS_ADMIN);
  const query = usePluginConnections();
  const { refetch } = query;
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [show, setShow] = useState<PluginConnectionsFilter>(PluginConnectionsFilter.All);

  const onConnected = useCallback(
    (_message: PluginConnectedMessage): void => {
      void refetch();
    },
    [refetch],
  );
  usePluginConnectedSignal(onConnected);

  const offered = useMemo(
    () => (query.data ?? []).filter((item) => isAdmin || item.connected || !item.needsAdminSetup),
    [query.data, isAdmin],
  );
  const filters = useMemo(() => ({ q, category, show }), [q, category, show]);
  const groups = useMemo(
    () => groupConnections(filterConnections(offered, filters)),
    [offered, filters],
  );
  const categories = useMemo(() => connectionCategories(offered), [offered]);

  return {
    t,
    filters,
    categories,
    searchDraft: q,
    setSearchDraft: setQ,
    setCategory,
    setShow,
    groups,
    total: offered.length,
    isAdmin,
    isLoading: query.isLoading,
    isError: query.isError,
    retry: () => {
      void refetch();
    },
  };
}

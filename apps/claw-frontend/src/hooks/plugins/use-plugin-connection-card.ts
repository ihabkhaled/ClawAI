import { useCallback, useRef, useState } from 'react';

import { ROUTES } from '@/constants/routes.constants';
import { PluginConnectStartKind } from '@/enums/plugin-connect-start-kind.enum';
import type {
  PluginConnectionView,
  PluginPermissionBody,
  UsePluginConnectionCardReturn,
} from '@/types/plugin-connections.types';
import {
  closeSignInPlaceholder,
  navigateSignIn,
  openSignInPlaceholder,
} from '@/utilities/plugin-connect-window.utility';
import { pluginConnectionErrorKey } from '@/utilities/plugin-connections.utility';

import { usePluginConnectionMutations } from './use-plugin-connection-mutations';

/**
 * One platform card: Connect opens the provider's sign-in in a new tab from the click itself,
 * Disconnect asks once before it deletes the stored sign-in, and a permission change is one call.
 */
export function usePluginConnectionCard(
  connection: PluginConnectionView,
): UsePluginConnectionCardReturn {
  const { connect, disconnect, permission } = usePluginConnectionMutations();
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const [signInUrl, setSignInUrl] = useState<string | null>(null);
  const [detailHref, setDetailHref] = useState<string | null>(null);
  const { slug } = connection;
  const { mutate: startConnect } = connect;
  const { mutate: removeConnection } = disconnect;
  const { mutate: savePermission } = permission;
  const failure = connect.error ?? disconnect.error ?? permission.error;
  // A fast double click lands before the pending state has rendered: one call, one tab, one DELETE.
  const connectBusy = useRef(false);
  const disconnectBusy = useRef(false);

  const onConnect = useCallback((): void => {
    if (connectBusy.current) {
      return;
    }
    connectBusy.current = true;
    // The tab is opened here, in the click: opened after the server answered, it is a blocked popup.
    const placeholder = openSignInPlaceholder();
    setSignInUrl(null);
    setDetailHref(null);
    startConnect(slug, {
      onSuccess: (start) => {
        if (start.kind === PluginConnectStartKind.OpenDetails) {
          closeSignInPlaceholder(placeholder);
          setDetailHref(ROUTES.PLUGIN_DETAIL(slug));
          return;
        }
        if (!navigateSignIn(placeholder, start.authorizeUrl)) {
          closeSignInPlaceholder(placeholder);
        }
        setSignInUrl(start.authorizeUrl);
      },
      onError: () => {
        closeSignInPlaceholder(placeholder);
      },
      onSettled: () => {
        connectBusy.current = false;
      },
    });
  }, [slug, startConnect]);

  const onDisconnect = useCallback((): void => {
    if (disconnectBusy.current) {
      return;
    }
    disconnectBusy.current = true;
    removeConnection(slug, {
      onSuccess: () => {
        setConfirmingDisconnect(false);
        setSignInUrl(null);
      },
      onSettled: () => {
        disconnectBusy.current = false;
      },
    });
  }, [removeConnection, slug]);

  const onPermission = useCallback(
    (body: PluginPermissionBody): void => {
      savePermission({ slug, body });
    },
    [savePermission, slug],
  );

  return {
    isConnecting: connect.isPending,
    isDisconnecting: disconnect.isPending,
    isSettingPermission: permission.isPending,
    errorKey: failure === null ? null : pluginConnectionErrorKey(failure),
    connect: onConnect,
    disconnect: onDisconnect,
    confirmingDisconnect,
    askDisconnect: () => {
      setConfirmingDisconnect(true);
    },
    cancelDisconnect: () => {
      setConfirmingDisconnect(false);
    },
    setPermission: onPermission,
    signInUrl,
    detailHref,
  };
}

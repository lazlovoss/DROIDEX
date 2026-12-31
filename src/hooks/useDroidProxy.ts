import { useEffect, useState } from 'react';

import { bridge } from '../lib/bridge';
import { requestDroidProxyStatus, setDroidProxyAccountEnabled } from '../lib/commands';
import { toast } from '../lib/toast';
import { translate, translateTemplate } from '../i18n/language';
import type {
  DroidProxyInstallPhase,
  DroidProxyProviderKey,
  DroidProxyStatus,
} from '@droidex/protocol';

export interface DroidProxyInstallState {
  phase: DroidProxyInstallPhase;
  receivedBytes?: number;
  totalBytes?: number;
}

// Live DroidProxy state for the settings page: status snapshots on mount and
// after every mutation, plus toasts for login, install, and apply outcomes.
export function useDroidProxy(): {
  status: DroidProxyStatus | null;
  loggingIn: DroidProxyProviderKey | null;
  install: DroidProxyInstallState | null;
  installError: string | null;
  pendingAccountId: string | null;
  updateAccount: (provider: DroidProxyProviderKey, id: string, enabled: boolean) => void;
} {
  const [status, setStatus] = useState<DroidProxyStatus | null>(null);
  const [loggingIn, setLoggingIn] = useState<DroidProxyProviderKey | null>(null);
  const [install, setInstall] = useState<DroidProxyInstallState | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [pendingAccountId, setPendingAccountId] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = bridge.subscribe((event) => {
      if (event.type === 'droidproxy.report') {
        setStatus(event.status);
        // A remount mid-login restores waiting/Cancel from the sidecar, which
        // owns the login lifecycle. Clearing stays with login.done.
        if (event.status.loginInProgress) setLoggingIn(event.status.loginInProgress);
        // Same for a remount mid-install: the sidecar owns the phase, and the
        // next progress event fills the byte counts back in.
        const installing = event.status.installInProgress;
        if (installing) setInstall((prev) => prev ?? { phase: installing });
        return;
      }
      if (event.type === 'droidproxy.login.started') {
        setLoggingIn(event.provider);
        toast.info(translate('Complete the sign-in in your browser; DROIDEX will detect it.'));
        return;
      }
      if (event.type === 'droidproxy.login.done') {
        setLoggingIn(null);
        if (event.ok) {
          toast.success(translate('Subscription connected.'));
        } else if (!event.cancelled) {
          toast.error(event.message ?? translate('Sign-in did not complete.'));
        }
        return;
      }
      if (event.type === 'droidproxy.account.updated') {
        if (event.ok) {
          setStatus((previous) =>
            previous
              ? {
                  ...previous,
                  providers: previous.providers.map((row) =>
                    row.provider === event.provider
                      ? {
                          ...row,
                          accounts: row.accounts.map((account) =>
                            account.id === event.id
                              ? { ...account, disabled: !event.enabled }
                              : account,
                          ),
                        }
                      : row,
                  ),
                }
              : previous,
          );
        } else {
          toast.error(event.message ?? translate('Could not update this account.'));
        }
        setPendingAccountId(null);
        return;
      }
      if (event.type === 'droidproxy.install.progress') {
        setInstall({
          phase: event.phase,
          ...(event.receivedBytes === undefined ? {} : { receivedBytes: event.receivedBytes }),
          ...(event.totalBytes === undefined ? {} : { totalBytes: event.totalBytes }),
        });
        setInstallError(null);
        return;
      }
      if (event.type === 'droidproxy.install.done') {
        setInstall(null);
        if (event.ok) {
          toast.success(event.message ?? translate('DroidProxy installed and running.'));
        } else if (!event.cancelled) {
          const msg = event.message ?? translate('Install did not complete.');
          setInstallError(msg);
          toast.error(msg);
        }
        return;
      }
      if (event.type === 'droidproxy.factoryModels.applied') {
        if (event.ok) {
          if (event.applied === 0) {
            toast.success(
              event.removed > 0
                ? translateTemplate('Removed {0} DroidProxy models.', [String(event.removed)])
                : translate('No DroidProxy models to remove.'),
            );
          } else {
            toast.success(
              event.removed > 0
                ? translateTemplate('Applied {0} DroidProxy models (replaced {1}).', [
                    String(event.applied),
                    String(event.removed),
                  ])
                : translateTemplate('Applied {0} DroidProxy models.', [String(event.applied)]),
            );
          }
        } else {
          toast.error(event.message ?? translate('Could not update Factory settings.'));
        }
      }
    });
    requestDroidProxyStatus();
    // Accounts connected in DroidProxy or a browser appear when DROIDEX regains focus.
    window.addEventListener('focus', requestDroidProxyStatus);
    return () => {
      window.removeEventListener('focus', requestDroidProxyStatus);
      unsubscribe();
    };
  }, []);

  const updateAccount = (provider: DroidProxyProviderKey, id: string, enabled: boolean) => {
    if (pendingAccountId) return;
    setPendingAccountId(id);
    setDroidProxyAccountEnabled(provider, id, enabled);
  };

  return { status, loggingIn, install, installError, pendingAccountId, updateAccount };
}

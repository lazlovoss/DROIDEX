import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react';

import { listPullRequests } from '../../../lib/github';
import { initialPrListState, mergePullRequestLists, reducePrList } from '../lib/prListState';

const POLL_MS = 20000;

export function usePullRequestList(cwds: string[], enabled: boolean) {
  const [state, dispatch] = useReducer(reducePrList, initialPrListState);
  const generationRef = useRef(state.generation);
  // A repository switch invalidates an older request while its process is still
  // finishing, so the in-flight owner carries both the generation and request.
  const requestRef = useRef(0);
  const inFlightRef = useRef<{ generation: number; request: number } | null>(null);
  const loadedAt = useRef<number | null>(null);
  const bindingRef = useRef('');
  const cwdsKey = JSON.stringify(cwds);
  const bindingKey = `${enabled ? 'enabled' : 'disabled'}:${cwdsKey}`;
  const listedCwds = useMemo(() => cwds, [cwdsKey]);

  const load = useCallback(
    (userInitiated: boolean) => {
      if (!enabled || listedCwds.length === 0 || bindingRef.current !== bindingKey) return;
      const generation = generationRef.current;
      const inFlight = inFlightRef.current;
      if (inFlight?.generation === generation && !userInitiated) {
        // A poll slower than the cadence stays authoritative. Superseding it
        // with another slow poll can starve the inbox so no response ever lands.
        return;
      }
      requestRef.current += 1;
      const request = requestRef.current;
      inFlightRef.current = { generation, request };
      if (userInitiated) {
        dispatch({ type: 'load-start', generation });
      }
      void Promise.all(
        listedCwds.map(async (cwd) => ({ cwd, result: await listPullRequests(cwd) })),
      )
        .then((entries) => {
          if (generation !== generationRef.current || request !== requestRef.current) return;
          const merged = mergePullRequestLists(entries);
          loadedAt.current = entries.some(({ result }) => result.ok) ? Date.now() : null;
          dispatch({
            type: 'load-success',
            generation,
            prs: merged.prs,
            viewerLogin: merged.viewerLogin,
            repoErrors: merged.repoErrors,
            error: merged.error,
          });
        })
        .catch(() => {
          if (generation !== generationRef.current || request !== requestRef.current) return;
          loadedAt.current = null;
          dispatch({
            type: 'load-success',
            generation,
            prs: [],
            viewerLogin: null,
            repoErrors: [],
            error: 'Could not load pull requests',
          });
        })
        .finally(() => {
          const current = inFlightRef.current;
          if (current?.generation === generation && current.request === request) {
            inFlightRef.current = null;
          }
        });
    },
    [bindingKey, enabled, listedCwds],
  );

  // Losing the binding (no listable repositories) must invalidate any in-flight
  // request too, or re-enabling the same set renders its rows.
  useLayoutEffect(() => {
    if (bindingRef.current === bindingKey) return;
    bindingRef.current = bindingKey;
    loadedAt.current = null;
    dispatch({ type: 'bind' });
    generationRef.current += 1;
    if (enabled && listedCwds.length > 0) {
      dispatch({ type: 'load-start', generation: generationRef.current });
    }
  }, [bindingKey, enabled, listedCwds]);

  useEffect(() => {
    if (!enabled || listedCwds.length === 0) return;
    let timer: number | undefined;
    const tick = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const remaining = loadedAt.current === null ? 0 : loadedAt.current + POLL_MS - Date.now();
      if (remaining <= 0) load(false);
      timer = window.setTimeout(tick, remaining > 0 ? remaining : POLL_MS);
    };
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [enabled, listedCwds, load]);

  const refresh = useCallback(() => {
    load(true);
  }, [load]);

  return {
    prs: state.prs,
    viewerLogin: state.viewerLogin,
    loading: state.loading,
    loaded: state.loaded,
    error: state.error,
    repoErrors: state.repoErrors,
    refresh,
  };
}

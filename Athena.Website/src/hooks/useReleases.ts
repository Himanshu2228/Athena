import { useCallback, useEffect, useState } from 'react';
import {
  MockReleaseAdapter,
  filterAndPaginateReleases,
  releaseService,
} from '@/services/releaseAdapter';
import {
  Release,
  ReleaseListPayload,
  ReleaseQueryParams,
} from '@/types/release';

export interface AsyncState<T> {
  status: 'loading' | 'ready' | 'error';
  data: T | null;
  source: 'api' | 'local' | 'fallback' | 'mock' | null;
  isStale: boolean;
  fetchedAt: string | null;
  error: string | null;
  reload: (bypassCache?: boolean) => void;
}

const verifiedFallbackAdapter = new MockReleaseAdapter();

interface LocalReleaseResponse {
  source?: string;
  fetchedAt?: string;
  releases?: Release[];
}

async function tryFetchLocalServerReleases(): Promise<{
  releases: Release[];
  fetchedAt: string;
} | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  try {
    const res = await fetch('/api/local-releases', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as LocalReleaseResponse;
    if (json && json.source === 'local-release' && Array.isArray(json.releases) && json.releases.length > 0) {
      return {
        releases: json.releases,
        fetchedAt: json.fetchedAt ?? new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function formatFallbackNotice(err: unknown, hasLocalServer: boolean): string {
  const raw = err instanceof Error ? err.message : 'Unable to reach GitHub Releases API.';
  if (hasLocalServer) {
    return `(GitHub live lookup notice: ${raw} Switch Himanshu2228/Athena to Public on GitHub to enable external visitor downloads from GitHub.)`;
  }
  if (/not found/i.test(raw)) {
    return `${raw} Repository Himanshu2228/Athena is currently Private on GitHub or has no public releases yet, which blocks unauthenticated API requests and direct binary links. Switch the GitHub repository to Public so visitors can download directly.`;
  }
  return `${raw} Showing verified repository release catalog (v0.2.0 & v0.1.0).`;
}

export function useLatestRelease(): AsyncState<Release | null> {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [data, setData] = useState<Release | null>(null);
  const [source, setSource] = useState<'api' | 'local' | 'fallback' | 'mock' | null>(null);
  const [isStale, setIsStale] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reqState, setReqState] = useState({ nonce: 0, bypass: false });

  const reload = useCallback((bypassCache = true) => {
    setReqState((prev) => ({ nonce: prev.nonce + 1, bypass: bypassCache }));
  }, []);

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setError(null);

    releaseService
      .getLatestRelease(reqState.bypass)
      .then((res) => {
        if (!active) return;
        setData(res.data);
        setSource(res.source);
        setIsStale(Boolean(res.isStale));
        setFetchedAt(res.fetchedAt);
        setStatus('ready');
      })
      .catch(async (err: unknown) => {
        const localData = await tryFetchLocalServerReleases();
        if (localData) {
          if (!active) return;
          const latestLocal =
            localData.releases.find((r) => r.releaseChannel === 'stable' && !r.isPrerelease) ??
            localData.releases[0] ??
            null;
          setData(latestLocal);
          setSource('local');
          setIsStale(false);
          setFetchedAt(localData.fetchedAt);
          setError(formatFallbackNotice(err, true));
          setStatus('ready');
          return;
        }

        try {
          const fallback = await verifiedFallbackAdapter.getLatestRelease();
          if (!active) return;
          setData(fallback.data);
          setSource('fallback');
          setIsStale(false);
          setFetchedAt(fallback.fetchedAt);
          setError(formatFallbackNotice(err, false));
          setStatus('ready');
        } catch {
          if (!active) return;
          setError(err instanceof Error ? err.message : 'Unable to load latest release.');
          setStatus('error');
        }
      });

    return () => {
      active = false;
    };
  }, [reqState]);

  return { status, data, source, isStale, fetchedAt, error, reload };
}

export function useReleaseList(params: ReleaseQueryParams): AsyncState<ReleaseListPayload> {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [data, setData] = useState<ReleaseListPayload | null>(null);
  const [source, setSource] = useState<'api' | 'local' | 'fallback' | 'mock' | null>(null);
  const [isStale, setIsStale] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reqState, setReqState] = useState({ nonce: 0, bypass: false });

  const reload = useCallback((bypassCache = true) => {
    setReqState((prev) => ({ nonce: prev.nonce + 1, bypass: bypassCache }));
  }, []);

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setError(null);

    releaseService
      .listReleases({
        channel: params.channel,
        platform: params.platform,
        search: params.search,
        page: params.page,
        pageSize: params.pageSize,
        bypassCache: reqState.bypass,
      })
      .then((res) => {
        if (!active) return;
        setData(res.data);
        setSource(res.source);
        setIsStale(Boolean(res.isStale));
        setFetchedAt(res.fetchedAt);
        setStatus('ready');
      })
      .catch(async (err: unknown) => {
        const localData = await tryFetchLocalServerReleases();
        if (localData) {
          if (!active) return;
          setData(
            filterAndPaginateReleases(localData.releases, {
              channel: params.channel,
              platform: params.platform,
              search: params.search,
              page: params.page,
              pageSize: params.pageSize,
            })
          );
          setSource('local');
          setIsStale(false);
          setFetchedAt(localData.fetchedAt);
          setError(formatFallbackNotice(err, true));
          setStatus('ready');
          return;
        }

        try {
          const fallback = await verifiedFallbackAdapter.listReleases({
            channel: params.channel,
            platform: params.platform,
            search: params.search,
            page: params.page,
            pageSize: params.pageSize,
          });
          if (!active) return;
          setData(fallback.data);
          setSource('fallback');
          setIsStale(false);
          setFetchedAt(fallback.fetchedAt);
          setError(formatFallbackNotice(err, false));
          setStatus('ready');
        } catch {
          if (!active) return;
          setError(err instanceof Error ? err.message : 'Unable to load releases.');
          setStatus('error');
        }
      });

    return () => {
      active = false;
    };
  }, [params.channel, params.platform, params.search, params.page, params.pageSize, reqState]);

  return { status, data, source, isStale, fetchedAt, error, reload };
}

export function useReleaseDetail(tag: string | undefined): AsyncState<Release | null> {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [data, setData] = useState<Release | null>(null);
  const [source, setSource] = useState<'api' | 'local' | 'fallback' | 'mock' | null>(null);
  const [isStale, setIsStale] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reqState, setReqState] = useState({ nonce: 0, bypass: false });

  const reload = useCallback((bypassCache = true) => {
    setReqState((prev) => ({ nonce: prev.nonce + 1, bypass: bypassCache }));
  }, []);

  useEffect(() => {
    if (!tag) {
      setStatus('ready');
      setData(null);
      return;
    }

    let active = true;
    setStatus('loading');
    setError(null);

    releaseService
      .getReleaseByTag(tag, reqState.bypass)
      .then((res) => {
        if (!active) return;
        setData(res.data);
        setSource(res.source);
        setIsStale(Boolean(res.isStale));
        setFetchedAt(res.fetchedAt);
        setStatus('ready');
      })
      .catch(async (err: unknown) => {
        const localData = await tryFetchLocalServerReleases();
        if (localData) {
          if (!active) return;
          const normalized = tag.replace(/^v/i, '').toLowerCase();
          const hit =
            localData.releases.find(
              (r) =>
                r.tag.toLowerCase() === tag.toLowerCase() ||
                r.version.toLowerCase() === normalized
            ) ?? null;
          setData(hit);
          setSource('local');
          setIsStale(false);
          setFetchedAt(localData.fetchedAt);
          setError(formatFallbackNotice(err, true));
          setStatus('ready');
          return;
        }

        try {
          const fallback = await verifiedFallbackAdapter.getReleaseByTag(tag);
          if (!active) return;
          setData(fallback.data);
          setSource('fallback');
          setIsStale(false);
          setFetchedAt(fallback.fetchedAt);
          setError(formatFallbackNotice(err, false));
          setStatus('ready');
        } catch {
          if (!active) return;
          setError(err instanceof Error ? err.message : 'Unable to load release details.');
          setStatus('error');
        }
      });

    return () => {
      active = false;
    };
  }, [tag, reqState]);

  return { status, data, source, isStale, fetchedAt, error, reload };
}

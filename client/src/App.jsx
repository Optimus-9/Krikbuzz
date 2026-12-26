import { useCallback, useEffect, useState } from 'react';

const STATUS_META = {
  checking: {
    badgeText: 'CHECKING',
    badgeClass: 'bg-[#16231B] text-white border border-white/25',
    dotClass: 'bg-[#A3E635]',
    headline: 'Checking backend readiness...',
  },
  ready: {
    badgeText: 'SERVICE READY',
    badgeClass: 'bg-[#A3E635] text-[#16231B]',
    dotClass: 'bg-[#123B29]',
    headline: 'Express API and MongoDB are ready.',
  },
  not_ready: {
    badgeText: 'NOT READY',
    badgeClass: 'bg-white text-[#16231B]',
    dotClass: 'bg-[#B45309]',
    headline: 'Backend API is reachable, but the service is not ready.',
  },
  unreachable: {
    badgeText: 'UNREACHABLE',
    badgeClass: 'bg-[#16231B] text-white border border-white/25',
    dotClass: 'bg-[#DC2626]',
    headline: 'Unable to reach the backend API.',
  },
};

export default function App() {
  const [health, setHealth] = useState({
    state: 'checking',
    httpStatus: null,
    payload: null,
    error: null,
    checkedAt: null,
  });

  const checkHealth = useCallback(async (signal) => {
    setHealth((prev) => ({
      ...prev,
      state: 'checking',
      error: null,
    }));

    try {
      const response = await fetch('/api/health', {
        signal,
        headers: { Accept: 'application/json' },
      });

      const rawText = await response.text();
      let parsed = null;
      try {
        parsed = rawText ? JSON.parse(rawText) : null;
      } catch {
        parsed = null;
      }

      const checkedAt = new Date().toLocaleTimeString();

      if (response.ok && parsed?.status === 'ok') {
        setHealth({
          state: 'ready',
          httpStatus: response.status,
          payload: rawText,
          error: null,
          checkedAt,
        });
        return;
      }

      setHealth({
        state: 'not_ready',
        httpStatus: response.status,
        payload: rawText || `HTTP ${response.status}`,
        error: parsed?.error || `Unexpected response (HTTP ${response.status}).`,
        checkedAt,
      });
    } catch (err) {
      if (err.name === 'AbortError') {
        return;
      }
      setHealth({
        state: 'unreachable',
        httpStatus: null,
        payload: null,
        error: err.message || 'Network request failed.',
        checkedAt: new Date().toLocaleTimeString(),
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    checkHealth(controller.signal);
    return () => controller.abort();
  }, [checkHealth]);

  const meta = STATUS_META[health.state];

  return (
    <div className="min-h-screen bg-[#F3F5F1] text-[#16231B]">
      <header className="bg-[#123B29] text-white border-b-4 border-[#A3E635]">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-block w-2.5 h-2.5 bg-[#A3E635]" aria-hidden="true" />
            <span className="text-base font-bold tracking-tight">Krikbuzz Live</span>
            <span className="text-[11px] font-semibold uppercase tracking-wider px-1.5 py-0.5 border border-white/25 text-white/90">
              Foundation
            </span>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold tracking-wide ${meta.badgeClass}`}
            data-testid="connection-badge"
          >
            <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} aria-hidden="true" />
            {meta.badgeText}
          </span>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-6 space-y-4">
        <section
          aria-labelledby="backend-status-heading"
          className="bg-white border border-[#D4DDD6]"
        >
          <div className="px-4 py-3 border-b border-[#E3EAE4] flex items-center justify-between gap-3">
            <div>
              <h1 id="backend-status-heading" className="text-sm font-bold uppercase tracking-wider text-[#123B29]">
                Backend Connection Status
              </h1>
              <p className="text-sm text-[#16231B] mt-0.5">{meta.headline}</p>
            </div>

            <button
              type="button"
              onClick={() => checkHealth()}
              disabled={health.state === 'checking'}
              className="shrink-0 bg-[#123B29] text-white text-xs font-semibold uppercase tracking-wider px-3 py-2 hover:bg-[#1A523A] focus:outline-none focus:ring-2 focus:ring-[#A3E635] disabled:opacity-50 cursor-pointer"
            >
              {health.state === 'checking' ? 'Checking' : 'Recheck'}
            </button>
          </div>

          {health.error && (
            <div
              role="alert"
              className="px-4 py-2.5 bg-[#FEF3C7] border-b border-[#F59E0B]/40 text-xs text-[#16231B]"
            >
              <span className="font-semibold">Reported detail: </span>
              <span className="font-mono break-all">{health.error}</span>
            </div>
          )}

          <dl className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[#E3EAE4] text-xs">
            <div className="px-4 py-3 space-y-2">
              <div className="flex justify-between gap-2">
                <dt className="text-[#4B5E52] font-medium">Endpoint</dt>
                <dd className="font-mono font-semibold">GET /api/health</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#4B5E52] font-medium">HTTP Status</dt>
                <dd className="font-mono tabular-nums font-semibold">
                  {health.httpStatus ?? '—'}
                </dd>
              </div>
            </div>

            <div className="px-4 py-3 space-y-2">
              <div className="flex justify-between gap-2">
                <dt className="text-[#4B5E52] font-medium">Payload</dt>
                <dd className="font-mono truncate max-w-[14rem]" title={health.payload || ''}>
                  {health.payload ?? '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#4B5E52] font-medium">Last Checked</dt>
                <dd className="font-mono tabular-nums">{health.checkedAt ?? '—'}</dd>
              </div>
            </div>
          </dl>
        </section>

        <section
          aria-labelledby="match-feed-heading"
          className="bg-white border border-[#D4DDD6] px-4 py-3"
        >
          <h2 id="match-feed-heading" className="text-xs font-bold uppercase tracking-wider text-[#4B5E52]">
            Match Broadcast Feed
          </h2>
          <p className="text-sm text-[#16231B] mt-1">
            No live match data is available yet. Cricket match state, real-time WebSocket updates (<code className="font-mono text-xs">/ws</code>), and scorecards will be implemented in later tasks.
          </p>
        </section>
      </main>
    </div>
  );
}

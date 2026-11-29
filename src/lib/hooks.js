import { useCallback, useEffect, useRef, useState } from 'react';

export function useDebounce(value, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => { const t = setTimeout(() => setDebounced(value), delay); return () => clearTimeout(t); }, [value, delay]);
  return debounced;
}

/** Loads a paginated list whenever the filters or page change. `fetcher(params)` must resolve to { <key>: [], pagination }. */
export function usePagedList(fetcher, filters, key, deps = []) {
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ items: [], pagination: { page: 1, pages: 1, total: 0, limit: 20 }, loading: true, error: '' });
  const latest = useRef(0);
  const filterKey = JSON.stringify(filters);

  const load = useCallback(async (targetPage = page) => {
    const run = ++latest.current;
    setState(s => ({ ...s, loading: true, error: '' }));
    try {
      const data = await fetcher({ ...filters, page: targetPage });
      if (run === latest.current) setState({ items: data[key] || [], pagination: data.pagination, loading: false, error: '', extra: data });
    } catch (error) { if (run === latest.current) setState(s => ({ ...s, loading: false, error: error.message })); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher, filterKey, page, key, ...deps]);

  useEffect(() => { setPage(1); }, [filterKey]);
  useEffect(() => { load(page); }, [load, page]);
  return { ...state, page, setPage, reload: () => load(page) };
}

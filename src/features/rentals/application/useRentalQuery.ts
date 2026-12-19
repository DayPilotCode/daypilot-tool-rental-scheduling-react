import { useCallback, useEffect, useState } from "react";

type Loader<T> = () => Promise<T>;

export function useRentalQuery<T>(load: Loader<T> | null) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ load: Loader<T>; revision: number; data?: T; failed: boolean }>();
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    if (!load) return;
    let active = true;
    load().then(data => {
      if (active) setResult({ load, revision, data, failed: false });
    }, () => {
      if (active) setResult(previous => ({ load, revision, data: previous?.data, failed: true }));
    });
    return () => { active = false; };
  }, [load, revision]);

  const current = result?.load === load && result?.revision === revision;
  return {
    data: result?.data,
    current: current && !result?.failed ? result?.data : undefined,
    loading: load !== null && !current,
    failed: current && Boolean(result?.failed),
    refresh,
  };
}

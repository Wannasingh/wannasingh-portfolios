import { useCallback, useEffect, useRef, useState } from "react";

export type AsyncState<T> =
  | { status: "loading"; data: undefined; error: undefined }
  | { status: "success"; data: T; error: undefined }
  | { status: "error"; data: undefined; error: unknown };

/**
 * Runs `load` on mount (and when `deps` change), ignoring results from stale runs.
 * Returns the state and a `reload` function.
 */
export function useAsync<T>(load: () => Promise<T>, deps: React.DependencyList = []): AsyncState<T> & { reload: () => void } {
  const [state, setState] = useState<AsyncState<T>>({ status: "loading", data: undefined, error: undefined });
  const run = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  const execute = useCallback(() => {
    const id = ++run.current;
    setState({ status: "loading", data: undefined, error: undefined });
    loadRef
      .current()
      .then((data) => id === run.current && setState({ status: "success", data, error: undefined }))
      .catch((error: unknown) => id === run.current && setState({ status: "error", data: undefined, error }));
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- callers pass their own deps
  useEffect(execute, deps);

  useEffect(
    () => () => {
      run.current += 1;
    },
    [],
  );

  return { ...state, reload: execute };
}

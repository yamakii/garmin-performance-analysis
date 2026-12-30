import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

/**
 * Longer than any page took to arrive when this was measured (about 1.3 s), so
 * that only a part that is stuck reaches it.
 */
export const STUCK_AFTER_MS = 2000;

interface Arrival {
  arriving: boolean;
  /** Called by a waiting line when it appears; returns its leaving. */
  wait: () => () => void;
}

export const ArrivalContext = createContext<Arrival>({
  arriving: false,
  wait: () => () => {},
});

/**
 * Whether the page at `pathname` is still arriving. While it is, next.css shows
 * nothing below the first waiting line, so a part that is there early is not
 * pushed down by one above it (#1949). It ends when nothing waits any more, or
 * when nothing has come for a while, so one slow reading cannot hold back the
 * rest. What waits after that (a fold, another month) hides nothing.
 */
export function useArrival(pathname: string): Arrival {
  const [page, setPage] = useState(pathname);
  const [arriving, setArriving] = useState(true);
  if (page !== pathname) {
    setPage(pathname);
    setArriving(true);
  }

  const waits = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const restart = useCallback(() => {
    clearTimeout(timer.current);
    // Not at once: a line that leaves can be followed by another right away.
    timer.current = setTimeout(
      () => setArriving(false),
      waits.current === 0 ? 0 : STUCK_AFTER_MS,
    );
  }, []);
  const wait = useCallback(() => {
    waits.current += 1;
    restart();
    return () => {
      waits.current -= 1;
      restart();
    };
  }, [restart]);

  // A page whose readings are all cached has no line to end its arrival.
  useEffect(() => {
    restart();
    return () => clearTimeout(timer.current);
  }, [pathname, restart]);

  return { arriving, wait };
}

/** Counts the calling component as a part of the page that is not there yet. */
export function useWaiting(): void {
  const { wait } = useContext(ArrivalContext);
  useLayoutEffect(() => wait(), [wait]);
}

/** True while the parts below the first waiting line are not shown. */
export function useIsArriving(): boolean {
  return useContext(ArrivalContext).arriving;
}

import { useEffect, useRef, useState } from "react";

/** A class that briefly highlights an element whenever `value` changes (live data). */
export function useFlash(value: unknown): string {
  const prev = useRef(value);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (JSON.stringify(prev.current) !== JSON.stringify(value)) {
      prev.current = value;
      setN((x) => x + 1);
    }
  }, [value]);
  return n === 0 ? "" : n % 2 ? "animate-flash" : "animate-[flash_1.2s_ease-out]";
}

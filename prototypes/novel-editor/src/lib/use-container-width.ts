import { useCallback, useLayoutEffect, useState } from 'react';

export function useContainerWidth<T extends HTMLElement>() {
  const [element, setElement] = useState<T | null>(null);
  const ref = useCallback((node: T | null) => setElement(node), []);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!element) return;
    let frame: number | null = null;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.floor(entry.contentRect.width);
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        setWidth((prev) => (prev === next ? prev : next));
      });
    });
    observer.observe(element);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [element]);
  return { ref, width };
}

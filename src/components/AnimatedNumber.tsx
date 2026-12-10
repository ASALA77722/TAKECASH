import { useEffect, useRef, useState } from 'react';

const frenchNumber = new Intl.NumberFormat('fr-FR');

type AnimatedNumberProps = {
  value: number;
  format?: (value: number) => string;
  duration?: number;
};

export function AnimatedNumber({ value, format, duration = 720 }: AnimatedNumberProps) {
  const [displayValue, setDisplayValue] = useState(0);
  const currentValue = useRef(0);
  const hasRenderedValue = useRef(false);

  useEffect(() => {
    const target = Number.isFinite(value) ? value : 0;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const from = hasRenderedValue.current ? currentValue.current : 0;
    hasRenderedValue.current = true;

    if (reducedMotion || duration <= 0 || from === target) {
      currentValue.current = target;
      setDisplayValue(target);
      return;
    }

    let frame = 0;
    const startAt = performance.now();
    const animate = (now: number) => {
      const progress = Math.min(1, (now - startAt) / duration);
      const eased = 1 - (1 - progress) ** 4;
      const next = Math.round(from + (target - from) * eased);
      currentValue.current = next;
      setDisplayValue(next);
      if (progress < 1) frame = requestAnimationFrame(animate);
      else currentValue.current = target;
    };

    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);

  const formatter = format ?? ((number: number) => frenchNumber.format(number));
  return <span aria-label={formatter(value)}>{formatter(displayValue)}</span>;
}

import React from 'react';
import { useInView } from '@/hooks/useMotion';

interface RevealProps {
  children: React.ReactNode;
  delayMs?: number;
  className?: string;
  threshold?: number;
}

export const Reveal: React.FC<RevealProps> = ({
  children,
  delayMs = 0,
  className = '',
  threshold = 0.12,
}) => {
  const { ref, inView } = useInView(threshold);

  return (
    <div
      ref={ref}
      className={`reveal-item ${inView ? 'is-visible' : ''} ${className}`.trim()}
      style={{ '--reveal-delay': `${delayMs}ms` } as React.CSSProperties}
    >
      {children}
    </div>
  );
};

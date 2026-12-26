'use client';

import { useEffect, useState } from 'react';
import { formatDeterministicDate, formatRelativeDate } from '@/lib/dates';

export function RelativeDate({ iso }: { iso: string }) {
  const [label, setLabel] = useState<string>(() => formatDeterministicDate(iso));

  useEffect(() => {
    setLabel(formatRelativeDate(iso));
  }, [iso]);

  return (
    <time dateTime={iso} className="mono">
      {label}
    </time>
  );
}

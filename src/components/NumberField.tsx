import { useEffect, useState } from 'react';

interface Props {
  value: number;
  min: number;
  max: number;
  onCommit: (value: number) => void;
  className?: string;
  ariaLabel?: string;
}

export default function NumberField({ value, min, max, onCommit, className, ariaLabel }: Props) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const parsed = Number(draft);
    if (Number.isFinite(parsed)) {
      onCommit(Math.max(min, Math.min(max, Math.round(parsed))));
    } else {
      setDraft(String(value));
    }
  };

  return (
    <input
      className={className}
      value={draft}
      aria-label={ariaLabel}
      inputMode="numeric"
      onChange={(event) => setDraft(event.target.value.replace(/[^\d]/g, '').slice(0, 4))}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.currentTarget.blur();
        }
      }}
    />
  );
}

export function withAlpha(hex: string, alpha: number): string {
  const normalized = hex.replace('#', '');
  const full = normalized.length === 3 ? normalized.split('').map((char) => char + char).join('') : normalized;
  const value = Number.parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(value)) return `rgba(246, 180, 95, ${alpha})`;
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function mixToward(hex: string, target: 'light' | 'dark', amount = 0.25): string {
  const normalized = hex.replace('#', '');
  const full = normalized.length === 3 ? normalized.split('').map((char) => char + char).join('') : normalized;
  const value = Number.parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(value)) return hex;
  const targetValue = target === 'light' ? 255 : 0;
  const channel = (shift: number) => {
    const current = (value >> shift) & 255;
    return Math.round(current + (targetValue - current) * amount);
  };
  return `#${[16, 8, 0].map((shift) => channel(shift).toString(16).padStart(2, '0')).join('')}`;
}

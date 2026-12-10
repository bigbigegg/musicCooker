import type { ReactNode, SVGProps } from 'react';

export type IconProps = SVGProps<SVGSVGElement> & { size?: number };

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

function Svg({ size = 18, children, ...props }: IconProps & { children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...props}>
      {children}
    </svg>
  );
}

export function Play(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 5.2v13.6L19 12z" fill="currentColor" />
    </Svg>
  );
}

export function Pause(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="6.5" y="5" width="3.6" height="14" rx="1.2" fill="currentColor" />
      <rect x="13.9" y="5" width="3.6" height="14" rx="1.2" fill="currentColor" />
    </Svg>
  );
}

export function Stop(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
    </Svg>
  );
}

export function Rewind(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M18 6v12l-8-6z" fill="currentColor" />
      <path d="M9 6v12" {...stroke} />
    </Svg>
  );
}

export function Loop(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M17 3.8 20 6.6l-3 2.8" {...stroke} />
      <path d="M20 6.6H8.2A4.2 4.2 0 0 0 4 10.8v.6" {...stroke} />
      <path d="m7 20.2-3-2.8 3-2.8" {...stroke} />
      <path d="M4 17.4h11.8a4.2 4.2 0 0 0 4.2-4.2v-.6" {...stroke} />
    </Svg>
  );
}

export function Metronome(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9.5 3h5l3.2 17H6.3z" {...stroke} />
      <path d="m12 17 4.6-9.4" {...stroke} />
      <circle cx="16.8" cy="7.3" r="1.1" fill="currentColor" />
      <path d="M9 17h6" {...stroke} />
    </Svg>
  );
}

export function Plus(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 5v14M5 12h14" {...stroke} />
    </Svg>
  );
}

export function Trash(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4.5 7h15M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7" {...stroke} />
      <path d="M6.6 7l.9 12a1.4 1.4 0 0 0 1.4 1.3h6.2a1.4 1.4 0 0 0 1.4-1.3l.9-12" {...stroke} />
      <path d="M10.2 10.5v6M13.8 10.5v6" {...stroke} />
    </Svg>
  );
}

export function Undo(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8.5 5.5 4.5 9.5l4 4" {...stroke} />
      <path d="M4.8 9.5H14a5.2 5.2 0 0 1 0 10.4h-2" {...stroke} />
    </Svg>
  );
}

export function Redo(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m15.5 5.5 4 4-4 4" {...stroke} />
      <path d="M19.2 9.5H10a5.2 5.2 0 0 0 0 10.4h2" {...stroke} />
    </Svg>
  );
}

export function Sliders(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 7h8M16 7h4M4 12h3M11 12h9M4 17h10M18 17h2" {...stroke} />
      <circle cx="14" cy="7" r="2" {...stroke} />
      <circle cx="9" cy="12" r="2" {...stroke} />
      <circle cx="16" cy="17" r="2" {...stroke} />
    </Svg>
  );
}

export function Download(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 4v10.5M7.8 10.9l4.2 4.2 4.2-4.2" {...stroke} />
      <path d="M5 17.5v1.3A1.2 1.2 0 0 0 6.2 20h11.6a1.2 1.2 0 0 0 1.2-1.2v-1.3" {...stroke} />
    </Svg>
  );
}

export function Upload(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 20V9.5M7.8 13.1 12 8.9l4.2 4.2" {...stroke} />
      <path d="M5 6.5V5.2A1.2 1.2 0 0 1 6.2 4h11.6A1.2 1.2 0 0 1 19 5.2v1.3" {...stroke} />
    </Svg>
  );
}

export function Sparkles(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3.5 13.6 9l5.4 1.6-5.4 1.6L12 17.8l-1.6-5.6L5 10.6 10.4 9z" {...stroke} />
      <path d="M18.6 15.5 19.4 18l2.1.8-2.1.8-.8 2.1-.8-2.1-2.1-.8 2.1-.8z" fill="currentColor" stroke="none" />
      <path d="M5.2 3.6 5.8 5.5l1.9.6-1.9.6-.6 1.9-.6-1.9-1.9-.6 1.9-.6z" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function Send(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4.2 11.6 20 4.5l-6.4 15.2-2.2-6.1z" {...stroke} />
      <path d="m11.4 13.6 4.1-4.1" {...stroke} />
    </Svg>
  );
}

export function X(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m6 6 12 12M18 6 6 18" {...stroke} />
    </Svg>
  );
}

export function ChevronDown(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m6 9.5 6 6 6-6" {...stroke} />
    </Svg>
  );
}

export function Music(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9 18.2V6.4l10-2v11.4" {...stroke} />
      <ellipse cx="6.8" cy="18.4" rx="2.6" ry="2" {...stroke} />
      <ellipse cx="16.8" cy="16" rx="2.6" ry="2" {...stroke} />
    </Svg>
  );
}

export function Volume(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 9.5h3.2L12 5.6v12.8L7.2 14.5H4z" {...stroke} />
      <path d="M15.2 9a4.2 4.2 0 0 1 0 6M17.8 6.6a8 8 0 0 1 0 10.8" {...stroke} />
    </Svg>
  );
}

export function VolumeX(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 9.5h3.2L12 5.6v12.8L7.2 14.5H4z" {...stroke} />
      <path d="m15.5 10 4 4M19.5 10l-4 4" {...stroke} />
    </Svg>
  );
}

export function Piano(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3.2" y="5" width="17.6" height="14" rx="2" {...stroke} />
      <path d="M8 5v9M12 5v9M16 5v9" {...stroke} />
      <path d="M3.2 14h17.6" {...stroke} />
    </Svg>
  );
}

export function ZoomIn(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="10.5" cy="10.5" r="6" {...stroke} />
      <path d="m15 15 5 5M10.5 7.5v6M7.5 10.5h6" {...stroke} />
    </Svg>
  );
}

export function ZoomOut(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="10.5" cy="10.5" r="6" {...stroke} />
      <path d="m15 15 5 5M7.5 10.5h6" {...stroke} />
    </Svg>
  );
}

export function Grid(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4" y="4" width="16" height="16" rx="2" {...stroke} />
      <path d="M4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16" {...stroke} />
    </Svg>
  );
}

export function Check(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m5 12.5 4.5 4.5L19 7" {...stroke} />
    </Svg>
  );
}

export function Alert(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 4 21 20H3z" {...stroke} />
      <path d="M12 9.5v4.8M12 17.4v.1" {...stroke} />
    </Svg>
  );
}

export function Search(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="10.5" cy="10.5" r="6" {...stroke} />
      <path d="m15 15 5 5" {...stroke} />
    </Svg>
  );
}

export function Duplicate(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="8" y="8" width="12" height="12" rx="2" {...stroke} />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" {...stroke} />
    </Svg>
  );
}

export function ArrowDown(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 4v16M6 14l6 6 6-6" {...stroke} />
    </Svg>
  );
}

export function ArrowUp(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 20V4M6 10l6-6 6 6" {...stroke} />
    </Svg>
  );
}

/** 设置图标（与滑杆同形） */
export const Settings = Sliders;

export function Save(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 4h11.5L20 7.5V20H4V5.5A1.5 1.5 0 0 1 5.5 4z" {...stroke} />
      <path d="M8 4v5h7V4M8 20v-6h8v6" {...stroke} />
    </Svg>
  );
}

export function History(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4 9.5" {...stroke} />
      <path d="M4 4.5v5h5" {...stroke} />
      <path d="M12 8v4.5l3 1.8" {...stroke} />
    </Svg>
  );
}

export function ArrowLeft(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M19 12H5M11 6l-6 6 6 6" {...stroke} />
    </Svg>
  );
}

export function Folder(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3.5 6.5A1.5 1.5 0 0 1 5 5h4l2 2.2h8A1.5 1.5 0 0 1 20.5 8.7v9.8A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5z" {...stroke} />
    </Svg>
  );
}

export function Pencil(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m4.5 19.5 4.2-1 10-10a2.1 2.1 0 0 0-3-3l-10 10z" {...stroke} />
      <path d="m13.8 6.2 3 3" {...stroke} />
    </Svg>
  );
}

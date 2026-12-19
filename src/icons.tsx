import type { SVGProps } from 'react';

export type IconName =
  | 'sparkles'
  | 'mic'
  | 'camera'
  | 'keyboard'
  | 'history'
  | 'settings'
  | 'chevronLeft'
  | 'chevronRight'
  | 'chevronDown'
  | 'plus'
  | 'trash'
  | 'close'
  | 'check'
  | 'fingerprint'
  | 'logout'
  | 'download'
  | 'alert'
  | 'search'
  | 'edit'
  | 'calendar'
  | 'receipt'
  | 'send'
  | 'stop'
  | 'upload'
  | 'lock'
  | 'wallet'
  | 'arrowUp'
  | 'arrowDown'
  | 'refresh'
  | 'link';

const PATHS: Record<IconName, string[]> = {
  sparkles: [
    'M12 3l1.7 4.8L18.5 9.5l-4.8 1.7L12 16l-1.7-4.8L5.5 9.5l4.8-1.7L12 3z',
    'M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z',
    'M5 14l.6 1.7L7.3 16l-1.7.6L5 18.3l-.6-1.7L2.7 16l1.7-.3L5 14z'
  ],
  mic: [
    'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z',
    'M5 11a7 7 0 0 0 14 0',
    'M12 18v3',
    'M8.5 21h7'
  ],
  camera: [
    'M4 8h3l1.4-2h7.2L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z',
    'M12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z'
  ],
  keyboard: [
    'M3 6h18a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z',
    'M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10'
  ],
  history: [
    'M3 12a9 9 0 1 0 3-6.7L3 8',
    'M3 3v5h5',
    'M12 7v5l3 2'
  ],
  settings: [
    'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z',
    'M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z'
  ],
  chevronLeft: ['M15 18l-6-6 6-6'],
  chevronRight: ['M9 18l6-6-6-6'],
  chevronDown: ['M6 9l6 6 6-6'],
  plus: ['M12 5v14', 'M5 12h14'],
  trash: [
    'M3 6h18',
    'M8 6V4h8v2',
    'M19 6l-1 14H6L5 6',
    'M10 11v5',
    'M14 11v5'
  ],
  close: ['M18 6L6 18', 'M6 6l12 12'],
  check: ['M20 6L9 17l-5-5'],
  fingerprint: [
    'M12 10a2 2 0 0 0-2 2c0 2.5-.6 4.6-1.7 6.5',
    'M14 10a4 4 0 0 0-4-2 4 4 0 0 0-4 4c0 3.2-.7 5.8-2 8',
    'M17.3 14a18 18 0 0 1-.6 6.4',
    'M12 10v3c0 2.8-.3 5.4-1 8',
    'M15 10a4 4 0 0 1 2.8 1.1',
    'M8 6.5A8 8 0 0 1 20 12c0 1.3-.1 2.6-.4 3.8'
  ],
  logout: ['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'M16 17l5-5-5-5', 'M21 12H9'],
  download: ['M12 3v12', 'M7 10l5 5 5-5', 'M5 21h14'],
  alert: ['M12 9v4', 'M12 17h.01', 'M10.3 3.6L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.6a2 2 0 0 0-3.4 0z'],
  search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'M21 21l-4.3-4.3'],
  edit: ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z'],
  calendar: [
    'M4 5h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
    'M16 3v4',
    'M8 3v4',
    'M3 10h18'
  ],
  receipt: [
    'M6 3h12v18l-3-2-3 2-3-2-3 2V3z',
    'M9 8h6',
    'M9 12h6',
    'M9 16h3'
  ],
  send: ['M22 2L11 13', 'M22 2l-7 20-4-9-9-4 20-7z'],
  stop: ['M6 6h12v12H6z'],
  upload: ['M12 16V4', 'M7 9l5-5 5 5', 'M4 20h16'],
  lock: ['M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z', 'M8 11V7a4 4 0 0 1 8 0v4'],
  wallet: ['M3 7h18v13H3z', 'M3 7l3-4h12l2 4', 'M16 13h5v3h-5a1.5 1.5 0 0 1 0-3z'],
  arrowUp: ['M12 19V5', 'M6 11l6-6 6 6'],
  arrowDown: ['M12 5v14', 'M6 13l6 6 6-6'],
  refresh: ['M21 12a9 9 0 0 1-15.5 6.2L3 16', 'M3 21v-5h5', 'M3 12a9 9 0 0 1 15.5-6.2L21 8', 'M21 3v5h-5'],
  link: ['M10 13a5 5 0 0 0 7.1 0l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1', 'M14 11a5 5 0 0 0-7.1 0l-2 2A5 5 0 0 0 12 20.1l1.1-1.1']
};

export function Icon({ name, size = 20, ...props }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {PATHS[name].map((path, index) => (
        <path key={index} d={path} />
      ))}
    </svg>
  );
}

export function BrandMark({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className={`brand-mark brand-mark--${size}`} aria-hidden="true">
      <span>S</span>
    </span>
  );
}

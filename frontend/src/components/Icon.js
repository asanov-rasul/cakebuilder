import React from 'react';

// CakeBuilder's own line icons: 24×24 grid, 1.8 px rounded stroke, drawn
// with currentColor so they follow the text colour and the theme. No icon
// font or third-party set to download.
const PATHS = {
  // Builder steps
  shape: (
    <>
      <circle cx="9" cy="9" r="5.5" />
      <rect x="10.5" y="10.5" width="9.5" height="9.5" rx="2.2" />
    </>
  ),
  scale: (
    <>
      <path d="M5.5 20h13a1.5 1.5 0 0 0 1.46-1.86l-1.8-7.2A2.5 2.5 0 0 0 15.74 9H8.26a2.5 2.5 0 0 0-2.42 1.94l-1.8 7.2A1.5 1.5 0 0 0 5.5 20Z" />
      <path d="M12 9V6.5M9.5 4h5" />
      <path d="M12 16l2-2.5" />
      <circle cx="12" cy="16" r=".6" fill="currentColor" />
    </>
  ),
  layers: (
    <>
      <path d="M4 10.5c0-1.4 3.6-2.5 8-2.5s8 1.1 8 2.5V19c0 1.1-3.6 2-8 2s-8-.9-8-2z" />
      <path d="M4 13.5c0 1.1 3.6 2 8 2s8-.9 8-2M4 16.5c0 1.1 3.6 2 8 2s8-.9 8-2" />
      <path d="M12 8V5.5M12 5.5c-1.2 0-1.6-1.6 0-3 1.6 1.4 1.2 3 0 3Z" />
    </>
  ),
  cream: (
    <>
      <path d="M6.5 3.5h11l-3.6 11.2a2 2 0 0 1-3.8 0Z" />
      <path d="M10.5 14.8 11 17h2l.5-2.2" />
      <path d="M9 21c0-1.7 1.3-2.6 3-2.6s3 .9 3 2.6M8.5 7.5h7" />
    </>
  ),
  berry: (
    <>
      <path d="M12 7.5c3.8 0 6.5 1.9 6.5 5 0 3.8-3.6 8-6.5 8s-6.5-4.2-6.5-8c0-3.1 2.7-5 6.5-5Z" />
      <path d="M8.5 7.8 12 9.6l3.5-1.8M12 9.6V4.5M12 4.5c1-.9 2.3-1.2 3.5-1" />
      <path d="M9.5 12.5h.01M14.5 12.5h.01M12 15h.01M10 17.3h.01M14 17.3h.01" strokeWidth="2.4" />
    </>
  ),
  pen: (
    <>
      <path d="M4 20c2.2-.4 3.3-2.4 5.5-2.4S12.4 20 15 20s4-1 5-2" />
      <path d="M15.6 4.4a2 2 0 0 1 2.8 2.8l-7.7 7.7-3.6.9.9-3.6Z" />
    </>
  ),
  // Viewer
  slice: (
    <>
      <path d="M3.5 15.5 20 8v8.8a1.2 1.2 0 0 1-1.2 1.2H4.7a1.2 1.2 0 0 1-1.2-1.2Z" />
      <path d="M3.5 15.5h16.5M20 12H8" />
      <path d="M15.5 6.5c0-1.2.8-2 2-2" />
    </>
  ),
  // A cake seen from above: plate, cake, candle.
  top: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.2" />
    </>
  ),
  rotate: (
    <>
      <path d="M20 12a8 8 0 0 1-14.2 5" />
      <path d="M4 12a8 8 0 0 1 14.2-5" />
      <path d="M18.5 3.5v3.8h-3.8M5.5 20.5v-3.8h3.8" />
    </>
  ),
  // UI
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" />
    </>
  ),
  moon: <path d="M20 14.2A8 8 0 1 1 9.8 4a6.5 6.5 0 0 0 10.2 10.2Z" />,
  arrowLeft: <path d="M19 12H5M11 6l-6 6 6 6" />,
  arrowRight: <path d="M5 12h14M13 6l6 6-6 6" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  // Dashboard
  chart: (
    <>
      <path d="M4 20h16" />
      <rect x="5.5" y="11" width="3" height="6" rx="1" />
      <rect x="10.5" y="6" width="3" height="11" rx="1" />
      <rect x="15.5" y="9" width="3" height="8" rx="1" />
    </>
  ),
  box: (
    <>
      <path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5Z" />
      <path d="M3.5 7.5 12 12l8.5-4.5M12 12v9M7.8 5.2l8.4 4.6" />
    </>
  ),
  menu: (
    <>
      <path d="M8.5 6.5h11M8.5 12h11M8.5 17.5h11" />
      <circle cx="4.8" cy="6.5" r=".9" fill="currentColor" />
      <circle cx="4.8" cy="12" r=".9" fill="currentColor" />
      <circle cx="4.8" cy="17.5" r=".9" fill="currentColor" />
    </>
  ),
  tag: (
    <>
      <path d="M3.5 12.3V4.8a1.3 1.3 0 0 1 1.3-1.3h7.5l8.2 8.2a1.8 1.8 0 0 1 0 2.5l-6.3 6.3a1.8 1.8 0 0 1-2.5 0Z" />
      <circle cx="8.3" cy="8.3" r="1.6" />
    </>
  ),
  store: (
    <>
      <path d="M4 9.5V20h16V9.5" />
      <path d="M2.8 9.2 5 4h14l2.2 5.2a2.4 2.4 0 0 1-4.6 1 2.4 2.4 0 0 1-4.6 0 2.4 2.4 0 0 1-4.6 0 2.4 2.4 0 0 1-4.6-1Z" />
      <path d="M9.5 20v-5h5v5" />
    </>
  ),
  edit: (
    <>
      <path d="M14.5 5.5l4 4" />
      <path d="M16.2 3.8a2.1 2.1 0 0 1 3 3L8.5 17.5l-4 1 1-4Z" />
    </>
  ),
  trash: (
    <>
      <path d="M4.5 7h15M9.5 7V4.8a.8.8 0 0 1 .8-.8h3.4a.8.8 0 0 1 .8.8V7" />
      <path d="M6.5 7l.9 12.1A1.5 1.5 0 0 0 8.9 20.5h6.2a1.5 1.5 0 0 0 1.5-1.4L17.5 7M10.2 10.5v6.5M13.8 10.5v6.5" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  bell: (
    <>
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15Z" />
      <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
    </>
  ),
  coins: (
    <>
      <ellipse cx="9" cy="7" rx="5.5" ry="2.5" />
      <path d="M3.5 7v4c0 1.4 2.5 2.5 5.5 2.5s5.5-1.1 5.5-2.5V7" />
      <path d="M9.5 15.6c.9 1 2.9 1.9 5 1.9 3 0 5.5-1.1 5.5-2.5v-4c0-1.2-1.8-2.2-4.3-2.4" />
      <path d="M20 15v4c0 1.4-2.5 2.5-5.5 2.5S9 20.4 9 19v-2.6" />
    </>
  ),
  trend: (
    <>
      <path d="M3.5 17.5 9 12l3.5 3.5 8-8" />
      <path d="M15 7.5h5.5V13" />
    </>
  ),
  hourglass: (
    <>
      <path d="M6.5 3.5h11M6.5 20.5h11" />
      <path d="M7.5 3.5c0 4.5 4.5 6 4.5 8.5s-4.5 4-4.5 8.5M16.5 3.5c0 4.5-4.5 6-4.5 8.5s4.5 4 4.5 8.5" />
    </>
  ),
  inbox: (
    <>
      <path d="M3.5 13.5 6 5.5a1.5 1.5 0 0 1 1.4-1h9.2a1.5 1.5 0 0 1 1.4 1l2.5 8v5a1.5 1.5 0 0 1-1.5 1.5h-14a1.5 1.5 0 0 1-1.5-1.5Z" />
      <path d="M3.5 13.5h5l1 2h5l1-2h5" />
    </>
  ),
  bars: <path d="M4 7h16M4 12h16M4 17h16" />,
};

export default function Icon({ name, size = 20, className, title, ...rest }) {
  const body = PATHS[name];
  if (!body) return null;
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round"
      className={className}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      focusable="false"
      {...rest}
    >
      {title && <title>{title}</title>}
      {body}
    </svg>
  );
}

export const ICON_NAMES = Object.keys(PATHS);

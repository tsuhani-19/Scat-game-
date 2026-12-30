const PATHS = {
  back: <path d="M14.500 5 7.500 12l7 7" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  goals: <path d="M6 21V4h11l-2.500 4L17 12H6" />,
  help: <><rect x="2.500" y="7" width="19" height="11" rx="5.500" /><path d="M7.500 10.500v4M5.500 12.500h4M15.500 11.500h.01M18 13.700h.01" /></>,
  coins: <><path d="M7 4h10v5a5 5 0 0 1-10 0zM12 14v4M8.500 20.500h7" /><path d="M7 5.500H3.800c0 3.200 1.200 4.700 3.500 4.900M17 5.500h3.200c0 3.200-1.200 4.700-3.500 4.900" /></>,
  sounds: <path d="M9 18V5.500l10-2V16M9 18a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0zM19 16a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0z" />,
  friends: <><circle cx="9" cy="8" r="3.500" /><path d="M2.500 20c0-4 2.500-6 6.500-6s6.500 2 6.500 6M16 4.900a3.500 3.500 0 0 1 0 6.200M18 14.600c2.300.8 3.500 2.600 3.500 5.400" /></>,
  skate: <><path d="M2.500 9.500c1.500 2 2.500 2.500 4.500 2.500h10c2 0 3-.5 4.500-2.500" /><circle cx="7.500" cy="16" r="1.800" /><circle cx="16.500" cy="16" r="1.800" /></>,
  tick: <path d="m5 12.500 4.500 4.500L19 7.500" />,
  pause: <path d="M8 5v14M16 5v14" strokeWidth="4" />,
  menu: <path d="M5 7h14M5 12h14M5 17h14" />,
  bolt: <path d="M13.500 2 5 13.500h5.500L9.500 22 19 9.800h-6z" fill="currentColor" stroke="none" />,
} as const;

/** Small line drawings that go beside words. */
export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.300" strokeLinecap="round" strokeLinejoin="round">
      {PATHS[name]}
    </svg>
  );
}

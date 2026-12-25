import type { ReactNode, SVGProps } from "react";

/** Icons grow with the text around them. */
const rem = (pixels: number) => `${pixels / 16}rem`;

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 16, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={rem(size)}
      height={rem(size)}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const Pencil = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 20l1-4.5L16.5 4 20 7.5 8.5 19 4 20z" />
    <path d="M14 6.5l3.5 3.5" />
  </Svg>
);

export const Speaker = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" />
    <path d="M15.5 9a4.2 4.2 0 0 1 0 6" />
    <path d="M18 6.5a7.8 7.8 0 0 1 0 11" />
  </Svg>
);

export const Picture = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
    <circle cx="8.5" cy="9.5" r="1.5" />
    <path d="M4 17l5-4.5 3.5 3 3-2.5 4.5 4" />
  </Svg>
);
export const Sparkles = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3l1.8 4.6L18 9.4l-4.2 1.8L12 16l-1.8-4.8L6 9.4l4.2-1.8L12 3z" />
    <path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2z" />
    <path d="M5 16l.5 1.4L7 18l-1.5.6L5 20l-.5-1.4L3 18l1.5-.6L5 16z" />
  </Svg>
);

export const Gem = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 4h10l4 5.5L12 21 3 9.5z" />
    <path d="M3 9.5h18M9 9.5L12 21l3-11.5L12 4z" />
  </Svg>
);

export const Move = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />
  </Svg>
);

export const Turn = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20 12a8 8 0 1 1-2.6-5.9" />
    <path d="M20.5 3v4.5H16" />
  </Svg>
);

export const Resize = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 13v7h7M4 20l7-7M13 4h7v7M20 4l-7 7" />
  </Svg>
);

export const Magnet = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 4h4v8a3 3 0 0 0 6 0V4h4v8a7 7 0 0 1-14 0V4zM5 8h4M15 8h4" />
  </Svg>
);

export const Plus = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);

export const Trash = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </Svg>
);

export const Cube = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 2.8l8.5 4.9v9.4L12 22l-8.5-4.9V7.7L12 2.8z" />
    <path d="M3.5 7.7L12 12.6l8.5-4.9M12 12.6V22" />
  </Svg>
);

export const Layers = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3l9 5-9 5-9-5 9-5z" />
    <path d="M3 12l9 5 9-5M3 16l9 5 9-5" />
  </Svg>
);

export const Cpu = (p: IconProps) => (
  <Svg {...p}>
    <rect x="7" y="7" width="10" height="10" rx="2" />
    <path d="M10 3v2M14 3v2M10 19v2M14 19v2M3 10h2M3 14h2M19 10h2M19 14h2" />
    <rect x="10.5" y="10.5" width="3" height="3" rx="0.5" />
  </Svg>
);

export const Check = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 12.5l5 5L20 6.5" />
  </Svg>
);

export const Alert = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3L2.8 20h18.4L12 3z" />
    <path d="M12 9v5M12 17.2v.2" />
  </Svg>
);

export const Info = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 7.5v.2" />
  </Svg>
);

export const X = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);

export const ChevronDown = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 9l6 6 6-6" />
  </Svg>
);

export const ChevronRight = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9 6l6 6-6 6" />
  </Svg>
);

export const Play = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 5.5l11 6.5-11 6.5v-13z" />
  </Svg>
);

export const Refresh = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20 11a8 8 0 10-2.4 6.3M20 5v6h-6" />
  </Svg>
);

export const Copy = (p: IconProps) => (
  <Svg {...p}>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M15 5H6a2 2 0 00-2 2v9" />
  </Svg>
);

export const Download = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3v12M7 10l5 5 5-5M4 20h16" />
  </Svg>
);

export const Orbit = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M4 12c0-4.4 3.6-8 8-8 3.7 0 6.9 2.5 7.8 5.9M20 12c0 4.4-3.6 8-8 8-3.7 0-6.9-2.5-7.8-5.9" />
  </Svg>
);

/** Boxes against a line, side by side when `down` is false. */
const Lined = ({ d, down, ...p }: IconProps & { d: string; down?: boolean }) => <Svg {...p}><path d={d} transform={down ? "rotate(90 12 12)" : undefined} /></Svg>;
type LinedProps = IconProps & { down?: boolean };
export const LineLow = (p: LinedProps) => <Lined {...p} d="M4 3.5v17M7 6.5h12v4H7zM7 13.5h7v4H7z" />;
export const LineMiddle = (p: LinedProps) => <Lined {...p} d="M12 3.5v3M12 10.5v3M12 17.5v3M5 6.5h14v4H5zM8 13.5h8v4H8z" />;
export const LineHigh = (p: LinedProps) => <Lined {...p} d="M20 3.5v17M5 6.5h12v4H5zM10 13.5h7v4h-7z" />;
export const SpaceOut = (p: LinedProps) => <Lined {...p} d="M4 3.5v17M20 3.5v17M9.5 7h5v10h-5z" />;

export const Gear = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M12 2.8l1 2.6a6.9 6.9 0 0 1 2.3 1l2.7-.8 2 3.5-1.8 2.1a7 7 0 0 1 0 2.6l1.8 2.1-2 3.5-2.7-.8a6.9 6.9 0 0 1-2.3 1l-1 2.6h-.1l-1-2.6a6.9 6.9 0 0 1-2.3-1l-2.7.8-2-3.5 1.8-2.1a7 7 0 0 1 0-2.6L3.9 9.1l2-3.5 2.7.8a6.9 6.9 0 0 1 2.3-1l1-2.6z" />
  </Svg>
);

export const Eye = (p: IconProps) => (
  <Svg {...p}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
);

export const EyeOff = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9.9 5.7A9.8 9.8 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.9 3.6M6.2 7.3A16.6 16.6 0 0 0 2.5 12S6 18.5 12 18.5a9.3 9.3 0 0 0 4.7-1.3M3.5 3.5l17 17" />
  </Svg>
);

export const House = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.5 11.5L12 4l8.5 7.5M5.5 10v10h13V10M10 20v-5.5h4V20" />
  </Svg>
);

export const Lamp = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 21h4M10 21V6a3 3 0 0 1 3-3h2.5M12.5 7.5h7L18 3.5h-4zM15 10.5v1.5M18.5 10.5l.8 1.3" />
  </Svg>
);

export const Car = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.5 16.5v-4l2-1L7.5 7h9l2.5 4.5 1.5 1v4zM5.5 11.5h13.5" />
    <circle cx="7.5" cy="16.8" r="1.7" />
    <circle cx="16.5" cy="16.8" r="1.7" />
  </Svg>
);

export const Tree = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 21v-8M12 16l3-2.5M7.5 14.5a4 4 0 0 1-1.6-7.4 5.6 5.6 0 0 1 11.3-.9 4.3 4.3 0 0 1-.9 8.3z" />
  </Svg>
);

/** A box with the face that is looked at filled in. */
const BoxView = ({ face, ...p }: IconProps & { face: string }) => (
  <Svg {...p}>
    <path d={face} fill="currentColor" stroke="none" opacity="0.5" />
    <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9" />
  </Svg>
);
export const AboveView = (p: IconProps) => <BoxView {...p} face="M12 3l8 4.5-8 4.5-8-4.5z" />;
export const FrontView = (p: IconProps) => <BoxView {...p} face="M4 7.5l8 4.5v9l-8-4.5z" />;
export const SideView = (p: IconProps) => <BoxView {...p} face="M20 7.5L12 12v9l8-4.5z" />;

export const Wireframe = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M3.5 12h17M12 3.5v17M12 3.5c-5.3 5.2-5.3 11.8 0 17M12 3.5c5.3 5.2 5.3 11.8 0 17" />
  </Svg>
);

export const Reset = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </Svg>
);

export const Server = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="4" width="18" height="6" rx="2" />
    <rect x="3" y="14" width="18" height="6" rx="2" />
    <path d="M7 7h.2M7 17h.2M12 7h5M12 17h5" />
  </Svg>
);

export const Folder = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 7a2 2 0 012-2h5l2 2h7a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
  </Svg>
);

export const Focus = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 9V5a1 1 0 011-1h4M20 9V5a1 1 0 00-1-1h-4M4 15v4a1 1 0 001 1h4M20 15v4a1 1 0 01-1 1h-4" />
    <circle cx="12" cy="12" r="2.6" />
  </Svg>
);

export const ArrowRight = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 12h15M13 6l6 6-6 6" />
  </Svg>
);

export const Clock = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3.5 2" />
  </Svg>
);

export const Code = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 6l-5 6 5 6M16 6l5 6-5 6M13.5 4l-3 16" />
  </Svg>
);

export const Upload = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
  </Svg>
);

export const Undo = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3" />
  </Svg>
);

export const Redo = (p: IconProps) => (
  <Svg {...p}>
    <path d="M16 5l4 4-4 4M20 9H10a6 6 0 0 0 0 12h3" />
  </Svg>
);

export const ArrowUp = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </Svg>
);

export const Search = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L20 20" />
  </Svg>
);

export const Chat = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-7l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5z" />
  </Svg>
);

export const Sun = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
  </Svg>
);

export const Droplet = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3s6.5 6.6 6.5 11.2a6.5 6.5 0 0 1-13 0C5.5 9.6 12 3 12 3z" />
  </Svg>
);

export const Wand = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 20L14.5 9.5M12.6 7.6l3.8 3.8M18 2.8v3.4M16.3 4.5h3.4M20 11.6v2.8M18.6 13h2.8M8.6 3.2v2.8M7.2 4.6H10" />
  </Svg>
);

export const Leaf = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 19c0-9 5-14 15-15 0 10-5 15-12.5 14.5M5 21c.5-4 3-8 8-10.5" />
  </Svg>
);

export const Person = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="7" r="3.8" />
    <path d="M4.5 20.5c.6-4.6 3.5-7 7.5-7s6.9 2.4 7.5 7" />
  </Svg>
);

export const Mountain = (p: IconProps) => (
  <Svg {...p}>
    <path d="M2.5 19.5L9 7l4 7 2.5-4 6 9.5z" />
  </Svg>
);

export const Sliders = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 9.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4zM9 19.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z" />
  </Svg>
);

export const More = (p: IconProps) => (
  <Svg {...p} strokeWidth={2.6}>
    <path d="M5.5 12h.01M12 12h.01M18.5 12h.01" />
  </Svg>
);

/** The studio's mark: the stepped tower from the app icon. */
export const Tower = ({ size = 22 }: { size?: number }) => (
  <svg width={rem(size)} height={rem(size)} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M10 2.5h4l.6 3H9.4z" />
    <path d="M8.3 6.7h7.4l.9 3.6H7.4z" />
    <path d="M6.2 11.5h11.6l1 3.8H5.2z" />
    <path d="M3.9 16.5h16.2l1.4 5h-19z" />
  </svg>
);

import { useEffect, useRef, useState, type RefObject } from "react";

/** The Windows app's window around the page. In a browser it's missing. See packaging/windows/installer/StudioWindow.cs. */
interface WebView {
  postMessage(message: string): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  removeEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
}

export const studioWindow = (globalThis as { chrome?: { webview?: WebView } }).chrome?.webview ?? null;

export type UpdateState = "looking" | "current" | "unreachable" | "found" | "getting" | "ready" | "failed" | "updated";
/** What the window knows about a newer version. It looks at each start and gets it by itself. */
export interface UpdateNews {
  state: UpdateState;
  /** The version on offer, when there is one. */
  version: string;
  installed: string;
  /** How much of it is here, from 0 to 1. */
  share: number;
  /** Why it failed, or why it waits for a press. */
  why: string;
  automatic: boolean;
}

function hear<T extends { kind: string }>(kind: T["kind"], tell: (news: T) => void): () => void {
  const listener = ({ data }: { data: unknown }) => {
    if (data && typeof data === "object" && "kind" in data && data.kind === kind) tell(data as T);
  };
  studioWindow?.addEventListener("message", listener);
  return () => studioWindow?.removeEventListener("message", listener);
}

export function useUpdates(): UpdateNews | null {
  const [news, setNews] = useState<UpdateNews | null>(null);
  useEffect(() => {
    const stop = hear<UpdateNews & { kind: "update" }>("update", setNews);
    studioWindow?.postMessage("update");
    return stop;
  }, []);
  return news;
}

/** The bar at the top of the page is the window's title bar too. Its right end is left free for the window's own buttons. */
export function useTitleBar(): RefObject<HTMLElement | null> {
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = bar.current;
    if (!studioWindow || !element) return;
    const page = document.documentElement.style;
    const tell = () => {
      const { height } = element.getBoundingClientRect();
      page.setProperty("--window-bar", `${height}px`);
      studioWindow!.postMessage(`bar:${Math.round(height * window.devicePixelRatio)}`);
    };
    const stop = hear<{ kind: "buttons"; width: number }>("buttons", ({ width }) =>
      page.setProperty("--window-buttons", `${width / window.devicePixelRatio}px`));
    const size = new ResizeObserver(tell);
    size.observe(element);
    window.addEventListener("resize", tell); // Also when the window comes to a screen with another scale.
    return () => { stop(); size.disconnect(); window.removeEventListener("resize", tell); };
  }, []);
  return bar;
}

/** What to say about updates, in Settings. */
export function updateWords({ state, version, installed, share, why }: UpdateNews): string {
  switch (state) {
    case "looking": return "Looking for a newer version…";
    case "current": return "This is the newest version.";
    case "unreachable": return "GitHub didn't answer, so I can't tell whether this is the newest version.";
    case "found": return `Version ${version} is out.${why && ` ${why}`}`;
    case "getting": return `Getting version ${version}: ${Math.floor(share * 100)}%. You can go on working.`;
    case "ready": return `Version ${version} is here. It goes in when you restart, and your worlds stay as they are.`;
    case "failed": return why;
    case "updated": return `Updated to version ${installed} just now.`;
  }
}

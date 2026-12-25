import { RELEASES_URL } from "../lib/releases";
import { Button, ButtonLink } from "../ui/Button";

/** The Windows app's window. In a browser it's missing, and the button links to the download. */
interface DesktopWindow {
  chrome?: { webview?: { postMessage(message: string): void } };
}

export function UpdateButton({ release }: { release: string }) {
  const version = release.replace(/^v/, "");
  const desktop = (window as unknown as DesktopWindow).chrome?.webview;
  if (!desktop) {
    return <ButtonLink href={RELEASES_URL} target="_blank" rel="noreferrer">Get version {version}</ButtonLink>;
  }
  return (
    <Button title="The studio closes, updates and opens again. Your worlds stay." onClick={() => desktop.postMessage("update")}>
      Update to {version}
    </Button>
  );
}

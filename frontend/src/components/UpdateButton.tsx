import { RELEASES_URL } from "../lib/releases";
import { studioWindow, type UpdateNews } from "../lib/studioWindow";
import { Button, ButtonLink } from "../ui/Button";

/** A newer version, in the top bar. The Windows app gets it by itself. In a browser this links to the download. */
export function UpdateButton({ news, release, onAbout }: { news: UpdateNews | null; release: string | null; onAbout: () => void }) {
  if (!studioWindow) {
    return release && <ButtonLink href={RELEASES_URL} target="_blank" rel="noreferrer">Get version {release.replace(/^v/, "")}</ButtonLink>;
  }
  switch (news?.state) {
    case "found": return <Button title={news.why || undefined} onClick={() => studioWindow!.postMessage("update:get")}>Get version {news.version}</Button>;
    case "getting": return <Button kind="quiet" onClick={onAbout}>Getting {news.version}: {Math.floor(news.share * 100)}%</Button>;
    case "ready": return <Button title="The studio closes, updates and opens again. Your worlds stay." onClick={() => studioWindow!.postMessage("update:restart")}>
      Restart to update
    </Button>;
    case "failed": return <Button kind="quiet" onClick={onAbout}>Update didn't work</Button>;
    default: return null;
  }
}

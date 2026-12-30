import { studioWindow, updateWords, type UpdateNews } from "../lib/studioWindow";
import { Button } from "../ui/Button";
import { FieldGroup, Switch } from "../ui/Field";

/** In Settings > About, what only the Windows app has: updates by itself, and the window's own notices. */
export function AboutWindow({ news, onLocalAi }: { news: UpdateNews | null; onLocalAi: () => void }) {
  if (!studioWindow || !news) return null;
  const say = (message: string) => () => studioWindow!.postMessage(message);
  const again = news.state === "current" || news.state === "unreachable" || news.state === "updated";
  return <>
    <FieldGroup title="Updates">
      <div className="settings__update">
        <p role="status">{updateWords(news)}</p>
        {again && <Button onClick={say("update:look")}>Look again</Button>}
        {news.state === "found" && <Button kind="main" onClick={say("update:get")}>Get it</Button>}
        {news.state === "failed" && <Button onClick={say("update:get")}>Try again</Button>}
        {news.state === "ready" && <Button kind="main" onClick={say("update:restart")}>Restart now</Button>}
      </div>
      {news.state === "getting" && <progress className="settings__share" aria-label="How much is here" value={news.share} />}
      <Switch label="Get new versions by itself when it opens" checked={news.automatic} onChange={(on) => say(on ? "update:on" : "update:off")()} />
    </FieldGroup>
    <div className="settings__more">
      <Button onClick={onLocalAi}>Local AI</Button>
      <Button onClick={say("notices")}>Third-party notices</Button>
    </div>
  </>;
}

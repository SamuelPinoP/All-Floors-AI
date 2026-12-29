import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { progressText, type LocalAi } from "../lib/localAi";
import { Button } from "../ui/Button";
import { Notice } from "../ui/Panel";
import "./LocalAiCard.css";

const LATER = "p2w-local-ai-later";

interface Props {
  /** The person has made a world of their own, so they know what the studio does. */
  madeWorld: boolean;
  /** The PC has the graphics card that local AI needs. */
  supported: boolean;
  /** Play mode has the whole screen. */
  hidden: boolean;
  /** On the home screen it sits in the bottom corner, clear of the prompt. */
  home: boolean;
  onInstalled: () => void;
}

/**
 * Offers the optional local AI download once, after the first world, and shows its progress.
 * "Not now" is remembered. The window's menu opens the card again.
 */
export function LocalAiCard({ madeWorld, supported, hidden, home, onInstalled }: Props) {
  const [ai, setAi] = useState<LocalAi | null>(null);
  const [asked, setAsked] = useState(false);
  const [later, setLater] = useState(() => localStorage.getItem(LATER) === "1");
  const [problem, setProblem] = useState<string | null>(null);
  const working = ai?.state === "downloading" || ai?.state === "pausing";

  const act = useCallback(async (action: () => Promise<LocalAi>) => {
    try {
      setProblem(null);
      setAi(await action());
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "The studio didn't answer.");
    }
  }, []);

  useEffect(() => {
    const open = () => {
      setAsked(true);
      void act(api.localAi);
    };
    window.addEventListener("open-local-ai", open);
    return () => window.removeEventListener("open-local-ai", open);
  }, [act]);

  useEffect(() => {
    void api.localAi().then(setAi).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!working) return;
    const timer = window.setInterval(() => {
      void api.localAi().then((next) => {
        setAi(next);
        if (next.state === "installed") {
          setAsked(true);
          onInstalled();
        }
      }).catch(() => undefined);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [working, onInstalled]);

  if (!ai || hidden) return null;
  const offered = madeWorld && supported && !later && ai.state !== "installed";
  if (!asked && !working && !offered) return null;

  const close = () => {
    setAsked(false);
    setLater(true);
    localStorage.setItem(LATER, "1");
  };

  const place = home ? "local-ai local-ai--home" : "local-ai";
  if (ai.state === "installed") {
    return (
      <aside className={place} aria-label="Local AI">
        <h2 className="local-ai__title">Local AI is ready</h2>
        <p>Your next world is planned by the model on this PC.</p>
        <div className="local-ai__actions">
          <Button kind="main" onClick={close}>Close</Button>
        </div>
      </aside>
    );
  }

  const share = ai.total ? ai.done / ai.total : null;
  const resume = ai.state === "paused" || ai.state === "failed";
  return (
    <aside className={place} aria-label="Local AI">
      <h2 className="local-ai__title">{working ? "Adding local AI" : "Better at your own words: the local AI"}</h2>
      <p>
        {working
          ? "Keep building. This goes on in the background."
          : `Everything works without it. It reads longer wishes on this PC, free and offline. It's a one-time download that needs ${ai.space_gb} GB of disk.`}
      </p>
      {!supported && !working && (
        <Notice tone="warn">It needs an NVIDIA graphics card with 8 GB of memory. This PC doesn't show one.</Notice>
      )}
      {working && (
        <>
          <div className="local-ai__bar" role="progressbar" aria-label="Local AI download" aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={share === null ? undefined : Math.round(share * 100)}>
            <span className={share === null ? "local-ai__waiting" : undefined} style={share === null ? undefined : { width: `${share * 100}%` }} />
          </div>
          <p className="local-ai__progress" role="status">{progressText(ai)}</p>
        </>
      )}
      {(problem || ai.state === "failed") && <Notice tone="bad" role="alert">{problem ?? ai.message}</Notice>}
      <div className="local-ai__actions">
        {working ? (
          <Button disabled={ai.state === "pausing"} onClick={() => void act(api.pauseLocalAi)}>Pause</Button>
        ) : (
          <>
            <Button onClick={close}>Not now</Button>
            <Button kind="main" onClick={() => {
              setAsked(true);
              void act(api.startLocalAi);
            }}>
              {resume ? "Resume download" : "Download"}
            </Button>
          </>
        )}
      </div>
    </aside>
  );
}

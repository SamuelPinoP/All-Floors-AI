import { useEffect, useState } from "react";
import { STEPS, stepsDone, type Step } from "../lib/firstSteps";
import { IconButton } from "../ui/Button";
import { Check, X } from "./Icons";
import "./FirstSteps.css";

/** Greets a new person beside the world with the three things that everything else builds on, and ticks them off. */
export function FirstSteps({ picked, onClose }: { picked: boolean; onClose: () => void }) {
  const [moved, setMoved] = useState<Partial<Record<Step, boolean>>>({});
  const [clicked, setClicked] = useState(false);
  if (picked && !clicked) setClicked(true);
  const done = { ...moved, click: clicked }, all = STEPS.every(({ id }) => done[id]);

  useEffect(() => stepsDone(window, (step) => setMoved((now) => (now[step] ? now : { ...now, [step]: true }))), []);
  useEffect(() => {
    if (!all) return;
    const timer = window.setTimeout(onClose, 4000);
    return () => window.clearTimeout(timer);
  }, [all, onClose]);

  return (
    <aside className="first" aria-label="First steps">
      <div className="first__head">
        <strong role="status">{all ? "That's all you need" : "Get around"}</strong>
        <IconButton label="Close first steps" tip="right" onClick={onClose}><X size={14} /></IconButton>
      </div>
      {all ? <p className="first__more"><kbd className="first__key">Ctrl K</kbd> finds everything else.</p> : (
        <ol className="first__steps">
          {STEPS.map(({ id, keys, does }) => (
            <li key={id} className={done[id] ? "first__step first__step--done" : "first__step"}>
              <span className="first__tick" {...(done[id] && { role: "img", "aria-label": "Done" })}>{done[id] && <Check size={14} />}</span>
              <span><kbd className="first__key">{keys}</kbd> {does}</span>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}

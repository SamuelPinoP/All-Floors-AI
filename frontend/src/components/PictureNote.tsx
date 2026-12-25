import type { PictureState } from "../lib/usePicture";
import { IconButton, Spinner } from "../ui/Button";
import { X } from "./Icons";
import "./PictureNote.css";

/** The picture somebody gave, and what the studio saw in it. */
export function PictureNote({ state, onClear }: { state: PictureState; onClear: () => void }) {
  if (state.at === "none") return null;
  const picture = state.at === "failed" ? null : state.picture;
  return (
    <div className={`picture ${state.at === "failed" ? "picture--failed" : ""}`} role="status">
      {picture && <img className="picture__thumb" src={picture} alt="The picture you gave" />}
      <div className="picture__words">
        {state.at === "reading" && <span className="picture__busy"><Spinner /> Looking at your picture…</span>}
        {state.at === "failed" && state.why}
        {state.at === "seen" && <>
          <p>{state.seen.saw}</p>
          <p className="picture__by">{state.seen.engine.ai
            ? "Seen by the local AI. Change the words below if something is off."
            : "Read from its colours, without AI, so it can't tell things apart. Change the words below if something is off."}</p>
        </>}
      </div>
      <IconButton label="Remove picture" tip="top" onClick={onClear}><X size={13} /></IconButton>
    </div>
  );
}

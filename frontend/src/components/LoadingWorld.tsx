import type { Loading } from "../viewport/SceneView";
import "./LoadingWorld.css";

/** What a world that was just opened still waits for. It goes once the world is complete. */
export function LoadingWorld({ loading: { done, total } }: { loading: Loading }) {
  const share = total ? done / total : null;
  return (
    <div className="loading-world">
      {/* Said once for each step. The numbers would interrupt a screen reader many times a second. */}
      <p className="loading-world__what" role="status">{total ? "Loading textures and shapes" : "Loading rocks, animals and things"}</p>
      <div className="loading-world__track" role="progressbar" aria-label="How much of the world is ready" aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={share === null ? undefined : Math.round(share * 100)}>
        <span className="loading-world__bar" data-open={share === null} style={share === null ? undefined : { transform: `scaleX(${share})` }} />
      </div>
      <p className="loading-world__count" aria-hidden="true">{total ? `${done} of ${total}` : "\u00a0"}</p>
    </div>
  );
}

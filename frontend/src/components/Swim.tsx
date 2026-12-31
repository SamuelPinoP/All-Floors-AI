import "./Swim.css";

/** How much air a diver has left. Nothing while they breathe. */
export function Breath({ share }: { share: number | null }) {
  if (share === null) return null;
  const left = Math.round(share * 100);
  return <div className="breath" role="meter" aria-label="Air" aria-valuemin={0} aria-valuemax={100} aria-valuenow={left} data-low={share <= 0.25 || undefined}>
    <span className="breath__name">Air</span>
    <svg className="breath__bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect className="breath__left" width={left} height={6} /></svg>
  </div>;
}

/** The keys that only do something in the water, while somebody swims. */
export const SwimKeys = () => <p className="breath__keys"><kbd className="play__key">C</kbd>Dive<kbd className="play__key">Space</kbd>Swim up</p>;

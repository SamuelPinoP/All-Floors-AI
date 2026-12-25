import type { ReactNode } from "react";
import { pressable } from "../../ui/Button";
import { Tower } from "../Icons";
import "./WorldCard.css";

/** A picture with a name under it: a saved world, or an idea to start from. */
export function WorldCard({ name, meta, picture, busy, onOpen, menu }: {
  name: string; meta: string; picture: string | null; busy: boolean; onOpen: () => void; menu?: ReactNode;
}) {
  return (
    <div className="world-card">
      <button type="button" className="world-card__open" {...pressable(busy, onOpen)}>
        <span className="world-card__picture">
          {picture ? <img className="world-card__image" src={picture} alt="" loading="lazy" /> : <><Tower size={44} /><span className="world-card__none">No picture yet</span></>}
        </span>
        <span className="world-card__text">
          <span className="world-card__name">{name}</span>
          <span className="world-card__meta">{meta}</span>
        </span>
      </button>
      {menu && <div className="world-card__menu">{menu}</div>}
    </div>
  );
}

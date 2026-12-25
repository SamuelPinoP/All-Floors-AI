import type { ReactNode } from "react";
import { pictureUrl } from "../../api";
import { number, timeAgo } from "../../lib/format";
import { across } from "../../lib/maps";
import type { ProjectSummary } from "../../types";
import { pressable } from "../../ui/Button";
import { Plus, Tower } from "../Icons";
import "./MasterCard.css";

/** A master as one wide card, with the floors under it. */
export function MasterCard({ master, floors, busy, onOpen, onNewFloor, menu }: {
  master: ProjectSummary; floors: ProjectSummary[]; busy: boolean; onOpen: (id: string) => void; onNewFloor: () => void;
  menu: (item: ProjectSummary) => ReactNode;
}) {
  const picture = pictureUrl(master), size = master.size_m ?? 1;
  return (
    <article className="master-card" aria-label={`${master.name}, a master with ${floors.length} ${floors.length === 1 ? "floor" : "floors"}`}>
      <div className="master-card__top">
        <button type="button" className="master-card__open" {...pressable(busy, () => onOpen(master.id))}>
          <span className="master-card__picture">
            {picture ? <img className="master-card__image" src={picture} alt="" loading="lazy" /> : <span className="master-card__blank"><Tower size={56} /></span>}
          </span>
          <span className="master-card__text">
            <span className="master-card__kind">Master</span>
            <span className="master-card__name">{master.name}</span>
            <span className="master-card__meta">{across(size)} across · {number(master.object_count)} objects · {timeAgo(master.updated_at)}</span>
          </span>
          <span className="master-card__plan" aria-hidden="true">
            {floors.map(({ id, place }) => place && (
              <span key={id} className="master-card__spot" style={{
                left: `${((place.x - place.size_m / 2) / size + 0.5) * 100}%`, top: `${((place.z - place.size_m / 2) / size + 0.5) * 100}%`,
                width: `${(place.size_m / size) * 100}%`, height: `${(place.size_m / size) * 100}%`,
              }}>{place.number}</span>
            ))}
          </span>
        </button>
        <div className="master-card__menu">{menu(master)}</div>
      </div>
      <ul className="master-card__floors" aria-label="Floors">
        {floors.map((floor) => {
          const small = pictureUrl(floor);
          return (
            <li key={floor.id} className="master-card__floor">
              <button type="button" className="master-card__floor-open" {...pressable(busy, () => onOpen(floor.id))}>
                <span className="master-card__floor-picture">
                  {small ? <img className="master-card__image" src={small} alt="" loading="lazy" /> : <span className="master-card__blank"><Tower size={28} /></span>}
                  <span className="master-card__number">{floor.place?.number}</span>
                </span>
                <span className="master-card__floor-text">
                  <span className="master-card__floor-name">{floor.name}</span>
                  <span className="master-card__floor-meta">{floor.has_preview ? `${across(floor.size_m ?? 0)} · ${number(floor.object_count)} objects` : "Empty"}</span>
                </span>
              </button>
              <div className="master-card__floor-menu">{menu(floor)}</div>
            </li>
          );
        })}
        <li className="master-card__floor master-card__floor--new">
          <button type="button" className="master-card__new" {...pressable(busy, onNewFloor)}><Plus size={18} />New floor</button>
        </li>
      </ul>
    </article>
  );
}

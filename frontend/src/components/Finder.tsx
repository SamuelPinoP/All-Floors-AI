import { useMemo, useState, type KeyboardEvent } from "react";
import { find, type Findable } from "../lib/find";
import { Dialog } from "../ui/Dialog";
import "./Finder.css";

/** Ctrl K: type a few letters of anything the studio can do, or of anything in the world, and press Enter. */
export function Finder({ things, onClose }: { things: Findable[]; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [at, setAt] = useState(0);
  const found = useMemo(() => find(things, typed), [things, typed]);
  const chosen = Math.min(at, found.length - 1);

  function run(thing: Findable) {
    onClose();
    // The window gives the focus back as it closes. What the action does with it comes after.
    window.setTimeout(thing.run, 0);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowDown") setAt((chosen + 1) % Math.max(1, found.length));
    else if (event.key === "ArrowUp") setAt((chosen - 1 + found.length) % Math.max(1, found.length));
    else if (event.key === "Enter" && found[chosen]) run(found[chosen]);
    else return;
    event.preventDefault();
  }

  return (
    <Dialog title="Find anything" bare onClose={onClose}>
      <div className="finder">
        <input className="finder__input" type="text" role="combobox" autoFocus aria-label="Find anything" placeholder="Find an action, a look, a thing or a world"
          aria-expanded="true" aria-controls="finder-list" aria-activedescendant={found[chosen] ? `finder-${chosen}` : undefined} aria-autocomplete="list"
          value={typed} onChange={(event) => { setTyped(event.target.value); setAt(0); }} onKeyDown={onKeyDown} />
        <div id="finder-list" role="listbox" aria-label="Found" className="finder__list">
          {found.map((thing, index) => (
            <div key={`${thing.kind} ${thing.name} ${index}`} id={`finder-${index}`} role="option" aria-selected={index === chosen}
              className={`finder__row ${index === chosen ? "finder__row--chosen" : ""}`} onPointerMove={() => setAt(index)} onClick={() => run(thing)}>
              <span className="finder__name">{thing.name}</span>
              {thing.keys && <kbd>{thing.keys}</kbd>}
              <span className="finder__kind">{thing.kind}</span>
            </div>
          ))}
        </div>
        {!found.length && <p className="finder__none">Nothing has “{typed.trim()}”. To change the world with words, use the prompt.</p>}
      </div>
    </Dialog>
  );
}

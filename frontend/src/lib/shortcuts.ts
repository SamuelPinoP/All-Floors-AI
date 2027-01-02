/** The keys of actions that buttons and menus show too. */
export const KEYS = {
  lookAt: "F", rename: "F2", copy: "Ctrl C", paste: "Ctrl V", duplicate: "Ctrl D", remove: "Del", hide: "H",
  find: "Ctrl K", undo: "Ctrl Z", redo: "Ctrl Y", world: "M", move: "W", turn: "E", resize: "R",
} as const;

export interface Shortcut { keys: string; does: string }

/** Every key and mouse button of the studio, as Settings lists them. docs/HELP.md has the same ones. */
export const SHORTCUTS: ReadonlyArray<{ group: string; rows: Shortcut[] }> = [
  { group: "Moving around", rows: [
    { keys: "Left button", does: "Turn around what you look at" },
    { keys: "Middle button", does: "Move sideways, up and down" },
    { keys: "Wheel", does: "Come closer, or go away" },
    { keys: "Right button", does: "Hold it to look around. Click for a menu" },
    { keys: "Right button W A S D", does: "Fly. The wheel changes the speed" },
    { keys: "Q E", does: "Down and up while flying" },
    { keys: "Shift", does: "Fly faster" },
    { keys: "Arrow keys", does: "Turn the view. Move it with Shift" },
    { keys: "+ -", does: "Come closer, go away" },
    { keys: KEYS.world, does: "See the whole world from outside, and go back" },
  ] },
  { group: "What is selected", rows: [
    { keys: "Shift drag", does: "Select everything in a frame" }, { keys: "Ctrl click", does: "Select one more" },
    { keys: "Alt click", does: "Select one thing of a group" },
    { keys: KEYS.move, does: "Move it" }, { keys: KEYS.turn, does: "Turn it" }, { keys: KEYS.resize, does: "Resize it" },
    { keys: KEYS.lookAt, does: "Look at it" }, { keys: KEYS.rename, does: "Rename it" }, { keys: KEYS.hide, does: "Hide it" },
    { keys: KEYS.copy, does: "Copy it" }, { keys: KEYS.paste, does: "Paste at the pointer" },
    { keys: KEYS.duplicate, does: "Copy it beside itself" }, { keys: KEYS.remove, does: "Delete it" },
    { keys: "Shift F10", does: "Open its menu" }, { keys: "Esc", does: "Let go of it" },
  ] },
  { group: "The studio", rows: [
    { keys: KEYS.find, does: "Find any action, thing or world" }, { keys: "/", does: "Go to the prompt" }, { keys: "Ctrl S", does: "Check that everything is saved" }, { keys: KEYS.undo, does: "Undo" }, { keys: KEYS.redo, does: "Redo" },
    { keys: "?", does: "Show this list" }, { keys: "Ctrl ,", does: "Open Settings" },
  ] },
  { group: "In Play", rows: [
    { keys: "W A S D", does: "Walk" }, { keys: "Shift", does: "Run" }, { keys: "Space", does: "Jump" },
    { keys: "Mouse", does: "Look around" }, { keys: "Left Right", does: "Turn without a mouse" },
    { keys: "E", does: "Talk or look closer" }, { keys: "V", does: "See through your eyes" }, { keys: "M", does: "Open and close the map" }, { keys: "Esc", does: "Open the menu" },
  ] },
];

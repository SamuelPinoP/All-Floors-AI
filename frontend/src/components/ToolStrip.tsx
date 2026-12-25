import type { ReactNode } from "react";
import type { Tool } from "../lib/panels";
import { IconButton } from "../ui/Button";
import { Droplet, Layers, Leaf, MapIcon, Mountain, Plus, Sliders, Sun, Wand } from "./Icons";
import "./ToolStrip.css";

const ITEMS: Array<{ tool: Tool; label: string; icon: ReactNode; gap?: boolean }> = [
  { tool: "maps", label: "Maps", icon: <MapIcon size={20} /> },
  { tool: "objects", label: "Objects", icon: <Layers size={20} />, gap: true },
  { tool: "library", label: "Add", icon: <Plus size={20} /> },
  { tool: "sky", label: "Sky", icon: <Sun size={20} />, gap: true },
  { tool: "water", label: "Water", icon: <Droplet size={20} /> },
  { tool: "plants", label: "Plants", icon: <Leaf size={20} /> },
  { tool: "ground", label: "Ground", icon: <Mountain size={20} /> },
  { tool: "spells", label: "Spells", icon: <Wand size={20} />, gap: true },
];

export const toolLabel = (tool: Tool) => ITEMS.find((item) => item.tool === tool)!.label;

export function ToolStrip({ tool, details, hasWorld, onTool, onDetails }: {
  tool: Tool | null; details: boolean; hasWorld: boolean; onTool: (tool: Tool) => void; onDetails: () => void;
}) {
  return (
    <nav className="tools" aria-label="Tools">
      {ITEMS.map((item) => [
        item.gap && <span key={`${item.tool}-gap`} className="tools__gap" />,
        <IconButton key={item.tool} label={item.label} large tip="right" aria-pressed={tool === item.tool}
          disabled={!hasWorld} onClick={() => onTool(item.tool)}>{item.icon}</IconButton>,
      ])}
      <IconButton label="Details" large tip="right" className="tools__end" aria-pressed={details} onClick={onDetails}>
        <Sliders size={20} />
      </IconButton>
    </nav>
  );
}

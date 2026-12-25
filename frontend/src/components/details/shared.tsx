import { useState } from "react";
import { copyText } from "../../lib/format";
import { Button } from "../../ui/Button";
import { Check, Copy } from "../Icons";
import "./Details.css";

export function Tiles({ items }: { items: Array<[value: string, label: string]> }) {
  return (
    <div className="details__tiles">
      {items.map(([value, label]) => (
        <div className="details__tile" key={label}>
          <span className="details__number">{value}</span>
          <span className="details__label">{label}</span>
        </div>
      ))}
    </div>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button kind="quiet" onClick={async () => {
      await copyText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    }}>
      {copied ? <Check size={13} /> : <Copy size={13} />}
      {copied ? "Copied" : label}
    </Button>
  );
}

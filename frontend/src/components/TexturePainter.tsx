import { useEffect, useRef, useState, type PointerEvent } from "react";
import { ColorField, Slider } from "../ui/Field";
import "./Editor.css";

const SIDE = 256;

/** A small picture to paint on. Each stroke gives the picture back. */
export function TexturePainter({ picture, onPainted }: { picture?: string; onPainted: (png: string) => void }) {
  const [brush, setBrush] = useState("#728e52");
  const [radius, setRadius] = useState(14);
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<[number, number] | null>(null);

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    if (!picture) {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, SIDE, SIDE);
      return;
    }
    const image = new Image();
    let live = true;
    image.onload = () => { if (live && !last.current) context.drawImage(image, 0, 0, SIDE, SIDE); };
    image.src = picture;
    return () => { live = false; };
  }, [picture]);

  function paint(event: PointerEvent<HTMLCanvasElement>) {
    const context = event.currentTarget.getContext("2d");
    if (!context) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) * SIDE / rect.width, y = (event.clientY - rect.top) * SIDE / rect.height;
    context.strokeStyle = context.fillStyle = brush;
    context.lineWidth = radius * 2;
    context.lineCap = "round";
    context.beginPath();
    if (last.current) {
      context.moveTo(...last.current);
      context.lineTo(x, y);
      context.stroke();
    } else {
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.fill();
    }
    last.current = [x, y];
  }

  function finish() {
    if (!last.current) return;
    last.current = null;
    if (canvas.current) onPainted(canvas.current.toDataURL("image/png"));
  }

  return <>
    <canvas ref={canvas} width={SIDE} height={SIDE} className="editor__map" role="img" aria-label="Texture to paint on"
      onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); paint(event); }}
      onPointerMove={(event) => { if (last.current) paint(event); }}
      onPointerUp={finish} onPointerCancel={finish} />
    <ColorField label="Brush color" value={brush} onChange={setBrush} />
    <Slider label="Brush size" min={2} max={60} step={1} value={radius} onChange={setRadius} />
  </>;
}

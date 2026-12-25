export interface Frame { left: number; top: number; right: number; bottom: number }

interface Hooks {
  ready: () => boolean;
  /** The camera waits while the button is down. */
  hold: (on: boolean) => void;
  /** The things whose middle is inside the frame, in window coordinates. */
  within: (frame: Frame) => string[];
  onPick: (ids: string[], add: boolean) => void;
}

/** Dragging with Shift held draws a frame, and selects what is in it. With Ctrl too, it adds to what is selected. */
export class Marquee {
  private start: { x: number; y: number; id: number } | null = null;
  private frame: HTMLDivElement | null = null;

  constructor(private container: HTMLElement, private hooks: Hooks) {
    // Before the camera and the handles see the press.
    container.addEventListener("pointerdown", this.onDown, true);
    container.addEventListener("pointermove", this.onMove, true);
    container.addEventListener("pointerup", this.onUp, true);
    container.addEventListener("pointercancel", this.stop, true);
  }

  dispose() {
    this.stop();
    this.container.removeEventListener("pointerdown", this.onDown, true);
    this.container.removeEventListener("pointermove", this.onMove, true);
    this.container.removeEventListener("pointerup", this.onUp, true);
    this.container.removeEventListener("pointercancel", this.stop, true);
  }

  private onDown = (event: PointerEvent) => {
    if (event.button !== 0 || !event.shiftKey || !this.hooks.ready()) return;
    this.start = { x: event.clientX, y: event.clientY, id: event.pointerId };
    this.hooks.hold(true);
  };

  private onMove = (event: PointerEvent) => {
    if (!this.start || event.pointerId !== this.start.id) return;
    event.stopPropagation();
    const { x, y } = this.start;
    if (!this.frame) {
      if (Math.hypot(event.clientX - x, event.clientY - y) < 6) return;
      this.frame = document.createElement("div");
      this.frame.className = "viewport__frame";
      this.container.append(this.frame);
      this.container.setPointerCapture(event.pointerId);
    }
    const { left, top } = this.container.getBoundingClientRect();
    Object.assign(this.frame.style, {
      left: `${Math.min(x, event.clientX) - left}px`, top: `${Math.min(y, event.clientY) - top}px`,
      width: `${Math.abs(event.clientX - x)}px`, height: `${Math.abs(event.clientY - y)}px`,
    });
  };

  private onUp = (event: PointerEvent) => {
    const { start, frame } = this;
    this.stop();
    if (!start || !frame) return;
    event.stopPropagation();
    this.hooks.onPick(this.hooks.within({
      left: Math.min(start.x, event.clientX), right: Math.max(start.x, event.clientX),
      top: Math.min(start.y, event.clientY), bottom: Math.max(start.y, event.clientY),
    }), event.ctrlKey || event.metaKey);
  };

  private stop = () => {
    if (this.start) this.hooks.hold(false);
    this.start = null;
    this.frame?.remove();
    this.frame = null;
  };
}

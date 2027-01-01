/**
 * Holds the mouse in the view, so that it can turn without end. It moves as the hand does, without the speed that Windows
 * adds to a quick movement, or with it where that can't be had. The browser may take a while to answer, and by then a
 * window may be open that needs the mouse: `wanted` is asked again before the mouse is held and after.
 */
export async function holdPointer(canvas: HTMLElement, wanted: () => boolean): Promise<void> {
  const page = canvas.ownerDocument;
  try {
    // Older browsers return nothing.
    try {
      await canvas.requestPointerLock?.({ unadjustedMovement: true });
    } catch (error) {
      if ((error as { name?: string } | null)?.name !== "NotSupportedError" || !wanted()) return;
      await canvas.requestPointerLock();
    }
    if (!wanted() && page.pointerLockElement === canvas) page.exitPointerLock();
  } catch {
    // A refusal only means that looking needs a held button.
  }
}

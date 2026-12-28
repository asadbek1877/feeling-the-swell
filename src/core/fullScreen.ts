type Keys = { lock?: (codes: string[]) => Promise<void>; unlock?: () => void };
const keys = (navigator as Navigator & { keyboard?: Keys }).keyboard;

let wanted = false;
function enter(): void {
  void document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(
    // Escape stays the key for a break; holding it down still leaves the full screen.
    () => keys?.lock?.(['Escape']).catch(() => undefined),
    () => undefined,
  );
}
/** A page may only take the whole screen while a key or a button is being pressed. */
function atTouch(): void {
  removeEventListener('pointerdown', atTouch);
  removeEventListener('keydown', atTouch);
  if (wanted && !document.fullscreenElement) enter();
}

/** The whole screen instead of a window. After a restart it comes back with the first key. */
export const fullScreen = {
  get on(): boolean {
    return wanted;
  },
  set(on: boolean): void {
    wanted = on;
    if (!on) {
      keys?.unlock?.();
      if (document.fullscreenElement) void document.exitFullscreen();
    } else if (navigator.userActivation?.isActive) enter();
    else {
      addEventListener('pointerdown', atTouch);
      addEventListener('keydown', atTouch);
    }
  },
};

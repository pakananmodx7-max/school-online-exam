type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

export function fullscreenSupported(): boolean {
  if (typeof document === "undefined") return false;
  const el = document.documentElement as FsEl;
  return typeof el.requestFullscreen === "function" || typeof el.webkitRequestFullscreen === "function";
}

export function fullscreenElement(): Element | null {
  const d = document as FsDoc;
  return document.fullscreenElement ?? d.webkitFullscreenElement ?? null;
}

/** Must be called straight from a click handler. Resolves true when the page is now fullscreen. */
export async function enterFullscreen(): Promise<boolean> {
  if (!fullscreenSupported()) return false;
  if (fullscreenElement()) return true;
  try {
    const el = document.documentElement as FsEl;
    await Promise.resolve(el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen?.());
    return true;
  } catch {
    return false;
  }
}

export async function leaveFullscreen() {
  try {
    const d = document as FsDoc;
    if (!fullscreenElement()) return;
    await Promise.resolve(document.exitFullscreen ? document.exitFullscreen() : d.webkitExitFullscreen?.());
  } catch {
    // Already left.
  }
}

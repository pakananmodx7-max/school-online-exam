/**
 * Names the browser, operating system and kind of device from a User-Agent
 * string, for the readiness dashboard. Informational only: a User-Agent can be
 * anything, so nothing is ever allowed or refused on it.
 */
export type DeviceInfo = { browser: string; os: string; device_type: "desktop" | "tablet" | "phone" | "unknown" };

const version = (ua: string, re: RegExp) => re.exec(ua)?.[1]?.replace(/_/g, ".") ?? "";
const major = (v: string) => v.split(".")[0] || "";

export function parseUserAgent(raw: string | null | undefined, hints: { touchPoints?: number } = {}): DeviceInfo {
  const ua = (raw ?? "").slice(0, 400);
  if (!ua) return { browser: "ไม่ทราบ", os: "ไม่ทราบ", device_type: "unknown" };

  let os = "ไม่ทราบ";
  let device: DeviceInfo["device_type"] = "unknown";
  if (/iPhone|iPod/.test(ua)) {
    os = `iOS ${version(ua, /OS (\d+[_.]\d+)/)}`.trim();
    device = "phone";
  } else if (/iPad/.test(ua) || (/Macintosh/.test(ua) && (hints.touchPoints ?? 0) > 1)) {
    // iPadOS Safari presents itself as a Mac; only the touch screen tells them apart.
    os = /iPad/.test(ua) ? `iPadOS ${version(ua, /OS (\d+[_.]\d+)/)}`.trim() : "iPadOS";
    device = "tablet";
  } else if (/Android/.test(ua)) {
    os = `Android ${version(ua, /Android (\d+(?:\.\d+)?)/)}`.trim();
    device = /Mobile/.test(ua) ? "phone" : "tablet";
  } else if (/CrOS/.test(ua)) {
    os = "ChromeOS";
    device = "desktop";
  } else if (/Windows NT/.test(ua)) {
    os = "Windows";
    device = "desktop";
  } else if (/Macintosh|Mac OS X/.test(ua)) {
    os = `macOS ${version(ua, /Mac OS X (\d+[_.]\d+)/)}`.trim();
    device = "desktop";
  } else if (/Linux/.test(ua)) {
    os = "Linux";
    device = "desktop";
  }

  let browser = "ไม่ทราบ";
  const named: [RegExp, string][] = [
    [/Edg(?:e|A|iOS)?\/(\d+[.\d]*)/, "Edge"],
    [/OPR\/(\d+[.\d]*)/, "Opera"],
    [/SamsungBrowser\/(\d+[.\d]*)/, "Samsung Internet"],
    [/Firefox\/(\d+[.\d]*)|FxiOS\/(\d+[.\d]*)/, "Firefox"],
    [/CriOS\/(\d+[.\d]*)/, "Chrome"],
    [/(?:Headless)?Chrome\/(\d+[.\d]*)/, "Chrome"],
    [/Version\/(\d+[.\d]*).*Safari\//, "Safari"],
  ];
  for (const [re, name] of named) {
    const m = re.exec(ua);
    if (m) {
      browser = `${name} ${major(m[1] ?? m[2] ?? "")}`.trim();
      break;
    }
  }
  return { browser: browser.slice(0, 60), os: os.slice(0, 60), device_type: device };
}

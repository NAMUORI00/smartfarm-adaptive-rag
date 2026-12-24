import { useEffect, useRef, useState } from "react";
import type { FarmId } from "../types";
import { loadVideoMedia } from "../video-api";
import { L } from "./i18n";
import { reducedMotion, useStopWhenStill } from "./motion";

/**
 * A camera's pictures and clips, fetched with the farm's credentials. What was
 * loaded is kept for a while, so going from the wall to one camera and back
 * shows the same recording at once instead of asking for it again.
 */
type Held = { url: string; loading: Promise<string>; users: number };
const held = new Map<string, Held>();
const KEEP = 40;

function take(farmId: FarmId, path: string): Held {
  const key = `${farmId} ${path}`;
  const known = held.get(key);
  // The most recently used goes last, so the oldest is let go first.
  if (known) { held.delete(key); held.set(key, known); return known; }
  const next: Held = { url: "", users: 0, loading: Promise.resolve("") };
  next.loading = loadVideoMedia(farmId, path, AbortSignal.timeout(30_000)).then((blob) => (next.url = URL.createObjectURL(blob)));
  // A failed one is asked for again the next time it is wanted.
  next.loading.catch(() => { if (held.get(key) === next) held.delete(key); });
  held.set(key, next);
  return next;
}
function release(item: Held) {
  item.users -= 1;
  for (const [key, old] of held) {
    if (held.size <= KEEP) return;
    if (old.users > 0 || !old.url) continue;
    held.delete(key);
    // A picture just taken off the screen may still be fading out.
    window.setTimeout(() => URL.revokeObjectURL(old.url), 1000);
  }
}

type Media = { url: string; failed: boolean };
const NOTHING: Media = { url: "", failed: false };
/** The example stills ship with the page itself; only the farm's own media needs its credentials. */
const isPublic = (path: string) => !path.includes("/v1/video/");
/**
 * One picture or clip. When the path changes, what is shown stays until the
 * next has arrived, so a camera's picture never blanks between recordings.
 */
export function useMedia(farmId: FarmId, path: string | null): Media {
  const open = path && isPublic(path) ? path : null;
  const [media, setMedia] = useState<Media>(() => ({ url: (path && held.get(`${farmId} ${path}`)?.url) || "", failed: false }));
  const shown = useRef<Held | null>(null);
  useEffect(() => {
    if (!path || isPublic(path)) return;
    const next = take(farmId, path);
    next.users += 1;
    let live = true, used = false;
    setMedia((m) => (m.failed ? { ...m, failed: false } : m));
    next.loading.then((url) => {
      if (!live) return;
      used = true;
      const before = shown.current;
      shown.current = next;
      setMedia({ url, failed: false });
      if (before) release(before);
    }, () => { if (live) setMedia((m) => ({ ...m, failed: true })); });
    return () => { live = false; if (!used) release(next); };
  }, [farmId, path]);
  useEffect(() => () => { if (shown.current) release(shown.current); shown.current = null; }, []);
  return open ? { url: open, failed: false } : path ? media : NOTHING;
}

export function FeedVideo({ farmId, path, controls = false, label }: { farmId: FarmId; path: string | null; controls?: boolean; label: string }) {
  // A clip is a megabyte or more: it is fetched once the reader comes near it, not with the page.
  const [near, setNear] = useState(false), place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (near || !place.current) return;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setNear(true); }, { rootMargin: "600px 0px" });
    io.observe(place.current);
    return () => io.disconnect();
  }, [near]);
  const { url, failed } = useMedia(farmId, near ? path : null);
  const video = useRef<HTMLVideoElement>(null);
  useStopWhenStill(() => video.current?.pause());
  if (!url) return <div ref={place} className="fm-feed-empty" role="status">{failed ? L("영상을 불러오지 못했습니다.", "Could not load the video.") : path ? L("영상 불러오는 중", "Loading video") : L("받은 영상 없음", "No video yet")}</div>;
  return <video ref={video} className="fm-feed-video" src={url} autoPlay={!reducedMotion()} muted loop playsInline controls={controls} aria-label={label} />;
}

export function FeedImage({ farmId, path, alt }: { farmId: FarmId; path: string; alt: string }) {
  const { url, failed } = useMedia(farmId, path);
  if (!url) return <div className="fm-feed-empty" role="status">{failed ? L("화면을 불러오지 못했습니다.", "Could not load the frame.") : L("화면 불러오는 중", "Loading frame")}</div>;
  return <img src={url} alt={alt} />;
}

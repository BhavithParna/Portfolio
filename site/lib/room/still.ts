/* The room's still (Blender render), shown at once while the model streams in. Versioned like every
   /room/* file (next.config.ts) so it can be cached for good. */
const v = process.env.NEXT_PUBLIC_ROOM_VERSION;
const q = v ? `?v=${v}` : "";
export const STILL_AVIF = `/room/still.avif${q}`;
export const STILL_JPG = `/room/still.jpg${q}`;

// The keys of the stand-alone usage-limits mod this one is forked from. Its
// readings and choices move over once: only while this mod has none of its
// own, so the old mod (if still installed) never overwrites them later.
export const LEGACY_KEYS = {
  "quoterm.limits.state": "usage-limits.state",
  "quoterm.limits.prefs": "usage-limits.prefs",
};

export function migrateLegacyKeys(read, write) {
  for (const [key, legacy] of Object.entries(LEGACY_KEYS)) {
    if (read(key) != null) continue;
    const value = read(legacy);
    if (value != null) write(key, value);
  }
}

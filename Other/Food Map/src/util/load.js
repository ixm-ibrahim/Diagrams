/* Boot-time data loading helpers.
 *
 * `loadJson` is the network fetch path (ingredients.json and the meal
 * files). `loadJsonSafe` / `loadArraySafe` read from localStorage with
 * shape validation, returning the supplied fallback on any failure so a
 * corrupt cache entry never blocks boot. */

function reason(err) {
  return (err && err.message) ? err.message : String(err);
}

/* A file that did not arrive whole is a matter of the connection or the
 * server, not of anything saved in this browser. The error screen reads
 * `dataFile` to tell the two apart, and offers no "clear saved settings"
 * for it: clearing them would cost the user's settings and fix nothing. */
function fileError(path, message, cause) {
  const err = new Error(message, cause === undefined ? undefined : { cause });
  err.dataFile = path;
  return err;
}

/* Every failure names the file. A bare "Failed to fetch" or "Unexpected
 * token" on the error screen says nothing about which of the data files
 * to look at. */
export async function loadJson(path) {
  let res;
  try {
    res = await fetch(path);
  } catch (err) {
    throw fileError(path, `${path} fetch failed: ${reason(err)}`, err);
  }
  if (!res.ok) throw fileError(path, `${path} fetch failed: ${res.status}`);
  try {
    return await res.json();
  } catch (err) {
    throw fileError(path, `${path} is not valid JSON: ${reason(err)}`, err);
  }
}

export function loadJsonSafe(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? { ...fallback, ...parsed } : fallback;
  } catch {
    return fallback;
  }
}

export function loadArraySafe(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

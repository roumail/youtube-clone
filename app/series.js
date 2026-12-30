// Series: which videos the library shows as one tile, and in what order.
// A streamed video's series is its folder on the shelf (shelf.js keeps it as
// `folder`): names don't make streamed series. Stored videos have no folder;
// their series comes from their titles.

/**
 * Series info in a title:
 * "Wobble Town - S01E03 - Balloon Day" -> { series: 'Wobble Town', season: 1, episode: 3, episodeTitle: 'Balloon Day' }.
 * Any other "Name - Rest" -> { series: null, prefix: 'Name', episodeTitle: 'Rest' }; it joins
 * the series Name only next to another video of that name (see grouped).
 */
function parseTitle(title) {
  const m = /^(.+?) - S(\d{1,3})E(\d{1,3})(?: - (.*))?$/i.exec(title.trim());
  if (m) return { series: m[1], season: Number(m[2]), episode: Number(m[3]), episodeTitle: m[4] ?? '', title };
  const n = /^(.+?) - (.+)$/.exec(title.trim());
  if (n) return { series: null, prefix: n[1], episodeTitle: n[2], title };
  return { series: null, title };
}

// A streamed video in a folder: an episode of the folder's series, numbered
// when its name has SxxEyy, else listed by its name without "<Series> - ".
function inFolder(c, p) {
  if (!c.folder) return null;
  if (p.season !== undefined) return { name: c.folder, season: p.season, episode: p.episode, title: p.episodeTitle };
  const prefix = `${c.folder} - `;
  const { title } = c.appMetadata;
  return { name: c.folder, title: title.startsWith(prefix) ? title.slice(prefix.length) : title };
}

// A stored video: "Name - S01E03 - …" is always an episode of Name; any other
// "Name - Rest" is in the series Name when at least one other stored video has
// that name before its " - " (owner decision 2026-11-27).
function byTitle(p, count) {
  const name = p.series ?? (count.get(p.prefix) > 1 ? p.prefix : null);
  return name ? { name, season: p.season, episode: p.episode, title: p.episodeTitle } : null;
}

/** Each video with its group: { name, season, episode, title } or null (standalone). */
export function grouped(list) {
  const parsed = list.map((c) => parseTitle(c.appMetadata.title));
  const count = new Map();
  for (const [i, p] of parsed.entries()) {
    const name = p.series ?? p.prefix;
    if (name && list[i].playsFrom === 'device') count.set(name, (count.get(name) ?? 0) + 1);
  }
  return list.map((c, i) => ({
    ...c,
    group: c.playsFrom === 'drive' ? inFolder(c, parsed[i]) : byTitle(parsed[i], count),
  }));
}

// A series sits among the other videos by its name; its numbered episodes come
// first, in season/episode order, then the others A–Z. Everything else is
// alphabetical, a video named like a series just before it.
export function byLibraryOrder(a, b) {
  const key = (c) => (c.group ? c.group.name : c.appMetadata.title).toLocaleLowerCase();
  const byName = key(a).localeCompare(key(b));
  if (byName !== 0) return byName;
  const [ga, gb] = [a.group, b.group];
  if (!ga || !gb) return Boolean(ga) - Boolean(gb);
  const [na, nb] = [ga.season === undefined, gb.season === undefined];
  if (na !== nb) return na - nb;
  return na ? ga.title.localeCompare(gb.title) : ga.season - gb.season || ga.episode - gb.episode;
}

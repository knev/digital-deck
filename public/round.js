// The deck as a map, on its Settings page: a square for each picture, in the order of the
// folders and the names. What is written in a square, what is said of a picture where the
// pointer rests on its square, and what is said over the map. It runs in the page, and is
// tested by itself. (A picture is as the server tells it: the file it is, how often it
// came up, whether it was shown in the round that is on, and whether it is on screen now.)

// What is written in a square: how often the picture came up. A square has room for
// three figures: from a thousand on, it is the thousands.
export const timesWritten = (times) => (times < 1000 ? String(times) : `${Math.floor(times / 1000)}k`);

// What is said of a picture: its file, and under it how often it came up, and where it
// stands in the round that is on.
export function squareSaid({ file, times, shown, now }) {
  if (times === 0) return `${file}\nhas not come up yet${now ? ', on screen now' : ''}`;
  const often = times === 1 ? 'once' : `${times} times`;
  return `${file}\ncame up ${often}, ${shown ? 'shown in this round' : 'not yet in this round'}${now ? ', on screen now' : ''}`;
}

// What is said over the map; nothing where there are no pictures, and no map.
export function roundSaid(pictures) {
  if (pictures.length === 0) return '';
  const shown = pictures.filter((picture) => picture.shown).length;
  return `${pictures.length} ${pictures.length === 1 ? 'picture' : 'pictures'}, ${shown === 0 ? 'none shown in this round yet' : `${shown} shown in this round`}.`;
}

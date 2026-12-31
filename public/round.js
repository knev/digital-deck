// The deck as a map, on its Settings page: a square for each picture, in the order of the
// folders and the names. What is written in a square, what is said of a picture where the
// pointer rests on its square, and what is said over the map. It runs in the page, and is
// tested by itself. (A picture is as the server tells it: the file it is, how often it
// came up, whether it was shown in the round that is on, and whether it is on screen now.)
// And how the square of the picture that is on screen fills, as its time runs out.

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

// How the square of the picture that is on screen fills, from its top, as the time of the
// picture runs out: how much of the square is filled now (`from`, of 1), how much at the
// end (`to`), and how long that takes (`ms`, in milliseconds). `time` is as the server
// tells it: how much of the time of the picture is `left`, `of` how much; null where no
// time runs (no picture is on screen, or the pictures are held). Then nothing fills, and
// the square is empty: let go, a picture has its time again. `still` is for a person who
// asked their computer for less movement: the square is as full as the time has run, and
// stays so until the map is asked for again.
export function fillOf(time, { still = false } = {}) {
  if (time === null) return null;
  const from = 1 - time.left / time.of;
  return still ? { from, to: from, ms: 0 } : { from, to: 1, ms: time.left };
}

// Whether a picture can lose something when a tool rotates it, where that depends on the
// picture: as its file says it. Where the file cannot be read so far, it can.

// What a PNG says of itself before its picture starts: how many bits a colour has, whether
// it has transparency, and whether it is animated. Null where it does not get so far.
function pngSays(bytes) {
  // (How many bits, and the kind of colours: 4 and 6 have a transparency of their own.)
  const says = { deep: bytes[24] === 16, transparent: bytes[25] === 4 || bytes[25] === 6, animated: false };
  for (let at = 8; at + 8 <= bytes.length; at += 12 + bytes.readUInt32BE(at)) {
    const part = bytes.toString('latin1', at + 4, at + 8);
    if (part === 'IDAT') return says;
    if (part === 'acTL') says.animated = true;
    if (part === 'tRNS') says.transparent = true;
  }
  return null;
}
export const isAnimatedPng = (bytes) => pngSays(bytes)?.animated ?? true;
// (One that has transparency may be partly transparent nowhere: that is not looked for.)
export function isSpecialPng(bytes) {
  const says = pngSays(bytes);
  return says === null || says.deep || says.transparent || says.animated;
}

// Whether a GIF has more than one picture in it.
export function isAnimatedGif(bytes) {
  // How long a table of colours is, as the byte before it says: none, or up to 256 of three bytes.
  const table = (flags) => ((flags & 0x80) === 0 ? 0 : 3 * 2 ** ((flags & 7) + 1));
  // Data is in pieces, each with its length before it; one of no length ends it.
  const afterPieces = (from) => {
    let at = from;
    while (bytes[at] > 0) at += 1 + bytes[at];
    return at + 1;
  };
  let pictures = 0;
  let at = 13 + table(bytes[10]);
  while (at < bytes.length) {
    if (bytes[at] === 0x3b) return pictures > 1;
    if (bytes[at] === 0x21) {
      at = afterPieces(at + 2);
    } else if (bytes[at] === 0x2c) {
      pictures += 1;
      // (Behind the table of its own colours is one byte more, and then its data.)
      at = afterPieces(at + 10 + table(bytes[at + 9]) + 1);
    } else {
      return true;
    }
  }
  return true;
}

// The files of pictures, made by hand for the tests: numbers as a file has them, and a JPEG.
export const u16 = (n) => Buffer.from([n >> 8, n & 255]);
export const u32 = (n) => Buffer.from([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
export const le16 = (n) => Buffer.from([n & 255, n >> 8]);
export const le32 = (n) => Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24]);
export const le24 = (n) => Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255]);

// A JPEG: its parts, each with what it is and how long it is; the part that starts the picture says its size.
export const part = (marker, body) => Buffer.concat([Buffer.from([0xff, marker]), u16(body.length + 2), body]);
export const frame = (width, height, marker = 0xc0) => part(marker, Buffer.concat([Buffer.from([8]), u16(height), u16(width), Buffer.from([3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1])]));
// What a camera says of the picture, and in it which way the picture is turned (1 to 8); written from the high byte or from the low one.
export const turned = (orientation, low = false) => {
  const [two, four] = low ? [le16, le32] : [u16, u32];
  const tiff = Buffer.concat([Buffer.from(low ? 'II' : 'MM'), two(42), four(8), two(2),
    two(0x010f), two(2), four(4), Buffer.from('Ab\0\0'),
    two(0x0112), two(3), four(1), two(orientation), two(0),
    four(0)]);
  return part(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), tiff]));
};
export const jpeg = (...parts) => Buffer.concat([Buffer.from([0xff, 0xd8]), ...parts, Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3])]);

// Stand-ins for the tools that convert pictures, for the tests: small programs that take
// what the real ones are given and answer as they do, without converting anything. Each
// writes down what it was asked (in a file beside it), so a test can see what was run.
import { chmodSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The copy a stand-in makes says who made it and of which file, and is as long as the
// file it was made of and a little more (so that a test knows how much room it takes).
const COPY = `
[ -s "$from" ] || { echo "$0: there is nothing in $from" >&2; exit 1; }
if grep -q "cannot be read" "$from"; then echo "$0: $from cannot be read" >&2; exit 1; fi
# One at a time: a second one that runs meanwhile is written down.
mkdir "$0.busy" 2>/dev/null || echo "TWO AT ONCE" >> "$0.log"
sleep 0.05
case "$asked" in
  "-r "*|*" -rotate "*)
    # Turned, it starts as a file of its kind does.
    case "$to" in
      *.png) printf '\\211PNG' ;;
      *.gif) printf 'GIF89a' ;;
      *.webp) printf 'RIFF0000WEBP' ;;
      *.avif) printf '0000ftypavif' ;;
      *.heic|*.heif) printf '0000ftypheic' ;;
    esac > "$to"
    printf ' rotated by %s:' "$(basename "$0")" >> "$to" ;;
  *) printf 'JPEG by %s:' "$(basename "$0")" > "$to" ;;
esac
cat "$from" >> "$to"
rmdir "$0.busy" 2>/dev/null
exit 0
`;

// sips, as macOS has it: it lists the kinds it reads, RAW among them unless `raw` is false.
const sips = ({ raw = true } = {}) => `#!/bin/sh
echo "$*" >> "$0.log"
if [ "$1" = "--formats" ]; then
  echo "public.heic                  heic  Writable"
  ${raw ? 'echo "com.adobe.raw-image          dng"' : ''}
  exit 0
fi
asked="$*"
# -s format jpeg -s formatOptions 90 <from> --out <to>, or -r 90 … <from> --out <to>
while [ $# -gt 3 ]; do shift; done
from="$1"; to="$3"
${COPY}`;

// ImageMagick, as magick (version 7) or convert (version 6). `delegates` is what it says
// it was built with, `formats` what it lists as readable; `heic: false` is one that lists
// HEIC and has no decoder for it (as on Ubuntu 24.04 without the decoder's package).
// `writes` is the kinds that it writes when it rotates a picture.
const imageMagick = ({ delegates = 'bzlib heic jpeg raw tiff', formats = ['DNG', 'HEIC'], heic = true, writes = ['png', 'gif', 'webp', 'avif', 'heic'] } = {}) => `#!/bin/sh
echo "$*" >> "$0.log"
if [ "$1" = "-version" ]; then
  echo "Version: ImageMagick 7.1.2-38 Q16-HDRI aarch64"
  echo "Delegates (built-in): ${delegates}"
  exit 0
fi
if [ "$1" = "-list" ]; then
  echo "   Format  Module    Mode  Description"
${formats.map((format) => `  echo "     ${format}  ${format}       r--   A format"`).join('\n')}
  exit 0
fi
asked="$*"
# <from> … <to>
from="$1"; for to; do :; done
# (A kind it does not know it writes as a PNG, under the name that was asked for.)
case "$asked" in *-rotate*) case " ${writes.join(' ')} " in *" \${to##*.} "*) ;; *) printf '\\211PNG' > "$to"; exit 0;; esac;; esac
${heic ? '' : 'case "$from" in *.heic) echo "$0: no images defined" >&2; exit 1;; esac'}
${COPY}`;

// A program that is called convert and is not ImageMagick.
const otherConvert = () => `#!/bin/sh
echo "$*" >> "$0.log"
echo "convert 1.0: converts something else"
`;

export const FAKES = { sips, imageMagick, otherConvert };

export function addTools(folder, tools) {
  for (const [name, text] of Object.entries(tools)) {
    writeFileSync(join(folder, name), text);
    chmodSync(join(folder, name), 0o755);
  }
}

// A folder of programs, as a search path has them: `tools` maps the name of each to its text.
export function folderOfTools(tools = {}) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'deck-tools-')));
  addTools(folder, tools);
  return folder;
}

// What the tool called `name` in `folder` was asked, one entry per time it was run.
export function asked(folder, name) {
  const log = join(folder, `${name}.log`);
  return statSync(log, { throwIfNoEntry: false }) ? readFileSync(log, 'utf8').trim().split('\n') : [];
}

"""Regenerate the checked-in docs fonts with uv run --script scripts/generate-docs-fonts.py."""
# /// script
# dependencies = ["fonttools[woff]==4.61.1", "brotli==1.2.1"]
# ///
from hashlib import sha256
from pathlib import Path
from shutil import copyfile
from fontTools import subset
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parents[1]
source = root / "node_modules/@bloxwap/font/fonts"
output = root / "apps/docs/fonts"
output.mkdir(exist_ok=True)
# Keep this set aligned with the common-face unicode-range in src/fonts.css.
common = set(range(0x20, 0x7f)) | {
    0xa0, 0xa3, 0xa9, 0xb7, 0xd7, 0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d,
    0x2022, 0x2026, 0x20ac, 0x20bf, 0x2191, 0x2192, 0x2193, 0x2197, 0x2212, 0x2318,
}
def format_unicode_range(codepoints):
    ordered = sorted(codepoints)
    if not ordered:
        return ""
    ranges = []
    start = prev = ordered[0]
    for cp in ordered[1:]:
        if cp == prev + 1:
            prev = cp
        else:
            ranges.append(f"U+{start:X}" if start == prev else f"U+{start:X}-{prev:X}")
            start = prev = cp
    ranges.append(f"U+{start:X}" if start == prev else f"U+{start:X}-{prev:X}")
    return ",".join(ranges)
hashes = {
    "Sans": "96f6be58023b1d22152c797336282a4330a47ab4a3c0ab87451be887903746b7",
    "Mono": "fa66e41575807c3d260d8f5b493be349cac127836b0174976c7d4876237d2632",
}
faces = []
for kind, expected in hashes.items():
    family = f"Bloxwap{kind}"
    path = source / family / f"{family}-Variable.woff2"
    if sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError(f"Unexpected upstream face: {path}")
    for portion in ["extended", "common"]:
        font = TTFont(path, recalcTimestamp=False)
        chars = set(font.getBestCmap())
        keep = chars & common if portion == "common" else chars - common
        options = subset.Options()
        options.layout_features += ["tnum", "zero", "frac", "numr", "dnom", "ordn",
                                    "sups", "subs", "pnum", "lnum", "onum"]
        builder = subset.Subsetter(options=options)
        builder.populate(unicodes=keep)
        builder.subset(font)
        # The upstream OFL reserves the original family name for unmodified faces.
        for entry in font["name"].names:
            if entry.nameID in {1, 3, 4, 6, 16, 21, 25} or entry.nameID > 255:
                text = entry.toUnicode().replace("Bloxwap", "HIG Docs")
                if entry.nameID in {3, 6, 25}:
                    text = text.replace(" ", "")
                entry.string = text.encode(entry.getEncoding())
        dest = output / f"docs-{kind.lower()}-{portion}.woff2"
        font.save(dest)
        with TTFont(dest) as saved:
            assert set(saved.getBestCmap()) == keep
            assert [(axis.axisTag, axis.minValue, axis.maxValue) for axis in saved["fvar"].axes] == [("wght", 100, 900)]
        # Extended faces cover Latin Extended, Greek, Cyrillic, Phonetic, Symbols and Presentation Forms;
        # coarse ranges keep fonts.css compact while excluding ASCII, CJK, Arabic, Hebrew and emoji so
        # extended WOFF2 files are never fetched on normal pages (common overrides its subset below).
        unicode_range = format_unicode_range(keep) if portion == "common" else "U+A1-52F,U+1D2C-2E2E,U+A789-A7B0,U+FB00-FB06"
        faces.append(
            f'@font-face {{\n'
            f'  font-family:"HIG Docs {kind}";\n'
            f'  src:url("../fonts/docs-{kind.lower()}-{portion}.woff2") format("woff2");\n'
            f'  font-weight:100 900;\n'
            f'  font-display:swap;\n'
            f'  unicode-range:{unicode_range};\n'
            f'}}'
        )
(root / "apps/docs/src/fonts.css").write_text(
    "\n".join(faces) + '\n'
    ':root { --font-bloxwap-sans: "HIG Docs Sans","HIG Docs Sans Fallback"; --font-bloxwap-mono: "HIG Docs Mono"; }\n'
    'body { margin: 0; font-family: var(--font-bloxwap-sans),system-ui,sans-serif; }\n'
)
license_path = root / "apps/docs/public/fonts/LICENSE.txt"
license_path.parent.mkdir(exist_ok=True)
copyfile(source / "BloxwapSans/LICENSE", license_path)

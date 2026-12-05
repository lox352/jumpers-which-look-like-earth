"""
The Earth, as the four yarns it is knitted in: ocean, land, ice and desert.

Reads the hat site's equirectangular raster (hats-whichlooklike-earth,
src/assets/raster_globe.tif, 1080x540, a third of a degree a cell), snaps
each cell to the nearest of the four colours it was painted in, and writes
the cells as runs - a letter and a count - a row a line, to
src/earth/globe.txt. Row 0 is 90N, column 0 is 180W.

    python3 scripts/build-globe.py path/to/raster_globe.tif
"""
import sys
from PIL import Image
import numpy as np

src = sys.argv[1] if len(sys.argv) > 1 else "../hats-whichlooklike-earth/src/assets/raster_globe.tif"
a = np.asarray(Image.open(src).convert("RGB")).astype(float)
# The colours the raster was painted in: ocean, land, ice, desert.
paint = np.array([[119, 159, 196], [178, 200, 169], [233, 240, 248], [241, 231, 212]], float)
cells = ((a[:, :, None, :] - paint[None, None]) ** 2).sum(-1).argmin(-1)
rows = []
for row in cells:
    out, i = [], 0
    while i < len(row):
        j = i
        while j < len(row) and row[j] == row[i]:
            j += 1
        out.append("OLIS"[row[i]] + (str(j - i) if j - i > 1 else ""))
        i = j
    rows.append("".join(out))
open("src/earth/globe.txt", "w").write("\n".join(rows) + "\n")
print(cells.shape, sum(len(r) for r in rows), "bytes")

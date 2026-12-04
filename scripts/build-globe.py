"""
The Earth, as the four yarns it is knitted in: ocean, land, ice and desert.

Reads the hat site's equirectangular raster (hats-whichlooklike-earth,
src/assets/raster_globe.tif, 1080x540, a third of a degree a cell), snaps
each cell to the nearest of the four colours it was painted in, and writes
the cells as runs - a letter and a count - a row a line, to
src/earth/globe.txt. Row 0 is 90N, column 0 is 180W.

The raster's desert is any bare or sparse ground - Norway's and Scotland's
mountains, Iceland, the Arctic tundra, Tibet, the Deccan, the pampas - so a
cell is kept as desert only where the climate is a desert's: Koeppen-Geiger
BWh or BWk, by Kottek et al. (2006), "World Map of the Koeppen-Geiger
climate classification updated", Meteorologische Zeitschrift 15, 259-263,
a half-degree cell each (koeppen-geiger.vu-wien.ac.at/present.htm,
Koeppen-Geiger-ASCII.zip), or within one such cell of one, so that a
desert's edge follows the raster's and not the climate map's half-degree
steps. Elsewhere it is land.

    python3 scripts/build-globe.py path/to/raster_globe.tif path/to/Koeppen-Geiger-ASCII.txt
"""
import sys
from PIL import Image
import numpy as np

src = sys.argv[1] if len(sys.argv) > 1 else "../hats-whichlooklike-earth/src/assets/raster_globe.tif"
a = np.asarray(Image.open(src).convert("RGB")).astype(float)
# The colours the raster was painted in: ocean, land, ice, desert.
paint = np.array([[119, 159, 196], [178, 200, 169], [233, 240, 248], [241, 231, 212]], float)
cells = ((a[:, :, None, :] - paint[None, None]) ** 2).sum(-1).argmin(-1)

# Desert only in a desert's climate, or within a half-degree cell of one.
kg = sys.argv[2] if len(sys.argv) > 2 else "Koeppen-Geiger-ASCII.txt"
dry = np.zeros((360, 720), bool)
for line in open(kg).read().split("\n")[1:]:
    p = line.split()
    if len(p) == 3 and p[2].startswith("BW"):
        dry[int((90 - float(p[0])) / 0.5), int((float(p[1]) + 180) / 0.5)] = True
near = dry.copy()
for dy in (-1, 0, 1):
    for dx in (-1, 0, 1):
        near |= np.roll(np.roll(dry, dy, 0), dx, 1)
h, w = cells.shape
ys = ((np.arange(h) + 0.5) * 180 / h / 0.5).astype(int)
xs = ((np.arange(w) + 0.5) * 360 / w / 0.5).astype(int)
cells[(cells == 3) & ~near[ys][:, xs]] = 1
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

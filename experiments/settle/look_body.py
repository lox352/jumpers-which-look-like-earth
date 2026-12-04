import sys, numpy as np
from PIL import Image
d = sys.argv[1]
V = np.fromfile(f"{d}/vertices.f32", dtype=np.float32).reshape(-1, 3)
S = 4; W, H = 120 * S, 200 * S
im = np.full((H, 2 * W, 3), 255, np.uint8)
for view, (a, off) in enumerate(((0, 0), (2, W))):
    for p in V:
        x = int(W / 2 + p[a] * S); y = int(30 * S - p[1] * S)
        if 0 <= x < W and 0 <= y < H: im[y, x + off] = (60, 60, 60)
Image.fromarray(im).save(sys.argv[2])

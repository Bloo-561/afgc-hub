import sys, os
from PIL import Image, ImageDraw
d = sys.argv[1]; out = sys.argv[2]
fs = sorted(f for f in os.listdir(d) if f.endswith('.png'))
ims = [Image.open(os.path.join(d, f)) for f in fs]
w, h = ims[0].size
cols = 3; pad = 10
S = Image.new('RGB', (cols * (w + pad) + pad, ((len(ims) + cols - 1) // cols) * (h + pad + 18) + pad), (25, 25, 30))
dr = ImageDraw.Draw(S)
for i, (f, im) in enumerate(zip(fs, ims)):
    x = pad + (i % cols) * (w + pad); y = pad + (i // cols) * (h + pad + 18)
    bg = Image.new('RGBA', im.size, (120, 125, 140, 255)); bg.alpha_composite(im)
    S.paste(bg.convert('RGB'), (x, y + 16)); dr.text((x, y), f[5:-6], fill=(230, 230, 230))
S.save(out)

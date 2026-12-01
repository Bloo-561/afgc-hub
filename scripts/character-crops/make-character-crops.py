"""Pre-crops full-body character art to a graphic's frame shape, framed on the face.

usage: makecrops.py <game folder> <frame w> <frame h> <out folder> [scale] [cascade]
An optional crop-adjust.json in the game folder fine-tunes single characters:
  {"Gran": {"dx": 0.1, "dy": -0.05, "zoom": 1.2}}   (dx/dy in crop widths/heights)
  {"Vaseraga": {"face": [0.55, 0.18, 0.08]}}         (face centre x, y and size as fractions of the image)
  {"Axl": {"400x232": {"dx": 0.25}}}                 (nudges for one frame size only)
"""
import sys, os, json, re
import numpy as np, cv2
from PIL import Image

src, fw, fh, out = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), sys.argv[4]
scale = float(sys.argv[5]) if len(sys.argv) > 5 else 4
cascade = cv2.CascadeClassifier(sys.argv[6] if len(sys.argv) > 6 else os.path.join(os.path.dirname(__file__), 'lbpcascade_animeface.xml'))
OW, OH = round(fw * scale), round(fh * scale)
aspect = fw / fh
os.makedirs(out, exist_ok=True)
adjust = {}
adj_file = os.environ.get('CROP_ADJUST') or os.path.join(src, 'crop-adjust.json')
if os.path.exists(adj_file):
    adjust = json.load(open(adj_file, encoding='utf-8'))
report = {}

def find_face(im):
    """Largest anime face in the upper part of the figure, in image coordinates."""
    a = np.array(im.getchannel('A'))
    rgb = Image.new('RGB', im.size, (128, 128, 128)); rgb.paste(im, mask=im.getchannel('A'))
    k = 1000 / max(im.size)
    small = cv2.cvtColor(np.array(rgb.resize((max(1, int(im.width * k)), max(1, int(im.height * k))))), cv2.COLOR_RGB2GRAY)
    small = cv2.equalizeHist(small)
    faces = cascade.detectMultiScale(small, scaleFactor=1.05, minNeighbors=4, minSize=(24, 24))
    ys, xs = np.nonzero(a > 40)
    top, bottom = ys.min(), ys.max()
    best = None
    for (x, y, w, h) in faces:
        x, y, w, h = x / k, y / k, w / k, h / k
        if y + h / 2 > top + (bottom - top) * 0.6:  # faces low on the body are false hits
            continue
        if best is None or w * h > best[2] * best[3]:
            best = (x, y, w, h)
    return best, (xs.min(), top, xs.max(), bottom)

def head_guess(im, box):
    """No face found: the head is roughly the top of the silhouette."""
    a = np.array(im.getchannel('A')) > 40
    x0, top, x1, bottom = box
    hgt = bottom - top
    band = a[top:int(top + hgt * 0.22)]
    cols = np.nonzero(band.sum(0) > band.shape[0] * 0.15)[0]
    cx = cols.mean() if len(cols) else (x0 + x1) / 2
    size = hgt * 0.11
    return (cx - size / 2, top + hgt * 0.06, size, size)

for f in sorted(os.listdir(src)):
    m = re.match(r'^full_(.+)_0\.png$', f, re.I)
    if not m:
        continue
    name = m.group(1)
    im = Image.open(os.path.join(src, f)).convert('RGBA')
    adj = dict(adjust.get(name, {}))
    adj.update(adj.get(f'{round(fw)}x{round(fh)}', {}))  # per-frame-size nudges, e.g. "400x232": {"dx": 0.1}
    if 'face' in adj:
        fx, fy, fsz = adj['face']
        sz = fsz * im.width
        face, how = (fx * im.width - sz / 2, fy * im.height - sz / 2, sz, sz), 'set'
    else:
        face, box = find_face(im)
        how = 'face'
        if face is None:
            face, how = head_guess(im, box), 'guess'
    x, y, w, h = face
    # Wide frames show head and shoulders; squarer frames sit a bit tighter on the face.
    # Layout: CROP_LAYOUT="face_x,face_y,heights" puts the face centre at that
    # fraction of the crop, with the crop this many face-heights tall.
    lay = os.environ.get('CROP_LAYOUT')
    if lay:
        ax, ay, k = map(float, lay.split(','))
    else:
        # Wide frames show head and shoulders; squarer frames sit a bit tighter on the face.
        ax, ay, k = 0.5, 0.5, (2.3 if aspect > 2.2 else 2.0)
    crop_h = h * k / adj.get('zoom', 1)
    crop_w = crop_h * aspect
    fcx = x + w / 2 + adj.get('dx', 0) * crop_w
    fcy = y + h * 0.55 + adj.get('dy', 0) * crop_h
    left = fcx - crop_w * ax
    tp = fcy - crop_h * (ay if lay else 0.45 + 0.55 * 0)  # default keeps the old placement
    if not lay:
        left = fcx - crop_w / 2
        tp = fcy - crop_h * 0.45
    canvas = Image.new('RGBA', (int(round(crop_w)), int(round(crop_h))), (0, 0, 0, 0))
    canvas.alpha_composite(im, (int(round(-left)), int(round(-tp))))  # pads with transparency at the edges
    canvas = canvas.resize((OW, OH), Image.LANCZOS)
    # DPI makes the PNG place at the frame size in Affinity (72 dpi doc), even without Fill.
    canvas.save(os.path.join(out, f), optimize=True, dpi=(72 * OW / fw, 72 * OW / fw))
    report[name] = how
print(json.dumps(report))

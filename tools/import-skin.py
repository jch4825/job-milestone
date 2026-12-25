"""화면 부품 그림(버튼판·틀·메모지 등) 가져오기 → assets/ui/*.webp   (npm run skin)

  원본: assets/_src/skin/{시트}.jpg|png  — 이미지 모델로 만든 부품 시트(보라 바탕, 부품끼리 떨어져 있음)
  하는 일: 보라 바탕을 투명하게 → 떨어진 덩어리마다 잘라 → SHEETS 에 적은 차례대로 이름을 붙여 저장
  차례: 위 줄부터, 한 줄 안에서는 왼쪽부터
  끝나면 `npm run assets` 로 목록(assets/images.json)을 고칩니다(npm run skin 이 함께 함).

  python tools/import-skin.py            모두
  python tools/import-skin.py --check    잘린 모양만 보기 → assets/_src/_check/skin_{시트}.png (다 본 뒤 지움)

  그림을 늘려 쓰는 자리(모서리 값)는 css/skin.css 에 있습니다. 시트를 새로 그리면 거기 숫자도 다시 맞춥니다.
"""
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'assets' / '_src' / 'skin'
OUT = ROOT / 'assets' / 'ui'
CHECK = ROOT / 'assets' / '_src' / '_check'

# 시트 → [(이름, 저장할 너비 px, 방식), …]  이름이 None 이면 쓰지 않는 부품(시트에는 있음)
#   방식 'full' 그대로 · 'frame' 가운데 색을 비우고 테두리·그늘·반짝임만(색은 CSS background 가 채움: 빨강·민트·인물 색·차분 모드)
#   '+ring' 을 붙이면 속이 뚫린 테두리만 {이름}_ring 으로 한 장 더(픽셀 매장처럼 속에 다른 그림이 있는 칸)
SHEETS = {
    'skin_frames': [('panel', 1400, 'full'), ('card', 480, 'full+ring'), ('memo', 520, 'full'), ('receipt', 420, 'full')],
    'skin_buttons': [None, None, None, None, None, None, None, ('btn', 640, 'frame')],
    'skin_badges': [('bar', 1600, 'full'), None, None, None, None, None, None, ('disc', 260, 'frame'), ('tag', 640, 'frame')],
    'skin_boards': [('clipboard', 1000, 'full'), ('cork', 1000, 'full'), ('kraft', 700, 'full'), ('note_mint', 700, 'full'), ('note_red', 700, 'full')],
}
QUALITY = {'cork': 78}


def frame(p: np.ndarray) -> np.ndarray:
    """가운데 색을 비움: 바탕색보다 어두운 곳은 검은 그늘, 밝은 곳은 흰 반짝임으로 바꿈 → 어떤 색 위에 얹어도 됨"""
    f = p.astype(np.float32)
    H, W, _ = f.shape
    lum = f[..., :3] @ np.array([.299, .587, .114], np.float32)
    mid = f[H // 2 - 8:H // 2 + 8, W // 2 - 8:W // 2 + 8, :3].reshape(-1, 3).mean(0)
    base = float(mid @ np.array([.299, .587, .114]))
    # 안쪽 면: 가운데에서 시작해 진한 안쪽 선(어두운 갈색)을 만나기 전까지
    lab, _ = ndi.label((lum > base * 0.55) & (f[..., 3] > 250))
    face = lab == lab[H // 2, W // 2]
    # 작은 점만 메움(이름표의 황동 못은 그대로 남김)
    gaps, _ = ndi.label(~face)
    size = np.bincount(gaps.ravel())
    face |= np.isin(gaps, np.flatnonzero(size < 400))
    face = ndi.binary_opening(face, iterations=3)
    t = lum / base
    dark = np.clip(1 - t, 0, 1) * 0.9
    lite = np.clip((lum - base) / max(255 - base, 1), 0, 1)
    out = f.copy()
    out[face, :3] = np.where((t < 1)[face][:, None], 0, 255)
    al = np.where(t < 1, dark, lite)
    al[al < 0.035] = 0
    out[face, 3] = al[face] * 255
    return out.round().clip(0, 255).astype(np.uint8)


def cut(path: Path):
    """시트 한 장 → [(rgba 배열, (x0, y0, x1, y1)), …] 위 줄부터 왼쪽부터"""
    a = np.asarray(Image.open(path).convert('RGB')).astype(np.float32)
    H, W, _ = a.shape
    edge = np.concatenate([a[:12].reshape(-1, 3), a[-12:].reshape(-1, 3), a[:, :12].reshape(-1, 3), a[:, -12:].reshape(-1, 3)])
    bg = np.median(edge, 0)
    d = np.sqrt(((a - bg) ** 2).sum(-1))
    # 부품에는 보라가 없으므로, 어두운 보라(바탕에 그려진 그림자)도 바탕으로 침
    violet = (np.minimum(a[..., 0], a[..., 2]) - a[..., 1] > 34) & (a[..., 2] > a[..., 0] * 1.08)
    solid = (d > 70) & ~violet
    # 바탕과 이어진 곳만 바깥(부품 속의 비슷한 색은 그대로)
    lab, _ = ndi.label(~solid)
    rim = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    outside = np.isin(lab, rim[rim > 0])
    # 부품 속 구멍(클립 고리)으로 비친 바탕: 바탕색과 아주 가까운 덩어리
    holes, _ = ndi.label((d < 60) & ~outside)
    big = np.flatnonzero(np.bincount(holes.ravel()) > 300)
    outside |= ndi.binary_dilation(np.isin(holes, big[big > 0]), iterations=5)
    body = ndi.binary_opening(~outside, iterations=2)
    parts, n = ndi.label(body)
    boxes = []
    for i, s in enumerate(ndi.find_objects(parts), 1):
        if (parts[s] == i).sum() < W * H * 0.0025:
            continue
        boxes.append((i, s[1].start, s[0].start, s[1].stop, s[0].stop))
    # 줄 나누기: 세로 가운데가 앞 줄의 높이 절반 안에 들면 같은 줄
    boxes.sort(key=lambda b: (b[2] + b[4]) / 2)
    rows = []
    for b in boxes:
        cy = (b[2] + b[4]) / 2
        if rows and abs(cy - rows[-1][0]) < (rows[-1][1]) * 0.5:
            rows[-1][2].append(b)
        else:
            rows.append([cy, b[4] - b[2], [b]])
    out = []
    for _, _, row in rows:
        for i, x0, y0, x1, y1 in sorted(row, key=lambda b: b[1]):
            p = 4
            x0, y0, x1, y1 = max(0, x0 - p), max(0, y0 - p), min(W, x1 + p), min(H, y1 + p)
            sub, dd = a[y0:y1, x0:x1], d[y0:y1, x0:x1]
            mine = ndi.binary_dilation(parts[y0:y1, x0:x1] == i, iterations=3)
            inner = ndi.binary_erosion(parts[y0:y1, x0:x1] == i, iterations=3)
            # 가장자리 몇 픽셀만 반투명, 속은 꽉 참
            al = np.where(inner, 1.0, np.clip((dd - 30) / 130, 0, 1) * mine * ~violet[y0:y1, x0:x1])
            k = np.maximum(al, 1e-3)[..., None]
            rgb = np.clip((sub - (1 - al)[..., None] * bg) / k, 0, 255)
            # 가장자리에 남은 보라 기운 빼기: 초록보다 빨강·파랑이 함께 높으면 낮춤
            ring = ~inner
            spill = np.maximum(0, np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1]) * ring
            rgb[..., 0] -= spill * 0.6
            rgb[..., 2] -= spill
            out.append((np.dstack([np.clip(rgb, 0, 255), al * 255]).round().astype(np.uint8), (x0, y0, x1, y1)))
    return out


def ring(p: np.ndarray) -> np.ndarray:
    """속을 뚫어 테두리만 남김: 가운데 종이색과 이어진 밝은 곳을 투명하게"""
    f = p.copy()
    H, W, _ = f.shape
    lum = f[..., :3].astype(np.float32) @ np.array([.299, .587, .114], np.float32)
    lab, _ = ndi.label(lum > lum[H // 2, W // 2] * 0.62)
    hole = ndi.binary_dilation(lab == lab[H // 2, W // 2], iterations=2)
    f[..., 3] = np.where(hole, 0, f[..., 3])
    return f


def one(sheet: str, check: bool) -> tuple[list[str], bool]:
    """시트 한 장 처리 → (알릴 말, 잘 됐는지)"""
    names, say = SHEETS[sheet], []
    src = next((SRC / f'{sheet}{e}' for e in ('.png', '.jpg', '.webp') if (SRC / f'{sheet}{e}').exists()), None)
    if not src:
        return [f'! 원본 없음: assets/_src/skin/{sheet}'], False
    parts = cut(src)
    ok = len(parts) == len(names)
    if not ok:
        return [f'! {sheet}: 부품 {len(parts)}개를 찾음(적은 것은 {len(names)}개). SHEETS 를 확인하세요'], False
    done = []
    for spec, (p, _) in zip(names, parts):
        if not spec:
            continue
        name, width, how = spec
        out = [(name, frame(p) if how == 'frame' else p)]
        if how.endswith('+ring'):
            out.append((f'{name}_ring', ring(p)))
        for nm, arr in out:
            im = Image.fromarray(arr, 'RGBA')
            im = im.convert('RGBa').resize((width, round(im.height * width / im.width)), Image.LANCZOS).convert('RGBA')
            done.append((nm, im))
            if not check:
                dst = OUT / f'{nm}.webp'
                im.save(dst, quality=QUALITY.get(nm, 90), method=4)
                say.append(f'{nm}.webp {im.width}×{im.height} {dst.stat().st_size // 1024}KB')
    if check:
        big = Image.new('RGB', (max(i.width for _, i in done) + 40, sum(i.height + 50 for _, i in done)), (60, 70, 90))
        dr, y = ImageDraw.Draw(big), 0
        for name, im in done:
            big.paste(im, (20, y + 30), im)
            dr.text((20, y + 8), f'{name} {im.size}', fill='white')
            y += im.height + 50
        big.save(CHECK / f'{sheet}.png')
        say.append(f'확인 그림: assets/_src/_check/{sheet}.png')
    return say, True


def main() -> int:
    check = '--check' in sys.argv
    (CHECK if check else OUT).mkdir(parents=True, exist_ok=True)
    good = True
    with ProcessPoolExecutor(max_workers=len(SHEETS)) as ex:  # 시트끼리는 서로 상관없으므로 동시에
        for say, ok in ex.map(one, SHEETS, [check] * len(SHEETS)):
            print(*say, sep='\n')
            good &= ok
    return 0 if good else 1


if __name__ == '__main__':
    sys.exit(main())

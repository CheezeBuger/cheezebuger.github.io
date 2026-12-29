---
publish: true
created: 2026-12-28
modified: 2026-12-28T15:49:36.060Z
published: 2026-12-28
tags:
  - SfM
  - COLMAP
  - Bundle-Adjustment
date: 2026-12-28
---


SfM(Structure from Motion)은 여러 장의 사진에서 **카메라의 위치**와 **물체의 3D 점**을 함께 구하는 방법이다. 이 글은 사진 두 장에서 시작해서, 카메라 36대의 위치를 구하고 다듬는 데까지 아홉 단계로 따라간다. COLMAP의 처리 과정을 기준으로 했다.

```mermaid
flowchart TD
    A["1 두 사진에서 3D 위치 찾기"] --> B["2 특징점 매칭: 틀린 짝이 섞인다"]
    B --> C["3 에피폴라 선: 맞는 짝이 있어야 할 자리"]
    C --> D["4 노멀좌표: 초점거리를 1로 맞춘다"]
    D --> E["5 RANSAC: 맞는 짝까지 버려진다"]
    E --> F["6 렌즈 왜곡을 없앤다"]
    F --> G["7 다시 RANSAC: R, t를 얻는다"]
    G --> H["8 카메라를 한 대씩 늘린다"]
    H --> I["9 Bundle Adjustment로 함께 맞춘다"]
```

## 1 두 사진에서 같은 점을 찾으면 3D 위치가 나온다

사진 한 장만으로는 점이 얼마나 멀리 있는지 알 수 없다. 카메라에서 그 점을 지나는 선, 즉 **레이(ray)** 위의 어디든 될 수 있기 때문이다.

다른 곳에서 찍은 사진이 한 장 더 있으면 레이가 하나 더 생긴다. 두 레이가 만나는 곳이 점의 3D 위치다. 이 계산을 **삼각측량(triangulation)** 이라고 한다.

아래에서 두 사진의 점을 같은 지점으로 끌어 보자.

```interactive
<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>1. 사진 두 장으로 3D 위치 찾기</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #ffffff; --text: #1d2733; --sub: #566373; --line: #c9d1da;
    --one: #d9480f; --two: #7a2fbf; --good: #1f7a44;
    --sky: #d6e8f7; --ground: #dcd6c4;
    --wallA: #f0dfc4; --wallB: #d3b98f; --roof: #a63d2f; --window: #4a6f94; --door: #6b4a2e;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #171b21; --text: #e6eaf0; --sub: #a3afbd; --line: #47525f;
      --one: #ff9457; --two: #c79bff; --good: #6fd197;
      --sky: #26405a; --ground: #4a4536;
      --wallA: #87775d; --wallB: #665842; --roof: #d06a58; --window: #1f3448; --door: #3d2a1a;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0 auto; padding: 20px 16px; max-width: 960px;
    background: var(--bg); color: var(--text);
    font: 16px/1.65 system-ui, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif;
    word-break: keep-all;
  }
  h2 { font-size: 1.3rem; margin: 0 0 4px; }
  h3 { font-size: 1rem; margin: 0 0 4px; }
  p { margin: 0 0 12px; max-width: 65ch; }
  figure { margin: 0; min-width: 0; }
  figcaption { font-size: .875rem; color: var(--sub); margin-top: 4px; }
  svg { display: block; width: 100%; height: auto; border: 1px solid var(--line); user-select: none; }
  svg text { fill: var(--text); font-size: 16px; }
  .photos { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; max-width: 700px; }
  .photos svg { cursor: crosshair; touch-action: none; }
  .one { color: var(--one); } .two { color: var(--two); }
  #result { margin: 16px 0; min-height: 5em; font-variant-numeric: tabular-nums; }
  #result .good { color: var(--good); }
  #space { cursor: grab; touch-action: pan-y; }
  @media (max-width: 640px) {
    .photos { gap: 8px; }
    svg text { font-size: 26px; }
  }
</style>
</head>
<body>

<h2>1. 사진 두 장으로 3D 위치 찾기</h2>
<p>사진 한 장만으로는 점이 얼마나 멀리 있는지 알 수 없습니다. 같은 지점을 다른 곳에서 찍은 사진이 한 장 더 있으면, 각 카메라에서 그 점을 향해 그은 두 선이 만나는 곳이 3D 위치입니다.</p>
<p><b>두 사진에서 같은 지점이라고 생각하는 곳으로 점을 끌어 보세요.</b></p>

<div class="photos">
  <figure>
    <h3 class="one">사진 1</h3>
    <svg id="photo1" viewBox="0 0 300 300" role="img" aria-label="왼쪽 카메라로 찍은 건물"></svg>
  </figure>
  <figure>
    <h3 class="two">사진 2</h3>
    <svg id="photo2" viewBox="0 0 300 300" role="img" aria-label="오른쪽 카메라로 찍은 건물"></svg>
  </figure>
</div>

<div id="result" aria-live="polite"></div>

<figure>
  <svg id="space" viewBox="0 0 640 430" role="img" aria-label="두 카메라에서 그은 선이 만나는 모습을 3차원으로 본 그림"></svg>
  <figcaption>끌어서 돌려 볼 수 있습니다. 여기서는 두 카메라의 위치와 방향을 이미 안다고 가정합니다. SfM은 이것까지 함께 구합니다.</figcaption>
</figure>

<script>
const $ = id => document.getElementById(id);

// 벡터 계산. 좌표 단위는 m이고 X는 오른쪽, Y는 아래, Z는 앞쪽이다.
const add = (a, b, s = 1) => a.map((v, i) => v + b[i] * s);
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const len = a => Math.hypot(...a);
const unit = a => a.map(v => v / len(a));

// ----- 건물: 45도 돌아간 상자 -----
const CENTER = [0, 0, 12], HALF = 2.5, TALL = 3.2, C45 = Math.SQRT1_2;
const A = [C45, 0, C45], B = [-C45, 0, C45];     // 상자의 가로 두 방향
const wall = (normal, along, color, parts) => ({ normal, color, parts,
  at: (s, y) => add(add(CENTER, normal, HALF), along, s).map((v, i) => i === 1 ? y : v) });

const windowsA = [], windowsB = [];
for (let row = 0; row < 4; row++) {
  const y = -2.5 + row * 1.4;
  for (const s of [-1.9, -0.5, 0.9]) windowsA.push([s, y, s + 1, y + 0.9, "--window"]);
  if (row < 3) for (const s of [-1.9, 0.5]) windowsB.push([s, y, s + 1.4, y + 0.9, "--window"]);
}
windowsB.push([-0.6, 1.5, 0.6, TALL, "--door"]);
const band = [-HALF, -TALL, HALF, -TALL + 0.4, "--roof"];
const walls = [
  wall(A.map(v => -v), B, "--wallA", [band, ...windowsA]),   // 왼쪽 앞면
  wall(B.map(v => -v), A, "--wallB", [band, ...windowsB]),   // 오른쪽 앞면
  wall(A, B, "--wallB", [band]),
  wall(B, A, "--wallA", [band]),
];

const polygon = (pts, color) =>
  `<path d="M${pts.map(p => p.map(v => v.toFixed(1)).join(" ")).join("L")}Z" fill="var(${color})"/>`;
const drawWall = (w, view) => [[-HALF, -TALL, HALF, TALL, w.color], ...w.parts]
  .map(([s1, y1, s2, y2, color]) => polygon([[s1, y1], [s2, y1], [s2, y2], [s1, y2]].map(q => view(w.at(...q))), color)).join("");

// ----- 카메라 두 대: 모두 건물 중심을 바라본다 -----
const F = 340, MID = 150;          // 초점거리와 주점 (픽셀)
function camera(pos) {
  const front = unit(add(CENTER, pos, -1)), right = [front[2], 0, -front[0]];
  return {
    pos,
    toPixel(p) {
      const d = add(p, pos, -1), z = dot(d, front);
      return [MID + F * dot(d, right) / z, MID + F * d[1] / z];
    },
    // 픽셀이 가리키는 방향. 깊이 1인 평면 위의 위치와 같다.
    toRay: ([u, v]) => add(add(front, right, (u - MID) / F), [0, 1, 0], (v - MID) / F),
  };
}
const cams = [camera([-2.8, 0, 0]), camera([2.8, 0, 0])];

const start = cams[0].toPixel(walls[0].at(-0.5, -1.1));
const points = [start, [215, 200]];      // 두 사진에서 고른 픽셀

const photoBase = cam => `
  <rect width="300" height="150" fill="var(--sky)"/><rect y="150" width="300" height="150" fill="var(--ground)"/>
  ${drawWall(walls[0], cam.toPixel)}${drawWall(walls[1], cam.toPixel)}`;
const photoBases = cams.map(photoBase);
const COLORS = ["var(--one)", "var(--two)"];
// 사진은 한 번만 그리고, 끌 때는 표시(marker)만 옮긴다.
const markers = COLORS.map((color, i) => {
  const svg = $("photo" + (i + 1));
  svg.innerHTML = `${photoBases[i]}<g pointer-events="none">
    <circle r="11" fill="none" stroke="var(--bg)" stroke-width="6"/>
    <circle r="11" fill="none" stroke="${color}" stroke-width="3"/>
    <circle r="2.5" fill="${color}" stroke="var(--bg)"/></g>`;
  return svg.lastElementChild;
});

// 사진 1의 점이 실제로 가리키는 건물 위의 위치 (정답 확인용)
function hitBuilding(pos, ray) {
  for (const w of walls.slice(0, 2)) {
    const t = dot(add(w.at(0, 0), pos, -1), w.normal) / dot(ray, w.normal);
    const p = add(pos, ray, t), off = add(p, w.at(0, 0), -1);
    if (Math.hypot(off[0], off[2]) <= HALF && Math.abs(p[1]) <= TALL) return p;
  }
  return null;
}

// 삼각측량: 두 선이 가장 가까워지는 위치를 각각 구한다.
function closest(p1, d1, p2, d2) {
  const w = add(p1, p2, -1), a = dot(d1, d1), b = dot(d1, d2), c = dot(d2, d2), d = dot(d1, w), e = dot(d2, w);
  const det = a * c - b * b;
  const t1 = (b * e - c * d) / det, t2 = (a * e - b * d) / det;
  return det > 1e-9 && t1 > 0 && t2 > 0 && t1 < 40 && t2 < 40 ? [add(p1, d1, t1), add(p2, d2, t2)] : null;
}

// ----- 3D 장면 -----
let yaw = 0.6, pitch = 0.5;
function project([X, Y, Z]) {
  Z -= 7;
  const x = X * Math.cos(yaw) + Z * Math.sin(yaw), z = Z * Math.cos(yaw) - X * Math.sin(yaw);
  return [320 + 30 * x, 215 + 30 * (Y * Math.cos(pitch) - z * Math.sin(pitch))];
}

function draw() {
  const rays = cams.map((cam, i) => cam.toRay(points[i]));
  const near = closest(cams[0].pos, rays[0], cams[1].pos, rays[1]);
  const truth = hitBuilding(cams[0].pos, rays[0]);
  const found = near && add(near[0], near[1]).map(v => v / 2);
  const gap = near && len(add(near[0], near[1], -1));
  const error = found && truth && len(add(found, truth, -1));
  const correct = Boolean(error !== null && truth && error < 0.4 && gap < 0.2);

  markers.forEach((m, i) => m.setAttribute("transform", `translate(${points[i].join(" ")})`));

  // 3D: 건물 → 카메라와 선 순서로 그린다.
  const look = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  const top = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => project(add(add([0, -TALL, 12], A, a * HALF), B, b * HALF)));
  let svg = walls.filter(w => dot(w.normal, look) < 0).map(w => drawWall(w, project)).join("");
  if (look[1] > 0) svg += polygon(top, "--roof");

  const seg = (a, b, attr) => `<path d="M${project(a).join(" ")}L${project(b).join(" ")}" fill="none" ${attr}/>`;
  cams.forEach((cam, i) => {
    // 카메라 앞에 작은 사진을 세운다.
    const corner = uv => add(cam.pos, cam.toRay(uv), 2);
    const [o, r, b, br] = [[0, 0], [300, 0], [0, 300], [300, 300]].map(uv => project(corner(uv)));
    const m = [(r[0] - o[0]) / 300, (r[1] - o[1]) / 300, (b[0] - o[0]) / 300, (b[1] - o[1]) / 300, o[0], o[1]];
    svg += `<g transform="matrix(${m.join(" ")})">${photoBases[i]}</g>`;
    svg += `<path d="M${[o, r, br, b].map(q => q.join(" ")).join("L")}Z" fill="none" stroke="${COLORS[i]}" stroke-width="2"/>`;
    for (const uv of [[0, 0], [300, 0], [0, 300], [300, 300]]) svg += seg(cam.pos, corner(uv), `stroke="${COLORS[i]}" stroke-width="1"`);
  });
  cams.forEach((cam, i) => {
    const end = near ? near[i] : add(cam.pos, rays[i], 16), c = project(cam.pos);
    svg += seg(cam.pos, end, `stroke="${COLORS[i]}" stroke-width="3"`);
    svg += seg(end, add(end, rays[i], 3), `stroke="${COLORS[i]}" stroke-width="2" stroke-dasharray="4 4"`);
    svg += `<circle cx="${c[0]}" cy="${c[1]}" r="5" fill="${COLORS[i]}"/><text x="${c[0]}" y="${c[1] + 28}" text-anchor="middle">카메라 ${i + 1}</text>`;
  });
  if (near) {
    const q = project(found);
    svg += seg(near[0], near[1], 'stroke="var(--text)" stroke-width="2"');
    svg += `<circle cx="${q[0]}" cy="${q[1]}" r="7" fill="${correct ? "var(--good)" : "var(--text)"}" stroke="var(--bg)" stroke-width="2"/>`;
  }
  $("space").innerHTML = svg;

  // 결과 설명
  let title, detail;
  if (!truth) [title, detail] = ["사진 1의 점이 건물 밖에 있습니다.", "건물 위로 옮겨 주세요."];
  else if (!near) [title, detail] = ["두 선이 카메라 앞에서 만나지 않습니다.", "두 점이 서로 다른 지점을 가리킵니다."];
  else if (correct) [title, detail] = ["같은 지점을 찾았습니다. 두 선이 건물 위에서 만납니다.", "이렇게 3D 위치를 구하는 것이 삼각측량입니다."];
  else if (gap < 0.2) [title, detail] = ["두 선은 만나지만, 건물의 실제 위치가 아닙니다.", "서로 다른 지점을 짝지으면 엉뚱한 3D 점이 생깁니다."];
  else [title, detail] = ["아직 같은 지점이 아닙니다. 두 선이 서로 비껴갑니다.", "사진 2에서 사진 1과 같은 지점을 찾아 보세요."];
  const numbers = near && truth
    ? `<br>찾은 3D 위치 (X, Y, Z) = (${found.map(v => v.toFixed(1).replace("-", "−")).join(", ")})m, 두 선 사이의 거리 = ${gap.toFixed(2)}m` : "";
  $("result").innerHTML = `<b class="${correct ? "good" : ""}">${title}</b><br>${detail}${numbers}`;
}

// 사진의 점을 끌어서 옮긴다.
[0, 1].forEach(i => {
  const svg = $("photo" + (i + 1));
  const move = e => {
    const box = svg.getBoundingClientRect();
    points[i] = [(e.clientX - box.left) / box.width * 300, (e.clientY - box.top) / box.height * 300]
      .map(v => Math.max(0, Math.min(300, v)));
    draw();
  };
  svg.addEventListener("pointerdown", e => { svg.setPointerCapture(e.pointerId); move(e); });
  for (const type of ["pointermove", "pointerup"])
    svg.addEventListener(type, e => { if (svg.hasPointerCapture(e.pointerId)) move(e); });
});

// 3D 장면을 끌어서 돌린다.
$("space").addEventListener("pointerdown", e => $("space").setPointerCapture(e.pointerId));
$("space").addEventListener("pointermove", e => {
  if (!$("space").hasPointerCapture(e.pointerId)) return;
  yaw = Math.max(-1.2, Math.min(1.2, yaw + e.movementX * 0.008));
  pitch = Math.max(0, Math.min(1, pitch + e.movementY * 0.008));
  draw();
});

draw();
</script>
</body>
</html>
```

여기서는 두 카메라의 위치를 이미 안다고 했다. 실제로는 카메라의 위치도 모른다. 카메라의 위치를 알아내려면 먼저 두 사진에서 같은 점을 많이 찾아야 한다.

## 2 자동으로 짝을 지으면 틀린 짝이 섞인다

점이 수천 개면 손으로 찾을 수 없다. 그래서 SIFT 같은 방법을 쓴다.

1. 모서리처럼 눈에 띄는 점(**특징점**)을 찾는다.
2. 점 주변의 생김새를 숫자로 적어 둔다.
3. 두 사진에서 이 숫자가 가장 비슷한 점끼리 짝을 짓는다(**매칭**).

문제는 **생김새만** 비교한다는 점이다. 건물의 창문은 모두 비슷하게 생겨서, 옆 창문을 같은 점으로 착각하기 쉽다.

```interactive
<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>2. 특징점 매칭</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #ffffff; --text: #1d2733; --sub: #566373; --line: #c9d1da; --accent: #1864ab;
    --good: #12803f; --lost: #d6221f; --halo: #ffffff;
    --sky: #d6e8f7; --ground: #dcd6c4; --tile: #bdb59f;
    --wallA: #f0dfc4; --wallB: #d3b98f; --roof: #a63d2f; --window: #4a6f94; --door: #6b4a2e;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #171b21; --text: #e6eaf0; --sub: #a3afbd; --line: #47525f; --accent: #74b6f2;
      --good: #6fe09a; --lost: #ff8078; --halo: #10141a;
      --sky: #26405a; --ground: #4a4536; --tile: #676048;
      --wallA: #87775d; --wallB: #665842; --roof: #d06a58; --window: #1f3448; --door: #3d2a1a;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0 auto; padding: 20px 16px; max-width: 960px;
    background: var(--bg); color: var(--text);
    font: 16px/1.65 system-ui, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif;
    word-break: keep-all;
  }
  h2 { font-size: 1.3rem; margin: 0 0 4px; }
  h3 { font-size: 1rem; margin: 0 0 4px; }
  p { margin: 0 0 12px; max-width: 65ch; }
  figure { margin: 0; min-width: 0; }
  .note { font-size: .875rem; color: var(--sub); margin-top: 12px; }
  .modes { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 16px; }
  .modes button {
    font: inherit; font-weight: 600; padding: 6px 16px; border-radius: 6px; cursor: pointer;
    border: 1px solid var(--accent); background: transparent; color: var(--accent);
  }
  .modes button[aria-pressed="true"] { background: var(--accent); color: var(--bg); }
  svg { display: block; width: 100%; height: auto; }
  #pair { border: 1px solid var(--line); }
  #text { min-height: 5em; margin: 12px 0 0; }
  @media (max-width: 480px) { #text { min-height: 8.3em; } }
</style>
</head>
<body>

<h2>2. 특징점 매칭: 틀린 짝이 섞인다</h2>
<p>SIFT 같은 방법은 모서리처럼 눈에 띄는 점을 찾고, <b>점 주변의 생김새</b>가 비슷한 점끼리 짝을 짓습니다. 버튼을 차례로 눌러 보세요.</p>

<div class="modes">
  <button type="button">① 특징점 찾기</button>
  <button type="button">② 짝짓기</button>
  <button type="button">③ 틀린 짝 보기</button>
</div>

<svg id="pair" viewBox="0 0 732 270" role="img" aria-label="두 사진의 특징점과 짝을 이은 선"></svg>
<p id="text" aria-live="polite"></p>
<p class="note">짝은 설명을 위해 만든 것입니다(맞는 짝 60개, 틀린 짝 20개). 실제 SIFT는 사진 한 장에서 보통 수천 개의 점을 찾습니다.</p>

<script>
const $ = id => document.getElementById(id);
const K1 = -0.25, F = 1500;                // 왜곡 계수, 초점거리(픽셀)
const VIEW = 300;                          // 화면에서 노멀좌표 1의 크기 (실제 사진의 1/5)

// 늘 같은 결과가 나오도록 씨앗을 고정한 난수
let seed = 7;
const random = () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ----- 벡터와 행렬 -----
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const n = Math.hypot(...a); return a.map(v => v / n); };
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mulV = (M, v) => M.map(r => dot(r, v));

// ----- 장면: 첫 자료와 같은 45도 돌아간 건물과 바닥, 카메라 두 대 -----
const CENTER = [0, 0, 11.3], HALF = 2.5, TALL = 3.2, C45 = Math.SQRT1_2;
const add = (a, b, s = 1) => a.map((v, i) => v + b[i] * s);
const A = [C45, 0, C45], B = [-C45, 0, C45];     // 상자의 가로 두 방향
const wall = (normal, side, color, parts) => ({ normal, color, parts,
  at: (s, y) => add(add(CENTER, normal, HALF), side, s).map((v, i) => i === 1 ? y : v) });
const windowsA = [], windowsB = [];
for (let row = 0; row < 4; row++) {
  const y = -2.5 + row * 1.4;
  for (const s of [-1.9, -0.5, 0.9]) windowsA.push([s, y, s + 1, y + 0.9, "--window"]);
  if (row < 3) for (const s of [-1.9, 0.5]) windowsB.push([s, y, s + 1.4, y + 0.9, "--window"]);
}
const door = [-0.6, 1.5, 0.6, TALL, "--door"], band = [-HALF, -TALL, HALF, -TALL + 0.4, "--roof"];
const walls = [
  wall(A.map(v => -v), B, "--wallA", [band, ...windowsA]),         // 왼쪽 앞면
  wall(B.map(v => -v), A, "--wallB", [band, ...windowsB, door]),   // 오른쪽 앞면
  wall(A, B, "--wallB", [band]),
  wall(B, A, "--wallA", [band]),
];
const box = ([s1, y1, s2, y2]) => [[s1, y1], [s2, y1], [s2, y2], [s1, y2]];

const makeCamera = x => {
  const pos = [x, 0, 0], front = unit(sub(CENTER, pos));
  return { pos, R: [[front[2], 0, -front[0]], [0, 1, 0], front] };
};
const cams = [makeCamera(-2.8), makeCamera(2.8)];
const normal = (cam, p) => { const q = mulV(cam.R, sub(p, cam.pos)); return [q[0] / q[2], q[1] / q[2]]; };

const tiles = [];
for (let x = -7; x <= 7; x++) for (let z = 7; z <= 13; z++) if (z < CENTER[2] - HALF / C45 - 0.3 + Math.abs(x)) tiles.push([x, z]);

// ----- 렌즈 왜곡 -----
const distort = ([x, y], k = K1) => { const d = 1 + k * (x * x + y * y); return [x * d, y * d]; };

// ----- 짝 만들기: 맞는 짝 60개 + 틀린 짝 20개 -----
const inside = ([x, y]) => Math.abs(x) < 0.58 && Math.abs(y) < 0.43;
const visible = p => cams.every(c => inside(normal(c, p)));
const seenBy = (cam, p) => distort(normal(cam, p)).map(v => v + gauss() * 0.5 / F);   // 위치 오차 0.5픽셀
// 틀린 짝: 똑같이 생긴 다른 창문의 같은 모서리와 짝지어진다.
const others = [], rest = [];
[[walls[0], windowsA, 3], [walls[1], windowsB, 2]].forEach(([w, list, wrong]) => [0, 1, 2, 3].forEach(corner => {
  const same = shuffle(list.map(q => w.at(...box(q)[corner])).filter(visible));
  const group = same.splice(0, wrong);
  group.forEach((p, i) => others.push([p, group[(i + 1) % group.length]]));
  rest.push(...same);
}));
rest.push(...box(door).slice(0, 2).map(q => walls[1].at(...q)), ...tiles.map(([x, z]) => [x, TALL, z]).filter(visible));
const matches = shuffle(rest).slice(0, 60).map(p => ({ right: true, raw: [seenBy(cams[0], p), seenBy(cams[1], p)] }));
others.forEach(([p, q]) => matches.push({ right: false, raw: [seenBy(cams[0], p), seenBy(cams[1], q)] }));

// ----- 화면 -----
const toView = ([x, y]) => [180 + VIEW * x, 135 + VIEW * y];
function scenery(cam, k) {
  const path = (pts, close) => {      // 3D 꼭짓점을 잇는 선을 잘게 나눠 휘어지게 그린다
    const out = [], n = pts.length;
    for (let i = 0; i < (close ? n : n - 1); i++) for (let s = 0; s < 12; s++)
      out.push(pts[i].map((v, j) => v + (pts[(i + 1) % n][j] - v) * s / 12));
    if (!close) out.push(pts[n - 1]);
    return "M" + out.map(p => toView(distort(normal(cam, p), k)).map(v => v.toFixed(1)).join(" ")).join("L") + (close ? "Z" : "");
  };
  const face = w => [[-HALF, -TALL, HALF, TALL, w.color], ...w.parts].map(q =>
    `<path d="${path(box(q).map(v => w.at(...v)), true)}" fill="var(${q[4]})"/>`).join("");
  const near = ([x, z]) => Math.hypot(...normal(cam, [x, TALL, z])) < 1;
  const has = (x, z) => tiles.some(t => t[0] === x && t[1] === z);
  let lines = "";
  for (const [x, z] of tiles) for (const [a, b] of [[x + 1, z], [x, z + 1]])
    if (has(a, b) && near([x, z]) && near([a, b])) lines += path([[x, TALL, z], [a, TALL, b]], false);
  return `<rect width="360" height="135" fill="var(--sky)"/><rect y="135" width="360" height="135" fill="var(--ground)"/>
    <path d="${lines}" fill="none" stroke="var(--tile)"/>
    ${face(walls[0])}${face(walls[1])}`;
}
const scene = cams.map((c, i) => `<svg x="${i * 372}" width="360" height="270" viewBox="0 0 360 270">${scenery(c, K1)}</svg>`).join("");
const at = (m, side) => { const [x, y] = toView(m.raw[side]); return [x + side * 372, y]; };

const TEXT = [
  "두 사진에서 창문과 문의 모서리처럼 눈에 띄는 점을 80개씩 찾았습니다. 아직 어느 점이 어느 점과 같은지는 모릅니다.",
  "생김새가 가장 비슷한 점끼리 이었습니다. 사진만 봐서는 어떤 선이 틀렸는지 알기 어렵습니다.",
  "빨간 점선 <b>20개는 틀린 짝</b>입니다. 창문이 모두 똑같이 생겨서 다른 창문의 모서리와 이어졌습니다. 생김새만으로는 구별할 수 없으니, <b>위치 관계</b>를 따져서 걸러야 합니다.",
];
const buttons = [...document.querySelectorAll("button")];
function draw(step) {
  let lines = "", dots = "";
  matches.forEach(m => {
    const [a, b] = [at(m, 0), at(m, 1)], bad = step === 2 && !m.right;
    const color = bad ? "var(--lost)" : "var(--good)", faint = step === 2 && m.right ? ' opacity=".3"' : "";
    if (step > 0) lines += `<path d="M${a.join(" ")}L${b.join(" ")}" stroke="${color}" stroke-width="${bad ? 2 : 1.2}"${bad ? ' stroke-dasharray="6 3"' : ""}${faint}/>`;
    for (const [x, y] of [a, b]) dots += `<circle cx="${x}" cy="${y}" r="3.2" fill="${color}" stroke="var(--halo)"${faint}/>`;
  });
  $("pair").innerHTML = scene + lines + dots;
  $("text").innerHTML = TEXT[step];
  buttons.forEach((b, i) => b.setAttribute("aria-pressed", i === step));
}
buttons.forEach((b, i) => b.addEventListener("click", () => draw(i)));
draw(0);
</script>
</body>
</html>
```

이런 틀린 짝을 **아웃라이어(outlier)** 라고 한다. 생김새로는 더 구별할 수 없으니, 다른 기준이 필요하다. 그 기준이 두 카메라의 **위치 관계**다.

## 3 맞는 짝은 에피폴라 선 위에 있다

사진 1에서 점 하나를 고르면 카메라 1에서 나가는 레이가 하나 생긴다. 깊이를 모르니 물체가 레이의 어디에 있는지는 알 수 없다. 하지만 **그 레이 위에 있다는 것**은 안다.

이 레이를 사진 2에 투영하면 선이 하나 그려진다. 이것이 **에피폴라 선(epipolar line)** 이다. 맞는 짝이라면 사진 2의 점은 반드시 이 선 위에 있다.

아래에서 사진 1의 점을 누르고 깊이를 바꿔 보자. 사진 2의 점이 파란 선을 따라 움직인다.

```interactive
<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>3. 에피폴라 선</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #ffffff; --text: #1d2733; --sub: #566373; --line: #c9d1da; --accent: #1864ab;
    --good: #12803f; --ray: #c2410c; --halo: #ffffff;
    --sky: #d6e8f7; --ground: #dcd6c4; --tile: #bdb59f;
    --wallA: #f0dfc4; --wallB: #d3b98f; --roof: #a63d2f; --window: #4a6f94; --door: #6b4a2e;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #171b21; --text: #e6eaf0; --sub: #a3afbd; --line: #47525f; --accent: #74b6f2;
      --good: #6fe09a; --ray: #ffa94d; --halo: #10141a;
      --sky: #26405a; --ground: #4a4536; --tile: #676048;
      --wallA: #87775d; --wallB: #665842; --roof: #d06a58; --window: #1f3448; --door: #3d2a1a;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0 auto; padding: 20px 16px; max-width: 960px;
    background: var(--bg); color: var(--text);
    font: 16px/1.65 system-ui, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif;
    word-break: keep-all;
  }
  h2 { font-size: 1.3rem; margin: 0 0 4px; }
  h3 { font-size: 1rem; margin: 0 0 4px; }
  p { margin: 0 0 12px; max-width: 65ch; }
  figure { margin: 0; min-width: 0; }
  .note { font-size: .875rem; color: var(--sub); }
  .photos { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  svg { display: block; width: 100%; height: auto; }
  .photos svg { border: 1px solid var(--line); }
  #photo1 { cursor: pointer; }
  #space { border: 1px solid var(--line); cursor: grab; touch-action: pan-y; user-select: none; }
  #space text { fill: var(--text); font-size: 15px; paint-order: stroke; stroke: var(--halo); stroke-width: 4px; }
  label { display: flex; justify-content: space-between; font-weight: 600; margin-top: 12px; }
  input { width: 100%; height: 32px; margin: 0; accent-color: var(--accent); }
  #text { min-height: 5em; margin-top: 4px; }
  @media (max-width: 640px) {
    .photos { grid-template-columns: 1fr; }
    #space text { font-size: 26px; }
    #text { min-height: 8.3em; }
  }
</style>
</head>
<body>

<h2>3. 에피폴라 선: 맞는 짝이 있어야 할 자리</h2>
<p>사진 1의 점 하나로는 <b>깊이</b>를 모릅니다. 그래도 물체는 카메라 1에서 그 점을 지나는 <b>레이</b> 위에 있습니다. 이 레이를 사진 2에 투영한 것이 파란 <b>에피폴라 선</b>입니다. 사진 1의 점을 누르고, 슬라이더로 깊이를 바꿔 보세요.</p>

<div class="photos">
  <figure><h3>사진 1 (눌러 보세요)</h3><svg id="photo1" viewBox="0 0 360 270" role="img" aria-label="점을 고르는 사진 1"></svg></figure>
  <figure><h3>사진 2</h3><svg id="photo2" viewBox="0 0 360 270" role="img" aria-label="에피폴라 선이 그려진 사진 2"></svg></figure>
</div>

<label for="depth"><span>레이 위의 깊이</span><span id="depthOut"></span></label>
<input id="depth" type="range" min="4" max="16" step="0.05" value="6">
<p id="text" aria-live="polite"></p>

<figure>
  <h3>3차원에서 본 모습</h3>
  <svg id="space" viewBox="0 20 720 380" role="img" aria-label="카메라 1의 레이와 에피폴라 평면을 3차원으로 본 그림"></svg>
  <p class="note" style="margin-top:6px">파란 면은 두 카메라와 레이가 놓인 에피폴라 평면이고, 이 면이 사진과 만나는 선이 에피폴라 선입니다. 끌어서 돌려 볼 수 있습니다. 여기서는 카메라의 위치를 이미 알고, 렌즈 왜곡이 없다고 가정합니다.</p>
</figure>

<script>
const $ = id => document.getElementById(id);
const VIEW = 300;                          // 화면에서 노멀좌표 1의 크기 (실제 사진의 1/5)

// ----- 벡터와 행렬 -----
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const n = Math.hypot(...a); return a.map(v => v / n); };
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mulV = (M, v) => M.map(r => dot(r, v));
const T = M => M[0].map((_, j) => M.map(r => r[j]));
const mul = (M, N) => { const Nt = T(N); return M.map(r => Nt.map(c => dot(r, c))); };

// ----- 장면: 첫 자료와 같은 45도 돌아간 건물과 바닥, 카메라 두 대 -----
const CENTER = [0, 0, 11.3], HALF = 2.5, TALL = 3.2, C45 = Math.SQRT1_2;
const add = (a, b, s = 1) => a.map((v, i) => v + b[i] * s);
const A = [C45, 0, C45], B = [-C45, 0, C45];     // 상자의 가로 두 방향
const wall = (normal, side, color, parts) => ({ normal, color, parts,
  at: (s, y) => add(add(CENTER, normal, HALF), side, s).map((v, i) => i === 1 ? y : v) });
const windowsA = [], windowsB = [];
for (let row = 0; row < 4; row++) {
  const y = -2.5 + row * 1.4;
  for (const s of [-1.9, -0.5, 0.9]) windowsA.push([s, y, s + 1, y + 0.9, "--window"]);
  if (row < 3) for (const s of [-1.9, 0.5]) windowsB.push([s, y, s + 1.4, y + 0.9, "--window"]);
}
const door = [-0.6, 1.5, 0.6, TALL, "--door"], band = [-HALF, -TALL, HALF, -TALL + 0.4, "--roof"];
const walls = [
  wall(A.map(v => -v), B, "--wallA", [band, ...windowsA]),         // 왼쪽 앞면
  wall(B.map(v => -v), A, "--wallB", [band, ...windowsB, door]),   // 오른쪽 앞면
  wall(A, B, "--wallB", [band]),
  wall(B, A, "--wallA", [band]),
];
const roof = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => add(add([0, -TALL, CENTER[2]], A, a * HALF), B, b * HALF));
const box = ([s1, y1, s2, y2]) => [[s1, y1], [s2, y1], [s2, y2], [s1, y2]];

const makeCamera = x => {
  const pos = [x, 0, 0], front = unit(sub(CENTER, pos));
  return { pos, R: [[front[2], 0, -front[0]], [0, 1, 0], front] };
};
const cams = [makeCamera(-2.8), makeCamera(2.8)];
const normal = (cam, p) => { const q = mulV(cam.R, sub(p, cam.pos)); return [q[0] / q[2], q[1] / q[2]]; };

const tiles = [];
for (let x = -7; x <= 7; x++) for (let z = 7; z <= 13; z++) if (z < CENTER[2] - HALF / C45 - 0.3 + Math.abs(x)) tiles.push([x, z]);

// ----- 화면 -----
const toView = ([x, y]) => [180 + VIEW * x, 135 + VIEW * y];
function scenery(cam) {
  const path = (pts, close) => {
    return "M" + pts.map(p => toView(normal(cam, p)).map(v => v.toFixed(1)).join(" ")).join("L") + (close ? "Z" : "");
  };
  const face = w => [[-HALF, -TALL, HALF, TALL, w.color], ...w.parts].map(q =>
    `<path d="${path(box(q).map(v => w.at(...v)), true)}" fill="var(${q[4]})"/>`).join("");
  const near = ([x, z]) => Math.hypot(...normal(cam, [x, TALL, z])) < 1;
  const has = (x, z) => tiles.some(t => t[0] === x && t[1] === z);
  let lines = "";
  for (const [x, z] of tiles) for (const [a, b] of [[x + 1, z], [x, z + 1]])
    if (has(a, b) && near([x, z]) && near([a, b])) lines += path([[x, TALL, z], [a, TALL, b]], false);
  return `<rect width="360" height="135" fill="var(--sky)"/><rect y="135" width="360" height="135" fill="var(--ground)"/>
    <path d="${lines}" fill="none" stroke="var(--tile)"/>
    ${face(walls[0])}${face(walls[1])}`;
}
const backgrounds = cams.map(scenery);

// E = [t]× R. 사진 1의 노멀좌표를 사진 2의 에피폴라 선으로 바꾼다.
const R = mul(cams[1].R, T(cams[0].R)), t = mulV(cams[1].R, sub(cams[0].pos, cams[1].pos));
const E = T(T(R).map(column => cross(t, column)));
const rayOf = (k, [x, y]) => mulV(T(cams[k].R), [x, y, 1]);

// 레이가 건물에 처음 닿는 깊이
function hitDepth(ray) {
  for (const w of walls.slice(0, 2)) {
    const depth = dot(sub(w.at(0, 0), cams[0].pos), w.normal) / dot(ray, w.normal);
    const p = add(cams[0].pos, ray, depth), off = sub(p, w.at(0, 0));
    if (Math.hypot(off[0], off[2]) <= HALF && Math.abs(p[1]) <= TALL) return depth;
  }
  return null;
}
// 직선 a x + b y + c = 0을 사진 끝까지 그릴 두 점
const ends = ([a, b, c]) => Math.abs(b) > Math.abs(a) ? [-1, 1].map(x => [x, -(a * x + c) / b]) : [-1, 1].map(y => [-(b * y + c) / a, y]);
const lineIn = (l, attr) => `<path d="M${ends(l).map(p => toView(p).join(" ")).join("L")}" fill="none" ${attr}/>`;

// ----- 3D 장면 -----
let yaw = 0.8, pitch = 0.4;
const center = [0, 0, 6.5], zoom = 34;
function project(p) {
  const [X, Y, Z] = sub(p, center);
  const x = X * Math.cos(yaw) + Z * Math.sin(yaw), z = Z * Math.cos(yaw) - X * Math.sin(yaw);
  return [360 + zoom * x, 220 + zoom * (Y * Math.cos(pitch) - z * Math.sin(pitch))];
}
const shape = pts => "M" + pts.map(p => project(p).map(v => v.toFixed(1)).join(" ")).join("L");
function drawBuilding() {               // 보이는 벽만 흐리게 그린다
  const look = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  const faces = walls.filter(w => dot(w.normal, look) < 0).map(w => [[-HALF, -TALL, HALF, TALL, w.color], ...w.parts].map(q =>
    `<path d="${shape(box(q).map(v => w.at(...v)))}Z" fill="var(${q[4]})"/>`).join("")).join("");
  return `<g opacity=".55">${faces}<path d="${shape(roof)}Z" fill="var(--roof)"/></g>`;
}
const DEPTH = 1.9;                 // 카메라 앞에 사진을 세우는 거리

let picked = normal(cams[0], walls[1].at(-0.5, -1.1));   // 사진 1에서 고른 점(노멀좌표)

function draw() {
  const depth = +$("depth").value, ray = rayOf(0, picked), X = add(cams[0].pos, ray, depth);
  const hit = hitDepth(ray), found = hit && Math.abs(depth - hit) < 0.15;
  const q = normal(cams[1], X), l2 = mulV(E, [...picked, 1]), l1 = mulV(T(E), [...q, 1]);
  const color = found ? "var(--good)" : "var(--ray)";
  const dotIn = p => { const [x, y] = toView(p); return `<circle cx="${x}" cy="${y}" r="6" fill="${color}" stroke="var(--halo)" stroke-width="2"/>`; };

  $("photo1").innerHTML = backgrounds[0] + dotIn(picked);
  $("photo2").innerHTML = backgrounds[1] + lineIn(l2, 'stroke="var(--halo)" stroke-width="5"') + lineIn(l2, 'stroke="var(--accent)" stroke-width="2.5"') + dotIn(q);

  // 3D: 건물, 에피폴라 평면, 두 사진, 레이 순서로 그린다.
  const [O1, O2] = cams.map(c => c.pos), far = add(O1, ray, 16);
  const line = (a, b, attr) => `<path d="${shape([a, b])}" fill="none" ${attr}/>`;
  const dotAt = (p, r, fill) => { const [x, y] = project(p); return `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="var(--halo)" stroke-width="1.5"/>`; };
  let svg = drawBuilding() + `<path d="${shape([O1, O2, far])}Z" fill="var(--accent)" fill-opacity=".22"/>`;
  cams.forEach((cam, k) => {
    const corner = (x, y) => project(add(cam.pos, rayOf(k, [(x - 180) / VIEW, (y - 135) / VIEW]), DEPTH));
    const o = corner(0, 0), u = corner(360, 0), v = corner(0, 270), g = corner(360, 270);
    const m = [(u[0] - o[0]) / 360, (u[1] - o[1]) / 360, (v[0] - o[0]) / 270, (v[1] - o[1]) / 270, ...o];
    svg += `<clipPath id="frame${k}"><rect width="360" height="270"/></clipPath>
      <g transform="matrix(${m.join(" ")})" clip-path="url(#frame${k})" opacity=".85">${backgrounds[k]}${lineIn(k ? l2 : l1, 'stroke="var(--accent)" stroke-width="9"')}</g>
      <path d="M${[o, u, g, v].map(z => z.join(" ")).join("L")}Z" fill="none" stroke="var(--text)" stroke-width="1.5"/>`;
  });
  svg += line(O1, O2, 'stroke="var(--text)" stroke-width="2"') + line(O1, far, `stroke="${color}" stroke-width="3"`);
  svg += line(O2, X, `stroke="${color}" stroke-width="2" stroke-dasharray="6 4"`);
  svg += dotAt(add(O1, ray, DEPTH), 5, color) + dotAt(add(O2, rayOf(1, q), DEPTH), 5, color) + dotAt(X, 7, color) + dotAt(O1, 5, "var(--text)") + dotAt(O2, 5, "var(--text)");
  const label = (p, text, dx, dy, anchor) => { const [x, y] = project(p); return `<text x="${x + dx}" y="${y + dy}" text-anchor="${anchor}">${text}</text>`; };
  $("space").innerHTML = svg + label(O1, "카메라 1", -12, 6, "end") + label(O2, "카메라 2", 0, 28, "middle");

  $("depthOut").textContent = depth.toFixed(1) + "m";
  $("text").innerHTML = found
    ? "깊이가 맞아서 두 카메라의 레이가 <b>건물 위에서 만납니다.</b> 사진 2의 점도 사진 1과 같은 지점에 있습니다. 이것이 맞는 짝입니다."
    : "깊이를 바꾸면 사진 2의 점이 움직이지만 <b>파란 선을 벗어나지 않습니다.</b> 그래서 맞는 짝은 반드시 이 선 위에 있어야 합니다.";
}

// 화면을 한 번 그리는 동안 여러 번 움직여도 한 번만 다시 그린다.
let waiting = false;
function drawSoon() {
  if (waiting) return;
  waiting = true;
  requestAnimationFrame(() => { waiting = false; draw(); });
}
$("depth").addEventListener("input", drawSoon);
$("photo1").addEventListener("click", e => {
  const box = $("photo1").getBoundingClientRect();
  picked = [((e.clientX - box.left) / box.width * 360 - 180) / VIEW, ((e.clientY - box.top) / box.height * 270 - 135) / VIEW];
  draw();
});
$("space").addEventListener("pointerdown", e => $("space").setPointerCapture(e.pointerId));
$("space").addEventListener("pointermove", e => {
  if (!$("space").hasPointerCapture(e.pointerId)) return;
  yaw = Math.max(-1.4, Math.min(1.4, yaw + e.movementX * 0.008));
  pitch = Math.max(0, Math.min(1, pitch + e.movementY * 0.008));
  drawSoon();
});
draw();
</script>
</body>
</html>
```

반대로 사진 2의 레이를 사진 1에 투영하면 사진 1에도 에피폴라 선이 생긴다. 헷갈리기 쉬운 점을 정리하면 이렇다.

- **두 레이**가 만나는 곳이 3D 점이다. 레이는 3D 공간에 있다.
- **에피폴라 선**은 상대 카메라의 레이가 내 사진에 찍힌 모습이다. 짝이 맞는지 확인할 때 쓴다.

### 3.1 점을 선으로 바꾸는 행렬 E

사진 1의 점을 사진 2의 에피폴라 선으로 바꿔 주는 행렬이 **E(essential matrix)** 다. 점을 점으로 바꾸는 것이 아니라 **점을 선으로** 바꾼다. 점 하나로는 깊이를 몰라서 "이 선 위 어딘가"까지만 알 수 있기 때문이다.

$$
\text{사진 2의 선} = E\,x_1, \qquad \text{사진 1의 선} = E^\top x_2
$$

E에는 카메라 1에서 카메라 2로 가는 회전 $R$과 이동 $t$가 들어 있다. 그래서 E를 구하면 틀린 짝을 거르고 카메라의 움직임도 알 수 있다.

그런데 E에 넣는 $x_1$은 픽셀좌표가 아니다. **초점거리와 상관없는 좌표**여야 한다. 먼저 좌표부터 바꾸자.

## 4 노멀좌표: 초점거리를 1로 맞춘다

같은 자리에서 같은 점을 찍어도 초점거리가 다르면 다른 픽셀에 찍힌다. 줌을 당기면 카메라도 건물도 그대로인데 창문의 픽셀 위치가 바뀌는 것과 같다. 픽셀값만 보면 카메라가 움직인 것인지, 초점거리가 다른 것인지 구분할 수 없다.

카메라의 초점거리 $f$와 사진 중심 $(c_x, c_y)$를 담은 행렬이 **K(intrinsic matrix)** 다.

$$
K = \begin{bmatrix} f & 0 & c_x \\ 0 & f & c_y \\ 0 & 0 & 1 \end{bmatrix}
$$

픽셀 $(u, v)$에서 사진 중심을 빼고 초점거리로 나누면, 모든 사진을 초점거리가 1인 카메라로 찍은 것처럼 바꿀 수 있다. 이것이 $K^{-1}$을 곱하는 일이고, 이렇게 얻은 좌표가 **노멀좌표**다.

$$
x = \frac{u - c_x}{f}, \qquad y = \frac{v - c_y}{f}
$$

노멀좌표 $(x, y)$는 레이의 방향 $(x, y, 1)$과 같다. 아래에서 슬라이더를 밀어 초점거리가 다른 두 사진을 겹쳐 보자.

```interactive
<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>4. 노멀좌표: 초점거리를 1로 맞추기</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #ffffff; --text: #1d2733; --sub: #566373; --line: #c9d1da; --accent: #1864ab; --halo: #ffffff;
    --a: #d9480f; --b: #7a2fbf;
    --sky: #d6e8f7; --ground: #dcd6c4;
    --wall: #f0dfc4; --window: #4a6f94; --roof: #a63d2f; --door: #6b4a2e;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #171b21; --text: #e6eaf0; --sub: #a3afbd; --line: #47525f; --accent: #74b6f2; --halo: #10141a;
      --a: #ff9457; --b: #c79bff;
      --sky: #26405a; --ground: #4a4536;
      --wall: #87775d; --window: #1f3448; --roof: #d06a58; --door: #3d2a1a;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0 auto; padding: 20px 16px; max-width: 960px;
    background: var(--bg); color: var(--text);
    font: 16px/1.65 system-ui, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif;
    word-break: keep-all;
  }
  h2 { font-size: 1.3rem; margin: 0 0 4px; }
  h3 { font-size: 1rem; margin: 0 0 4px; }
  p { margin: 0 0 12px; max-width: 65ch; }
  .a { color: var(--a); } .b { color: var(--b); }
  .views { display: grid; grid-template-columns: 2.1fr 1fr; gap: 20px; align-items: start; }
  figure { margin: 0; min-width: 0; }
  figcaption { font-size: .875rem; color: var(--sub); margin-top: 4px; }
  svg { display: block; width: 100%; height: auto; border: 1px solid var(--line); user-select: none; }
  svg text { fill: var(--text); font-size: 16px; paint-order: stroke; stroke: var(--halo); stroke-width: 4px; }
  #space { cursor: grab; touch-action: pan-y; }
  label { display: flex; justify-content: space-between; font-weight: 600; margin-top: 16px; }
  input { width: 100%; height: 32px; margin: 0; accent-color: var(--accent); }
  table { border-collapse: collapse; font-variant-numeric: tabular-nums; margin: 8px 0 12px; }
  th, td { text-align: left; padding: 5px 24px 5px 0; border-bottom: 1px solid var(--line); }
  #text { min-height: 3.4em; }
  @media (max-width: 640px) {
    .views { grid-template-columns: 1fr; }
    #space text { font-size: 26px; }
    #front { max-width: 260px; }
    th, td { padding-right: 12px; font-size: .9rem; }
  }
</style>
</head>
<body>

<h2>4. 노멀좌표: 초점거리를 1로 맞추기</h2>
<p>초점거리가 다른 두 카메라가 <b>같은 자리</b>에서 같은 건물을 찍었습니다. 건물의 한 점에서 온 빛은 하나인데, <b class="a">사진 A</b>와 <b class="b">사진 B</b>에서는 서로 다른 픽셀에 찍힙니다. 슬라이더를 밀어 두 사진을 Z = 1 평면까지 당겨 보세요.</p>

<div class="views">
  <figure>
    <h3>3차원에서 본 모습</h3>
    <svg id="space" viewBox="0 0 720 460" role="img" aria-label="카메라 앞의 두 사진이 Z=1 평면으로 모이는 3차원 그림"></svg>
    <figcaption>끌어서 돌려 볼 수 있습니다. A와 B의 거리 비율(1 : 2)은 맞지만, Z = 1 평면은 보이도록 멀리 그렸고 건물은 가깝게 당겨 그렸습니다.</figcaption>
  </figure>
  <figure>
    <h3>카메라에서 겹쳐 본 모습</h3>
    <svg id="front" viewBox="0 0 260 200" role="img" aria-label="두 사진을 정면에서 겹쳐 본 그림"></svg>
    <figcaption>사진 B는 반투명하게 겹쳤습니다.</figcaption>
  </figure>
</div>

<label for="s"><span>처음 사진</span><span>K⁻¹ 적용 (f로 나누기)</span></label>
<input id="s" type="range" min="0" max="100" step="0.1" value="0">

<table>
  <thead><tr><th></th><th>초점거리</th><th>점의 가로 위치</th><th>위치 ÷ 초점거리</th></tr></thead>
  <tbody id="rows"></tbody>
</table>
<p id="text" aria-live="polite"></p>

<script>
const $ = id => document.getElementById(id);

// 좌표는 모두 깊이로 나눈 값(빛의 방향)이다. 깊이 d에서의 실제 위치는 여기에 d를 곱한다.
const POINT = [0.2, -0.15];                       // 고른 점: 창문의 오른쪽 위 모서리
const HOUSE = 4.8;                                 // 건물을 그리는 거리
const photos = [                                  // 센서는 둘 다 1200 × 900픽셀
  { name: "A", f: 1000, depth: 2, color: "var(--a)" },
  { name: "B", f: 2000, depth: 4, color: "var(--b)" },
].map(p => ({ ...p, w: 600 / p.f, h: 450 / p.f }));

const quad = (x1, y1, x2, y2) => [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
const parts = [["--wall", quad(-.37, -.4, .39, .4)], ["--roof", quad(-.37, -.4, .39, -.34)], ["--door", quad(-.04, .24, .06, .4)]];
for (let c = 0; c < 5; c++) for (let r = 0; r < 4; r++) {
  const x = -.32 + c * .14, y = -.28 + r * .13;
  parts.push(["--window", quad(x, y, x + .1, y + .08)]);
}
const path = (pts, view) => "M" + pts.map(p => view(p).map(v => v.toFixed(2)).join(" ")).join("L") + "Z";
const building = view => parts.map(([color, pts]) => `<path d="${path(pts, view)}" fill="var(${color})"/>`).join("");

// 사진 한 장: 배경과 건물을 사진 테두리로 잘라 그린다.
function photo(p, view, id, opacity) {
  const frame = path(quad(-p.w, -p.h, p.w, p.h), view);
  return `<clipPath id="${id}"><path d="${frame}"/></clipPath>
    <g clip-path="url(#${id})" opacity="${opacity}">
      <path d="${path(quad(-p.w, -p.h, p.w, 0), view)}" fill="var(--sky)"/><path d="${path(quad(-p.w, 0, p.w, p.h), view)}" fill="var(--ground)"/>
      ${building(view)}</g>
    <path d="${frame}" fill="none" stroke="${p.color}" stroke-width="2.5"/>`;
}

let yaw = 0.95, pitch = 0.28;
function project(X, Y, Z) {
  Z -= 2.6;
  const x = X * Math.cos(yaw) + Z * Math.sin(yaw), z = Z * Math.cos(yaw) - X * Math.sin(yaw);
  return [350 + 86 * x, 246 + 86 * (Y * Math.cos(pitch) - z * Math.sin(pitch))];
}
const at = d => ([x, y]) => project(x * d, y * d, d);
const circle = ([x, y], r, fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="var(--halo)" stroke-width="2"/>`;
const number = v => v >= 10 ? String(Math.round(v)) : String(+v.toFixed(2));

function draw() {
  const s = $("s").value / 100;
  const now = photos.map(p => ({ ...p, d: p.depth + (1 - p.depth) * s, focal: p.f + (1 - p.f) * s }));
  const [A, B] = now, O = project(0, 0, 0);
  const line = (p, q, attr) => `<path d="M${p.join(" ")}L${q.join(" ")}" fill="none" ${attr}/>`;
  const ray = (d1, d2) => line(at(d1)(POINT), at(d2)(POINT), 'stroke="var(--text)" stroke-width="2.5"');
  const edges = p => quad(-p.w, -p.h, p.w, p.h).map(c => line(O, at(p.depth)(c), `stroke="${p.color}" stroke-width="1" opacity=".55"`)).join("");
  const label = (p, dy) => { const [x, y] = at(p.d)([0, -p.h]); return `<text x="${x}" y="${y + dy}" text-anchor="middle" style="fill:${p.color}">사진 ${p.name}</text>`; };
  const one = at(1), bottom = one([0, 0.52]);

  // 먼 것부터 그린다: 건물, 사진 B, 사진 A, 카메라
  $("space").innerHTML = `
    <g opacity=".6">${building(at(HOUSE))}</g>${circle(at(HOUSE)(POINT), 5, "var(--text)")}
    ${ray(B.d, HOUSE)}${edges(B)}${photo(B, at(B.d), "clipB", .95)}${circle(at(B.d)(POINT), 6, B.color)}
    ${ray(A.d, B.d)}${edges(A)}${photo(A, at(A.d), "clipA", s === 1 ? .6 : .95)}
    ${s === 1 ? `<path d="${path(quad(-B.w, -B.h, B.w, B.h), at(1))}" fill="none" stroke="${B.color}" stroke-width="2.5"/>` : ""}
    <path d="${path(quad(-.68, -.52, .68, .52), one)}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="6 4"/>
    ${ray(0, A.d)}${circle(at(A.d)(POINT), 6, A.color)}
    ${circle(O, 6, "var(--text)")}
    <text x="${O[0] - 14}" y="${O[1] + 6}" text-anchor="end">카메라</text>
    <text x="${bottom[0]}" y="${bottom[1] + 26}" text-anchor="middle" style="fill:var(--accent)">Z = 1</text>
    ${s < .8 ? label(B, -12) + label(A, -12) : ""}`;

  const flat = p => ([x, y]) => [130 + 100 * x * p.d, 100 + 100 * y * p.d];
  $("front").innerHTML = photo(A, flat(A), "flatA", 1) + photo(B, flat(B), "flatB", .5) +
    circle(flat(B)(POINT), 6, B.color) + circle(flat(A)(POINT), s === 1 ? 3.5 : 6, A.color);

  $("rows").innerHTML = now.map(p => `<tr><th class="${p.name.toLowerCase()}">사진 ${p.name}</th>
    <td>${number(p.focal)}${s < 1 ? "픽셀" : ""}</td><td>${number(p.focal * POINT[0])}${s < 1 ? "픽셀" : ""}</td><td><b>${POINT[0]}</b></td></tr>`).join("");
  $("text").textContent = s === 0
    ? "같은 빛인데 사진 A에서는 중심에서 200픽셀, 사진 B에서는 400픽셀 떨어진 곳에 찍힙니다. 하지만 초점거리로 나누면 둘 다 0.2입니다."
    : s < 1 ? "두 사진이 빛을 따라 당겨지면서 작아집니다. 점은 계속 같은 빛 위에 있으므로 빛의 방향은 변하지 않습니다."
    : "두 사진의 초점거리가 모두 1이 되었고, 건물이 정확히 겹칩니다. 점의 위치도 0.2로 같습니다. 이 값이 노멀좌표입니다. 사진 B는 초점거리가 길어서 가운데의 좁은 범위만 찍었습니다.";
}

// 화면을 한 번 그리는 동안 여러 번 움직여도 한 번만 다시 그린다.
let waiting = false;
function drawSoon() {
  if (waiting) return;
  waiting = true;
  requestAnimationFrame(() => { waiting = false; draw(); });
}
$("s").addEventListener("input", drawSoon);
$("space").addEventListener("pointerdown", e => $("space").setPointerCapture(e.pointerId));
$("space").addEventListener("pointermove", e => {
  if (!$("space").hasPointerCapture(e.pointerId)) return;
  // 카메라 뒤쪽에서 보는 범위로 제한한다.
  yaw = Math.max(-1.3, Math.min(1.3, yaw + e.movementX * 0.008));
  pitch = Math.max(0, Math.min(0.4, pitch + e.movementY * 0.008));
  draw();
});
draw();
</script>
</body>
</html>
```

### 4.1 에피폴라 선을 식으로 쓰면

이제 3단계의 파란 선을 식으로 구할 수 있다. 사진 1의 노멀좌표가 $(x_1, y_1)$이고 깊이가 $\lambda$라면, 레이 위의 3D 점은 다음과 같다. $\lambda$는 아직 모른다.

$$
X_1 = \lambda\,(x_1,\ y_1,\ 1)^\top
$$

카메라 2에서 본 위치로 바꾼다. $R\,(x_1, y_1, 1)^\top$을 $r = (r_1, r_2, r_3)^\top$이라고 쓰자.

$$
X_2 = R X_1 + t = \lambda r + t
$$

깊이로 나누면 사진 2의 노멀좌표가 된다.

$$
x_2 = \frac{\lambda r_1 + t_1}{\lambda r_3 + t_3}, \qquad y_2 = \frac{\lambda r_2 + t_2}{\lambda r_3 + t_3}
$$

두 식에서 모르는 깊이 $\lambda$를 없애면 직선의 방정식이 남는다. 이 직선이 에피폴라 선이다.

$$
a x_2 + b y_2 + c = 0
$$

$$
a = t_2 r_3 - t_3 r_2, \qquad b = t_3 r_1 - t_1 r_3, \qquad c = t_1 r_2 - t_2 r_1
$$

$(a, b, c)$는 $t$와 $r$의 외적이다. 이 계산을 행렬 하나로 묶은 것이 E다.

$$
E = \begin{bmatrix} 0 & -t_3 & t_2 \\ t_3 & 0 & -t_1 \\ -t_2 & t_1 & 0 \end{bmatrix} R = [t]_\times R
$$

그래서 $(a, b, c)^\top = E\,x_1$이고, 맞는 짝은 다음 식을 만족한다.

$$
x_2^\top E\, x_1 = 0
$$

어려워 보이지만 "사진 2의 점이 에피폴라 선 위에 있다"는 뜻이다.

> [!example] 숫자로 해 보기
> 카메라가 회전하지 않고 옆으로만 움직였다면 $R = I$, $t = (1, 0, 0)$이다. 사진 1의 점이 $(0.2, 0.3)$이면 $a = 0$, $b = -1$, $c = 0.3$이고, 에피폴라 선은 $y_2 = 0.3$이다. 옆으로만 움직였으니 같은 점은 사진 2에서도 **같은 높이**에 있다.

### 4.2 E와 F의 차이

픽셀좌표를 그대로 쓰면서 같은 일을 하는 행렬이 **F(fundamental matrix)** 다.

| | F | E |
|---|---|---|
| 넣는 좌표 | 픽셀좌표 | 노멀좌표 |
| K가 필요한가 | 필요 없음 | 필요함 |
| 틀린 짝 거르기 | 가능 | 가능 |
| R, t 구하기 | F만으로는 정할 수 없음 | 가능 (t는 방향만) |

$$
E = K_2^\top F\, K_1
$$

F에는 카메라의 움직임과 K가 섞여 있다. K를 알면 K를 풀어내 E를 얻고, E에서 $R$과 $t$를 꺼낼 수 있다.

## 5 RANSAC으로 틀린 짝을 버린다

E를 알면 틀린 짝을 거를 수 있다. 그런데 E는 짝으로 계산해야 하고, 그 짝에는 틀린 것이 섞여 있다. 이럴 때 쓰는 방법이 **RANSAC**이다.

1. 짝 몇 개를 무작위로 뽑아 E를 계산한다. E는 최소 5개의 짝이 필요하다.
2. 모든 짝이 에피폴라 선에서 얼마나 떨어졌는지 잰다. 가까운 짝의 수를 센다.
3. 여러 번 반복해서, 가까운 짝이 **가장 많은 E**를 고른다.
4. 그 E의 에피폴라 선에서 멀리 떨어진 짝을 버린다.

뽑은 짝에 틀린 것이 섞이면 엉뚱한 E가 나오고, 그 E에 맞는 짝은 적다. 맞는 짝만 뽑혔을 때의 E에는 나머지 맞는 짝도 함께 맞는다.

점이 선에서 떨어진 거리는 이렇게 잰다. $f$를 곱하면 픽셀 단위가 된다.

$$
\text{거리} = f \cdot \frac{|a x_2 + b y_2 + c|}{\sqrt{a^2 + b^2}}
$$

2단계의 짝 80개에 RANSAC을 적용해 보자.

```interactive
<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>5. RANSAC으로 틀린 짝 버리기</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #ffffff; --text: #1d2733; --sub: #566373; --line: #c9d1da; --accent: #1864ab;
    --good: #12803f; --lost: #d6221f; --wrong: #7a2fbf; --gone: #6b7683; --halo: #ffffff;
    --sky: #d6e8f7; --ground: #dcd6c4; --tile: #bdb59f;
    --wallA: #f0dfc4; --wallB: #d3b98f; --roof: #a63d2f; --window: #4a6f94; --door: #6b4a2e;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #171b21; --text: #e6eaf0; --sub: #a3afbd; --line: #47525f; --accent: #74b6f2;
      --good: #6fe09a; --lost: #ff8078; --wrong: #cfa6ff; --gone: #aab4c0; --halo: #10141a;
      --sky: #26405a; --ground: #4a4536; --tile: #676048;
      --wallA: #87775d; --wallB: #665842; --roof: #d06a58; --window: #1f3448; --door: #3d2a1a;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0 auto; padding: 20px 16px; max-width: 960px;
    background: var(--bg); color: var(--text);
    font: 16px/1.65 system-ui, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif;
    word-break: keep-all;
  }
  h2 { font-size: 1.3rem; margin: 0 0 4px; }
  h3 { font-size: 1rem; margin: 0 0 4px; }
  p { margin: 0 0 12px; max-width: 65ch; }
  figure { margin: 0; min-width: 0; }
  .note { font-size: .875rem; color: var(--sub); }
  .photos { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  svg { display: block; width: 100%; height: auto; }
  .photos svg { border: 1px solid var(--line); }
  #photo1 { cursor: pointer; }
  #space { border: 1px solid var(--line); cursor: grab; touch-action: pan-y; user-select: none; }
  #space text { fill: var(--text); font-size: 15px; paint-order: stroke; stroke: var(--halo); stroke-width: 4px; }
  .formula { margin: 20px 0; }
  .formula div { overflow-x: auto; padding: 4px 0 10px; }
  .formula p { margin: 8px 0 2px; }
  math { font-size: 1.1rem; }
  mtable {      /* 행렬 높이에 맞는 대괄호 */
    margin: 0 4px; padding: 2px 4px;
    border: solid currentColor; border-width: 0 1.5px;
    background:
      linear-gradient(currentColor, currentColor) 0 0 / 6px 1.5px,
      linear-gradient(currentColor, currentColor) 0 100% / 6px 1.5px,
      linear-gradient(currentColor, currentColor) 100% 0 / 6px 1.5px,
      linear-gradient(currentColor, currentColor) 100% 100% / 6px 1.5px;
    background-repeat: no-repeat;
  }
  .detail { display: flex; gap: 16px; align-items: center; margin: 12px 0; }
  .detail p { margin: 0; }
  #zoom { width: 150px; flex: none; border: 1px solid var(--line); }
  #zoom text { fill: var(--text); font-size: 11px; }
  table { border-collapse: collapse; font-variant-numeric: tabular-nums; margin: 4px 0 16px; }
  th, td { text-align: left; padding: 5px 20px 5px 0; border-bottom: 1px solid var(--line); vertical-align: middle; }
  th { font-weight: 600; }
  td svg { width: 18px; display: inline-block; vertical-align: -3px; margin-right: 6px; }
  tr :nth-child(n+2) { white-space: nowrap; }
  .now { font-weight: 700; }
  @media (max-width: 640px) {
    .photos { grid-template-columns: 1fr; }
    #space text { font-size: 26px; }
    th, td { padding-right: 10px; font-size: .9rem; }
  }
</style>
</head>
<body>

<h2>5. RANSAC으로 틀린 짝 버리기</h2>
<p>2번에서 만든 짝 80개로 E를 구하고, 에피폴라 선에서 <b>4픽셀</b> 넘게 벗어난 짝을 버렸습니다. 틀린 짝은 거의 다 버려졌는데, <b>맞는 짝까지 많이 버려졌습니다.</b> 사진 1의 점을 눌러 확인해 보세요.</p>

<div class="photos">
  <figure><h3>사진 1 (점을 눌러 보세요)</h3><svg id="photo1" viewBox="0 0 360 270" role="img" aria-label="사진 1의 특징점"></svg></figure>
  <figure><h3>사진 2</h3><svg id="photo2" viewBox="0 0 360 270" role="img" aria-label="사진 2의 특징점과 에피폴라 선"></svg></figure>
</div>
<div class="detail">
  <svg id="zoom" viewBox="0 0 150 110" role="img" aria-label="고른 점과 에피폴라 선을 확대한 그림"></svg>
  <p id="picked" aria-live="polite"></p>
</div>

<figure>
  <h3>3차원에서 본 고른 짝</h3>
  <svg id="space" viewBox="0 0 720 440" role="img" aria-label="두 카메라와 물체의 점이 이루는 에피폴라 평면을 3차원으로 본 그림"></svg>
  <p class="note" id="spaceNote" style="margin-top:6px"></p>
</figure>

<section class="formula">
  <h3>고른 짝을 식으로 확인하기</h3>
  <p>사진 1의 노멀좌표 x₁에 E를 곱하면 파란 선 a·x + b·y + c = 0의 a, b, c가 나옵니다.</p>
  <div id="lineNumbers"></div>
  <p id="lineResult" style="margin-top:8px"></p>
</section>

<table>
  <thead><tr><th>RANSAC 결과</th><th>짝의 수</th></tr></thead>
  <tbody id="rows"></tbody>
</table>
<p class="note">짝은 설명을 위해 만든 것입니다(맞는 짝 60개, 틀린 짝 20개). E는 이 짝들로 브라우저에서 직접 계산합니다. RANSAC은 무작위로 뽑기 때문에 남는 짝의 수는 실행할 때마다 달라질 수 있고, 여기서는 한 번의 결과를 고정해 보여줍니다. 사진은 1800×1350픽셀, f = 1500픽셀로 가정했습니다.</p>

<script>
const $ = id => document.getElementById(id);
const K1 = -0.25, F = 1500, LIMIT = 4;     // 왜곡 계수, 초점거리(픽셀), 허용 오차(픽셀)
const VIEW = 300;                          // 화면에서 노멀좌표 1의 크기 (실제 사진의 1/5)

// 늘 같은 결과가 나오도록 씨앗을 고정한 난수
let seed = 7;
const random = () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ----- 벡터와 행렬 -----
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const n = Math.hypot(...a); return a.map(v => v / n); };
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mulV = (M, v) => M.map(r => dot(r, v));
const T = M => M[0].map((_, j) => M.map(r => r[j]));
const mul = (M, N) => { const Nt = T(N); return M.map(r => Nt.map(c => dot(r, c))); };
const outer = (a, b, s = 1) => a.map(x => b.map(y => s * x * y));
const addM = (...Ms) => Ms[0].map((r, i) => r.map((_, j) => Ms.reduce((s, M) => s + M[i][j], 0)));

// 대칭 행렬의 고유벡터를 고윳값이 큰 순서로 돌려준다 (야코비 방법).
function eigen(M) {
  const n = M.length, A = M.map(r => [...r]), V = A.map((_, i) => A.map((_, j) => +(i === j)));
  for (let sweep = 0; sweep < 30; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      off += A[p][q] ** 2;
      if (Math.abs(A[p][q]) < 1e-15) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]);
      const t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.hypot(th, 1)), c = 1 / Math.hypot(t, 1), s = t * c;
      for (let i = 0; i < n; i++) { const a = A[i][p], b = A[i][q]; A[i][p] = c * a - s * b; A[i][q] = s * a + c * b; }
      for (let i = 0; i < n; i++) { const a = A[p][i], b = A[q][i]; A[p][i] = c * a - s * b; A[q][i] = s * a + c * b; }
      for (let i = 0; i < n; i++) { const a = V[i][p], b = V[i][q]; V[i][p] = c * a - s * b; V[i][q] = s * a + c * b; }
    }
    if (off < 1e-22) break;
  }
  return A.map((r, i) => i).sort((a, b) => A[b][b] - A[a][a]).map(i => ({ value: A[i][i], vector: V.map(r => r[i]) }));
}

// ----- 장면: 첫 자료와 같은 45도 돌아간 건물과 바닥, 카메라 두 대 -----
const CENTER = [0, 0, 11.3], HALF = 2.5, TALL = 3.2, C45 = Math.SQRT1_2;
const add = (a, b, s = 1) => a.map((v, i) => v + b[i] * s);
const A = [C45, 0, C45], B = [-C45, 0, C45];     // 상자의 가로 두 방향
const wall = (normal, side, color, parts) => ({ normal, color, parts,
  at: (s, y) => add(add(CENTER, normal, HALF), side, s).map((v, i) => i === 1 ? y : v) });
const windowsA = [], windowsB = [];
for (let row = 0; row < 4; row++) {
  const y = -2.5 + row * 1.4;
  for (const s of [-1.9, -0.5, 0.9]) windowsA.push([s, y, s + 1, y + 0.9, "--window"]);
  if (row < 3) for (const s of [-1.9, 0.5]) windowsB.push([s, y, s + 1.4, y + 0.9, "--window"]);
}
const door = [-0.6, 1.5, 0.6, TALL, "--door"], band = [-HALF, -TALL, HALF, -TALL + 0.4, "--roof"];
const walls = [
  wall(A.map(v => -v), B, "--wallA", [band, ...windowsA]),         // 왼쪽 앞면
  wall(B.map(v => -v), A, "--wallB", [band, ...windowsB, door]),   // 오른쪽 앞면
  wall(A, B, "--wallB", [band]),
  wall(B, A, "--wallA", [band]),
];
const roof = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => add(add([0, -TALL, CENTER[2]], A, a * HALF), B, b * HALF));
const box = ([s1, y1, s2, y2]) => [[s1, y1], [s2, y1], [s2, y2], [s1, y2]];

const makeCamera = x => {
  const pos = [x, 0, 0], front = unit(sub(CENTER, pos));
  return { pos, R: [[front[2], 0, -front[0]], [0, 1, 0], front] };
};
const cams = [makeCamera(-2.8), makeCamera(2.8)];
const normal = (cam, p) => { const q = mulV(cam.R, sub(p, cam.pos)); return [q[0] / q[2], q[1] / q[2]]; };

const tiles = [];
for (let x = -7; x <= 7; x++) for (let z = 7; z <= 13; z++) if (z < CENTER[2] - HALF / C45 - 0.3 + Math.abs(x)) tiles.push([x, z]);

// ----- 렌즈 왜곡 -----
const distort = ([x, y], k = K1) => { const d = 1 + k * (x * x + y * y); return [x * d, y * d]; };
function undistort([x, y]) {
  const rd = Math.hypot(x, y); let r = rd;
  for (let i = 0; i < 30; i++) r -= (r * (1 + K1 * r * r) - rd) / (1 + 3 * K1 * r * r);
  return rd ? [x * r / rd, y * r / rd] : [0, 0];
}

// ----- 짝 만들기: 맞는 짝 60개 + 틀린 짝 20개 -----
const inside = ([x, y]) => Math.abs(x) < 0.58 && Math.abs(y) < 0.43;
const visible = p => cams.every(c => inside(normal(c, p)));
const seenBy = (cam, p) => distort(normal(cam, p)).map(v => v + gauss() * 0.5 / F);   // 위치 오차 0.5픽셀
// 틀린 짝: 똑같이 생긴 다른 창문의 같은 모서리와 짝지어진다.
const others = [], rest = [];
[[walls[0], windowsA, 3], [walls[1], windowsB, 2]].forEach(([w, list, wrong]) => [0, 1, 2, 3].forEach(corner => {
  const same = shuffle(list.map(q => w.at(...box(q)[corner])).filter(visible));
  const group = same.splice(0, wrong);
  group.forEach((p, i) => others.push([p, group[(i + 1) % group.length]]));
  rest.push(...same);
}));
rest.push(...box(door).slice(0, 2).map(q => walls[1].at(...q)), ...tiles.map(([x, z]) => [x, TALL, z]).filter(visible));
const matches = shuffle(rest).slice(0, 60).map(p => ({ right: true, raw: [seenBy(cams[0], p), seenBy(cams[1], p)] }));
others.forEach(([p, q]) => matches.push({ right: false, raw: [seenBy(cams[0], p), seenBy(cams[1], q)] }));

// ----- E 계산과 RANSAC -----
// 짝들에 가장 잘 맞는 E (8점 알고리즘). 특이값을 (1, 1, 0)으로 맞춰 E의 조건을 지킨다.
function solveE(pairs) {
  const M = Array.from({ length: 9 }, () => new Array(9).fill(0));
  for (const [[x, y], [u, v]] of pairs) {
    const a = [u * x, u * y, u, v * x, v * y, v, x, y, 1];
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) M[i][j] += a[i] * a[j];
  }
  const e = eigen(M)[8].vector, E = [e.slice(0, 3), e.slice(3, 6), e.slice(6)];
  const [a, b] = eigen(mul(T(E), E)).map(v => v.vector);
  const u1 = unit(mulV(E, a)), w = mulV(E, b), u2 = unit(sub(w, u1.map(c => c * dot(u1, w))));
  return { E: addM(outer(u1, a), outer(u2, b)), U: [u1, u2, cross(u1, u2)], V: [a, b, cross(a, b)] };
}
// 사진 2의 점이 에피폴라 선에서 벗어난 거리 (픽셀)
const lineOf = (E, p) => mulV(E, [...p, 1]);
const distance = (E, [p, q]) => { const l = lineOf(E, p); return Math.abs(dot(l, [...q, 1])) / Math.hypot(l[0], l[1]) * F; };

function ransac(pairs) {
  let best = { count: -1 };
  const tryModel = model => {
    const count = pairs.filter(p => distance(model.E, p) <= LIMIT).length;
    if (count > best.count) { best = { ...model, count }; return true; }
    return false;
  };
  for (let n = 0; n < 5000; n++) {
    const pick = new Set();
    while (pick.size < 8) pick.add(Math.floor(random() * pairs.length));
    // 더 좋은 E를 찾으면, 거기에 맞는 짝 전체로 다시 계산해 본다.
    if (tryModel(solveE([...pick].map(i => pairs[i]))))
      while (best.count >= 8 && tryModel(solveE(pairs.filter(p => distance(best.E, p) <= LIMIT))));
  }
  // 마지막으로 남은 짝 전체로 E를 다시 계산한다.
  const last = solveE(pairs.filter(p => distance(best.E, p) <= LIMIT));
  return pairs.filter(p => distance(last.E, p) <= LIMIT).length >= best.count ? last : best;
}

// 구한 E에서 나온 카메라 자세가 정답과 얼마나 다른지 (도)
const trueR = mul(cams[1].R, T(cams[0].R)), trueT = unit(mulV(cams[1].R, sub(cams[0].pos, cams[1].pos)));
const degree = c => Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI;
function poseError({ U, V }) {
  const base = outer(U[2], V[2]), turn = addM(outer(U[1], V[0]), outer(U[0], V[1], -1));
  const Rs = [addM(base, turn), addM(base, turn.map(r => r.map(v => -v)))];
  const angles = Rs.map(R => { const D = mul(R, T(trueR)); return degree((D[0][0] + D[1][1] + D[2][2] - 1) / 2); });
  const rotation = Math.min(...angles), sign = Math.sign(dot(U[2], trueT));
  // E에서는 자세 후보가 네 개 나온다. 여기서는 정답에 가까운 것을 고른다.
  return { rotation, direction: degree(Math.abs(dot(U[2], trueT))), R: Rs[angles.indexOf(rotation)], t: U[2].map(v => v * sign) };
}

const results = [false].map(fix => {
  const pairs = matches.map(m => fix ? m.raw.map(undistort) : m.raw);
  const model = ransac(pairs);
  const dist = pairs.map(p => distance(model.E, p));
  return { fix, pairs, E: model.E, dist, kept: dist.map(d => d <= LIMIT), pose: poseError(model) };
});

// ----- 화면 -----
const toView = ([x, y]) => [180 + VIEW * x, 135 + VIEW * y];
function scenery(cam, k) {
  const path = (pts, close) => {      // 3D 꼭짓점을 잇는 선을 잘게 나눠 휘어지게 그린다
    const out = [], n = pts.length;
    for (let i = 0; i < (close ? n : n - 1); i++) for (let s = 0; s < 12; s++)
      out.push(pts[i].map((v, j) => v + (pts[(i + 1) % n][j] - v) * s / 12));
    if (!close) out.push(pts[n - 1]);
    return "M" + out.map(p => toView(distort(normal(cam, p), k)).map(v => v.toFixed(1)).join(" ")).join("L") + (close ? "Z" : "");
  };
  const face = w => [[-HALF, -TALL, HALF, TALL, w.color], ...w.parts].map(q =>
    `<path d="${path(box(q).map(v => w.at(...v)), true)}" fill="var(${q[4]})"/>`).join("");
  const near = ([x, z]) => Math.hypot(...normal(cam, [x, TALL, z])) < 1;
  const has = (x, z) => tiles.some(t => t[0] === x && t[1] === z);
  let lines = "";
  for (const [x, z] of tiles) for (const [a, b] of [[x + 1, z], [x, z + 1]])
    if (has(a, b) && near([x, z]) && near([a, b])) lines += path([[x, TALL, z], [a, TALL, b]], false);
  return `<rect width="360" height="135" fill="var(--sky)"/><rect y="135" width="360" height="135" fill="var(--ground)"/>
    <path d="${lines}" fill="none" stroke="var(--tile)"/>
    ${face(walls[0])}${face(walls[1])}`;
}
const backgrounds = [K1].map(k => cams.map(c => scenery(c, k)));

const MARKS = {
  good: `<circle r="4" fill="var(--good)" stroke="var(--halo)" stroke-width="1.2"/>`,
  lost: `<path d="M-4-4 4 4M-4 4 4-4" stroke="var(--halo)" stroke-width="5"/><path d="M-4-4 4 4M-4 4 4-4" stroke="var(--lost)" stroke-width="2.6"/>`,
  wrong: `<path d="M0-5 5 4H-5Z" fill="var(--wrong)" stroke="var(--halo)" stroke-width="1.2"/>`,
  gone: `<circle r="3.2" fill="none" stroke="var(--gone)" stroke-width="1.6"/>`,
};
const stateOf = (r, i) => matches[i].right ? (r.kept[i] ? "good" : "lost") : (r.kept[i] ? "wrong" : "gone");
const TEXT = {
  good: "맞는 짝이고, 선에 가까워서 남았습니다.",
  lost: "맞는 짝인데, 선에서 벗어나 버려졌습니다.",
  wrong: "틀린 짝인데, 우연히 선 가까이에 있어서 남았습니다.",
  gone: "틀린 짝이고, 선에서 벗어나 버려졌습니다.",
};

// ----- 3D 장면 -----
let yaw = 1, pitch = 0.3;
let center = [0, 0, 5], zoom = 40;   // 고른 짝이 화면에 들어오도록 drawSpace에서 맞춘다
const along = (a, d, s) => a.map((v, i) => v + d[i] * s);
function project(p) {
  const [X, Y, Z] = sub(p, center);
  const x = X * Math.cos(yaw) + Z * Math.sin(yaw), z = Z * Math.cos(yaw) - X * Math.sin(yaw);
  return [360 + zoom * x, 220 + zoom * (Y * Math.cos(pitch) - z * Math.sin(pitch))];
}
const shape = pts => "M" + pts.map(p => project(p).map(v => v.toFixed(1)).join(" ")).join("L");
function drawBuilding() {               // 보이는 벽만 흐리게 그린다
  const look = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  const faces = walls.filter(w => dot(w.normal, look) < 0).map(w => [[-HALF, -TALL, HALF, TALL, w.color], ...w.parts].map(q =>
    `<path d="${shape(box(q).map(v => w.at(...v)))}Z" fill="var(${q[4]})"/>`).join("")).join("");
  return `<g opacity=".55">${faces}<path d="${shape(roof)}Z" fill="var(--roof)"/></g>`;
}
const DEPTH = 1.9;                 // 카메라 앞에 사진을 세우는 거리

function drawSpace(r, i) {
  // 카메라 1은 제자리에, 카메라 2는 구한 E에서 나온 자세로 놓는다. 두 카메라 사이는 실제와 같은 5.6m로 둔다.
  const R2 = mul(r.pose.R, cams[0].R), move = mulV(T(R2), r.pose.t.map(v => v * 5.6));
  const poses = [{ pos: cams[0].pos, R: cams[0].R }, { pos: sub(cams[0].pos, move), R: R2 }];
  const ray = (k, [x, y]) => mulV(T(poses[k].R), [x, y, 1]);
  const [p, q] = r.pairs[i], state = stateOf(r, i);
  const color = `var(--${state})`;

  // q에서 가장 가까운 에피폴라 선 위의 점(foot)과, 벗어난 정도를 과장한 점(shown)
  const l2 = lineOf(r.E, p), off = dot(l2, [...q, 1]) / (l2[0] ** 2 + l2[1] ** 2);
  const foot = [q[0] - off * l2[0], q[1] - off * l2[1]];
  const factor = Math.min(8, 500 / r.dist[i]);
  const shown = [foot[0] + off * factor * l2[0], foot[1] + off * factor * l2[1]];
  const l1 = mulV(T(r.E), [...foot, 1]);

  // 선 1이 평면 안의 선(foot)과 만나는 곳
  const d1 = ray(0, p), d2 = ray(1, foot), w = sub(poses[0].pos, poses[1].pos);
  const a = dot(d1, d1), b = dot(d1, d2), c = dot(d2, d2), det = a * c - b * b;
  let depth = (b * dot(d2, w) - c * dot(d1, w)) / det;
  const meets = depth > 2.5 && depth < 16 && (a * dot(d2, w) - b * dot(d1, w)) / det > 0;
  if (!meets) depth = 9;
  const X = along(poses[0].pos, d1, depth);
  const reach = Math.hypot(...sub(X, poses[1].pos)) / Math.hypot(...ray(1, shown));
  const end = along(poses[1].pos, ray(1, shown), reach);

  const middle = along(cams[0].pos, [1, 0, 0], 2.8), toX = sub(X, middle);
  center = along(middle, toX, 0.5);
  zoom = 250 / (Math.hypot(...toX) / 2 + 1.3);

  let svg = drawBuilding();

  // 에피폴라 평면과 두 사진
  const [O1, O2] = poses.map(v => v.pos);
  svg += `<path d="${shape([O1, O2, X])}Z" fill="var(--accent)" fill-opacity=".25" stroke="var(--accent)" stroke-dasharray="4 4"/>`;
  poses.forEach((pose, k) => {
    const at = v => along(pose.pos, ray(k, v), DEPTH), corner = (x, y) => project(at([(x - 180) / VIEW, (y - 135) / VIEW]));
    const o = corner(0, 0), u = corner(360, 0), v = corner(0, 270), g = corner(360, 270);
    const m = [(u[0] - o[0]) / 360, (u[1] - o[1]) / 360, (v[0] - o[0]) / 270, (v[1] - o[1]) / 270, ...o];
    const [la, lb, lc] = k ? l2 : l1, L = 1.5;
    const ends = Math.abs(lb) > Math.abs(la) ? [[-L, (la * L - lc) / lb], [L, -(la * L + lc) / lb]] : [[(lb * L - lc) / la, -L], [-(lb * L + lc) / la, L]];
    svg += `<clipPath id="frame${k}"><rect width="360" height="270"/></clipPath>
      <g transform="matrix(${m.join(" ")})" clip-path="url(#frame${k})" opacity=".85">${backgrounds[0][k]}
        <path d="M${toView(ends[0]).join(" ")}L${toView(ends[1]).join(" ")}" stroke="var(--accent)" stroke-width="9"/></g>
      <path d="M${[o, u, g, v].map(z => z.join(" ")).join("L")}Z" fill="none" stroke="var(--text)" stroke-width="1.5"/>`;
  });

  // 기준선과 두 카메라에서 나온 선
  const line = (from, to, attr) => `<path d="${shape([from, to])}" fill="none" ${attr}/>`;
  const dotAt = (pt, radius, fill) => { const [x, y] = project(pt); return `<circle cx="${x}" cy="${y}" r="${radius}" fill="${fill}" stroke="var(--halo)" stroke-width="1.5"/>`; };
  svg += line(O1, O2, 'stroke="var(--text)" stroke-width="3"');
  svg += line(O1, X, `stroke="${color}" stroke-width="3"`) + line(O2, end, `stroke="${color}" stroke-width="3"`);
  svg += line(X, end, 'stroke="var(--text)" stroke-width="1.5" stroke-dasharray="3 3"');
  svg += dotAt(along(O1, d1, DEPTH), 5, color) + dotAt(along(O2, ray(1, shown), DEPTH), 5, color);
  svg += dotAt(X, 6, color) + dotAt(end, 4, color) + dotAt(O1, 5, "var(--text)") + dotAt(O2, 5, "var(--text)");
  const label = (pt, text, dx, dy, anchor) => { const [x, y] = project(pt); return `<text x="${x + dx}" y="${y + dy}" text-anchor="${anchor}">${text}</text>`; };
  if (!r.kept[i]) svg += label(along(X, sub(end, X), 0.5), "벗어남", 12, 5, "start");
  svg += label(along(O1, sub(O2, O1), 0.5), "R, t", -8, 24, "end");
  svg += label(O1, "카메라 1", -12, 6, "end") + label(O2, "카메라 2", 0, 28, "middle");
  $("space").innerHTML = svg;

  const kept = r.kept[i];
  drawFormula(r, i);
  $("spaceNote").innerHTML = `파란 면이 에피폴라 평면이고, 사진 위의 파란 선이 에피폴라 선입니다. ` +
    (kept ? "카메라 2에서 나온 선이 거의 평면 위에 있어서 남았습니다."
          : "카메라 2에서 나온 선이 평면을 벗어나서 버려졌습니다.") +
    ` 벗어난 정도는 ${factor.toFixed(factor < 8 ? 1 : 0)}배로 과장해서 그렸습니다. 끌어서 돌려 볼 수 있습니다.`;
}

// ----- 식 (MathML) -----
const num = (v, n = 2) => (Math.abs(v) < 0.5 * 10 ** -n ? 0 : v).toFixed(n).replace("-", "−");
const mi = (name, sub) => sub ? `<msub><mi>${name}</mi><mn>${sub}</mn></msub>` : `<mi>${name}</mi>`;
const mo = c => `<mo>${c}</mo>`;
const matrix = rows => `<mtable>${rows.map(r => `<mtr>${r.map(c => `<mtd>${c}</mtd>`).join("")}</mtr>`).join("")}</mtable>`;
const math = body => `<math display="inline"><mrow>${body}</mrow></math>`;
const column = (v, n) => matrix(v.map(c => [`<mn>${num(c, n)}</mn>`]));

function drawFormula(r, i) {
  const [p, q] = r.pairs[i], l = lineOf(r.E, p), n = Math.hypot(l[0], l[1]), [a, b, c] = l.map(v => v / n);
  $("lineNumbers").innerHTML = math(matrix([[mi("a")], [mi("b")], [mi("c")]]) + mo("=") + mi("E") + mi("x", 1) + mo("=") +
    matrix(r.E.map(row => row.map(v => `<mn>${num(v / n, 3)}</mn>`))) + column([...p, 1], 3) + mo("=") + column([a, b, c], 3));
  const off = Math.abs(a * q[0] + b * q[1] + c);
  $("lineResult").innerHTML = `사진 2의 점 (${num(q[0], 3)}, ${num(q[1], 3)})을 넣으면 |a·x + b·y + c| = ${num(off, 4)}입니다. ` +
    `초점거리 ${F}픽셀을 곱하면 <b>선에서 ${num(off * F, 1)}픽셀</b> 떨어져 있습니다. ` +
    (r.kept[i] ? `${LIMIT}픽셀 이내라서 남깁니다.` : `${LIMIT}픽셀을 넘어서 버립니다.`);
}

let mode = 0;
// 처음에는 왜곡 때문에 가장 많이 벗어난 맞는 짝을 고른다.
let picked = matches.reduce((b, m, i) => m.right && results[0].dist[i] > (b < 0 ? -1 : results[0].dist[b]) ? i : b, -1);

function draw() {
  const r = results[mode];
  [0, 1].forEach(side => {
    let svg = backgrounds[mode][side];
    if (side === 1) {
      const [a, b, c] = lineOf(r.E, r.pairs[picked][0]);
      const ends = Math.abs(b) > Math.abs(a) ? [-1, 1].map(x => [x, -(a * x + c) / b]) : [-1, 1].map(y => [-(b * y + c) / a, y]);
      const d = "M" + ends.map(p => toView(p).join(" ")).join("L");
      svg += `<path d="${d}" stroke="var(--halo)" stroke-width="4"/><path d="${d}" stroke="var(--accent)" stroke-width="2"/>`;
    }
    for (const kind of ["gone", "good", "wrong", "lost"]) r.pairs.forEach((p, i) => {
      if (stateOf(r, i) === kind) svg += `<g transform="translate(${toView(p[side]).join(" ")})">${MARKS[kind]}</g>`;
    });
    const [x, y] = toView(r.pairs[picked][side]);
    svg += `<circle cx="${x}" cy="${y}" r="10" fill="none" stroke="var(--halo)" stroke-width="5"/><circle cx="${x}" cy="${y}" r="10" fill="none" stroke="var(--accent)" stroke-width="2.5"/>`;
    $("photo" + (side + 1)).innerHTML = svg;
  });
  $("picked").innerHTML = `<b>고른 짝: 에피폴라 선(파란 선)에서 ${r.dist[picked].toFixed(1)}픽셀 벗어남.</b><br>${TEXT[stateOf(r, picked)]}`;
  // 확대 그림: 띠는 허용 범위(±4픽셀)
  const l = lineOf(r.E, r.pairs[picked][0]), side = Math.sign(dot(l, [...r.pairs[picked][1], 1]) * l[1]) || 1;
  const scale = 40 / Math.max(20, r.dist[picked]), py = 55 + side * r.dist[picked] * scale;
  $("zoom").innerHTML = `<rect y="${55 - LIMIT * scale}" width="150" height="${2 * LIMIT * scale}" fill="var(--accent)" opacity=".22"/>
    <path d="M0 55H150" stroke="var(--accent)" stroke-width="2"/>
    <path d="M75 55V${py}" stroke="var(--text)" stroke-dasharray="3 3"/>
    <g transform="translate(75 ${py})">${MARKS[stateOf(r, picked)]}</g>
    <text x="4" y="${side > 0 ? 14 : 104}">띠 = 허용 범위</text>`;
  drawSpace(r, picked);

  const count = (res, kind) => matches.filter((_, i) => stateOf(res, i) === kind).length + "개";
  const icon = kind => `<svg viewBox="-8 -8 16 16" aria-hidden="true">${MARKS[kind]}</svg>`;
  const rows = [
    [icon("good") + "맞는 짝을 남김", res => count(res, "good")],
    [icon("lost") + "맞는 짝을 버림", res => count(res, "lost")],
    [icon("wrong") + "틀린 짝을 남김", res => count(res, "wrong")],
    [icon("gone") + "틀린 짝을 버림", res => count(res, "gone")],
  ];
  $("rows").innerHTML = rows.map(([name, value]) =>
    `<tr><td>${name}</td>${results.map((res, i) => `<td class="${i === mode ? "now" : ""}">${value(res)}</td>`).join("")}</tr>`).join("");
}

$("space").addEventListener("pointerdown", e => $("space").setPointerCapture(e.pointerId));
$("space").addEventListener("pointermove", e => {
  if (!$("space").hasPointerCapture(e.pointerId)) return;
  // 카메라 뒤쪽에서 보는 범위로 제한한다.
  yaw = Math.max(-1.4, Math.min(1.4, yaw + e.movementX * 0.008));
  pitch = Math.max(0, Math.min(1, pitch + e.movementY * 0.008));
  drawSpace(results[mode], picked);
});
$("photo1").addEventListener("click", e => {
  const box = $("photo1").getBoundingClientRect();
  const x = (e.clientX - box.left) / box.width * 360, y = (e.clientY - box.top) / box.height * 270;
  const far = results[mode].pairs.map(p => { const [a, b] = toView(p[0]); return Math.hypot(a - x, b - y); });
  picked = far.indexOf(Math.min(...far));
  draw();
});
draw();
</script>
</body>
</html>
```

틀린 짝 20개 중 19개를 버렸지만, **맞는 짝도 60개 중 24개나 버려졌다.** 버려진 맞는 짝은 대체로 사진 중심에서 더 멀리 있다. 무엇이 문제일까?

## 6 원인은 렌즈 왜곡이다

지금까지는 빛이 렌즈를 곧게 지난다고 생각했다. 이것이 **핀홀 모델**이다. 실제 렌즈에서는 빛이 조금 꺾여서, 사진 가장자리로 갈수록 점이 원래 위치에서 밀려난다. 이것이 **방사 왜곡**이다.

$$
x' = x(1 + k r^2), \qquad y' = y(1 + k r^2), \qquad r^2 = x^2 + y^2
$$

레이의 방향이 틀렸으니 에피폴라 선과도 맞지 않는다. 그래서 맞는 짝도 선에서 벗어나 버려졌다.

왜곡 계수 $k$는 K 행렬 안에 없다. 행렬을 곱하면 직선은 늘 직선으로 남기 때문에, 휘는 것은 따로 계산해야 한다. 되돌릴 때는 찍힌 과정을 거꾸로 따라간다.

1. 픽셀에 $K^{-1}$을 적용해 노멀좌표로 옮긴다. 아직 휘어 있다.
2. $k$로 휘어진 만큼 되돌린다.

아래에서 위쪽 그림은 사진이 찍힐 때, 아래쪽 그림은 되돌릴 때를 보여준다.

```interactive
<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>6. 렌즈 왜곡: 왜 휘고, 어떻게 되돌리나</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #ffffff; --text: #1d2733; --sub: #566373; --line: #c9d1da;
    --box: #eef1f5; --ray: #d9480f; --accent: #1864ab; --lens: #a5d0f0;
    --sky: #d6e8f7; --ground: #dcd6c4;
    --wall: #f0dfc4; --window: #4a6f94; --roof: #a63d2f; --door: #6b4a2e;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #171b21; --text: #e6eaf0; --sub: #a3afbd; --line: #47525f;
      --box: #242b34; --ray: #ff9457; --accent: #74b6f2; --lens: #3d6d92;
      --sky: #26405a; --ground: #4a4536;
      --wall: #87775d; --window: #1f3448; --roof: #d06a58; --door: #3d2a1a;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0 auto; padding: 20px 16px; max-width: 960px;
    background: var(--bg); color: var(--text);
    font: 16px/1.65 system-ui, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif;
    word-break: keep-all;
  }
  h2 { font-size: 1.3rem; margin: 0 0 4px; }
  p { margin: 0 0 12px; max-width: 65ch; }
  .views { display: grid; grid-template-columns: 2.3fr 1fr; gap: 20px; align-items: center; }
  .controls { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 28px; margin-top: 16px; }
  figure { margin: 0; min-width: 0; }
  figcaption { font-size: .875rem; color: var(--sub); margin-top: 4px; }
  svg { display: block; width: 100%; height: auto; }
  svg text { fill: var(--text); font-size: 17px; }
  #photo { border: 1px solid var(--line); }
  label { display: flex; justify-content: space-between; font-weight: 600; }
  output { font-variant-numeric: tabular-nums; }
  input { width: 100%; height: 32px; margin: 0; accent-color: var(--accent); }
  .controls p { min-height: 5em; }
  .next { margin-top: 28px; padding-top: 28px; border-top: 1px solid var(--line); }
  .steps { display: grid; grid-template-columns: 1fr 2.2fr; gap: 24px; }
  .steps h3 { font-size: 1rem; margin: 0; }
  .steps p { font-size: .9rem; margin: 0 0 8px; }
  .steps svg { border: 1px solid var(--line); }
  .steps .calc { font-variant-numeric: tabular-nums; margin: 8px 0 0; }
  .modes { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
  .modes button {
    font: inherit; font-weight: 600; padding: 6px 14px; border-radius: 6px; cursor: pointer;
    border: 1px solid var(--accent); background: transparent; color: var(--accent);
  }
  .modes button[aria-pressed="true"] { background: var(--accent); color: var(--bg); }
  #space { cursor: grab; touch-action: pan-y; user-select: none; }
  #px { cursor: crosshair; }
  sub { line-height: 0; }
  @media (max-width: 640px) {
    .views, .controls, .steps { grid-template-columns: 1fr; }
    #px { max-width: 240px; }
    svg text { font-size: 26px; }
    #photo { max-width: 200px; }
  }
  .steps #px text { font-size: 13px; }
</style>
</head>
<body>

<h2>6. 렌즈 왜곡: 왜 휘고, 어떻게 되돌리나</h2>
<p>건물에서 온 빛이 렌즈를 지나 센서(CCD, CMOS)에 거꾸로 맺힙니다. 핀홀 모델은 빛이 렌즈 중심을 <b>곧게</b> 지난다고 봅니다(점선). 실제 렌즈에서는 빛이 조금 <b>꺾여서</b> 다른 위치에 닿습니다(실선). 이 차이가 <b>방사 왜곡</b>입니다.</p>

<div class="views">
  <figure>
    <svg id="side" viewBox="0 0 660 410" role="img" aria-label="건물의 빛이 렌즈를 지나 센서에 맺히는 모습을 옆에서 본 그림"></svg>
    <figcaption>옆에서 본 모습. 카메라 안쪽은 확대했고, 빛이 꺾이는 정도는 잘 보이도록 3배로 과장했습니다.</figcaption>
  </figure>
  <figure>
    <svg id="photo" viewBox="0 0 240 360" role="img" aria-label="저장된 사진"></svg>
    <figcaption>저장된 사진. 점선은 왜곡이 없을 때의 건물 윤곽입니다.</figcaption>
  </figure>
</div>

<div class="controls">
  <div>
    <label for="f">초점거리 f <output id="fOut" for="f"></output></label>
    <input id="f" type="range" min="15" max="60" step="1" value="26">
    <p id="fText"></p>
  </div>
  <div>
    <label for="k">왜곡 계수 k <output id="kOut" for="k"></output></label>
    <input id="k" type="range" min="-0.3" max="0.3" step="0.01" value="-0.2">
    <p id="kText"></p>
  </div>
</div>

<section class="next">
  <h2>SfM이 되돌릴 때: 픽셀에서 빛의 방향으로</h2>
  <p>SfM은 픽셀마다 "카메라에서 어느 방향으로 뻗은 빛인가"를 알아야 합니다. 그래서 사진을 렌즈 앞 거리 1(Z = 1)에 있는 평면으로 옮깁니다. 이 평면 위의 위치가 <b>노멀좌표</b>입니다. 센서의 상은 렌즈 뒤에 거꾸로 맺히지만, 앞쪽에 바로 세워 놓아도 빛의 방향은 같습니다.</p>
  <div class="steps">
    <figure>
      <h3>① 픽셀좌표</h3>
      <p>원점은 왼쪽 위, 단위는 픽셀입니다. <b>건물의 한 점을 눌러 보세요.</b></p>
      <svg id="px" viewBox="0 0 240 360" role="img" aria-label="픽셀좌표로 본 사진"></svg>
      <p class="calc" id="pxCalc"></p>
    </figure>
    <figure>
      <h3>3차원 공간의 노멀좌표</h3>
      <div class="modes">
        <button type="button" id="mode2" aria-pressed="true">② K⁻¹ 적용</button>
        <button type="button" id="mode3" aria-pressed="false">③ 왜곡 제거</button>
      </div>
      <svg id="space" viewBox="0 0 600 450" role="img" aria-label="카메라, Z=1 평면, 건물을 3차원으로 본 그림"></svg>
      <figcaption>끌어서 돌려 볼 수 있습니다. 건물은 실제로 10m 앞에 있지만, 방향을 유지한 채 가깝게 당겨 그렸습니다.</figcaption>
      <p class="calc" id="spaceCalc"></p>
      <p id="spaceText" style="margin-top:8px"></p>
    </figure>
  </div>
</section>

<script>
const $ = id => document.getElementById(id);

// 건물: 폭 8m, 높이 12m, 거리 10m. 좌표는 거리로 나눈 값(X/Z, Y/Z)이다.
const W = 0.4, H = 0.6;

// SIMPLE_RADIAL: 중심에서의 거리 r에 따라 점을 (1 + k r²)배 옮긴다.
const bend = (r2, k) => 1 + k * r2;

// 사각형의 네 변을 잘게 나눠 왜곡한 뒤 화면 좌표로 바꾼다.
function rect(x1, y1, x2, y2, k, toScreen) {
  const c = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]], pts = [];
  c.forEach(([ax, ay], i) => {
    const [bx, by] = c[(i + 1) % 4];
    for (let s = 0; s < 16; s++) {
      const x = ax + (bx - ax) * s / 16, y = ay + (by - ay) * s / 16;
      const d = bend(x * x + y * y, k);
      pts.push(toScreen(x * d, y * d).map(v => v.toFixed(1)).join(" "));
    }
  });
  return "M" + pts.join("L") + "Z";
}

function building(k, toScreen) {
  const r = (...a) => rect(...a, k, toScreen);
  let windows = "";
  for (let col = 0; col < 4; col++) for (let row = 0; row < 5; row++) {
    const x = -W + .05 + col * .19, y = -H + .12 + row * .18;
    windows += r(x, y, x + .13, y + .11);
  }
  return `<path d="${r(-W, -H, W, H)}" fill="var(--wall)"/>
    <path d="${r(-W, -H, W, -H + .06)}" fill="var(--roof)"/>
    <path d="${windows}" fill="var(--window)"/>
    <path d="${r(-.07, H - .15, .07, H)}" fill="var(--door)"/>`;
}

const OBJ = 65, LENS = 325, AXIS = 190;   // 건물, 렌즈의 x 좌표와 중심축의 y 좌표
const PX = 4.4;                           // 카메라 안쪽: 1mm당 화면 크기
const SLOPE = (170 / H) / (LENS - OBJ);   // 렌즈 양쪽에서 광선이 일직선이 되게 하는 세로 비율
const EXAGGERATE = 3;

function draw() {
  const f = +$("f").value, k = +$("k").value;
  const sx = LENS + PX * f;                  // 센서의 x 좌표
  const sy = PX * f * SLOPE;                 // 정규화 좌표 1의 화면 높이
  const half = 18 * PX * SLOPE;              // 센서 높이의 절반
  const k3 = k * EXAGGERATE;

  let ideal = "", real = "", outside = "", dots = "";
  for (const y of [-H, -H / 2, 0, H / 2, H]) {
    const from = AXIS + y / H * 170;
    const p = AXIS - y * sy, q = AXIS - y * bend(y * y, k3) * sy;
    outside += `M${OBJ} ${from}L${LENS} ${AXIS}`;
    ideal += `M${LENS} ${AXIS}L${sx} ${p}`;
    real += `M${LENS} ${AXIS}L${sx} ${q}`;
    if (Math.abs(q - AXIS) <= half) dots += `<circle cx="${sx}" cy="${q}" r="5" fill="var(--ray)"/>`;
  }
  const top = AXIS - half - 14, h = 2 * half + 28;

  $("side").innerHTML = `
    <clipPath id="inBox"><rect x="${LENS}" y="${top}" width="${sx - LENS}" height="${h}"/></clipPath>
    <clipPath id="onSensor"><rect x="${LENS}" y="${AXIS - half}" width="335" height="${2 * half}"/></clipPath>
    <rect x="${LENS}" y="${top}" width="${sx - LENS}" height="${h}" fill="var(--box)"/>
    ${building(0, (x, y) => [OBJ + x * 130, AXIS + y / H * 170])}
    <g clip-path="url(#onSensor)">${building(k3, (x, y) => [sx + x * sy * .35, AXIS - y * sy])}</g>
    <ellipse cx="${LENS}" cy="${AXIS}" rx="11" ry="${half + 8}" fill="var(--lens)" stroke="var(--accent)"/>
    <g fill="none" stroke="var(--ray)" stroke-width="2">
      <path d="${outside}"/>
      <path clip-path="url(#inBox)" d="${real}"/>
      <path clip-path="url(#inBox)" d="${ideal}" stroke="var(--text)" stroke-width="1.5" stroke-dasharray="5 4"/>
    </g>
    <line x1="${sx}" y1="${AXIS - half}" x2="${sx}" y2="${AXIS + half}" stroke="var(--accent)" stroke-width="4"/>
    ${dots}
    <path d="M${LENS} ${top + h + 12}v12 m0-6H${sx} m0-6v12" stroke="var(--text)" fill="none"/>
    <text x="${LENS}" y="${top - 12}" text-anchor="middle">렌즈</text>
    <text x="${sx}" y="${top - 12}" text-anchor="middle">센서</text>
    <text x="${(LENS + sx) / 2}" y="${top + h + 50}" text-anchor="middle">f = ${f}mm</text>
    <text x="6" y="393">높이 12m, 거리 10m</text>`;

  const toPhoto = (x, y) => [120 + 10 * f * x, 180 + 10 * f * y];
  $("photo").innerHTML = `
    <rect width="240" height="180" fill="var(--sky)"/>
    <rect y="180" width="240" height="180" fill="var(--ground)"/>
    ${building(k, toPhoto)}
    <path d="${rect(-W, -H, W, H, 0, toPhoto)}" fill="none" stroke="var(--text)" stroke-width="1.5" stroke-dasharray="6 5"/>`;

  $("fOut").textContent = f + "mm";
  const imageTop = f * H * Math.max(bend(H * H, k), bend(W * W + H * H, k));  // 상의 위쪽 끝 (mm)
  $("fText").textContent = imageTop > 18
    ? "상이 센서보다 커져서 건물의 위아래가 잘립니다. f가 길수록 좁은 범위를 크게 찍습니다."
    : "센서가 렌즈에서 멀어질수록 상이 커집니다. f가 짧을수록 넓은 범위를 작게 찍습니다.";
  $("kOut").textContent = k.toFixed(2);
  $("kText").textContent =
    k < 0 ? "빛이 중심 쪽으로 꺾입니다. 가장자리가 안으로 당겨져 건물이 볼록해집니다(술통형 왜곡)."
    : k > 0 ? "빛이 바깥쪽으로 꺾입니다. 가장자리가 밖으로 밀려나 건물 변이 오목해집니다(실패형 왜곡)."
    : "실선과 점선이 겹칩니다. 왜곡이 없는 핀홀 모델과 같습니다.";
}

// 왜곡 제거: r' = r (1 + k r²)를 만족하는 r을 뉴턴 방법으로 찾는다.
function undistort(x, y, k) {
  const rd = Math.hypot(x, y);
  if (rd === 0) return [0, 0];
  const limit = k < 0 ? 0.999 / Math.sqrt(-3 * k) : Infinity;   // 이보다 멀면 되돌릴 수 없다
  let r = Math.min(rd, limit);
  for (let i = 0; i < 30; i++) r = Math.min(r - (r * bend(r * r, k) - rd) / (1 + 3 * k * r * r), limit);
  return [x * r / rd, y * r / rd];
}

const CX = 120, CY = 180;          // 주점 (픽셀)
let point = [0.35, -0.48];         // 고른 점의 왜곡 없는 노멀좌표
let removed = false;               // ③ 왜곡 제거 단계인지
let yaw = 1.05, pitch = 0.2;       // 3D 장면을 보는 각도 (라디안)
const FAR = 2.4;                   // 3D 장면에서 건물을 그리는 거리

// 3D 점을 화면 좌표로 바꾼다. X는 오른쪽, Y는 아래, Z는 앞쪽이다.
function project(X, Y, Z) {
  Z -= 1.2;
  const x = X * Math.cos(yaw) + Z * Math.sin(yaw), z = Z * Math.cos(yaw) - X * Math.sin(yaw);
  return [300 + 110 * x, 245 + 110 * (Y * Math.cos(pitch) - z * Math.sin(pitch))];
}
const show = v => v.toFixed(3).replace("-", "−");

function drawSteps() {
  const f = 10 * $("f").value, k = +$("k").value;   // f는 픽셀 단위 (1mm = 10픽셀)
  const [x, y] = point, d = bend(x * x + y * y, k);
  const xd = x * d, yd = y * d;                     // 휘어진 노멀좌표
  const u = f * xd + CX, v = f * yd + CY;           // 픽셀좌표
  const seen = u >= 0 && u <= 240 && v >= 0 && v <= 360;
  const dot = ([a, b]) => seen ? `<circle cx="${a}" cy="${b}" r="6" fill="var(--ray)" stroke="var(--bg)" stroke-width="2"/>` : "";

  // ① 픽셀좌표
  $("px").innerHTML = `
    <rect width="240" height="180" fill="var(--sky)"/><rect y="180" width="240" height="180" fill="var(--ground)"/>
    ${building(k, (a, b) => [CX + f * a, CY + f * b])}
    <path d="M2 2H70 l-7-4m7 4l-7 5M2 2V70l-4-7m4 7l5-7" fill="none" stroke="var(--accent)" stroke-width="3"/>
    <text x="76" y="14">u</text><text x="8" y="84">v</text>
    ${seen ? `<path d="M${u} 0V${v}H0" fill="none" stroke="var(--ray)" stroke-width="1.5" stroke-dasharray="4 4"/>` : ""}
    ${dot([u, v])}`;

  // ②, ③ 노멀좌표를 3차원 공간의 Z = 1 평면에 놓는다.
  const w = CX / f, h = CY / f, edge = [];          // 사진 테두리
  for (const [ax, ay, bx, by] of [[-w, -h, w, -h], [w, -h, w, h], [w, h, -w, h], [-w, h, -w, -h]])
    for (let i = 0; i < 24; i++) edge.push([ax + (bx - ax) * i / 24, ay + (by - ay) * i / 24]);
  const onPlane = (a, b) => project(a, b, 1);
  const onHouse = (a, b) => project(a * FAR, b * FAR, FAR);
  const border = "M" + (removed ? edge.map(q => undistort(...q, k)) : edge).map(q => onPlane(...q).join(" ")).join("L") + "Z";

  const [nx, ny] = removed ? undistort(xd, yd, k) : [xd, yd];   // 지금 단계의 노멀좌표
  const O = project(0, 0, 0), P = onPlane(nx, ny), Q = onHouse(nx, ny), T = onHouse(x, y);
  const seg = (a, b, attr) => `<path d="M${a.join(" ")}L${b.join(" ")}" fill="none" ${attr}/>`;
  const axis = (end, name) => seg(O, project(...end), 'stroke="var(--accent)" stroke-width="2.5"') +
    `<text x="${project(...end.map(c => c * 1.2))[0]}" y="${project(...end.map(c => c * 1.2))[1] + 5}" text-anchor="middle">${name}</text>`;
  const ray = 'stroke="var(--ray)" stroke-width="2.5"';
  const label = project(0, -0.72, 1);
  const frame = "M" + [[-.5, -.72], [.5, -.72], [.5, .72], [-.5, .72]].map(q => onPlane(...q).join(" ")).join("L") + "Z";
  const target = 'stroke="var(--text)" stroke-width="2" stroke-dasharray="4 4"';   // 원래 점으로 가는 방향

  // 먼 것부터 차례로 그린다: 건물, 평면, 카메라
  $("space").innerHTML = `
    <clipPath id="planeClip"><path d="${border}"/></clipPath>
    ${building(0, onHouse)}
    ${seen ? `<circle cx="${T[0]}" cy="${T[1]}" r="7" fill="none" stroke="var(--text)" stroke-width="2"/>
      ${seg(onPlane(x, y), T, target)}${seg(P, Q, ray)}<circle cx="${Q[0]}" cy="${Q[1]}" r="4.5" fill="var(--ray)"/>` : ""}
    <path d="${frame}" fill="var(--box)" fill-opacity=".55" stroke="var(--accent)" stroke-width="2"/>
    <g clip-path="url(#planeClip)" opacity=".9">${building(removed ? 0 : k, onPlane)}</g>
    ${seg(O, onPlane(0, 0), 'stroke="var(--accent)" stroke-width="2" stroke-dasharray="5 4"')}
    <text x="${label[0]}" y="${label[1] - 10}" text-anchor="middle">Z = 1 평면</text>
    ${axis([0.4, 0, 0], "X")}${axis([0, 0.4, 0], "Y")}${axis([0, 0, 0.45], "Z")}
    ${seen ? seg(O, onPlane(x, y), target) + seg(O, P, ray) + `<circle cx="${P[0]}" cy="${P[1]}" r="6" fill="var(--ray)" stroke="var(--bg)" stroke-width="2"/>` : ""}
    <circle cx="${O[0]}" cy="${O[1]}" r="6" fill="var(--text)"/>
    <text x="${O[0] - 14}" y="${O[1] + 6}" text-anchor="end">카메라</text>`;

  $("mode2").setAttribute("aria-pressed", !removed);
  $("mode3").setAttribute("aria-pressed", removed);
  if (!seen) {
    $("pxCalc").textContent = "고른 점이 사진 밖으로 나갔습니다. f를 줄이거나 다른 점을 누르세요.";
    $("spaceCalc").textContent = $("spaceText").textContent = "";
    return;
  }
  $("pxCalc").innerHTML = `u = ${u.toFixed(1)}<br>v = ${v.toFixed(1)}`;
  $("spaceCalc").innerHTML = removed
    ? `x = ${show(xd)} ÷ ${d.toFixed(3)} = <b>${show(nx)}</b><br>y = ${show(yd)} ÷ ${d.toFixed(3)} = <b>${show(ny)}</b><br>빛의 방향 = (${show(nx)}, ${show(ny)}, 1)`
    : `x′ = (${u.toFixed(1)} − ${CX}) ÷ ${f} = <b>${show(xd)}</b><br>y′ = (${v.toFixed(1)} − ${CY}) ÷ ${f} = <b>${show(yd)}</b><br>f ${f / 10}mm는 픽셀 단위로 ${f}입니다(1mm = 10픽셀).`;
  $("spaceText").textContent = removed
    ? "휘어진 만큼 되돌리면(1 + k r²로 나누면) 빛이 건물의 원래 점(빈 원)에 정확히 닿습니다. f와 k를 바꿔도 이 방향은 그대로입니다."
    : k === 0 ? "왜곡이 없어서(k = 0) 빛이 건물의 원래 점(빈 원)에 바로 닿습니다."
    : "사진 중심을 원점으로 옮기고 f로 나눈 위치입니다. 아직 휘어 있어서 빛(실선)이 건물의 원래 점(빈 원)을 빗나갑니다. 점선이 원래 방향입니다.";
}

$("px").addEventListener("click", e => {
  const box = $("px").getBoundingClientRect(), f = 10 * $("f").value;
  const u = (e.clientX - box.left) / box.width * 240, v = (e.clientY - box.top) / box.height * 360;
  const [x, y] = undistort((u - CX) / f, (v - CY) / f, +$("k").value);
  if (Math.abs(x) > W || Math.abs(y) > H) return;   // 건물 위의 점만 고른다
  point = [x, y];
  drawSteps();
});

$("mode2").addEventListener("click", () => { removed = false; drawSteps(); });
$("mode3").addEventListener("click", () => { removed = true; drawSteps(); });
$("space").addEventListener("pointerdown", e => $("space").setPointerCapture(e.pointerId));
$("space").addEventListener("pointermove", e => {
  if (!$("space").hasPointerCapture(e.pointerId)) return;
  // 카메라 뒤쪽에서 보는 범위로 제한한다.
  yaw = Math.max(-1.4, Math.min(1.4, yaw + e.movementX * 0.008));
  pitch = Math.max(-0.2, Math.min(0.4, pitch + e.movementY * 0.008));
  drawSteps();
});

function update() { draw(); drawSteps(); }
// 화면을 한 번 그리는 동안 여러 번 움직여도 한 번만 다시 그린다.
let waiting = false;
function drawSoon() {
  if (waiting) return;
  waiting = true;
  requestAnimationFrame(() => { waiting = false; update(); });
}
$("f").addEventListener("input", drawSoon);
$("k").addEventListener("input", drawSoon);
update();
</script>
</body>
</html>
```

## 7 왜곡을 없애고 다시 RANSAC

같은 짝 80개에서 점의 왜곡을 없앤 뒤 RANSAC을 다시 한다. 사진 전체를 펼 필요는 없고, **특징점의 좌표만** 바꾸면 된다.

```interactive
<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>7. 왜곡을 없애고 다시 RANSAC</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #ffffff; --text: #1d2733; --sub: #566373; --line: #c9d1da; --accent: #1864ab;
    --good: #12803f; --lost: #d6221f; --wrong: #7a2fbf; --gone: #6b7683; --halo: #ffffff;
    --sky: #d6e8f7; --ground: #dcd6c4; --tile: #bdb59f;
    --wallA: #f0dfc4; --wallB: #d3b98f; --roof: #a63d2f; --window: #4a6f94; --door: #6b4a2e;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #171b21; --text: #e6eaf0; --sub: #a3afbd; --line: #47525f; --accent: #74b6f2;
      --good: #6fe09a; --lost: #ff8078; --wrong: #cfa6ff; --gone: #aab4c0; --halo: #10141a;
      --sky: #26405a; --ground: #4a4536; --tile: #676048;
      --wallA: #87775d; --wallB: #665842; --roof: #d06a58; --window: #1f3448; --door: #3d2a1a;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0 auto; padding: 20px 16px; max-width: 960px;
    background: var(--bg); color: var(--text);
    font: 16px/1.65 system-ui, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif;
    word-break: keep-all;
  }
  h2 { font-size: 1.3rem; margin: 0 0 4px; }
  h3 { font-size: 1rem; margin: 0 0 4px; }
  p { margin: 0 0 12px; max-width: 65ch; }
  figure { margin: 0; min-width: 0; }
  .note { font-size: .875rem; color: var(--sub); }
  .modes { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 16px; }
  .modes button {
    font: inherit; font-weight: 600; padding: 6px 16px; border-radius: 6px; cursor: pointer;
    border: 1px solid var(--accent); background: transparent; color: var(--accent);
  }
  .modes button[aria-pressed="true"] { background: var(--accent); color: var(--bg); }
  .photos { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  svg { display: block; width: 100%; height: auto; }
  .photos svg { border: 1px solid var(--line); }
  #photo1 { cursor: pointer; }
  #space { border: 1px solid var(--line); cursor: grab; touch-action: pan-y; user-select: none; }
  #space text { fill: var(--text); font-size: 15px; paint-order: stroke; stroke: var(--halo); stroke-width: 4px; }
  .formula { margin: 20px 0; }
  .formula div { overflow-x: auto; padding: 4px 0 10px; }
  .formula p { margin: 8px 0 2px; }
  math { font-size: 1.1rem; }
  mtable {      /* 행렬 높이에 맞는 대괄호 */
    margin: 0 4px; padding: 2px 4px;
    border: solid currentColor; border-width: 0 1.5px;
    background:
      linear-gradient(currentColor, currentColor) 0 0 / 6px 1.5px,
      linear-gradient(currentColor, currentColor) 0 100% / 6px 1.5px,
      linear-gradient(currentColor, currentColor) 100% 0 / 6px 1.5px,
      linear-gradient(currentColor, currentColor) 100% 100% / 6px 1.5px;
    background-repeat: no-repeat;
  }
  .detail { display: flex; gap: 16px; align-items: center; margin: 12px 0; }
  .detail p { margin: 0; }
  #zoom { width: 150px; flex: none; border: 1px solid var(--line); }
  #zoom text { fill: var(--text); font-size: 11px; }
  table { border-collapse: collapse; font-variant-numeric: tabular-nums; margin: 4px 0 16px; }
  th, td { text-align: left; padding: 5px 20px 5px 0; border-bottom: 1px solid var(--line); vertical-align: middle; }
  th { font-weight: 600; }
  td svg { width: 18px; display: inline-block; vertical-align: -3px; margin-right: 6px; }
  tr :nth-child(n+2) { white-space: nowrap; }
  .now { font-weight: 700; }
  @media (max-width: 640px) {
    .photos { grid-template-columns: 1fr; }
    #space text { font-size: 26px; }
    th, td { padding-right: 10px; font-size: .9rem; }
  }
</style>
</head>
<body>

<h2>7. 왜곡을 없애고 다시 RANSAC</h2>
<p>5번과 같은 짝 80개입니다. 6번처럼 점의 왜곡을 없앤 뒤 RANSAC을 다시 하면, 맞는 짝이 거의 모두 에피폴라 선 가까이로 돌아옵니다. 버튼을 눌러 비교해 보세요.</p>

<div class="modes">
  <button type="button" id="off">왜곡을 남겼을 때 (5번)</button>
  <button type="button" id="on">왜곡을 없앤 뒤</button>
</div>

<div class="photos">
  <figure><h3>사진 1 (점을 눌러 보세요)</h3><svg id="photo1" viewBox="0 0 360 270" role="img" aria-label="사진 1의 특징점"></svg></figure>
  <figure><h3>사진 2</h3><svg id="photo2" viewBox="0 0 360 270" role="img" aria-label="사진 2의 특징점과 에피폴라 선"></svg></figure>
</div>
<div class="detail">
  <svg id="zoom" viewBox="0 0 150 110" role="img" aria-label="고른 점과 에피폴라 선을 확대한 그림"></svg>
  <p id="picked" aria-live="polite"></p>
</div>

<figure>
  <h3>3차원에서 본 고른 짝</h3>
  <svg id="space" viewBox="0 0 720 440" role="img" aria-label="두 카메라와 물체의 점이 이루는 에피폴라 평면을 3차원으로 본 그림"></svg>
  <p class="note" id="spaceNote" style="margin-top:6px"></p>
</figure>

<section class="formula">
  <h3>카메라 1에서 카메라 2로 옮기는 식</h3>
  <p>카메라 1에서 본 3D 점 X₁에 회전 R과 이동 t를 적용하면, 카메라 2에서 본 같은 점 X₂가 됩니다.</p>
  <div id="moveRule"></div>
  <p id="moveText">고른 짝의 숫자를 넣으면 이렇습니다.</p>
  <div id="moveNumbers"></div>
  <p id="moveResult"></p>
  <p><b>여기서 E가 나옵니다.</b> 이동 t, 카메라 1의 선을 돌린 R x₁, 카메라 2의 선 x₂는 모두 에피폴라 평면 위에 있어야 합니다. 이 조건을 식으로 쓰면 다음과 같습니다.</p>
  <div id="essentialRule"></div>
  <p id="essentialResult"></p>
</section>

<table>
  <thead><tr><th>RANSAC 결과</th><th id="offHead">왜곡 남김</th><th id="onHead">왜곡 없앰</th></tr></thead>
  <tbody id="rows"></tbody>
</table>
<p class="note">짝은 설명을 위해 만든 것입니다(맞는 짝 60개, 틀린 짝 20개). E는 이 짝들로 브라우저에서 직접 계산합니다. RANSAC은 무작위로 뽑기 때문에, 왜곡을 남긴 경우 남는 짝의 수는 실행할 때마다 달라질 수 있습니다. 여기서는 한 번의 결과를 고정해 보여줍니다. 사진은 1800×1350픽셀, f = 1500픽셀, k = −0.25로 가정했습니다. "왜곡 없앰"에서는 보기 쉽게 사진도 폈지만, 계산에 필요한 것은 점의 좌표뿐입니다.</p>

<script>
const $ = id => document.getElementById(id);
const K1 = -0.25, F = 1500, LIMIT = 4;     // 왜곡 계수, 초점거리(픽셀), 허용 오차(픽셀)
const VIEW = 300;                          // 화면에서 노멀좌표 1의 크기 (실제 사진의 1/5)

// 늘 같은 결과가 나오도록 씨앗을 고정한 난수
let seed = 7;
const random = () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ----- 벡터와 행렬 -----
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const n = Math.hypot(...a); return a.map(v => v / n); };
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mulV = (M, v) => M.map(r => dot(r, v));
const T = M => M[0].map((_, j) => M.map(r => r[j]));
const mul = (M, N) => { const Nt = T(N); return M.map(r => Nt.map(c => dot(r, c))); };
const outer = (a, b, s = 1) => a.map(x => b.map(y => s * x * y));
const addM = (...Ms) => Ms[0].map((r, i) => r.map((_, j) => Ms.reduce((s, M) => s + M[i][j], 0)));

// 대칭 행렬의 고유벡터를 고윳값이 큰 순서로 돌려준다 (야코비 방법).
function eigen(M) {
  const n = M.length, A = M.map(r => [...r]), V = A.map((_, i) => A.map((_, j) => +(i === j)));
  for (let sweep = 0; sweep < 30; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      off += A[p][q] ** 2;
      if (Math.abs(A[p][q]) < 1e-15) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]);
      const t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.hypot(th, 1)), c = 1 / Math.hypot(t, 1), s = t * c;
      for (let i = 0; i < n; i++) { const a = A[i][p], b = A[i][q]; A[i][p] = c * a - s * b; A[i][q] = s * a + c * b; }
      for (let i = 0; i < n; i++) { const a = A[p][i], b = A[q][i]; A[p][i] = c * a - s * b; A[q][i] = s * a + c * b; }
      for (let i = 0; i < n; i++) { const a = V[i][p], b = V[i][q]; V[i][p] = c * a - s * b; V[i][q] = s * a + c * b; }
    }
    if (off < 1e-22) break;
  }
  return A.map((r, i) => i).sort((a, b) => A[b][b] - A[a][a]).map(i => ({ value: A[i][i], vector: V.map(r => r[i]) }));
}

// ----- 장면: 첫 자료와 같은 45도 돌아간 건물과 바닥, 카메라 두 대 -----
const CENTER = [0, 0, 11.3], HALF = 2.5, TALL = 3.2, C45 = Math.SQRT1_2;
const add = (a, b, s = 1) => a.map((v, i) => v + b[i] * s);
const A = [C45, 0, C45], B = [-C45, 0, C45];     // 상자의 가로 두 방향
const wall = (normal, side, color, parts) => ({ normal, color, parts,
  at: (s, y) => add(add(CENTER, normal, HALF), side, s).map((v, i) => i === 1 ? y : v) });
const windowsA = [], windowsB = [];
for (let row = 0; row < 4; row++) {
  const y = -2.5 + row * 1.4;
  for (const s of [-1.9, -0.5, 0.9]) windowsA.push([s, y, s + 1, y + 0.9, "--window"]);
  if (row < 3) for (const s of [-1.9, 0.5]) windowsB.push([s, y, s + 1.4, y + 0.9, "--window"]);
}
const door = [-0.6, 1.5, 0.6, TALL, "--door"], band = [-HALF, -TALL, HALF, -TALL + 0.4, "--roof"];
const walls = [
  wall(A.map(v => -v), B, "--wallA", [band, ...windowsA]),         // 왼쪽 앞면
  wall(B.map(v => -v), A, "--wallB", [band, ...windowsB, door]),   // 오른쪽 앞면
  wall(A, B, "--wallB", [band]),
  wall(B, A, "--wallA", [band]),
];
const roof = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => add(add([0, -TALL, CENTER[2]], A, a * HALF), B, b * HALF));
const box = ([s1, y1, s2, y2]) => [[s1, y1], [s2, y1], [s2, y2], [s1, y2]];

const makeCamera = x => {
  const pos = [x, 0, 0], front = unit(sub(CENTER, pos));
  return { pos, R: [[front[2], 0, -front[0]], [0, 1, 0], front] };
};
const cams = [makeCamera(-2.8), makeCamera(2.8)];
const normal = (cam, p) => { const q = mulV(cam.R, sub(p, cam.pos)); return [q[0] / q[2], q[1] / q[2]]; };

const tiles = [];
for (let x = -7; x <= 7; x++) for (let z = 7; z <= 13; z++) if (z < CENTER[2] - HALF / C45 - 0.3 + Math.abs(x)) tiles.push([x, z]);

// ----- 렌즈 왜곡 -----
const distort = ([x, y], k = K1) => { const d = 1 + k * (x * x + y * y); return [x * d, y * d]; };
function undistort([x, y]) {
  const rd = Math.hypot(x, y); let r = rd;
  for (let i = 0; i < 30; i++) r -= (r * (1 + K1 * r * r) - rd) / (1 + 3 * K1 * r * r);
  return rd ? [x * r / rd, y * r / rd] : [0, 0];
}

// ----- 짝 만들기: 맞는 짝 60개 + 틀린 짝 20개 -----
const inside = ([x, y]) => Math.abs(x) < 0.58 && Math.abs(y) < 0.43;
const visible = p => cams.every(c => inside(normal(c, p)));
const seenBy = (cam, p) => distort(normal(cam, p)).map(v => v + gauss() * 0.5 / F);   // 위치 오차 0.5픽셀
// 틀린 짝: 똑같이 생긴 다른 창문의 같은 모서리와 짝지어진다.
const others = [], rest = [];
[[walls[0], windowsA, 3], [walls[1], windowsB, 2]].forEach(([w, list, wrong]) => [0, 1, 2, 3].forEach(corner => {
  const same = shuffle(list.map(q => w.at(...box(q)[corner])).filter(visible));
  const group = same.splice(0, wrong);
  group.forEach((p, i) => others.push([p, group[(i + 1) % group.length]]));
  rest.push(...same);
}));
rest.push(...box(door).slice(0, 2).map(q => walls[1].at(...q)), ...tiles.map(([x, z]) => [x, TALL, z]).filter(visible));
const matches = shuffle(rest).slice(0, 60).map(p => ({ right: true, raw: [seenBy(cams[0], p), seenBy(cams[1], p)] }));
others.forEach(([p, q]) => matches.push({ right: false, raw: [seenBy(cams[0], p), seenBy(cams[1], q)] }));

// ----- E 계산과 RANSAC -----
// 짝들에 가장 잘 맞는 E (8점 알고리즘). 특이값을 (1, 1, 0)으로 맞춰 E의 조건을 지킨다.
function solveE(pairs) {
  const M = Array.from({ length: 9 }, () => new Array(9).fill(0));
  for (const [[x, y], [u, v]] of pairs) {
    const a = [u * x, u * y, u, v * x, v * y, v, x, y, 1];
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) M[i][j] += a[i] * a[j];
  }
  const e = eigen(M)[8].vector, E = [e.slice(0, 3), e.slice(3, 6), e.slice(6)];
  const [a, b] = eigen(mul(T(E), E)).map(v => v.vector);
  const u1 = unit(mulV(E, a)), w = mulV(E, b), u2 = unit(sub(w, u1.map(c => c * dot(u1, w))));
  return { E: addM(outer(u1, a), outer(u2, b)), U: [u1, u2, cross(u1, u2)], V: [a, b, cross(a, b)] };
}
// 사진 2의 점이 에피폴라 선에서 벗어난 거리 (픽셀)
const lineOf = (E, p) => mulV(E, [...p, 1]);
const distance = (E, [p, q]) => { const l = lineOf(E, p); return Math.abs(dot(l, [...q, 1])) / Math.hypot(l[0], l[1]) * F; };

function ransac(pairs) {
  let best = { count: -1 };
  const tryModel = model => {
    const count = pairs.filter(p => distance(model.E, p) <= LIMIT).length;
    if (count > best.count) { best = { ...model, count }; return true; }
    return false;
  };
  for (let n = 0; n < 5000; n++) {
    const pick = new Set();
    while (pick.size < 8) pick.add(Math.floor(random() * pairs.length));
    // 더 좋은 E를 찾으면, 거기에 맞는 짝 전체로 다시 계산해 본다.
    if (tryModel(solveE([...pick].map(i => pairs[i]))))
      while (best.count >= 8 && tryModel(solveE(pairs.filter(p => distance(best.E, p) <= LIMIT))));
  }
  // 마지막으로 남은 짝 전체로 E를 다시 계산한다.
  const last = solveE(pairs.filter(p => distance(best.E, p) <= LIMIT));
  return pairs.filter(p => distance(last.E, p) <= LIMIT).length >= best.count ? last : best;
}

// 구한 E에서 나온 카메라 자세가 정답과 얼마나 다른지 (도)
const trueR = mul(cams[1].R, T(cams[0].R)), trueT = unit(mulV(cams[1].R, sub(cams[0].pos, cams[1].pos)));
const degree = c => Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI;
function poseError({ U, V }) {
  const base = outer(U[2], V[2]), turn = addM(outer(U[1], V[0]), outer(U[0], V[1], -1));
  const Rs = [addM(base, turn), addM(base, turn.map(r => r.map(v => -v)))];
  const angles = Rs.map(R => { const D = mul(R, T(trueR)); return degree((D[0][0] + D[1][1] + D[2][2] - 1) / 2); });
  const rotation = Math.min(...angles), sign = Math.sign(dot(U[2], trueT));
  // E에서는 자세 후보가 네 개 나온다. 여기서는 정답에 가까운 것을 고른다.
  return { rotation, direction: degree(Math.abs(dot(U[2], trueT))), R: Rs[angles.indexOf(rotation)], t: U[2].map(v => v * sign) };
}

const results = [false, true].map(fix => {
  const pairs = matches.map(m => fix ? m.raw.map(undistort) : m.raw);
  const model = ransac(pairs);
  const dist = pairs.map(p => distance(model.E, p));
  return { fix, pairs, E: model.E, dist, kept: dist.map(d => d <= LIMIT), pose: poseError(model) };
});

// ----- 화면 -----
const toView = ([x, y]) => [180 + VIEW * x, 135 + VIEW * y];
function scenery(cam, k) {
  const path = (pts, close) => {      // 3D 꼭짓점을 잇는 선을 잘게 나눠 휘어지게 그린다
    const out = [], n = pts.length;
    for (let i = 0; i < (close ? n : n - 1); i++) for (let s = 0; s < 12; s++)
      out.push(pts[i].map((v, j) => v + (pts[(i + 1) % n][j] - v) * s / 12));
    if (!close) out.push(pts[n - 1]);
    return "M" + out.map(p => toView(distort(normal(cam, p), k)).map(v => v.toFixed(1)).join(" ")).join("L") + (close ? "Z" : "");
  };
  const face = w => [[-HALF, -TALL, HALF, TALL, w.color], ...w.parts].map(q =>
    `<path d="${path(box(q).map(v => w.at(...v)), true)}" fill="var(${q[4]})"/>`).join("");
  const near = ([x, z]) => Math.hypot(...normal(cam, [x, TALL, z])) < 1;
  const has = (x, z) => tiles.some(t => t[0] === x && t[1] === z);
  let lines = "";
  for (const [x, z] of tiles) for (const [a, b] of [[x + 1, z], [x, z + 1]])
    if (has(a, b) && near([x, z]) && near([a, b])) lines += path([[x, TALL, z], [a, TALL, b]], false);
  return `<rect width="360" height="135" fill="var(--sky)"/><rect y="135" width="360" height="135" fill="var(--ground)"/>
    <path d="${lines}" fill="none" stroke="var(--tile)"/>
    ${face(walls[0])}${face(walls[1])}`;
}
const backgrounds = [K1, 0].map(k => cams.map(c => scenery(c, k)));

const MARKS = {
  good: `<circle r="4" fill="var(--good)" stroke="var(--halo)" stroke-width="1.2"/>`,
  lost: `<path d="M-4-4 4 4M-4 4 4-4" stroke="var(--halo)" stroke-width="5"/><path d="M-4-4 4 4M-4 4 4-4" stroke="var(--lost)" stroke-width="2.6"/>`,
  wrong: `<path d="M0-5 5 4H-5Z" fill="var(--wrong)" stroke="var(--halo)" stroke-width="1.2"/>`,
  gone: `<circle r="3.2" fill="none" stroke="var(--gone)" stroke-width="1.6"/>`,
};
const stateOf = (r, i) => matches[i].right ? (r.kept[i] ? "good" : "lost") : (r.kept[i] ? "wrong" : "gone");
const TEXT = {
  good: "맞는 짝이고, 선에 가까워서 남았습니다.",
  lost: "맞는 짝인데, 선에서 벗어나 버려졌습니다.",
  wrong: "틀린 짝인데, 우연히 선 가까이에 있어서 남았습니다.",
  gone: "틀린 짝이고, 선에서 벗어나 버려졌습니다.",
};

// ----- 3D 장면 -----
let yaw = 1, pitch = 0.3;
let center = [0, 0, 5], zoom = 40;   // 고른 짝이 화면에 들어오도록 drawSpace에서 맞춘다
const along = (a, d, s) => a.map((v, i) => v + d[i] * s);
function project(p) {
  const [X, Y, Z] = sub(p, center);
  const x = X * Math.cos(yaw) + Z * Math.sin(yaw), z = Z * Math.cos(yaw) - X * Math.sin(yaw);
  return [360 + zoom * x, 220 + zoom * (Y * Math.cos(pitch) - z * Math.sin(pitch))];
}
const shape = pts => "M" + pts.map(p => project(p).map(v => v.toFixed(1)).join(" ")).join("L");
function drawBuilding() {               // 보이는 벽만 흐리게 그린다
  const look = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  const faces = walls.filter(w => dot(w.normal, look) < 0).map(w => [[-HALF, -TALL, HALF, TALL, w.color], ...w.parts].map(q =>
    `<path d="${shape(box(q).map(v => w.at(...v)))}Z" fill="var(${q[4]})"/>`).join("")).join("");
  return `<g opacity=".55">${faces}<path d="${shape(roof)}Z" fill="var(--roof)"/></g>`;
}
const DEPTH = 1.9;                 // 카메라 앞에 사진을 세우는 거리

function drawSpace(r, i) {
  // 카메라 1은 제자리에, 카메라 2는 구한 E에서 나온 자세로 놓는다. 두 카메라 사이는 실제와 같은 5.6m로 둔다.
  const R2 = mul(r.pose.R, cams[0].R), move = mulV(T(R2), r.pose.t.map(v => v * 5.6));
  const poses = [{ pos: cams[0].pos, R: cams[0].R }, { pos: sub(cams[0].pos, move), R: R2 }];
  const ray = (k, [x, y]) => mulV(T(poses[k].R), [x, y, 1]);
  const [p, q] = r.pairs[i], state = stateOf(r, i);
  const color = `var(--${state})`;

  // q에서 가장 가까운 에피폴라 선 위의 점(foot)과, 벗어난 정도를 과장한 점(shown)
  const l2 = lineOf(r.E, p), off = dot(l2, [...q, 1]) / (l2[0] ** 2 + l2[1] ** 2);
  const foot = [q[0] - off * l2[0], q[1] - off * l2[1]];
  const factor = Math.min(8, 500 / r.dist[i]);
  const shown = [foot[0] + off * factor * l2[0], foot[1] + off * factor * l2[1]];
  const l1 = mulV(T(r.E), [...foot, 1]);

  // 선 1이 평면 안의 선(foot)과 만나는 곳
  const d1 = ray(0, p), d2 = ray(1, foot), w = sub(poses[0].pos, poses[1].pos);
  const a = dot(d1, d1), b = dot(d1, d2), c = dot(d2, d2), det = a * c - b * b;
  let depth = (b * dot(d2, w) - c * dot(d1, w)) / det;
  const meets = depth > 2.5 && depth < 16 && (a * dot(d2, w) - b * dot(d1, w)) / det > 0;
  if (!meets) depth = 9;
  const X = along(poses[0].pos, d1, depth);
  const reach = Math.hypot(...sub(X, poses[1].pos)) / Math.hypot(...ray(1, shown));
  const end = along(poses[1].pos, ray(1, shown), reach);

  const middle = along(cams[0].pos, [1, 0, 0], 2.8), toX = sub(X, middle);
  center = along(middle, toX, 0.5);
  zoom = 250 / (Math.hypot(...toX) / 2 + 1.3);

  let svg = drawBuilding();

  // 에피폴라 평면과 두 사진
  const [O1, O2] = poses.map(v => v.pos);
  svg += `<path d="${shape([O1, O2, X])}Z" fill="var(--accent)" fill-opacity=".25" stroke="var(--accent)" stroke-dasharray="4 4"/>`;
  poses.forEach((pose, k) => {
    const at = v => along(pose.pos, ray(k, v), DEPTH), corner = (x, y) => project(at([(x - 180) / VIEW, (y - 135) / VIEW]));
    const o = corner(0, 0), u = corner(360, 0), v = corner(0, 270), g = corner(360, 270);
    const m = [(u[0] - o[0]) / 360, (u[1] - o[1]) / 360, (v[0] - o[0]) / 270, (v[1] - o[1]) / 270, ...o];
    const [la, lb, lc] = k ? l2 : l1, L = 1.5;
    const ends = Math.abs(lb) > Math.abs(la) ? [[-L, (la * L - lc) / lb], [L, -(la * L + lc) / lb]] : [[(lb * L - lc) / la, -L], [-(lb * L + lc) / la, L]];
    svg += `<clipPath id="frame${k}"><rect width="360" height="270"/></clipPath>
      <g transform="matrix(${m.join(" ")})" clip-path="url(#frame${k})" opacity=".85">${backgrounds[r.fix ? 1 : 0][k]}
        <path d="M${toView(ends[0]).join(" ")}L${toView(ends[1]).join(" ")}" stroke="var(--accent)" stroke-width="9"/></g>
      <path d="M${[o, u, g, v].map(z => z.join(" ")).join("L")}Z" fill="none" stroke="var(--text)" stroke-width="1.5"/>`;
  });

  // 기준선과 두 카메라에서 나온 선
  const line = (from, to, attr) => `<path d="${shape([from, to])}" fill="none" ${attr}/>`;
  const dotAt = (pt, radius, fill) => { const [x, y] = project(pt); return `<circle cx="${x}" cy="${y}" r="${radius}" fill="${fill}" stroke="var(--halo)" stroke-width="1.5"/>`; };
  svg += line(O1, O2, 'stroke="var(--text)" stroke-width="3"');
  svg += line(O1, X, `stroke="${color}" stroke-width="3"`) + line(O2, end, `stroke="${color}" stroke-width="3"`);
  svg += line(X, end, 'stroke="var(--text)" stroke-width="1.5" stroke-dasharray="3 3"');
  svg += dotAt(along(O1, d1, DEPTH), 5, color) + dotAt(along(O2, ray(1, shown), DEPTH), 5, color);
  svg += dotAt(X, 6, color) + dotAt(end, 4, color) + dotAt(O1, 5, "var(--text)") + dotAt(O2, 5, "var(--text)");
  const label = (pt, text, dx, dy, anchor) => { const [x, y] = project(pt); return `<text x="${x + dx}" y="${y + dy}" text-anchor="${anchor}">${text}</text>`; };
  if (!r.kept[i]) svg += label(along(X, sub(end, X), 0.5), "벗어남", 12, 5, "start");
  svg += label(along(O1, sub(O2, O1), 0.5), "R, t", -8, 24, "end");
  svg += label(O1, "카메라 1", -12, 6, "end") + label(O2, "카메라 2", 0, 28, "middle");
  $("space").innerHTML = svg;

  const kept = r.kept[i];
  drawFormula(r, i, meets, depth);
  $("spaceNote").innerHTML = `파란 면이 에피폴라 평면이고, 사진 위의 파란 선이 에피폴라 선입니다. ` +
    (kept ? "카메라 2에서 나온 선이 거의 평면 위에 있어서 남았습니다."
          : "카메라 2에서 나온 선이 평면을 벗어나서 버려졌습니다.") +
    ` 벗어난 정도는 ${factor.toFixed(factor < 8 ? 1 : 0)}배로 과장해서 그렸습니다. 끌어서 돌려 볼 수 있습니다.`;
}

// ----- 식 (MathML) -----
const num = (v, n = 2) => (Math.abs(v) < 0.5 * 10 ** -n ? 0 : v).toFixed(n).replace("-", "−");
const mi = (name, sub) => sub ? `<msub><mi>${name}</mi><mn>${sub}</mn></msub>` : `<mi>${name}</mi>`;
const mo = c => `<mo>${c}</mo>`;
const matrix = rows => `<mtable>${rows.map(r => `<mtr>${r.map(c => `<mtd>${c}</mtd>`).join("")}</mtr>`).join("")}</mtable>`;
const math = body => `<math display="inline"><mrow>${body}</mrow></math>`;
const column = (v, n) => matrix(v.map(c => [`<mn>${num(c, n)}</mn>`]));

$("moveRule").innerHTML = math(mi("X", 2) + mo("=") + mi("R") + mi("X", 1) + mo("+") + mi("t") + mo("=") +
  `<mrow><mo>[</mo><mi>R</mi><mo stretchy="false">|</mo><mi>t</mi><mo>]</mo></mrow>` + matrix([[mi("X", 1)], ["<mn>1</mn>"]]));
$("essentialRule").innerHTML = math(`<msubsup><mi>x</mi><mn>2</mn><mo>⊤</mo></msubsup>` + mi("E") + mi("x", 1) + mo("=") + "<mn>0</mn>" +
  `<mo>,</mo><mspace width="1.5em"/>` + mi("E") + mo("=") + `<msub><mrow><mo>[</mo><mi>t</mi><mo>]</mo></mrow><mo>×</mo></msub>` + mi("R"));

function drawFormula(r, i, meets, depth) {
  const [p, q] = r.pairs[i], { R } = r.pose, t = r.pose.t.map(v => v * 5.6);
  const X1 = [...p, 1].map(v => v * depth), X2 = mulV(R, X1).map((v, j) => v + t[j]);
  $("moveText").textContent = `고른 짝의 숫자를 넣으면 이렇습니다. X₁은 노멀좌표 x₁ = (${num(p[0], 3)}, ${num(p[1], 3)}, 1)에 깊이 ${num(depth)}m를 곱한 값입니다.` +
    (meets ? "" : " 두 선이 만나지 않아서 깊이는 임의로 정했습니다.");
  $("moveNumbers").innerHTML = math(column(X2) + mo("=") + matrix(R.map(row => row.map(v => `<mn>${num(v, 3)}</mn>`))) + column(X1) + mo("+") + column(t));
  const far = Math.hypot(X2[0] / X2[2] - q[0], X2[1] / X2[2] - q[1]) * F;
  $("moveResult").innerHTML = `X₂를 깊이 ${num(X2[2])}m로 나누면 사진 2의 노멀좌표 (${num(X2[0] / X2[2], 3)}, ${num(X2[1] / X2[2], 3)})입니다. ` +
    `실제로 찾은 점은 (${num(q[0], 3)}, ${num(q[1], 3)})이고, <b>${num(far, 1)}픽셀</b> 차이가 납니다.`;
  const tx = r.pose.t, value = dot([...q, 1], cross(tx, mulV(R, [...p, 1])));
  $("essentialResult").innerHTML = `고른 짝을 넣으면 <b>${num(value, 4)}</b>입니다. ` + (r.kept[i]
    ? "0에 가까워서 한 평면에 있다고 봅니다." : "0에서 벗어나서 한 평면에 있지 않습니다.") + " 여기서 t는 길이를 1로 맞춘 값입니다.";
}

let mode = 1;
// 처음에는 왜곡 때문에 가장 많이 벗어난 맞는 짝을 고른다.
let picked = matches.reduce((b, m, i) => m.right && results[0].dist[i] > (b < 0 ? -1 : results[0].dist[b]) ? i : b, -1);

function draw() {
  const r = results[mode];
  [0, 1].forEach(side => {
    let svg = backgrounds[mode][side];
    if (side === 1) {
      const [a, b, c] = lineOf(r.E, r.pairs[picked][0]);
      const ends = Math.abs(b) > Math.abs(a) ? [-1, 1].map(x => [x, -(a * x + c) / b]) : [-1, 1].map(y => [-(b * y + c) / a, y]);
      const d = "M" + ends.map(p => toView(p).join(" ")).join("L");
      svg += `<path d="${d}" stroke="var(--halo)" stroke-width="4"/><path d="${d}" stroke="var(--accent)" stroke-width="2"/>`;
    }
    for (const kind of ["gone", "good", "wrong", "lost"]) r.pairs.forEach((p, i) => {
      if (stateOf(r, i) === kind) svg += `<g transform="translate(${toView(p[side]).join(" ")})">${MARKS[kind]}</g>`;
    });
    const [x, y] = toView(r.pairs[picked][side]);
    svg += `<circle cx="${x}" cy="${y}" r="10" fill="none" stroke="var(--halo)" stroke-width="5"/><circle cx="${x}" cy="${y}" r="10" fill="none" stroke="var(--accent)" stroke-width="2.5"/>`;
    $("photo" + (side + 1)).innerHTML = svg;
  });
  $("picked").innerHTML = `<b>고른 짝: 에피폴라 선(파란 선)에서 ${r.dist[picked].toFixed(1)}픽셀 벗어남.</b><br>${TEXT[stateOf(r, picked)]}`;
  // 확대 그림: 띠는 허용 범위(±4픽셀)
  const l = lineOf(r.E, r.pairs[picked][0]), side = Math.sign(dot(l, [...r.pairs[picked][1], 1]) * l[1]) || 1;
  const scale = 40 / Math.max(20, r.dist[picked]), py = 55 + side * r.dist[picked] * scale;
  $("zoom").innerHTML = `<rect y="${55 - LIMIT * scale}" width="150" height="${2 * LIMIT * scale}" fill="var(--accent)" opacity=".22"/>
    <path d="M0 55H150" stroke="var(--accent)" stroke-width="2"/>
    <path d="M75 55V${py}" stroke="var(--text)" stroke-dasharray="3 3"/>
    <g transform="translate(75 ${py})">${MARKS[stateOf(r, picked)]}</g>
    <text x="4" y="${side > 0 ? 14 : 104}">띠 = 허용 범위</text>`;
  drawSpace(r, picked);
  $("off").setAttribute("aria-pressed", mode === 0);
  $("on").setAttribute("aria-pressed", mode === 1);

  const count = (res, kind) => matches.filter((_, i) => stateOf(res, i) === kind).length + "개";
  const icon = kind => `<svg viewBox="-8 -8 16 16" aria-hidden="true">${MARKS[kind]}</svg>`;
  const rows = [
    [icon("good") + "맞는 짝을 남김", res => count(res, "good")],
    [icon("lost") + "맞는 짝을 버림", res => count(res, "lost")],
    [icon("wrong") + "틀린 짝을 남김", res => count(res, "wrong")],
    [icon("gone") + "틀린 짝을 버림", res => count(res, "gone")],
    ["카메라 회전 R의 오차", res => res.pose.rotation.toFixed(2) + "도"],
    ["카메라 이동 방향 t의 오차", res => res.pose.direction.toFixed(2) + "도"],
  ];
  $("rows").innerHTML = rows.map(([name, value]) =>
    `<tr><td>${name}</td>${results.map((res, i) => `<td class="${i === mode ? "now" : ""}">${value(res)}</td>`).join("")}</tr>`).join("");
  $("offHead").className = mode === 0 ? "now" : "";
  $("onHead").className = mode === 1 ? "now" : "";
}

$("space").addEventListener("pointerdown", e => $("space").setPointerCapture(e.pointerId));
$("space").addEventListener("pointermove", e => {
  if (!$("space").hasPointerCapture(e.pointerId)) return;
  // 카메라 뒤쪽에서 보는 범위로 제한한다.
  yaw = Math.max(-1.4, Math.min(1.4, yaw + e.movementX * 0.008));
  pitch = Math.max(0, Math.min(1, pitch + e.movementY * 0.008));
  drawSpace(results[mode], picked);
});
$("off").addEventListener("click", () => { mode = 0; draw(); });
$("on").addEventListener("click", () => { mode = 1; draw(); });
$("photo1").addEventListener("click", e => {
  const box = $("photo1").getBoundingClientRect();
  const x = (e.clientX - box.left) / box.width * 360, y = (e.clientY - box.top) / box.height * 270;
  const far = results[mode].pairs.map(p => { const [a, b] = toView(p[0]); return Math.hypot(a - x, b - y); });
  picked = far.indexOf(Math.min(...far));
  draw();
});
draw();
</script>
</body>
</html>
```

맞는 짝이 60개 중 59개 남았고, 카메라의 회전과 이동 방향도 훨씬 정확해졌다.

틀린 짝 하나는 여전히 남았다. 우연히 에피폴라 선 가까이에 있었기 때문이다. RANSAC은 선에서 떨어진 거리만 보기 때문에 이런 짝은 거를 수 없다. 사진이 더 늘어나면 다른 사진과 맞지 않아서 걸러진다.

이제 E에서 두 카메라 사이의 $R$과 $t$를 꺼낸다. 다만 $t$는 **방향만** 알 수 있다. 사진만으로는 카메라가 실제로 몇 미터 움직였는지 알 수 없다. 그래서 첫 두 카메라 사이의 거리를 기준으로 삼고 나머지 크기를 정한다.

> [!note] k를 처음부터 알 수 있을까?
> 모르는 경우가 많다. COLMAP은 사진 정보(EXIF)나 대략적인 값으로 $f$를 정하고, $k$는 0에서 시작한다. 그리고 9단계의 Bundle Adjustment에서 $f$와 $k$를 함께 고쳐 간다.

## 8 카메라를 한 대씩 늘린다

두 카메라의 위치를 알았으니 1단계처럼 3D 점을 만들 수 있다. 세 번째 카메라부터는 E를 다시 구하지 않고, **이미 만든 3D 점**을 이용한다.

1. **짝 찾기:** 1번과 2번 사진으로 만든 3D 점이 3번 사진의 어느 픽셀에 찍혔는지 찾는다. 2번과 3번 사진의 매칭을 이용하면 된다.
2. **PnP:** 3D 점과 픽셀의 짝으로 3번 카메라의 위치와 방향을 계산한다.
3. **삼각측량:** 새 카메라에서 보이는 새로운 점을 3D로 만든다.
4. 4번 카메라로 넘어가 반복한다.

슬라이더를 밀어 카메라를 늘려 보자.

```interactive
<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>8. 카메라를 한 대씩 늘리기</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #ffffff; --text: #1d2733; --sub: #566373; --line: #c9d1da; --accent: #1864ab; --halo: #ffffff;
    --old: #8b97a5; --sky: #d6e8f7; --ground: #dcd6c4;
    --wallA: #f0dfc4; --wallB: #d3b98f; --roof: #a63d2f; --window: #4a6f94; --door: #6b4a2e;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #171b21; --text: #e6eaf0; --sub: #a3afbd; --line: #47525f; --accent: #74b6f2; --halo: #10141a;
      --old: #7d8a99; --sky: #26405a; --ground: #4a4536;
      --wallA: #87775d; --wallB: #665842; --roof: #d06a58; --window: #1f3448; --door: #3d2a1a;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0 auto; padding: 20px 16px; max-width: 960px;
    background: var(--bg); color: var(--text);
    font: 16px/1.65 system-ui, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif;
    word-break: keep-all;
  }
  h2 { font-size: 1.3rem; margin: 0 0 12px; }
  p { margin: 12px 0 0; }
  .views { display: grid; grid-template-columns: 1fr 2.7fr 1fr; gap: 12px; align-items: center; }
  .known { display: grid; gap: 12px; }
  figure { margin: 0; min-width: 0; }
  figcaption { font-size: .875rem; font-weight: 600; margin-bottom: 2px; }
  svg { display: block; width: 100%; height: auto; border: 1px solid var(--line); user-select: none; }
  .next svg { border: 2px dashed var(--text); }
  #space { cursor: grab; touch-action: pan-y; }
  #space text { fill: var(--text); font-size: 17px; font-weight: 600; text-anchor: middle; paint-order: stroke; stroke: var(--halo); stroke-width: 4px; }
  label { display: flex; justify-content: space-between; font-weight: 600; margin-top: 16px; }
  input { width: 100%; height: 32px; margin: 0; accent-color: var(--accent); }
  #text { min-height: 5em; }
  .note { font-size: .875rem; color: var(--sub); }
  @media (max-width: 480px) {
    .views { grid-template-columns: 2fr 1fr; }
    .known { grid-template-columns: 1fr 1fr; }
    .scene { grid-row: 2; grid-column: 1 / -1; }
    #text { min-height: 8.3em; }
  }
</style>
</head>
<body>

<h2>8. 카메라를 한 대씩 늘리기</h2>

<div class="views">
  <div class="known">
    <figure><figcaption id="nameA"></figcaption><svg id="photoA" viewBox="0 0 200 200" role="img" aria-label="위치를 아는 카메라의 사진"></svg></figure>
    <figure><figcaption id="nameB"></figcaption><svg id="photoB" viewBox="0 0 200 200" role="img" aria-label="위치를 아는 카메라의 사진"></svg></figure>
  </div>
  <figure class="scene"><svg id="space" viewBox="0 25 480 350" role="img" aria-label="건물 둘레의 카메라와 레이를 보여주는 3차원 그림"></svg></figure>
  <figure class="next"><figcaption id="nameC"></figcaption><svg id="photoC" viewBox="0 0 200 200" role="img" aria-label="위치를 찾을 다음 카메라의 사진"></svg></figure>
</div>

<label for="count"><span>카메라 수</span><span id="countOut"></span></label>
<input id="count" type="range" min="2" max="36" value="2">
<p id="text" aria-live="polite"></p>
<p class="note">같은 색은 같은 점입니다. 작은 점은 앞에서 만들어 둔 3D 점입니다. 실선은 위치를 아는 카메라의 레이, 점선은 다음 카메라를 찾는 레이입니다. 3D 그림은 끌어서 돌려 볼 수 있고, 카메라 높이의 들쑥날쑥함은 과장했습니다.</p>

<script>
const $ = id => document.getElementById(id);
// 만들어진 점은 3D에 계속 남으므로 점마다 다른 색을 준다.
const COLORS = ["#e03131", "#f08c00", "#2f9e44", "#1c7ed6", "#ae3ec9", "#15aabf",
  "#ffd43b", "#f783ac", "#94d82d", "#9c5a2c", "#b197fc", "#63e6be",
  "#ff6b4a", "#2b3fd6", "#0b6e4f", "#e8c39e", "#d6006c", "#8ec9ff",
  "#7a7a00", "#5f1fa8", "#f2f2f2", "#8c1c2c", "#39ff6a", "#e58bff"];
const MARKS = 6;                                // 한 번에 색칠할 점의 수
const COUNT = 36, RADIUS = 6, VIEW = 0.46;      // 카메라 수, 건물까지의 거리, 사진 절반의 폭(노멀좌표)

// ----- 건물: 첫 자료와 같은 45도 돌아간 상자. X는 오른쪽, Y는 아래, Z는 앞쪽 -----
const HALF = 2.5, TALL = 3.2, SCALE = 0.52;
const faces = [-1, 1, 3, 5].map((turn, i) => {
  const a = turn * Math.PI / 4, normal = [Math.sin(a), 0, -Math.cos(a)], along = [Math.cos(a), 0, Math.sin(a)];
  const at = (s, y) => [normal[0] * HALF + along[0] * s, y, normal[2] * HALF + along[2] * s].map(v => v * SCALE);
  const box = (s1, y1, s2, y2) => [at(s1, y1), at(s2, y1), at(s2, y2), at(s1, y2)];
  const windows = [];
  for (let row = 0; row < 4; row++) {
    const y = -2.5 + row * 1.4;
    if (i !== 1) for (const s of [-1.9, -0.5, 0.9]) windows.push(box(s, y, s + 1, y + 0.9));
    else if (row < 3) for (const s of [-1.9, 0.5]) windows.push(box(s, y, s + 1.4, y + 0.9));   // 문이 있는 벽
  }
  const parts = [[i % 2 ? "--wallB" : "--wallA", box(-HALF, -TALL, HALF, TALL)], ["--roof", box(-HALF, -TALL, HALF, -TALL + 0.4)],
    ...windows.map(w => ["--window", w])];
  if (i === 1) parts.push(["--door", box(-0.6, 1.5, 0.6, TALL)]);
  return { normal, corner: at(-HALF, -TALL), parts, windows };
});
const roof = faces.map(f => f.corner);
const points = faces.flatMap(f => f.windows.flat().map(pos => ({ pos, normal: f.normal })));

// ----- 카메라: truth는 실제 위치, estimate는 SfM이 구한 위치(높이가 조금씩 틀림) -----
let seed = 5;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const cameras = Array.from({ length: COUNT }, (_, i) => {
  const a = i * 2 * Math.PI / COUNT, truth = [RADIUS * Math.sin(a), 0, -RADIUS * Math.cos(a)];
  const wobble = i === 0 ? 0 : (random() - 0.5) * 1.1;   // 첫 카메라가 기준이다
  return { truth, estimate: [truth[0], wobble, truth[2]], right: [Math.cos(a), 0, Math.sin(a)], forward: [-Math.sin(a), 0, Math.cos(a)] };
});

const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// 3D 점이 카메라의 사진 어디에 찍히는지 노멀좌표로 구한다.
function shoot(cam, pos) {
  const d = sub(pos, cam.truth), z = dot(d, cam.forward);
  return [dot(d, cam.right) / z, d[1] / z];
}
function sees(cam, p) {
  const d = sub(cam.truth, p.pos);
  return dot(d, p.normal) / Math.hypot(...d) > 0.15;      // 너무 비스듬하면 매칭되지 않는다
}

// ----- 카메라가 n대일 때 색칠할 점 6개: n-1, n, n+1번 사진에 모두 보이는 점 -----
const chosen = [];
const canUse = (p, n) => n <= COUNT && [cameras[n - 2], cameras[n - 1], cameras[n]].filter(Boolean).every(c => sees(c, p));
const life = (p, n) => { let end = n; while (canUse(p, end)) end++; return end - n; };   // 앞으로 몇 대 동안 보이는지
let slots = Array(MARKS).fill(null);
const colorOf = new Map();                      // 점마다 정해진 색
for (let n = 2; n <= COUNT; n++) {
  // 점이 한꺼번에 바뀌면 앞의 카메라와 이어지지 않는다. 곧 사라질 점을 두 개씩 미리 바꾼다.
  const left = slots.map(p => p ? life(p, n) : 0), soon = left.map((v, i) => i).sort((a, b) => left[a] - left[b]).slice(0, 2);
  const fresh = Math.max(...points.map(p => life(p, n)));
  slots = slots.map((p, i) => left[i] === 0 || (soon.includes(i) && left[i] <= 6 && fresh > left[i] + 3) ? null : p);
  slots.forEach((p, i) => {
    if (p) return;
    const score = q => {                             // 오래 보이고, 다른 점과 떨어진 점을 고른다
      const a = shoot(cameras[n - 1], q.pos);
      const gap = Math.min(VIEW, ...slots.filter(Boolean).map(o => { const b = shoot(cameras[n - 1], o.pos); return Math.hypot(a[0] - b[0], a[1] - b[1]); }));
      return gap / VIEW + Math.min(life(q, n), 12) / 24;
    };
    slots[i] = points.filter(q => canUse(q, n) && !slots.includes(q)).reduce((best, q) => score(q) > score(best) ? q : best);
    if (!colorOf.has(slots[i])) colorOf.set(slots[i], COLORS[colorOf.size]);
  });
  chosen[n] = [...slots];
}

// ----- 그리기 -----
const path = pts => "M" + pts.map(p => p.map(v => v.toFixed(1)).join(" ")).join("L") + "Z";
const circle = ([x, y], r, attr) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" ${attr}/>`;

const drawFaces = (isFront, view) => faces.filter(isFront).map(f =>
  f.parts.map(([color, pts]) => `<path d="${path(pts.map(view))}" fill="var(${color})"/>`).join("")).join("");

function drawPhoto(id, k, marks) {
  const cam = cameras[k - 1];
  if (!cam) { $(id).innerHTML = ""; return; }
  const view = pos => shoot(cam, pos).map(v => 100 + v / VIEW * 100);
  let svg = `<rect width="200" height="100" fill="var(--sky)"/><rect y="100" width="200" height="100" fill="var(--ground)"/>`;
  // 뒤쪽 벽은 보이지 않는다.
  svg += drawFaces(f => dot(sub(cam.truth, f.corner), f.normal) > 0, view);
  marks.forEach((p, i) => svg += circle(view(p.pos), 8, `fill="${colorOf.get(p)}" stroke="var(--halo)" stroke-width="2.5"`));
  $(id).innerHTML = svg;
}

let yaw = 0.5, pitch = 0.55;
function project([X, Y, Z]) {
  const x = X * Math.cos(yaw) + Z * Math.sin(yaw), z = Z * Math.cos(yaw) - X * Math.sin(yaw);
  return [240 + 32 * x, 200 + 32 * (Y * Math.cos(pitch) - z * Math.sin(pitch))];
}
const line = (a, b, attr) => `<path d="M${a.map(v => v.toFixed(1)).join(" ")}L${b.map(v => v.toFixed(1)).join(" ")}" fill="none" ${attr}/>`;

function drawCamera(k, attr) {
  const { estimate: c, right, forward } = cameras[k - 1], size = VIEW * 1.1;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) =>
    project([0, 1, 2].map(i => c[i] + forward[i] * 1.1 + right[i] * a * size + (i === 1 ? b * size : 0))));
  const o = project(c), far = corners.map(q => `M${o.map(v => v.toFixed(1)).join(" ")}L${q.map(v => v.toFixed(1)).join(" ")}`).join("");
  return `<path d="${path(corners)}${far}" fill="none" ${attr}/>`;
}
function name(k) {
  const [x, y] = project(cameras[k - 1].estimate.map((v, i) => i === 1 ? v : v * 1.17));
  return `<text x="${x.toFixed(1)}" y="${(y + 6).toFixed(1)}">${k}</text>`;
}

function draw() {
  const n = +$("count").value, marks = chosen[n], next = n < COUNT ? n + 1 : null;
  drawPhoto("photoA", n - 1, marks);
  drawPhoto("photoB", n, marks);
  drawPhoto("photoC", next, marks);
  $("nameA").textContent = `${n - 1}번 사진`;
  $("nameB").textContent = `${n}번 사진`;
  $("nameC").textContent = next ? `${next}번 사진` : "다음 사진 없음";

  // 앞에서 만든 점은 지금 사진에 보이지 않아도 3D에 남는다.
  const built = [...new Set(chosen.slice(2, n).flat())].filter(p => !marks.includes(p));
  const look = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  let svg = `<g opacity=".5">${drawFaces(f => dot(f.normal, look) < 0, project)}<path d="${path(roof.map(project))}" fill="var(--roof)"/></g>`;
  svg += built.map(p => circle(project(p.pos), 3.5, `fill="${colorOf.get(p)}" stroke="var(--halo)"`)).join("");
  for (let k = 1; k < n - 1; k++) svg += drawCamera(k, 'stroke="var(--old)" stroke-width="1.2"');
  marks.forEach((p, i) => {
    const at = project(p.pos), from = k => project(cameras[k - 1].estimate);
    svg += line(from(n - 1), at, `stroke="${colorOf.get(p)}" stroke-width="1.8"`) + line(from(n), at, `stroke="${colorOf.get(p)}" stroke-width="1.8"`);
    if (next) svg += line(at, from(next), `stroke="${colorOf.get(p)}" stroke-width="1.8" stroke-dasharray="5 4"`);
  });
  svg += drawCamera(n - 1, 'stroke="var(--text)" stroke-width="2.2"') + drawCamera(n, 'stroke="var(--text)" stroke-width="2.2"');
  if (next) svg += drawCamera(next, 'stroke="var(--text)" stroke-width="2" stroke-dasharray="4 3"') + name(next);
  svg += name(n - 1) + name(n);
  svg += marks.map((p, i) => circle(project(p.pos), 5, `fill="${colorOf.get(p)}" stroke="var(--halo)" stroke-width="1.5"`)).join("");
  $("space").innerHTML = svg;

  $("countOut").textContent = n + "대";
  $("text").innerHTML = next
    ? `${n - 1}번과 ${n}번 사진의 같은 색 픽셀에서 쏜 레이가 만나는 곳에 <b>3D 점</b>이 생깁니다. ${next}번 사진에서 이 점들과 짝이 되는 픽셀을 찾으면, <b>${next}번 카메라의 위치</b>(점선)를 구할 수 있습니다.`
    : "카메라 36대의 위치를 모두 구했습니다. 그런데 한 바퀴를 같은 높이에서 찍었는데도, 구한 카메라의 높이가 들쑥날쑥합니다.";
}

// 화면을 한 번 그리는 동안 여러 번 움직여도 한 번만 다시 그린다.
let waiting = false;
function drawSoon() {
  if (waiting) return;
  waiting = true;
  requestAnimationFrame(() => { waiting = false; draw(); });
}
$("count").addEventListener("input", drawSoon);
$("space").addEventListener("pointerdown", e => $("space").setPointerCapture(e.pointerId));
$("space").addEventListener("pointermove", e => {
  if (!$("space").hasPointerCapture(e.pointerId)) return;
  yaw += e.movementX * 0.008;
  pitch = Math.max(0.1, Math.min(0.75, pitch + e.movementY * 0.008));
  drawSoon();
});
draw();
</script>
</body>
</html>
```

18번 카메라는 1번 카메라와 같은 벽을 보지 않아도 된다. 앞 카메라가 만든 점을 다음 카메라가 이어받기 때문이다.

PnP에서도 틀린 짝을 거르려고 RANSAC을 쓴다. 이름은 같지만 재는 것이 다르다.

| | E를 구할 때 | PnP를 할 때 |
|---|---|---|
| 짝의 종류 | 2D 점과 2D 점 | 3D 점과 2D 점 |
| 한 번에 뽑는 짝 | 최소 5개 | 최소 3개 |
| 맞는지 재는 기준 | 에피폴라 선까지의 거리 | 재투영 오차 |
| 언제 쓰나 | 처음 두 사진 | 세 번째 사진부터 |

> [!note] 실제 COLMAP은
> 번호 순서대로 추가하지 않는다. 이미 만든 3D 점이 많이 보이는 사진을 먼저 고른다.

36대를 모두 더했더니, 같은 높이에서 찍었는데도 카메라의 높이가 들쑥날쑥하다. 특징점의 위치에는 조금씩 오차가 있고, 앞에서 생긴 오차를 다음 카메라가 이어받기 때문이다.

## 9 Bundle Adjustment로 함께 맞춘다

카메라를 한 대씩 이어 붙이면 작은 오차가 계속 쌓인다. 바로 옆 사진끼리는 잘 맞기 때문에 쌓이는 동안에는 눈에 띄지 않는다.

그런데 36대로 건물을 한 바퀴 돌면, 카메라 36은 다시 카메라 1 옆에 온다. 사진 1과 36을 매칭하면 **같은 점**이 보인다. 이때 사진 1, 2로 만든 3D 점을 사진 36에 투영해 보면 쌓인 오차가 드러난다.

아래에서 버튼을 차례로 눌러 보자.

```interactive
<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>9. Bundle Adjustment: 투영하고, 오차를 측정하고, 함께 움직이기</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #ffffff; --text: #1d2733; --sub: #566373; --line: #c9d1da; --accent: #1864ab; --halo: #ffffff;
    --old: #8b97a5; --sky: #d6e8f7; --ground: #dcd6c4;
    --wallA: #f0dfc4; --wallB: #d3b98f; --roof: #a63d2f; --window: #4a6f94; --door: #6b4a2e;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #171b21; --text: #e6eaf0; --sub: #a3afbd; --line: #47525f; --accent: #74b6f2; --halo: #10141a;
      --old: #7d8a99; --sky: #26405a; --ground: #4a4536;
      --wallA: #87775d; --wallB: #665842; --roof: #d06a58; --window: #1f3448; --door: #3d2a1a;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0 auto; padding: 20px 16px; max-width: 960px;
    background: var(--bg); color: var(--text);
    font: 16px/1.65 system-ui, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif;
    word-break: keep-all;
  }
  h2 { font-size: 1.3rem; margin: 0 0 12px; }
  h3 { font-size: 1rem; margin: 20px 0 4px; }
  p { margin: 12px 0 0; }
  button {
    font: inherit; font-weight: 600; padding: 6px 14px; margin: 0 4px 8px 0; cursor: pointer;
    border: 1px solid var(--accent); border-radius: 4px; background: none; color: var(--accent);
  }
  button[aria-pressed=true] { background: var(--accent); color: var(--bg); }
  button:disabled { opacity: .45; cursor: default; }
  #text { min-height: 5em; margin: 4px 0 12px; }
  svg { display: block; width: 100%; height: auto; border: 1px solid var(--line); user-select: none; }
  #space { cursor: grab; touch-action: pan-y; }
  #space text { fill: var(--text); font-size: 17px; font-weight: 600; text-anchor: middle; paint-order: stroke; stroke: var(--halo); stroke-width: 4px; }
  .photos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 12px; }
  figure { margin: 0; min-width: 0; }
  figcaption { font-size: .875rem; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; font-size: .875rem; font-variant-numeric: tabular-nums; }
  th, td { border-bottom: 1px solid var(--line); padding: 3px 2px; text-align: center; }
  th:first-child { text-align: left; white-space: nowrap; }
  i { display: inline-block; width: 12px; height: 12px; border-radius: 50%; vertical-align: middle; }
  .note { font-size: .875rem; color: var(--sub); }
  @media (max-width: 480px) {
    #text { min-height: 10em; }
    table { font-size: .75rem; }
  }
</style>
</head>
<body>

<h2>9. Bundle Adjustment: 투영하고, 오차를 측정하고, 함께 움직이기</h2>

<div id="buttons">
  <button data-go="project">① 투영하기</button><button data-go="error">② 오차 측정</button><button data-go="adjust">③ BA 한 번</button>
</div>
<p id="text" aria-live="polite"></p>

<svg id="space" viewBox="0 25 480 350" role="img" aria-label="카메라 36대와 3D 점을 보여주는 3차원 그림"></svg>
<div class="photos" id="photos"></div>

<h3>투영 오차(픽셀)</h3>
<table id="errors"></table>
<p><b>사진 36장 전체의 오차 제곱의 합: <span id="sum"></span></b></p>

<h3>이번 BA에서 바뀐 값</h3>
<table id="changes"></table>

<p class="note">●는 사진에서 찾은 특징점, ✕는 3D 점을 투영한 위치입니다. 사진 폭은 1000픽셀입니다. 3D 그림은 끌어서 돌려 볼 수 있습니다. 그림에는 사진 36, 1, 2에 보이는 점만 그렸지만, BA는 사진 36장과 다른 벽의 점까지 모두 써서 계산합니다. 카메라 1은 기준이라 움직이지 않습니다. 쌓인 오차는 잘 보이도록 크게 넣었습니다. 실제 COLMAP은 카메라를 추가하는 도중에도 BA를 해서 이만큼 쌓이지는 않습니다.</p>

<script>
const $ = id => document.getElementById(id);
const COLORS = ["#e03131", "#f08c00", "#2f9e44", "#1c7ed6", "#ae3ec9", "#15aabf", "#ffd43b", "#f783ac", "#94d82d", "#9c5a2c"];
const COUNT = 36, RADIUS = 6, WIDTH = 1000;      // 카메라 수, 건물까지의 거리, 사진 폭(픽셀)
const SHOWN = [35, 0, 1];                       // 사진을 보여줄 카메라: 36, 1, 2번

// ----- 건물: 첫 자료와 같은 45도 돌아간 상자. X는 오른쪽, Y는 아래, Z는 앞쪽 -----
const HALF = 2.5, TALL = 3.2, SCALE = 0.52;
const faces = [-1, 1, 3, 5].map((turn, i) => {
  const a = turn * Math.PI / 4, normal = [Math.sin(a), 0, -Math.cos(a)], along = [Math.cos(a), 0, Math.sin(a)];
  const at = (s, y) => [normal[0] * HALF + along[0] * s, y, normal[2] * HALF + along[2] * s].map(v => v * SCALE);
  const box = (s1, y1, s2, y2) => [at(s1, y1), at(s2, y1), at(s2, y2), at(s1, y2)];
  const windows = [];
  for (let row = 0; row < 4; row++) {
    const y = -2.5 + row * 1.4;
    if (i !== 1) for (const s of [-1.9, -0.5, 0.9]) windows.push(box(s, y, s + 1, y + 0.9));
    else if (row < 3) for (const s of [-1.9, 0.5]) windows.push(box(s, y, s + 1.4, y + 0.9));   // 문이 있는 벽
  }
  const parts = [[i % 2 ? "--wallB" : "--wallA", box(-HALF, -TALL, HALF, TALL)], ["--roof", box(-HALF, -TALL, HALF, -TALL + 0.4)],
    ...windows.map(w => ["--window", w])];
  if (i === 1) parts.push(["--door", box(-0.6, 1.5, 0.6, TALL)]);
  return { normal, corner: at(-HALF, -TALL), parts, windows };
});
const roof = faces.map(f => f.corner);

// ----- 3D 점: 앞의 두 벽에 5개씩(색을 칠해 보여준다), 뒤의 두 벽에 8개씩 -----
const pick = (face, list) => list.map(([w, c]) => ({ pos: faces[face].windows[w][c], normal: faces[face].normal }));
const back = [[0, 0], [2, 1], [4, 0], [5, 2], [6, 3], [8, 1], [9, 3], [11, 2]];
const points = [
  ...pick(0, [[0, 0], [2, 1], [4, 0], [9, 3], [11, 2]]),
  ...pick(1, [[0, 0], [1, 1], [2, 2], [4, 3], [5, 2]]),
  ...pick(2, back), ...pick(3, back),
];
const FRONT = COLORS.length;                    // 앞의 두 벽에 있는 점의 수

const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const times = (R, v) => R.map(row => dot(row, v));
const product = (A, B) => A.map(row => [0, 1, 2].map(j => dot(row, B.map(r => r[j]))));
// 회전 벡터 w(라디안)를 회전행렬로 바꾼다.
function rotation(w) {
  const a = Math.hypot(...w) || 1e-12, [x, y, z] = w.map(v => v / a), c = Math.cos(a), s = Math.sin(a), q = 1 - c;
  return [[c + x * x * q, x * y * q - z * s, x * z * q + y * s], [y * x * q + z * s, c + y * y * q, y * z * q - x * s], [z * x * q - y * s, z * y * q + x * s, c + z * z * q]];
}
const centerOf = ({ R, t }) => [0, 1, 2].map(j => -(R[0][j] * t[0] + R[1][j] * t[1] + R[2][j] * t[2]));

// 3D 점을 투영한다. P = R X + t → 노멀좌표 → 왜곡 → 픽셀
function shoot({ f, k }, { R, t }, X) {
  const RX = times(R, X), P = RX.map((v, i) => v + t[i]), x = P[0] / P[2], y = P[1] / P[2], rr = x * x + y * y, d = 1 + k * rr;
  return { RX, P, x, y, rr, d, uv: [f * d * x + WIDTH / 2, f * d * y + WIDTH / 2] };
}

// ----- 실제 상태와 찾은 특징점 -----
let seed = 11;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647 * 2 - 1;
const lookFrom = degree => {
  const a = degree * Math.PI / 180, C = [RADIUS * Math.sin(a), 0, -RADIUS * Math.cos(a)];
  const R = [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]];
  return { R, t: times(R, C).map(v => -v) };
};
const truth = { f: 1100, k: -0.25, cams: Array.from({ length: COUNT }, (_, c) => lookFrom(c * 360 / COUNT)), spots: points.map(p => p.pos) };
const seen = truth.cams.flatMap((cam, c) => points.flatMap((p, m) => {
  const d = sub(centerOf(cam), p.pos);
  if (dot(d, p.normal) / Math.hypot(...d) < 0.3) return [];      // 그 벽이 보이지 않는다
  return [{ c, m, uv: shoot(truth, cam, p.pos).uv.map(v => v + random()) }];
}));

// ----- Bundle Adjustment (Levenberg-Marquardt) -----
function solve(A, b) {                             // 연립방정식 A x = b
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let top = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[top][i])) top = r;
    [A[i], A[top]] = [A[top], A[i]]; [b[i], b[top]] = [b[top], b[i]];
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / A[i][i];
      if (f) { for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let c = i + 1; c < n; c++) b[i] -= A[i][c] * b[c];
    b[i] /= A[i][i];
  }
  return b;
}
const errorOf = (s, o) => { const { uv } = shoot(s, s.cams[o.c], s.spots[o.m]); return Math.hypot(o.uv[0] - uv[0], o.uv[1] - uv[1]); };
const sumOf = s => seen.reduce((sum, o) => sum + errorOf(s, o) ** 2, 0);

// 변수 순서: f, k, 카메라 2~36의 회전과 이동(6개씩), 3D 점(3개씩). 카메라 1은 기준이다.
const FIRST_SPOT = 2 + (COUNT - 1) * 6, SIZE = FIRST_SPOT + points.length * 3;
function slopes(s, { c, m }) {                     // 픽셀 (u, v)를 각 변수로 미분한 값
  const cam = s.cams[c], { RX, P, x, y, rr, d, uv } = shoot(s, cam, s.spots[m]), { f, k } = s;
  const dx = [f * (d + 2 * k * x * x), f * 2 * k * x * y], dy = [dx[1], f * (d + 2 * k * y * y)];
  const rows = [0, 1].map(i => {
    const a = [dx[i] / P[2], dy[i] / P[2], -(dx[i] * x + dy[i] * y) / P[2]];             // P로 미분
    const row = [[0, d * [x, y][i]], [1, f * rr * [x, y][i]]];
    if (c > 0) {
      const turn = [RX[1] * a[2] - RX[2] * a[1], RX[2] * a[0] - RX[0] * a[2], RX[0] * a[1] - RX[1] * a[0]];
      for (const j of [0, 1, 2]) row.push([2 + (c - 1) * 6 + j, turn[j]], [5 + (c - 1) * 6 + j, a[j]]);
    }
    for (const j of [0, 1, 2]) row.push([FIRST_SPOT + m * 3 + j, a[0] * cam.R[0][j] + a[1] * cam.R[1][j] + a[2] * cam.R[2][j]]);
    return row;
  });
  return { rows, uv };
}
function move(s, step, part = 1) {                 // 모든 변수를 한꺼번에 움직인다
  const x = step.map(v => v * part);
  return {
    f: s.f + x[0], k: s.k + x[1],
    cams: s.cams.map((cam, c) => {
      if (c === 0) return cam;
      const at = 2 + (c - 1) * 6;
      return { R: product(rotation([...x.slice(at, at + 3)]), cam.R), t: cam.t.map((v, j) => v + x[at + 3 + j]) };
    }),
    spots: s.spots.map((p, m) => p.map((v, j) => v + x[FIRST_SPOT + m * 3 + j])),
  };
}
let lambda = 1e-4;
function adjust(s, only) {                         // only: 이 사진들로 3D 점만 구한다
  const H = Array.from({ length: SIZE }, () => new Float64Array(SIZE)), g = new Float64Array(SIZE);
  const used = only ? seen.filter(only) : seen, sum = v => used.reduce((total, o) => total + errorOf(v, o) ** 2, 0);
  for (const o of used) {
    const { rows, uv } = slopes(s, o);
    rows.forEach((row, i) => {
      if (only) row = row.filter(([a]) => a >= FIRST_SPOT);
      for (const [a, va] of row) {
        g[a] += va * (o.uv[i] - uv[i]);
        for (const [b, vb] of row) H[a][b] += va * vb;
      }
    });
  }
  for (let tries = 0; tries < 20; tries++) {
    const step = solve(H.map((row, i) => { const r = row.slice(); r[i] = r[i] * (1 + lambda) || 1; return r; }), g.slice());
    const next = move(s, step);
    if (sum(next) < sum(s)) { lambda /= 10; return { step, next }; }    // 줄었으면 받아들인다
    lambda *= 10;                                                           // 늘었으면 되돌리고 더 작게 움직인다
  }
  return null;
}

// 시작: 카메라를 한 대씩 이어 붙이면서 오차가 조금씩 쌓인 상태. 카메라 2까지는 맞다.
const drifted = truth.cams.map(({ R, t }, c) => {
  const part = Math.max(0, c - 1) / (COUNT - 2), Q = rotation([0.05 * part, 0.1 * part, 0.04 * part]), shift = [0.15 * part, -0.55 * part, 0.1 * part];
  const turned = product(R, [0, 1, 2].map(i => Q.map(row => row[i])));       // R Qᵀ
  return { R: turned, t: t.map((v, i) => v - dot(turned[i], shift)) };
});
let start = { f: 1085, k: -0.2, cams: drifted, spots: truth.spots };
// 앞의 점은 사진 1, 2로, 나머지 점은 그 점이 보이는 사진들로 구한다.
for (let i = 0; i < 4; i++) start = adjust(start, o => o.m < FRONT ? o.c < 2 : true)?.next ?? start;
lambda = 1e-4;
const states = [start], steps = [];
while (steps.length < 10) {
  const now = states.at(-1), result = adjust(now);
  if (!result) break;
  states.push(result.next); steps.push(result.step);
  if (1 - sumOf(result.next) / sumOf(now) < 0.05) break;                    // 거의 줄지 않으면 끝
}

// ----- 그리기 -----
const at = p => p.map(v => v.toFixed(1)).join(" ");
const path = pts => "M" + pts.map(at).join("L") + "Z";
const line = (a, b, attr) => `<path d="M${at(a)}L${at(b)}" fill="none" ${attr}/>`;
const circle = ([x, y], r, attr) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" ${attr}/>`;
const drawFaces = (isFront, view) => faces.filter(isFront).map(f =>
  f.parts.map(([color, pts]) => `<path d="${path(view(pts))}" fill="var(${color})"/>`).join("")).join("");
// 왜곡된 사진에서는 직선이 휘므로 변을 잘게 나눈다.
const split = pts => pts.flatMap((p, i) => [0, 1, 2, 3, 4, 5].map(n => p.map((v, j) => v + (pts[(i + 1) % pts.length][j] - v) * n / 6)));
const toPhoto = uv => uv.map(v => v / WIDTH * 200);
const backgrounds = SHOWN.map(c => truth.cams[c]).map(cam =>
  `<rect width="200" height="100" fill="var(--sky)"/><rect y="100" width="200" height="100" fill="var(--ground)"/>` +
  drawFaces(f => dot(sub(centerOf(cam), f.corner), f.normal) > 0, pts => split(pts).map(p => toPhoto(shoot(truth, cam, p).uv))));

let round = 0, phase = "start";                    // BA를 한 횟수, 지금 보여주는 단계
function drawPhotos(s) {
  $("photos").innerHTML = SHOWN.map((c, i) => {
    const cam = s.cams[c];
    let svg = backgrounds[i];
    for (const o of seen) if (o.c === c) {
      const color = COLORS[o.m], a = toPhoto(o.uv), b = toPhoto(shoot(s, cam, s.spots[o.m]).uv), [x, y] = b;
      if (phase === "error" || phase === "adjust") svg += line(a, b, 'stroke="var(--halo)" stroke-width="5"') + line(a, b, `stroke="${color}" stroke-width="2.5"`);
      svg += circle(a, 4.5, `fill="${color}" stroke="var(--halo)" stroke-width="1.5"`);
      if (phase === "start") continue;
      const cross = `M${x - 5} ${y - 5}L${x + 5} ${y + 5}M${x - 5} ${y + 5}L${x + 5} ${y - 5}`;
      svg += `<path d="${cross}" stroke="var(--halo)" stroke-width="5"/><path d="${cross}" stroke="${color}" stroke-width="2.2"/>`;
    }
    return `<figure><figcaption>사진 ${c + 1}</figcaption><svg viewBox="0 0 200 200" role="img" aria-label="사진 ${c + 1}의 특징점과 투영한 위치">${svg}</svg></figure>`;
  }).join("");
}

let yaw = 0.45, pitch = 0.5;
function project([X, Y, Z]) {
  const x = X * Math.cos(yaw) + Z * Math.sin(yaw), z = Z * Math.cos(yaw) - X * Math.sin(yaw);
  return [240 + 32 * x, 200 + 32 * (Y * Math.cos(pitch) - z * Math.sin(pitch))];
}
function drawCamera({ R, t }, f, attr) {
  const C = centerOf({ R, t }), size = WIDTH / 2 / f;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) =>
    project([0, 1, 2].map(j => C[j] + 0.9 * (R[2][j] + R[0][j] * a * size + R[1][j] * b * size))));
  return `<path d="${path(corners)}${corners.map(q => `M${at(project(C))}L${at(q)}`).join("")}" fill="none" ${attr}/>`;
}
function drawSpace(s) {
  const look = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  let svg = `<g opacity=".45">${drawFaces(f => dot(f.normal, look) < 0, pts => pts.map(project))}<path d="${path(roof.map(project))}" fill="var(--roof)"/></g>`;
  if (phase !== "start") for (const { c, m } of seen) if (SHOWN.includes(c))
    svg += line(project(s.spots[m]), project(centerOf(s.cams[c])), `stroke="${COLORS[m]}" stroke-width="1" opacity=".75"`);
  if (phase === "adjust") {                        // 움직이기 전 위치
    const old = states[round - 1];
    SHOWN.filter(c => c > 0).forEach(c => svg += drawCamera(old.cams[c], old.f, 'stroke="var(--old)" stroke-width="1.5" stroke-dasharray="4 3"'));
    old.spots.slice(0, FRONT).forEach((p, m) => svg += circle(project(p), 4, `fill="none" stroke="${COLORS[m]}" stroke-width="1.5"`) + line(project(p), project(s.spots[m]), `stroke="${COLORS[m]}" stroke-width="1.5"`));
  }
  s.cams.forEach((cam, c) => { if (!SHOWN.includes(c)) svg += drawCamera(cam, s.f, 'stroke="var(--old)" stroke-width="1"'); });
  SHOWN.forEach(c => {
    const cam = s.cams[c];
    svg += drawCamera(cam, s.f, `stroke="var(${c === COUNT - 1 ? "--accent" : "--text"})" stroke-width="2"`);
    const [x, y] = project(centerOf(cam).map((v, j) => j === 1 ? v : v * 1.12));
    svg += `<text x="${x.toFixed(1)}" y="${(y + 6).toFixed(1)}">${c + 1}</text>`;
  });
  s.spots.slice(0, FRONT).forEach((p, m) => svg += circle(project(p), 4.5, `fill="${COLORS[m]}" stroke="var(--halo)"`));
  $("space").innerHTML = svg;
}

function drawTables(s) {
  const measured = phase === "error" || phase === "adjust";
  $("errors").innerHTML = `<tr><th></th>${COLORS.map(c => `<th><i style="background:${c}"></i></th>`).join("")}</tr>` + SHOWN.map(c =>
    `<tr><th>사진 ${c + 1}</th>${COLORS.map((_, m) => {
      const o = seen.find(o => o.c === c && o.m === m);
      return `<td>${!o ? "" : measured ? errorOf(s, o).toFixed(0) : "·"}</td>`;
    }).join("")}</tr>`).join("");
  const show = v => Math.round(sumOf(v)).toLocaleString();
  $("sum").textContent = !measured ? "-" : phase === "error" ? show(s) : `${show(states[round - 1])} → ${show(s)}`;

  const step = phase === "adjust" ? steps[round - 1] : null, old = states[round - 1], now = states[round];
  const signed = (v, n) => (v < 0 ? "−" : "+") + Math.abs(v).toFixed(n);
  const rows = [["초점거리 f", step && `${old.f.toFixed(0)} → ${now.f.toFixed(0)} (${signed(step[0], 0)})`],
    ["왜곡 계수 k", step && `${old.k.toFixed(3)} → ${now.k.toFixed(3)} (${signed(step[1], 3)})`]];
  for (const c of SHOWN.filter(c => c > 0)) {
    const turn = step && [...step.slice(2 + (c - 1) * 6, 5 + (c - 1) * 6)].map(v => signed(v * 180 / Math.PI, 1) + "°");
    const shift = step && sub(centerOf(now.cams[c]), centerOf(old.cams[c])).map(v => signed(v, 2));
    rows.push([`카메라 ${c + 1} 회전`, step && `위아래 ${turn[0]}, 좌우 ${turn[1]}, 기울임 ${turn[2]}`], [`카메라 ${c + 1} 위치`, step && `X ${shift[0]}, Y ${shift[1]}, Z ${shift[2]}`]);
  }
  const average = list => (list.reduce((a, b) => a + b, 0) / list.length).toFixed(2);
  rows.push(["카메라 3~35", step && `평균 ${average(now.cams.slice(2, 35).map((cam, i) => Math.hypot(...sub(centerOf(cam), centerOf(old.cams[i + 2])))))} 이동`]);
  rows.push([`3D 점 ${points.length}개`, step && `평균 ${average(now.spots.map((p, m) => Math.hypot(...sub(p, old.spots[m]))))} 이동`]);
  $("changes").innerHTML = rows.map(([name, value]) => `<tr><th>${name}</th><td>${value || "-"}</td></tr>`).join("");
}

function draw(s = states[round]) { drawSpace(s); drawPhotos(s); drawTables(s); }
function drawControls() {
  const done = round === steps.length;
  for (const b of document.querySelectorAll("button")) b.setAttribute("aria-pressed", b.dataset.go === phase);
  const last = document.querySelector("[data-go=adjust]");
  last.textContent = round ? `③ BA 한 번 더 (${round}번 함)` : "③ BA 한 번";
  last.disabled = done;
  $("text").innerHTML = {
    start: "카메라를 한 대씩 이어 붙여 36대가 됐습니다. 붙일 때마다 생긴 작은 오차가 쌓여서, <b>카메라 36이 카메라 1 옆에 제대로 오지 못했습니다.</b> 색칠한 3D 점은 사진 1, 2로 구한 것입니다.",
    project: "사진 1, 2로 구한 3D 점을 사진 36, 1, 2에 투영합니다. 투영한 위치가 ✕입니다. 사진 36도 사진 1 옆이라 <b>같은 점</b>이 보입니다.",
    error: `사진 1, 2는 점을 구할 때 쓴 사진이라 오차가 작습니다. 처음으로 비교한 <b>사진 36에서 쌓인 오차가 크게 드러납니다.</b> 36장에서 보이는 곳 ${seen.length}개의 오차를 제곱해 모두 더한 <b>값 하나</b>를 줄이는 것이 BA입니다.`,
    adjust: done
      ? "오차가 더는 거의 줄지 않아서 멈춥니다. 남은 오차는 특징점을 찾을 때 생긴 작은 오차입니다."
      : "카메라 36만 옮긴 것이 아니라, 초점거리, 왜곡 계수, <b>카메라 2~36과 3D 점을 한꺼번에</b> 움직이고 다시 투영했습니다. 점선은 움직이기 전 카메라, 속이 빈 원은 움직이기 전 3D 점입니다.",
  }[phase];
}

let moving = 0;
document.querySelectorAll("button").forEach(b => b.addEventListener("click", () => {
  cancelAnimationFrame(moving);
  phase = b.dataset.go;
  round = phase === "adjust" ? round + 1 : 0;
  drawControls();
  if (phase !== "adjust") return draw();
  const began = performance.now(), from = states[round - 1], step = steps[round - 1];
  const frame = now => {                           // 움직이는 과정을 1초 동안 보여준다
    const part = Math.min(1, Math.max(0, now - began) / 1000);
    draw(move(from, step, part));
    if (part < 1) moving = requestAnimationFrame(frame);
  };
  moving = requestAnimationFrame(frame);
}));
$("space").addEventListener("pointerdown", e => $("space").setPointerCapture(e.pointerId));
$("space").addEventListener("pointermove", e => {
  if (!$("space").hasPointerCapture(e.pointerId)) return;
  yaw += e.movementX * 0.008;
  pitch = Math.max(0.1, Math.min(0.75, pitch + e.movementY * 0.008));
  drawSpace(states[round]);
});
drawControls();
draw();
</script>
</body>
</html>
```

사진 1, 2의 오차는 거의 0이다. 그 두 사진으로 만든 점이기 때문이다. 하지만 사진 36에서는 100픽셀 안팎으로 어긋난다.

**Bundle Adjustment(BA)** 는 이때 카메라 36만 옮기지 않는다. 카메라와 3D 점을 **모두 한꺼번에** 조금씩 움직여서, 전체가 가장 잘 맞는 상태를 찾는다.

### 9.1 모든 오차를 더해서 값 하나로 만든다

3D 점을 투영한 위치와 실제로 찾은 특징점 사이의 거리를 **재투영 오차**라고 한다. 점은 **그 점이 보이는 사진에만** 투영한다. 예를 들어 사진 3장과 점 4개가 있으면 이렇다.

| | 점 A | 점 B | 점 C | 점 D |
|---|---|---|---|---|
| 사진 1 | 보임 | 보임 | 보임 | |
| 사진 2 | 보임 | 보임 | | 보임 |
| 사진 3 | | 보임 | 보임 | 보임 |

"보임"마다 오차가 하나씩, 모두 9개 나온다. 이것을 제곱해서 더한 **합계 하나**를 줄인다.

$$
\min_{R,\,t,\,f,\,k,\,X} \ \sum_{i,\,j} \left\| \, u_{ij} - \text{투영한 위치}(R_i, t_i, f, k, X_j) \, \right\|^2
$$

$u_{ij}$는 $i$번 사진에서 찾은 $j$번 점의 픽셀 위치다. 이 식에서 $f$와 $k$는 모든 사진을 같은 카메라로 찍었을 때를 쓴 것이다.

사진마다 따로 맞추면 안 된다. 사진 1에 맞추려고 점 B를 옮기면 사진 2와 3에서 어긋날 수 있다. 여러 사진에 함께 보이는 점이 카메라들을 서로 묶어 준다.

### 9.2 무엇을 어느 쪽으로 얼마나 움직일까

먼저 값을 조금 바꿨을 때 픽셀이 얼마나 움직이는지 구한다. 이것이 **미분값**이다. 가로 방향만 보면 투영은 $u = f\,X/Z$ 이고, $f=1000$, $X=1$, $Z=10$일 때 미분값은 이렇다.

| 바꾸는 값 | 미분값 | 뜻 |
|---|---|---|
| $f$ | $X/Z = 0.1$ | $f$를 1 늘리면 0.1픽셀 움직인다 |
| $X$ | $f/Z = 100$ | $X$를 0.01 늘리면 1픽셀 움직인다 |
| $Z$ | $-fX/Z^2 = -10$ | $Z$를 0.1 늘리면 반대쪽으로 1픽셀 움직인다 |

부호는 방향을, 크기는 얼마나 민감한지를 알려 준다. 점마다, 사진마다 값이 다르다.

픽셀 하나로는 무엇이 틀렸는지 알 수 없다. **여러 점이 어긋난 모양**을 함께 봐야 한다. 초점거리와 카메라의 좌우 회전만 모른다고 하자. 중심에서 오른쪽으로 100픽셀인 점은 $+3$, 왼쪽으로 100픽셀인 점은 $+1$픽셀 움직여야 한다. 회전의 미분값은 1도에 약 17.6픽셀이다.

$$
\begin{aligned}
0.1\,\Delta f + 17.6\,\Delta\theta &= 3 \\
-0.1\,\Delta f + 17.6\,\Delta\theta &= 1
\end{aligned}
$$

풀면 초점거리는 $+10$, 회전은 약 $+0.11$도다. 두 점이 같이 움직인 만큼은 회전, 서로 벌어진 만큼은 초점거리로 나뉜다. 우선순위를 정해 하나씩 고치는 것이 아니라, 식을 함께 풀면 모든 값의 방향과 크기가 **한 번에** 나온다.

실제 BA는 같은 일을 크게 한다. 모든 미분값을 모은 표를 $J$, 각 픽셀이 움직여야 하는 양을 $r$, 구하려는 이동량을 $\Delta$라고 하면 이렇게 쓴다.

$$
(J^\top J + \lambda D)\,\Delta = J^\top r
$$

1. 모든 점을 투영해서 오차 $r$과 미분값 $J$를 구한다.
2. 식을 풀어 이동량 $\Delta$를 구한다.
3. 카메라, 3D 점, $f$, $k$를 한꺼번에 움직인다.
4. 오차의 합이 줄었으면 받아들이고, 늘었으면 되돌린 뒤 더 조금만 움직인다. 얼마나 조심스럽게 움직일지를 $\lambda$가 정한다. $D$는 단위가 다른 값들의 크기를 맞춰 준다.
5. 오차가 거의 줄지 않을 때까지 반복한다.

이 방법을 **Levenberg-Marquardt**라고 한다. 위 위젯도 이렇게 계산한다.

> [!note] 카메라 1은 왜 움직이지 않을까?
> 카메라와 점을 모두 똑같이 옮겨도 사진에 투영되는 위치는 그대로다. 그래서 기준이 없으면 답이 하나로 정해지지 않는다. 카메라 1이 정확해서가 아니라, 기준으로 삼으려고 고정한 것이다.

### 9.3 K와 왜곡 계수도 함께 고친다

BA가 고치는 값은 카메라의 위치와 3D 점만이 아니다.

| 고치는 값 | 뜻 | COLMAP의 기본 설정 |
|---|---|---|
| $R$, $t$ | 카메라의 방향과 위치 | 고침 |
| $X$ | 3D 점의 위치 | 고침 |
| $f$ | K 안의 초점거리 | 고침 |
| $k$ | 렌즈 왜곡 계수 | 고침 |
| $c_x$, $c_y$ | K 안의 사진 중심 | 고정 |

처음에 대략적으로 정한 $f$와 $k$가 여기서 정확해진다. 값이 틀렸다면 어떤 사진에서는 맞고 다른 사진에서는 어긋난다. 여러 사진을 동시에 맞추려면 $f$와 $k$도 실제 값에 가까워져야 한다. 사진 중심은 다른 값과 구분하기 어려워서 보통 고정한다.

BA는 마지막에 한 번만 하는 것이 아니다. COLMAP은 카메라를 추가할 때마다 주변을 맞추고, 어느 정도 늘어나면 전체를 다시 맞춘다. 그래서 오차가 크게 쌓이기 전에 줄어든다.

실제 사진에서는 재투영 오차가 0이 되지 않는다. 특징점의 위치에도 오차가 있기 때문이다.

## 10 정리

| 단계 | 하는 일 | 얻는 것 |
|---|---|---|
| 1 | 두 레이가 만나는 곳을 찾는다 | 3D 점 하나 |
| 2 | 생김새로 짝을 짓는다 | 틀린 것이 섞인 짝 |
| 3 | 레이를 다른 사진에 투영한다 | 맞는 짝이 있어야 할 선 |
| 4 | $K^{-1}$로 초점거리를 1로 맞춘다 | 노멀좌표와 E의 식 |
| 5 | RANSAC으로 E를 구한다 | 맞는 짝까지 버려진 결과 |
| 6 | 렌즈 왜곡을 되돌린다 | 올바른 레이의 방향 |
| 7 | 다시 RANSAC을 한다 | 맞는 짝과 R, t |
| 8 | PnP와 삼각측량을 반복한다 | 모든 카메라와 3D 점 |
| 9 | 재투영 오차를 함께 줄인다 | 다듬어진 카메라, 3D 점, $f$, $k$ |

이렇게 얻은 카메라의 위치와 3D 점은 촘촘한 3D 모델을 만드는 MVS나 3D Gaussian Splatting의 입력으로 쓰인다. 이때는 6단계의 왜곡 제거를 특징점뿐 아니라 **사진 전체**에 적용해서, 왜곡이 없는 사진을 함께 넘긴다.

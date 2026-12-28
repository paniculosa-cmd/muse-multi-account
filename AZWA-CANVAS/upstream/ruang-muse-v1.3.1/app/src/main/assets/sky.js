// The sky follows device time. Draw at physical resolution, keeping the sun
// round even when the available area changes with the account name.
const skies = [
  // hour, background, sky, horizon, distant peaks, ridge, near forest
  [0, "171c42", "202d63", "766ba3", "484579", "2c315f", "101a38"],
  [4.6, "171c42", "253067", "987cae", "514e87", "31356c", "141939"],
  [5, "ffeada", "f8b695", "ffeeb1", "df98a0", "a26887", "463957"],
  [7, "fff1d8", "ffce99", "fff2b9", "e3a184", "91688a", "3a395e"],
  [10, "e6f2ff", "99cff8", "ffedce", "a4b4de", "617ab0", "293d6d"],
  [12, "e0f1ff", "75bdf4", "d3f5ff", "90bde1", "527db3", "203d68"],
  [14.8, "e8f0ff", "95c7ff", "fff1cf", "a4b4df", "7479b2", "33345f"],
  [16, "ffebdc", "ffab8c", "ffda9a", "db8b89", "995379", "482e52"],
  [17.8, "ffdfdb", "ed8693", "ffc16e", "bc687f", "78477a", "33284d"],
  [18, "26244f", "4c407d", "dc8c9a", "81568c", "463568", "1f1f46"],
  [20, "171c42", "202d63", "766ba3", "484579", "2c315f", "101a38"],
  [24, "171c42", "202d63", "766ba3", "484579", "2c315f", "101a38"],
];
function mixSky(a, b, t) {
  return [0, 2, 4]
    .map((i) =>
      Math.round(
        parseInt(a.slice(i, i + 2), 16) * (1 - t) +
          parseInt(b.slice(i, i + 2), 16) * t,
      )
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
}
function paintSky(now = new Date()) {
  const canvas = $("#sky");
  if (!canvas) return;
  const hero = canvas.parentElement,
    w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  const small = matchMedia("(max-width:700px)").matches;
  const t = now.getHours() + now.getMinutes() / 60;
  const night = t < 5 || t >= 18;
  const greeting = night
    ? "malam"
    : t < 11
      ? "pagi"
      : t < 15
        ? "siang"
        : "sore";
  hero.dataset.period = greeting;
  hero.querySelector("h1").textContent =
    "Selamat " +
    greeting +
    (state.name ? ", " + state.name.split(" ")[0] : "") +
    "!";
  hero.querySelector("time").textContent = now.toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const i = skies.findIndex((s) => s[0] > t),
    a = skies[i - 1],
    b = skies[i];
  const [base, sky, horizon, peak, ridge, forest] = a
    .slice(1)
    .map((c, j) => mixSky(c, b[j + 1], (t - a[0]) / (b[0] - a[0])));
  const channel = (i) => {
    const v = parseInt(base.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  hero.classList.toggle("dusk", luminance < 0.18);
  hero.classList.toggle("twilight", luminance >= 0.1 && luminance < 0.45);
  const scale = Math.min(2, devicePixelRatio || 1);
  canvas.width = w * scale;
  canvas.height = h * scale;
  const c = canvas.getContext("2d");
  c.scale(scale, scale);
  const height = small
    ? Math.min(
        140,
        h * 0.46,
        h -
          hero.querySelector(".row").offsetTop -
          hero.querySelector(".row").offsetHeight +
          9,
      )
    : h;
  const width = small ? w : Math.min(w * 0.57, h * 3);
  c.translate(w - width, h - height);
  c.scale(height / 160, height / 160);
  const W = (width * 160) / height;
  let seed = 1729;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  function path(color, points, stroke = 0) {
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    if (stroke) {
      c.lineWidth = stroke;
      c.strokeStyle = color;
      c.stroke();
    } else {
      c.fillStyle = color;
      c.fill();
    }
  }
  function disk(x, y, r, color) {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = color;
    c.fill();
  }
  function rect(x, y, w, h, fill) {
    c.fillStyle = fill;
    c.fillRect(x, y, w, h);
  }
  const bg = "#" + base;
  rect(
    (-w * 160) / height,
    (-h * 160) / height,
    (w * 320) / height,
    (h * 320) / height,
    bg,
  );
  c.beginPath();
  c.rect(0, 0, W, 160);
  c.clip();
  const gradient = c.createLinearGradient(0, 0, 0, 106);
  gradient.addColorStop(0, small ? bg : "#" + sky);
  gradient.addColorStop(0.52, "#" + sky);
  gradient.addColorStop(1, "#" + horizon);
  rect(0, 0, W, 160, gradient);
  if (night)
    for (let j = 0; j < 78; j++) {
      const x = random() * W,
        y = random() * 91,
        r = random() * 0.95 + 0.2;
      disk(x, y, r, "#ffffffbb");
      if (j % 14 === 0) {
        rect(x - 0.45, y - 3, 0.9, 6, "#fff");
        rect(x - 2.5, y - 0.45, 5, 0.9, "#fff");
      }
    }
  const phase = night ? ((t + 6) % 24) / 11 : (t - 5) / 13;
  const sx = W * ((small ? 0.89 : 0.95) - phase * (small ? 0.74 : 0.62)),
    sy = 91 - 62 * Math.sin(Math.PI * phase);
  const glow = c.createRadialGradient(sx, sy, 11, sx, sy, 64);
  glow.addColorStop(0, night ? "#d0e4ff66" : "#fff8cbe6");
  glow.addColorStop(1, "#fff8cb00");
  disk(sx, sy, 64, glow);
  disk(sx, sy, night ? 13 : 15, night ? "#f8f5fb" : "#fff9db");
  if (night) {
    for (const [dx, dy, r] of [
      [6, 2, 3],
      [-5, 6, 2],
      [3, -7, 1.7],
      [-8, 1, 1],
    ])
      disk(sx + dx, sy + dy, r, "#dfdfef");
  }
  // Wisps, then distant ridges with lit facets.
  for (let k = 0; k < 13; k++) {
    const x = random() * W,
      y = 35 + random() * 54,
      z = 15 + random() * 43;
    path(night ? "#eee6ff15" : "#fff6df66", [
      [x - z, y],
      [x - 8, y - 1],
      [x + 4, y - 4],
      [x + 13, y - 2],
      [x + z, y],
    ]);
  }
  for (let j = 0; j < 3; j++) {
    const nodes = [];
    for (let x = -5; x < W + 9; x += 4) {
      const y =
        92 +
        j * 14 +
        9 * Math.cos(x * 0.036 + j * 5) +
        5 * Math.sin(x * 0.087 + j) +
        random() * 3;
      nodes.push([x, y]);
    }
    path("#" + [peak, mixSky(peak, ridge, 0.54), ridge][j], [
      ...nodes,
      [W + 8, 161],
      [-5, 161],
    ]);
    for (let k = 2; k < nodes.length - 3; k++) {
      const [x, y] = nodes[k];
      if (y < nodes[k - 1][1] && y < nodes[k + 1][1])
        path("#ffffff24", [
          [x, y],
          nodes[k + 1],
          nodes[k + 2],
          [x + 12, y + 14],
          [x + 4, y + 6],
        ]);
    }
  }
  function pine(x, y, size, color) {
    c.save();
    c.translate(x, y);
    c.scale(size / 40, size / 40);
    rect(-0.7, -38, 1.4, 39, color);
    for (let j = 0; j < 6; j++) {
      const v = -41 + j * 5,
        r = 2.7 + j * 0.84;
      path(color, [
        [0, v],
        [-r, v + 11],
        [-1, v + 9],
        [0, v + 11],
        [r, v + 10],
      ]);
    }
    c.restore();
  }
  const tx = 0.765 * W,
    ink = "#" + forest;
  // Silhouette of the fire lookout with lit windows and a railed balcony.
  c.save();
  c.translate(tx, 102);
  for (let j = -1; j <= 1; j += 2) {
    path(
      ink,
      [
        [j * 9, 0],
        [j * 13, 48],
      ],
      2,
    );
    path(
      ink,
      [
        [j * 10, 2],
        [-j * 11, 25],
        [j * 13, 46],
      ],
      1.2,
    );
  }
  rect(-10, -16, 20, 17, ink);
  for (let j = -2; j <= 2; j++)
    rect(j * 3.8 - 1.45, -13, 2.8, 7, night ? "#ffda88" : "#" + horizon);
  rect(-16, 0, 32, 2, ink);
  rect(-16, -5, 32, 1, ink);
  for (let j = -4; j <= 4; j++) rect(j * 3.9, -5, 1, 6, ink);
  path(ink, [
    [-14, -15],
    [0, -23],
    [14, -15],
  ]);
  rect(-0.55, -32, 1.1, 12, ink);
  rect(-4, -29, 8, 0.9, ink);
  c.restore();
  for (let j = 0; j < 2; j++) {
    const color = "#" + (j ? forest : mixSky(ridge, forest, 0.55));
    for (let x = -5; x < W + 6; x += 1.5 + random() * 2.4) {
      const y =
        138 +
        j * 17 -
        20 * Math.pow(x / W, 3) +
        6 * Math.sin(x * 0.022 + j) +
        random() * 2;
      rect(x, y, 6, 60, color);
      pine(
        x,
        y + 3,
        (8 + random() * 17) * (j ? 0.75 : 1) * (x > W * 0.88 ? 2.1 : 1),
        color,
      );
    }
  }
  if (!small) {
    const fade = c.createLinearGradient(0, 0, W * 0.33, 0);
    fade.addColorStop(0, bg);
    fade.addColorStop(1, bg + "00");
    rect(0, 0, W * 0.33, 160, fade);
  }
}
const skyResize = new ResizeObserver(() => paintSky());
function startSky() {
  skyResize.disconnect();
  if ($("#sky")) {
    paintSky();
    skyResize.observe($("#sky"));
  }
}
setInterval(() => {
  if (!document.hidden) paintSky();
}, 30000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) paintSky();
});

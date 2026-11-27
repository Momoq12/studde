const enteredKey = 'studde-opened-cover';
const cover = document.querySelector('.book-cover');
const workspace = document.querySelector('.shell');
const entry = cover?.querySelector('.book-entry');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const width = 640;
const height = 528;
const bookWidth = 252;
const bookHeight = 330;
const colors = {
  margin: '#acabc8',
  shadow: '#9692b9',
  binding: '#2e216f',
  cover: '#5340b3',
  ink: '#302274',
  print: '#4030a0',
  bindingLight: '#6a56cc',
  paper: '#8280ab',
  rules: '#5d51a3'
};
const glyph = (color, character) => [colors[color], character];

function makeBookArt(canvas) {
  const pen = canvas.getContext('2d');
  if (!pen) return () => {};
  const ratio = Math.min(devicePixelRatio || 1, 2);
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  pen.scale(ratio, ratio);
  pen.font = '700 9px Consolas, "Liberation Mono", monospace';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';

  // Each face is an affine plane projected into the same character grid.
  function draw(open = 0) {
    const spin = open * Math.PI * .96;
    const spineX = 192 + 98 * open;
    const spineY = 148 - 24 * open;
    const faces = [];
    const project = ([x, y, z]) => [spineX + .97 * x + .26 * y + .36 * z, spineY - .27 * x + .96 * y - .42 * z];
    function face(a, b, c, pattern) {
      const [x, y] = project(a);
      const [bx, by] = project(b);
      const [cx, cy] = project(c);
      const vx = bx - x, vy = by - y, wx = cx - x, wy = cy - y;
      const determinant = vx * wy - vy * wx;
      if (Math.abs(determinant) < 90) return;
      faces.push({x, y, vx, vy, wx, wy, determinant, pattern});
    }
    const edge = (_, v) => v < .25 || v > .72 ? glyph('binding', '#') : glyph('bindingLight', '=');
    const w = bookWidth, h = bookHeight;
    face([w * .62, h, 11], [w * .69, h, 11], [w * .62, h + 28, 11], (u, v) =>
      v < .8 || Math.abs(u - .5) > (v - .8) * 2 ? glyph('binding', '+') : null);
    face([-5, -5, 0], [w + 6, -5, 0], [-5, h + 7, 0], () => glyph('binding', '#'));
    face([-5, h + 7, -5], [w + 6, h + 7, -5], [-5, h + 7, 0], edge);
    face([-5, -5, -5], [-5, h + 7, -5], [-5, -5, 22], edge);
    face([1, 2, 4], [1, h - 2, 4], [1, 2, 21], edge);
    face([1, h - 2, 3], [w - 3, h - 2, 3], [1, h - 2, 21], (_, v) =>
      v < .22 || v > .76 ? glyph('rules', '=') : glyph('paper', '-'));
    face([w - 3, 2, 3], [w - 3, h - 2, 3], [w - 3, 2, 21], (_, v) =>
      v < .18 || v > .8 ? glyph('rules', '+') : glyph('paper', ':'));
    face([0, 0, 21], [w - 3, 0, 21], [0, h - 2, 21], (u, v, seed) => {
      if (u < .035 || v < .025 || v > .97 || u > .973) return glyph('rules', '.');
      if (u > .13 && u < .89 && v > .22 && v < .83 && Math.floor(v * 92) % 6 === 2) return glyph('paper', '-');
      return seed % 7 === 0 ? glyph('margin', '.') : null;
    });
    const lid = (x, y) => [x * Math.cos(spin), y, 24 + x * Math.sin(spin)];
    face(lid(-3, -5), lid(w + 2, -5), lid(-3, h + 4), (u, v, seed) => {
      if (u < .035 || v < .018 || v > .979 || u > .986) return glyph('binding', '#');
      if (Math.cos(spin) < 0) return seed % 4 === 0 ? glyph('paper', '.') : glyph('bindingLight', ':');
      if (u < .085) return glyph('binding', seed % 3 ? '#' : '@');
      const inFrame = u > .16 && u < .91 && v > .09 && v < .912;
      if (inFrame && (u < .176 || u > .893 || v < .102 || v > .9)) return glyph('ink', '+');
      if (inFrame && v > .29 && v < .64 && u > .28 && u < .78) {
        const x = (u - .28) / .5;
        const y = (v - .29) / .35;
        const lobe = Math.abs(x - .5);
        if (Math.abs(y - .16 - lobe * .22) < .045 || Math.abs(y - .83 - lobe * .18) < .045 ||
            (lobe > .45 && y > .3) || (lobe < .045 && y > .18 && y < .86)) return glyph('ink', '#');
        if (lobe > .11 && lobe < .38 && y > .37 && y < .72 && Math.floor(y * 16) % 3 === 1) return glyph('print', '=');
        return glyph('bindingLight', '.');
      }
      if (inFrame && v > .73 && v < .76 && u > .33 && u < .73) return glyph('ink', '=');
      return glyph(seed % 6 === 0 ? 'bindingLight' : 'cover', ':+*x'.at(seed % 4));
    });

    pen.clearRect(0, 0, width, height);
    for (let row = 0, y = 11; y < height; row += 1, y += 9.6) {
      for (let col = 0, x = 10; x < width; col += 1, x += 6.65) {
        const seed = (col * 59 + row * 67 + col * row * 11) % 173;
        let mark = col % 4 === 0 && row % 3 === 0 ? glyph('margin', '.') : null;
        const shadow = ((x - spineX - 130) / 180) ** 2 + ((y - 467) / 32) ** 2;
        if (shadow < 1 && seed % (shadow < .45 ? 3 : 6) === 0) mark = glyph('shadow', '.');
        for (const plane of faces) {
          const dx = x - plane.x, dy = y - plane.y;
          const u = (dx * plane.wy - dy * plane.wx) / plane.determinant;
          const v = (plane.vx * dy - plane.vy * dx) / plane.determinant;
          if (u >= 0 && u <= 1 && v >= 0 && v <= 1) mark = plane.pattern(u, v, seed);
        }
        if (mark) {
          pen.fillStyle = mark[0];
          pen.fillText(mark[1], x, y);
        }
      }
    }
  }
  return draw;
}

function enteredThisSession() {
  try { return sessionStorage.getItem(enteredKey) === 'yes'; } catch { return false; }
}

if (entry && workspace && !location.hash && !enteredThisSession()) {
  let opening = false;
  let fallback;
  let frame = 0;
  const drawBook = makeBookArt(entry.querySelector('.book-art'));
  cover.hidden = false;
  workspace.inert = true;
  drawBook();

  function reveal() {
    if (cover.hidden) return;
    clearTimeout(fallback);
    cancelAnimationFrame(frame);
    cover.hidden = true;
    workspace.inert = false;
    document.querySelector('#main').focus({preventScroll: true});
  }

  cover.addEventListener('animationend', event => {
    if (event.target === cover && event.animationName === 'cover-reveal') reveal();
  });
  window.addEventListener('hashchange', reveal);
  entry.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (opening) return;
    opening = true;
    try { sessionStorage.setItem(enteredKey, 'yes'); } catch {}
    history.replaceState(history.state, '', '#overview');
    if (reducedMotion.matches) {
      reveal();
    } else {
      cover.dataset.opening = '';
      const started = performance.now();
      let lastDraw = 0;
      function turn(now) {
        const progress = Math.min(1, (now - started) / 620);
        if (progress === 1 || now - lastDraw >= 62) {
          drawBook(1 - (1 - progress) ** 2);
          lastDraw = now;
        }
        if (progress < 1) frame = requestAnimationFrame(turn);
      }
      frame = requestAnimationFrame(turn);
      fallback = setTimeout(reveal, 1050);
    }
  });
}

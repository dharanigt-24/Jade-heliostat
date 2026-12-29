const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

let lastTime = 0;

const levels = [
  {
    name: 'Level 1: Imperial Courtyard',
    heliostats: [
      { x: 400, y: 490, angle: 0, scale: 1.05 }
    ],
    sunMirrorMounts: [
      { x: 240, y: 525, tilt: 0.35 }
    ],
    lightCollectors: [
      { x: 400, y: 420, baseX: 400, range: 65, speed: 1.0, phase: 0, illuminated: false, charge: 0 }
    ],
    getConnections: (mirrors, helios, collectors) => [
      { source: mirrors[0], target: helios[0], type: 'mirror-to-heliostat' },
      { source: helios[0], target: collectors[0], type: 'heliostat-to-collector' }
    ]
  },
  {
    name: 'Level 2: Twin Lantern Terrace',
    heliostats: [
      { x: 220, y: 485, angle: -0.35, scale: 1 },
      { x: 400, y: 495, angle: 0, scale: 1.05 },
      { x: 580, y: 485, angle: 0.35, scale: 1 }
    ],
    sunMirrorMounts: [
      { x: 140, y: 530, tilt: -0.6 },
      { x: 660, y: 530, tilt: 0.6 }
    ],
    lightCollectors: [
      { x: 230, y: 410, baseX: 230, range: 85, speed: 1.7, phase: 0, illuminated: false, charge: 0 },
      { x: 400, y: 435, baseX: 400, range: 110, speed: 2.0, phase: Math.PI / 3, illuminated: false, charge: 0 },
      { x: 570, y: 410, baseX: 570, range: 85, speed: 1.8, phase: Math.PI, illuminated: false, charge: 0 }
    ],
    getConnections: (mirrors, helios, collectors) => [
      { source: mirrors[0], target: helios[0], type: 'mirror-to-heliostat' },
      { source: helios[0], target: collectors[0], type: 'heliostat-to-collector' },
      { source: mirrors[0], target: helios[1], type: 'mirror-to-heliostat' },
      { source: helios[1], target: collectors[1], type: 'heliostat-to-collector' },
      { source: mirrors[1], target: helios[2], type: 'mirror-to-heliostat' },
      { source: helios[2], target: collectors[2], type: 'heliostat-to-collector' }
    ]
  }
];

let currentLevelIndex = 0;
let heliostats = [];
let sunMirrorMounts = [];
let lightCollectors = [];
let trackingConnections = [];

const counterweights = [
  { x: 105, y: 420, baseY: 420, range: 35, speed: 1.2, phase: 0, crackProgress: 0.35 },
  { x: 695, y: 430, baseY: 430, range: 40, speed: 1.5, phase: Math.PI, crackProgress: 0.65 }
];

function loadLevel(index) {
  const level = levels[index];
  currentLevelIndex = index;
  dayProgress = 0;
  allDayIllumination = 0;
  heliostats = level.heliostats.map((h) => ({ ...h }));
  sunMirrorMounts = level.sunMirrorMounts.map((m) => ({ ...m }));
  lightCollectors = level.lightCollectors.map((c) => ({ ...c }));
  trackingConnections = level.getConnections(sunMirrorMounts, heliostats, lightCollectors);
}

loadLevel(0);

let elapsedTime = 0;
let dayProgress = 0;
let allDayIllumination = 0;
let spotlightAngle = 0;
let gameState = 'playing';
const DAY_DURATION = 45; // seconds for a full day cycle

const visibilityCanvas = document.createElement('canvas');
visibilityCanvas.width = canvas.width;
visibilityCanvas.height = canvas.height;
const visCtx = visibilityCanvas.getContext('2d');

let audioCtx = null;

function ensureAudio() {
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
}

function playTone(freq, duration, type = 'sine', volume = 0.08) {
  if (!audioCtx) return;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
  gain.gain.setValueAtTime(volume, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}

function playRotateSound() {
  ensureAudio();
  playTone(520, 0.08, 'triangle', 0.06);
}

function playVictorySound() {
  ensureAudio();
  [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
    setTimeout(() => playTone(freq, 0.25, 'sine', 0.07), i * 85);
  });
}

function playFailureSound() {
  ensureAudio();
  playTone(130, 0.35, 'sawtooth', 0.08);
}

const ambientMotes = Array.from({ length: 18 }, (_, i) => ({
  x: (i * 47) % canvas.width,
  y: 120 + ((i * 73) % 440),
  radius: 1.2 + (i % 3) * 0.7,
  speedX: 8 + (i % 4) * 4,
  phase: i * 0.7
}));

function getSunPosition() {
  const angle = Math.PI - dayProgress * Math.PI;
  return {
    x: canvas.width / 2 + Math.cos(angle) * 300,
    y: 310 - Math.sin(angle) * 220
  };
}

const cursor = {
  x: canvas.width / 2,
  y: canvas.height / 2,
  radius: 14,
  speed: 280,
  isPressed: false
};

const keys = {};

function getCanvasCoords(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * canvas.width,
    y: ((event.clientY - rect.top) / rect.height) * canvas.height
  };
}

function getNearestTarget(list, maxDist = 75) {
  let nearest = null;
  let minDist = maxDist;

  for (const item of list) {
    const dist = Math.hypot(item.x - cursor.x, item.y - cursor.y);
    if (dist < minDist) {
      minDist = dist;
      nearest = item;
    }
  }

  return nearest;
}

function restartCurrentLevel() {
  gameState = 'playing';
  loadLevel(currentLevelIndex);
}

function nextLevel() {
  gameState = 'playing';
  const nextIndex = (currentLevelIndex + 1) % levels.length;
  loadLevel(nextIndex);
}

function interactAtCursor() {
  if (gameState === 'victory') {
    nextLevel();
    return;
  }

  if (gameState === 'failure') {
    restartCurrentLevel();
    return;
  }

  const nearestMirror = getNearestTarget(sunMirrorMounts, 75);
  if (nearestMirror) {
    nearestMirror.tilt += Math.PI / 12;
    playRotateSound();
    return;
  }

  const nearestHeliostat = getNearestTarget(heliostats, 75);
  if (nearestHeliostat) {
    nearestHeliostat.angle += Math.PI / 8;
    playRotateSound();
  }
}

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const nearestMirror = getNearestTarget(sunMirrorMounts, 120);
  if (nearestMirror) {
    nearestMirror.tilt += Math.sign(e.deltaY) * 0.12;
  }
}, { passive: false });

canvas.addEventListener('mousemove', (e) => {
  const pos = getCanvasCoords(e);
  cursor.x = pos.x;
  cursor.y = pos.y;
});

canvas.addEventListener('mousedown', (e) => {
  const pos = getCanvasCoords(e);
  cursor.x = pos.x;
  cursor.y = pos.y;
  cursor.isPressed = true;
  interactAtCursor();
});

window.addEventListener('mouseup', () => {
  cursor.isPressed = false;
});

window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space' || e.code === 'Enter') {
    cursor.isPressed = true;
    interactAtCursor();
  } else if (e.code === 'KeyR') {
    restartCurrentLevel();
  } else if (e.code === 'KeyN') {
    nextLevel();
  }
});

window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'Space' || e.code === 'Enter') {
    cursor.isPressed = false;
  }
});

function update(deltaTime) {
  if (gameState !== 'playing') {
    return;
  }

  elapsedTime += deltaTime;
  dayProgress = (dayProgress + deltaTime / DAY_DURATION) % 1;
  spotlightAngle = (spotlightAngle + deltaTime * 0.65) % (Math.PI * 2);

  let dx = 0;
  let dy = 0;
  if (keys['ArrowLeft'] || keys['KeyA']) dx -= 1;
  if (keys['ArrowRight'] || keys['KeyD']) dx += 1;
  if (keys['ArrowUp'] || keys['KeyW']) dy -= 1;
  if (keys['ArrowDown'] || keys['KeyS']) dy += 1;

  if (dx !== 0 || dy !== 0) {
    const len = Math.hypot(dx, dy);
    cursor.x = Math.max(0, Math.min(canvas.width, cursor.x + (dx / len) * cursor.speed * deltaTime));
    cursor.y = Math.max(0, Math.min(canvas.height, cursor.y + (dy / len) * cursor.speed * deltaTime));
  }

  if (keys['KeyQ'] || keys['KeyE']) {
    const nearestMirror = getNearestTarget(sunMirrorMounts, 150);
    if (nearestMirror) {
      const dir = (keys['KeyE'] ? 1 : 0) - (keys['KeyQ'] ? 1 : 0);
      nearestMirror.tilt += dir * 1.8 * deltaTime;
    }
  }

  for (const collector of lightCollectors) {
    collector.x = collector.baseX + Math.sin(elapsedTime * collector.speed + collector.phase) * collector.range;
    collector.illuminated = false;
  }

  for (const cw of counterweights) {
    cw.y = cw.baseY + Math.sin(elapsedTime * cw.speed + cw.phase) * cw.range;
    cw.crackProgress = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(elapsedTime * 0.9 + cw.phase));

    // Collision with player cursor
    const closestX = Math.max(cw.x - 18, Math.min(cursor.x, cw.x + 18));
    const closestY = Math.max(cw.y - 22, Math.min(cursor.y, cw.y + 22));
    if (Math.hypot(cursor.x - closestX, cursor.y - closestY) < cursor.radius) {
      gameState = 'failure';
      playFailureSound();
      return;
    }

    // Collision with light collectors
    for (const collector of lightCollectors) {
      const colX = Math.max(cw.x - 18, Math.min(collector.x, cw.x + 18));
      const colY = Math.max(cw.y - 22, Math.min(collector.y, cw.y + 22));
      if (Math.hypot(collector.x - colX, collector.y - colY) < 16) {
        gameState = 'failure';
        playFailureSound();
        return;
      }
    }
  }

  // Detect collector illumination from mirror mounts
  for (const mount of sunMirrorMounts) {
    let nearest = null;
    let minDist = Infinity;
    for (const collector of lightCollectors) {
      const d = Math.hypot(collector.x - mount.x, collector.y - mount.y);
      if (d < minDist) {
        minDist = d;
        nearest = collector;
      }
    }

    if (nearest) {
      const targetAngle = Math.atan2(nearest.y - (mount.y - 16), nearest.x - mount.x);
      const beamAngle = mount.tilt - Math.PI / 2;
      const diff = Math.atan2(Math.sin(targetAngle - beamAngle), Math.cos(targetAngle - beamAngle));
      if (Math.abs(diff) < 0.65) {
        nearest.illuminated = true;
      }
    }
  }

  for (const collector of lightCollectors) {
    const rate = collector.illuminated ? 0.85 : -0.45;
    collector.charge = Math.max(0, Math.min(1, collector.charge + rate * deltaTime));
  }

  const litCount = lightCollectors.filter((c) => c.illuminated).length;
  if (lightCollectors.length > 0 && litCount > 0) {
    allDayIllumination = Math.min(100, allDayIllumination + (litCount / lightCollectors.length) * (deltaTime / DAY_DURATION) * 100);
  }

  if (lightCollectors.length > 0 && lightCollectors.every((c) => c.charge >= 1)) {
    gameState = 'victory';
    playVictorySound();
  }

  for (const mote of ambientMotes) {
    mote.x = (mote.x + mote.speedX * deltaTime) % canvas.width;
    mote.y += Math.sin(elapsedTime * 1.5 + mote.phase) * 10 * deltaTime;
  }

  for (const conn of trackingConnections) {
    if (conn.type === 'heliostat-to-collector') {
      conn.source.angle = Math.atan2(conn.target.y - conn.source.y, conn.target.x - conn.source.x) + Math.PI / 2;
    }
  }
}

function drawSky() {
  const sun = getSunPosition();
  const skyGrad = ctx.createLinearGradient(0, 0, 0, 380);
  skyGrad.addColorStop(0, '#132433');
  skyGrad.addColorStop(0.55, '#294c56');
  skyGrad.addColorStop(1, '#84a595');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, canvas.width, 380);

  // Soft sun/moon glow
  const glow = ctx.createRadialGradient(sun.x, sun.y, 10, sun.x, sun.y, 95);
  glow.addColorStop(0, 'rgba(255, 240, 200, 0.95)');
  glow.addColorStop(0.35, 'rgba(245, 215, 150, 0.35)');
  glow.addColorStop(1, 'rgba(245, 215, 150, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(sun.x, sun.y, 95, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#fff5d6';
  ctx.beginPath();
  ctx.arc(sun.x, sun.y, 24, 0, Math.PI * 2);
  ctx.fill();
}

function drawDistantMountains() {
  ctx.fillStyle = '#244048';
  ctx.beginPath();
  ctx.moveTo(0, 340);
  ctx.lineTo(110, 235);
  ctx.lineTo(240, 300);
  ctx.lineTo(390, 210);
  ctx.lineTo(540, 285);
  ctx.lineTo(680, 225);
  ctx.lineTo(800, 290);
  ctx.lineTo(800, 380);
  ctx.lineTo(0, 380);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#1b3138';
  ctx.beginPath();
  ctx.moveTo(0, 355);
  ctx.lineTo(170, 275);
  ctx.lineTo(320, 330);
  ctx.lineTo(490, 260);
  ctx.lineTo(650, 325);
  ctx.lineTo(800, 270);
  ctx.lineTo(800, 380);
  ctx.lineTo(0, 380);
  ctx.closePath();
  ctx.fill();
}

function drawPavilion(x, y) {
  // Base platform
  ctx.fillStyle = '#5a5f63';
  ctx.fillRect(x - 75, y + 60, 150, 14);

  // Pillars
  ctx.fillStyle = '#7d2922';
  ctx.fillRect(x - 56, y, 10, 60);
  ctx.fillRect(x + 46, y, 10, 60);
  ctx.fillRect(x - 18, y + 6, 8, 54);
  ctx.fillRect(x + 10, y + 6, 8, 54);

  // Decorative eaves / lower roof
  ctx.fillStyle = '#1f4d3f';
  ctx.beginPath();
  ctx.moveTo(x - 90, y + 4);
  ctx.quadraticCurveTo(x, y - 22, x + 90, y + 4);
  ctx.lineTo(x + 74, y + 12);
  ctx.lineTo(x - 74, y + 12);
  ctx.closePath();
  ctx.fill();

  // Upper roof tier
  ctx.beginPath();
  ctx.moveTo(x - 62, y - 20);
  ctx.quadraticCurveTo(x, y - 52, x + 62, y - 20);
  ctx.lineTo(x + 48, y - 12);
  ctx.lineTo(x - 48, y - 12);
  ctx.closePath();
  ctx.fill();

  // Roof ridge & finial
  ctx.fillStyle = '#d4af37';
  ctx.fillRect(x - 3, y - 56, 6, 14);
  ctx.beginPath();
  ctx.arc(x, y - 58, 5, 0, Math.PI * 2);
  ctx.fill();
}

function drawStoneLantern(x, y) {
  ctx.fillStyle = '#6f777a';
  // Base & post
  ctx.fillRect(x - 10, y + 26, 20, 6);
  ctx.fillRect(x - 4, y + 6, 8, 20);
  // Lantern housing
  ctx.fillRect(x - 9, y - 8, 18, 14);
  // Warm paper glow
  ctx.fillStyle = '#ffd97d';
  ctx.fillRect(x - 5, y - 5, 10, 8);
  // Roof cap
  ctx.fillStyle = '#5c6467';
  ctx.beginPath();
  ctx.moveTo(x - 15, y - 8);
  ctx.lineTo(x, y - 19);
  ctx.lineTo(x + 15, y - 8);
  ctx.closePath();
  ctx.fill();
}

function drawBambooCluster(x, baseY, count) {
  for (let i = 0; i < count; i++) {
    const stalkX = x + i * 11;
    const height = 85 + (i % 3) * 22;
    ctx.strokeStyle = i % 2 === 0 ? '#2f6e49' : '#3d8559';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(stalkX, baseY);
    ctx.lineTo(stalkX + (i % 2 === 0 ? -4 : 4), baseY - height);
    ctx.stroke();

    // Leaf clusters
    ctx.fillStyle = '#489966';
    ctx.beginPath();
    ctx.ellipse(stalkX + 6, baseY - height + 10, 10, 3, 0.3, 0, Math.PI * 2);
    ctx.ellipse(stalkX - 6, baseY - height + 24, 10, 3, -0.3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawTerraceFloorAndBalustrade() {
  const horizonY = 380;

  // Stone terrace floor
  const floorGrad = ctx.createLinearGradient(0, horizonY, 0, canvas.height);
  floorGrad.addColorStop(0, '#4f5759');
  floorGrad.addColorStop(1, '#313739');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, horizonY, canvas.width, canvas.height - horizonY);

  // Subtle flagstone grid lines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  for (let y = horizonY + 28; y < canvas.height; y += 36) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }
  for (let x = 0; x <= canvas.width; x += 80) {
    ctx.beginPath();
    ctx.moveTo(x, horizonY);
    ctx.lineTo(x + (x - canvas.width / 2) * 0.25, canvas.height);
    ctx.stroke();
  }

  // Carved stone balustrade along the terrace edge
  ctx.fillStyle = '#6c7375';
  ctx.fillRect(0, horizonY - 12, canvas.width, 12);
  ctx.fillStyle = '#7e8688';
  ctx.fillRect(0, horizonY - 34, canvas.width, 6);

  for (let x = 20; x < canvas.width; x += 64) {
    ctx.fillStyle = '#757d80';
    ctx.fillRect(x, horizonY - 40, 14, 34);
    ctx.fillStyle = '#8b9496';
    ctx.fillRect(x - 2, horizonY - 44, 18, 5);
  }
}

function drawImperialTerraceGarden() {
  drawSky();
  drawDistantMountains();
  drawBambooCluster(30, 380, 5);
  drawBambooCluster(715, 380, 5);
  drawPavilion(170, 306);
  drawTerraceFloorAndBalustrade();
  drawStoneLantern(330, 354);
  drawStoneLantern(650, 354);
}

function drawJadeTabletHeliostat({ x, y, angle, scale = 1 }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(0, 28, 30, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Carved stone & bronze pedestal
  ctx.fillStyle = '#5a6366';
  ctx.fillRect(-22, 18, 44, 10);
  ctx.fillStyle = '#707a7d';
  ctx.fillRect(-14, 4, 28, 14);
  ctx.fillStyle = '#b8943a';
  ctx.fillRect(-10, -4, 20, 8);

  // Rotating jade tablet assembly
  ctx.save();
  ctx.translate(0, -14);
  ctx.rotate(angle);

  // Bronze outer frame
  ctx.fillStyle = '#9e7b2f';
  ctx.fillRect(-18, -28, 36, 44);

  // Jade tablet body
  const jadeGrad = ctx.createLinearGradient(-14, -24, 14, 12);
  jadeGrad.addColorStop(0, '#4ad6a8');
  jadeGrad.addColorStop(0.5, '#1f9e75');
  jadeGrad.addColorStop(1, '#126147');
  ctx.fillStyle = jadeGrad;
  ctx.fillRect(-14, -24, 28, 36);

  // Specular highlight & carved rune line
  ctx.strokeStyle = 'rgba(215, 255, 238, 0.65)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(-11, -21, 22, 30);

  ctx.beginPath();
  ctx.moveTo(0, -15);
  ctx.lineTo(0, 3);
  ctx.moveTo(-6, -6);
  ctx.lineTo(6, -6);
  ctx.stroke();

  ctx.restore();
  ctx.restore();
}

function drawSunMirrorMount({ x, y, tilt }) {
  ctx.save();
  ctx.translate(x, y);

  // Shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
  ctx.beginPath();
  ctx.ellipse(0, 22, 22, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Tripod / pedestal base
  ctx.fillStyle = '#4f5659';
  ctx.fillRect(-16, 14, 32, 8);
  ctx.fillStyle = '#b8943a';
  ctx.fillRect(-4, -8, 8, 22);

  // Gimbal ring & sun-mirror disc
  ctx.save();
  ctx.translate(0, -16);
  ctx.rotate(tilt);

  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 18, 0, Math.PI * 2);
  ctx.stroke();

  const mirrorGrad = ctx.createRadialGradient(-4, -4, 2, 0, 0, 15);
  mirrorGrad.addColorStop(0, '#fffbe6');
  mirrorGrad.addColorStop(0.55, '#f2d379');
  mirrorGrad.addColorStop(1, '#b88a2e');
  ctx.fillStyle = mirrorGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  ctx.restore();
}

function drawLightCollector({ x, y, illuminated, charge }) {
  ctx.save();
  ctx.translate(x, y);

  // Subtle shadow on terrace
  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.beginPath();
  ctx.ellipse(0, 26, 18, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Illumination aura when receiving sunlight
  if (charge > 0.02) {
    const aura = ctx.createRadialGradient(0, 0, 8, 0, 0, 28);
    aura.addColorStop(0, `rgba(255, 240, 160, ${0.45 * charge})`);
    aura.addColorStop(1, 'rgba(111, 247, 197, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, 28, 0, Math.PI * 2);
    ctx.fill();
  }

  // Outer brass collector ring
  ctx.strokeStyle = illuminated ? '#ffe57f' : '#d4af37';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 16, 0, Math.PI * 2);
  ctx.stroke();

  // Charge progress arc
  if (charge > 0.01) {
    ctx.strokeStyle = '#6ff7c5';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 20, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * charge);
    ctx.stroke();
  }

  // Glowing jade-gold collector core
  const coreGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, 14);
  coreGrad.addColorStop(0, '#fff9d6');
  coreGrad.addColorStop(0.45, illuminated ? '#a8ffdf' : '#6ff7c5');
  coreGrad.addColorStop(1, 'rgba(31, 158, 117, 0.15)');
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawPlayerCursor() {
  ctx.save();
  ctx.translate(cursor.x, cursor.y);

  const r = cursor.isPressed ? cursor.radius * 0.85 : cursor.radius;
  ctx.strokeStyle = cursor.isPressed ? '#fff5d6' : '#6ff7c5';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = cursor.isPressed ? '#ffd97d' : '#d4af37';
  ctx.beginPath();
  ctx.arc(0, 0, 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawTrackingConnections() {
  for (const conn of trackingConnections) {
    ctx.save();
    ctx.strokeStyle = conn.type === 'mirror-to-heliostat'
      ? 'rgba(255, 224, 130, 0.55)'
      : 'rgba(111, 247, 197, 0.6)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -elapsedTime * 28;
    ctx.beginPath();
    ctx.moveTo(conn.source.x, conn.source.y - 14);
    ctx.lineTo(conn.target.x, conn.target.y - 14);
    ctx.stroke();
    ctx.restore();
  }
}

function drawSunlightBeams() {
  const { x: sunX, y: sunY } = getSunPosition();

  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  // Incoming sunbeams from the sun to each mirror mount
  for (const mount of sunMirrorMounts) {
    const beamGrad = ctx.createLinearGradient(sunX, sunY, mount.x, mount.y - 16);
    beamGrad.addColorStop(0, 'rgba(255, 245, 200, 0.15)');
    beamGrad.addColorStop(1, 'rgba(255, 224, 130, 0.45)');

    ctx.strokeStyle = beamGrad;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(sunX, sunY);
    ctx.lineTo(mount.x, mount.y - 16);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 252, 230, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sunX, sunY);
    ctx.lineTo(mount.x, mount.y - 16);
    ctx.stroke();
  }

  // Reflected sunlight beams from mirror mounts to their nearest collector
  for (const mount of sunMirrorMounts) {
    let target = lightCollectors[0];
    let minDist = Infinity;
    for (const collector of lightCollectors) {
      const d = Math.hypot(collector.x - mount.x, collector.y - mount.y);
      if (d < minDist) {
        minDist = d;
        target = collector;
      }
    }

    if (target) {
      ctx.strokeStyle = 'rgba(255, 225, 130, 0.35)';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(mount.x, mount.y - 16);
      ctx.lineTo(target.x, target.y);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 250, 210, 0.8)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(mount.x, mount.y - 16);
      ctx.lineTo(target.x, target.y);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawSpotlightAndVisibility() {
  visCtx.clearRect(0, 0, visibilityCanvas.width, visibilityCanvas.height);

  // Dimmed darkness overlay for restricted visibility
  visCtx.fillStyle = 'rgba(6, 12, 18, 0.72)';
  visCtx.fillRect(0, 0, visibilityCanvas.width, visibilityCanvas.height);

  visCtx.save();
  visCtx.globalCompositeOperation = 'destination-out';

  // Rotating spotlight cone from the terrace center
  const originX = canvas.width / 2;
  const originY = 380;
  const coneLength = 420;
  const coneHalfAngle = 0.28;

  const coneGrad = visCtx.createRadialGradient(originX, originY, 15, originX, originY, coneLength);
  coneGrad.addColorStop(0, 'rgba(0, 0, 0, 0.95)');
  coneGrad.addColorStop(0.75, 'rgba(0, 0, 0, 0.65)');
  coneGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

  visCtx.fillStyle = coneGrad;
  visCtx.beginPath();
  visCtx.moveTo(originX, originY);
  visCtx.arc(originX, originY, coneLength, spotlightAngle - coneHalfAngle, spotlightAngle + coneHalfAngle);
  visCtx.closePath();
  visCtx.fill();

  // Soft visibility pool around the player cursor
  const cursorGrad = visCtx.createRadialGradient(cursor.x, cursor.y, 12, cursor.x, cursor.y, 110);
  cursorGrad.addColorStop(0, 'rgba(0, 0, 0, 0.95)');
  cursorGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  visCtx.fillStyle = cursorGrad;
  visCtx.beginPath();
  visCtx.arc(cursor.x, cursor.y, 110, 0, Math.PI * 2);
  visCtx.fill();

  visCtx.restore();

  ctx.drawImage(visibilityCanvas, 0, 0);
}

function drawCounterweight({ x, y, crackProgress }) {
  ctx.save();

  // Suspension chain from top of terrace
  ctx.strokeStyle = '#8b7335';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(x, 340);
  ctx.lineTo(x, y - 22);
  ctx.stroke();

  ctx.translate(x, y);

  // Carved stone counterweight block
  ctx.fillStyle = '#4e5659';
  ctx.fillRect(-18, -22, 36, 44);
  ctx.strokeStyle = '#6f797d';
  ctx.lineWidth = 2;
  ctx.strokeRect(-18, -22, 36, 44);

  // Bronze top ring
  ctx.fillStyle = '#b8943a';
  ctx.fillRect(-6, -26, 12, 6);

  // Progressive jagged cracks
  ctx.strokeStyle = `rgba(255, 196, 110, ${0.35 + 0.65 * crackProgress})`;
  ctx.lineWidth = 1.5 + crackProgress * 1.5;
  ctx.beginPath();
  ctx.moveTo(-12, -14);
  ctx.lineTo(-2, -4);
  ctx.lineTo(-8, 8);
  ctx.lineTo(4, 18);
  if (crackProgress > 0.5) {
    ctx.moveTo(10, -10);
    ctx.lineTo(2, 2);
    ctx.lineTo(12, 12);
  }
  ctx.stroke();

  ctx.restore();
}

function drawAllDayProgressHUD() {
  const maxCrack = counterweights.reduce((max, cw) => Math.max(max, cw.crackProgress), 0);
  let cwStatus = 'Stable';
  let cwColor = '#6ff7c5';
  if (maxCrack > 0.75) {
    cwStatus = 'Critical';
    cwColor = '#ff7b7b';
  } else if (maxCrack > 0.45) {
    cwStatus = 'Cracking';
    cwColor = '#ffd97d';
  }

  ctx.save();
  ctx.fillStyle = 'rgba(15, 26, 32, 0.76)';
  ctx.fillRect(16, 14, 290, 74);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(16, 14, 290, 74);

  ctx.fillStyle = '#f5e6c4';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.fillText(levels[currentLevelIndex].name, 26, 32);

  ctx.fillStyle = '#6ff7c5';
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText(`All-Day Illumination: ${Math.round(allDayIllumination)}%`, 26, 52);

  // Day progress bar
  ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
  ctx.fillRect(206, 42, 88, 8);
  ctx.fillStyle = '#ffd97d';
  ctx.fillRect(206, 42, 88 * dayProgress, 8);

  // Counterweight status
  ctx.fillStyle = cwColor;
  ctx.fillText(`Counterweights: ${cwStatus}`, 26, 72);
  ctx.restore();
}

function drawAmbientMotes() {
  ctx.save();
  for (const mote of ambientMotes) {
    const alpha = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(elapsedTime * 2 + mote.phase));
    ctx.fillStyle = `rgba(255, 240, 180, ${alpha})`;
    ctx.beginPath();
    ctx.arc(mote.x, mote.y, mote.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawVictoryScreen() {
  ctx.save();
  ctx.fillStyle = 'rgba(10, 20, 26, 0.78)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle golden-jade victory aura
  const winGlow = ctx.createRadialGradient(
    canvas.width / 2,
    canvas.height / 2,
    30,
    canvas.width / 2,
    canvas.height / 2,
    260
  );
  winGlow.addColorStop(0, 'rgba(111, 247, 197, 0.22)');
  winGlow.addColorStop(1, 'rgba(111, 247, 197, 0)');
  ctx.fillStyle = winGlow;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const boxW = 420;
  const boxH = 210;
  const boxX = (canvas.width - boxW) / 2;
  const boxY = (canvas.height - boxH) / 2;

  ctx.fillStyle = '#152930';
  ctx.fillRect(boxX, boxY, boxW, boxH);
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 3;
  ctx.strokeRect(boxX, boxY, boxW, boxH);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#6ff7c5';
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.fillText('Level Complete!', canvas.width / 2, boxY + 58);

  ctx.fillStyle = '#f5e6c4';
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillText(levels[currentLevelIndex].name, canvas.width / 2, boxY + 95);

  ctx.fillStyle = '#ffd97d';
  ctx.fillText(`All-Day Illumination: ${Math.round(allDayIllumination)}%`, canvas.width / 2, boxY + 130);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillText('Click or press Space / Enter to continue', canvas.width / 2, boxY + 174);
  ctx.restore();
}

function drawFailureScreen() {
  ctx.save();
  ctx.fillStyle = 'rgba(20, 8, 10, 0.82)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Crimson danger vignette
  const loseVignette = ctx.createRadialGradient(
    canvas.width / 2,
    canvas.height / 2,
    120,
    canvas.width / 2,
    canvas.height / 2,
    460
  );
  loseVignette.addColorStop(0, 'rgba(217, 83, 79, 0)');
  loseVignette.addColorStop(1, 'rgba(217, 83, 79, 0.35)');
  ctx.fillStyle = loseVignette;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const boxW = 420;
  const boxH = 190;
  const boxX = (canvas.width - boxW) / 2;
  const boxY = (canvas.height - boxH) / 2;

  ctx.fillStyle = '#291418';
  ctx.fillRect(boxX, boxY, boxW, boxH);
  ctx.strokeStyle = '#d9534f';
  ctx.lineWidth = 3;
  ctx.strokeRect(boxX, boxY, boxW, boxH);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff7b7b';
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.fillText('Counterweight Impact!', canvas.width / 2, boxY + 58);

  ctx.fillStyle = '#f5e6c4';
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillText(levels[currentLevelIndex].name, canvas.width / 2, boxY + 95);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillText('Click or press Space / Enter to retry', canvas.width / 2, boxY + 145);
  ctx.restore();
}

function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawImperialTerraceGarden();
  drawAmbientMotes();
  drawSunlightBeams();
  drawTrackingConnections();
  sunMirrorMounts.forEach(drawSunMirrorMount);
  heliostats.forEach(drawJadeTabletHeliostat);
  lightCollectors.forEach(drawLightCollector);
  counterweights.forEach(drawCounterweight);
  drawSpotlightAndVisibility();
  drawAllDayProgressHUD();
  if (gameState === 'victory') {
    drawVictoryScreen();
  } else if (gameState === 'failure') {
    drawFailureScreen();
  }
  drawPlayerCursor();
}

function gameLoop(timestamp) {
  const deltaTime = Math.min((timestamp - lastTime) / 1000, 0.1);
  lastTime = timestamp;

  update(deltaTime);
  render();

  requestAnimationFrame(gameLoop);
}

requestAnimationFrame(gameLoop);

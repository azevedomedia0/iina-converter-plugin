const { console: log, core, event, mpv, utils, menu, sidebar, preferences } = iina;

// ── State ────────────────────────────────────────────────────────────────────
let setupDone = false;
let sbReady = false;
let quality = preferences.get('quality') || 'balanced';
let phase = 'idle';       // 'idle' | 'busy' | 'success' | 'error'
let message = '';
let revealPath = null;
// IINA 1.5.1+ reports the player appearance and the system accent color.
// 1.5.2 paints the sidebar with Liquid Glass, so the panel follows these.
let theme = { appearance: null, accent: null };

const QUALITY_CRF = { high: 18, balanced: 23, small: 28 };

// ── Bootstrap ────────────────────────────────────────────────────────────────
function doSetup() {
  if (setupDone) return;
  setupDone = true;
  setupSidebar();
  setupMenu();
  pushState();
}
event.on('iina.window-loaded', doSetup);
try { if (core.window.loaded) doSetup(); } catch (_) {}

event.on('iina.file-loaded', () => {
  phase = 'idle';
  message = '';
  revealPath = null;
  pushState();
});

// ── Menu ─────────────────────────────────────────────────────────────────────
function setupMenu() {
  menu.addItem(menu.item('Convert to MP4', toggleSidebar, { keyBinding: 'Shift+Meta+m' }));
}

function toggleSidebar() {
  try { sidebar.show(); } catch (_) {}
  pushState();
}

// ── Sidebar ──────────────────────────────────────────────────────────────────
function setupSidebar() {
  sidebar.loadFile('panel.html');
  sidebar.onMessage('ready', () => { sbReady = true; pushState(); });
  sidebar.onMessage('setQuality', (d) => {
    if (!QUALITY_CRF[d.quality]) return;
    quality = d.quality;
    preferences.set('quality', quality);
    try { preferences.sync(); } catch (_) {}
    pushState();
  });
  sidebar.onMessage('convert', () => { handleConvert(); });
  sidebar.onMessage('reveal', () => {
    if (revealPath) utils.exec('/usr/bin/open', ['-R', revealPath]).catch(() => {});
  });
}

function fileInfo() {
  let inputPath = null;
  try { inputPath = mpv.getString('path'); } catch (_) {}
  if (!inputPath) return null;
  const filename = inputPath.split('/').pop();
  const dot = filename.lastIndexOf('.');
  const ext = dot >= 0 ? filename.slice(dot + 1).toLowerCase() : '';
  return { inputPath, filename, ext, isMp4: ext === 'mp4' };
}

function readTheme() {
  try {
    if (typeof core.getTheme !== 'function') return { appearance: null, accent: null };
    const t = core.getTheme() || {};
    const appearance = t.appearance === 'light' || t.appearance === 'dark' ? t.appearance : null;
    const accent = typeof t.accentColor === 'string' && /^#[0-9A-Fa-f]{6}$/.test(t.accentColor)
      ? t.accentColor
      : null;
    return { appearance, accent };
  } catch (_) {
    return { appearance: null, accent: null };
  }
}

function pushState() {
  if (!sbReady) return;
  theme = readTheme();
  const info = fileInfo();
  try {
    sidebar.postMessage('state', {
      filename: info ? info.filename : null,
      isMp4: info ? info.isMp4 : false,
      quality,
      phase,
      message,
      canReveal: !!revealPath,
      appearance: theme.appearance,
      accent: theme.accent
    });
  } catch (_) {}
}

if (typeof core.getTheme === 'function') {
  setInterval(() => {
    if (!sbReady) return;
    const next = readTheme();
    if (next.appearance === theme.appearance && next.accent === theme.accent) return;
    pushState();
  }, 1000);
}

// ── ffmpeg resolution ─────────────────────────────────────────────────────────
function resolveFfmpeg() {
  try { if (utils.fileInPath('ffmpeg')) return 'ffmpeg'; } catch (_) {}
  const candidates = [
    '/opt/homebrew/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
    '/opt/local/bin/ffmpeg',
    '/usr/bin/ffmpeg'
  ];
  for (const p of candidates) {
    try { if (utils.fileInPath(p)) return p; } catch (_) {}
  }
  return null;
}

// ── Output path (collision-safe, same directory as source) ───────────────────
async function pickOutputPath(inputPath, base, dir) {
  let candidate = dir + '/' + base + '.mp4';
  let n = 2;
  while (n < 100) {
    const { status } = await utils.exec('/bin/test', ['-e', candidate]);
    if (status !== 0) return candidate; // doesn't exist yet
    candidate = dir + '/' + base + ' ' + n + '.mp4';
    n++;
  }
  return candidate;
}

// ── Convert ──────────────────────────────────────────────────────────────────
async function runFfmpeg(ffmpegPath, args) {
  const { status, stderr } = await utils.exec(ffmpegPath, args);
  return { status, stderr };
}

async function handleConvert() {
  const info = fileInfo();
  if (!info) { setStatus('error', 'No file loaded'); return; }
  if (info.isMp4) { setStatus('error', 'Already an MP4'); return; }

  const ffmpegPath = resolveFfmpeg();
  if (!ffmpegPath) {
    setStatus('error', 'ffmpeg not found — run: brew install ffmpeg');
    return;
  }

  const dot = info.filename.lastIndexOf('.');
  const base = dot >= 0 ? info.filename.slice(0, dot) : info.filename;
  const lastSlash = info.inputPath.lastIndexOf('/');
  const dir = lastSlash >= 0 ? info.inputPath.substring(0, lastSlash) : '';
  if (!dir) { setStatus('error', 'Could not determine original file location'); return; }

  const outputPath = await pickOutputPath(info.inputPath, base, dir);
  const crf = String(QUALITY_CRF[quality] || QUALITY_CRF.balanced);

  setStatus('busy', 'Converting… (fast remux)');

  // Only ever map video/audio/subtitle streams. Mapping everything (-map 0) pulls in
  // data tracks (e.g. the `tmcd` timecode track common in .mov files from iPhones,
  // or GoPro metadata tracks) that MP4 can't hold ("Could not find tag for codec none
  // in stream ..."), which fails muxing outright regardless of -c settings.
  const MAP_AV_SUB = ['-map', '0:v', '-map', '0:a', '-map', '0:s?'];
  const MAP_AV = ['-map', '0:v', '-map', '0:a'];

  // Attempt 1: lossless remux, converting text subtitles to mov_text.
  let result = await runFfmpeg(ffmpegPath, [
    '-i', info.inputPath,
    ...MAP_AV_SUB,
    '-c', 'copy',
    '-c:s', 'mov_text',
    '-movflags', '+faststart',
    '-y', outputPath
  ]);

  if (result.status !== 0) {
    setStatus('busy', 'Remux failed — re-encoding (' + labelFor(quality) + ')…');
    // Attempt 2: re-encode video/audio, still try to keep subtitles.
    result = await runFfmpeg(ffmpegPath, [
      '-i', info.inputPath,
      ...MAP_AV_SUB,
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', crf,
      '-c:a', 'aac',
      '-c:s', 'mov_text',
      '-movflags', '+faststart',
      '-y', outputPath
    ]);
  }

  if (result.status !== 0) {
    // Attempt 3: same re-encode, but drop subtitles entirely (e.g. image-based tracks
    // that mov_text can't hold).
    result = await runFfmpeg(ffmpegPath, [
      '-i', info.inputPath,
      ...MAP_AV,
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', crf,
      '-c:a', 'aac',
      '-movflags', '+faststart',
      '-y', outputPath
    ]);
  }

  if (result.status === 0) {
    revealPath = outputPath;
    setStatus('success', 'Saved: ' + outputPath.split('/').pop());
  } else {
    log.log('ffmpeg failed: ' + (result.stderr || '').slice(-500));
    setStatus('error', 'Conversion failed (exit ' + result.status + ')');
  }
}

function setStatus(p, m) {
  phase = p;
  message = m;
  if (p === 'busy' || p === 'error') revealPath = null;
  if (p === 'error') { try { core.osd(m); } catch (_) {} }
  pushState();
}

function labelFor(q) {
  return q === 'high' ? 'High' : q === 'small' ? 'Smaller' : 'Balanced';
}

// Convert-to-MP4 panel UI — runs inside the sidebar webview.
// The host (index.js) owns all real state; this script only renders state and
// posts button intents.
(function () {
  const QUALITY_CRF = { high: 18, balanced: 23, small: 28 };

  function send(name, data) {
    try { iina.postMessage(name, data || {}); } catch (_) {}
  }

  const fnameEl = document.getElementById('v-filename');
  const convertBtn = document.getElementById('btn-convert');
  const statusEl = document.getElementById('status');
  const revealBtn = document.getElementById('btn-reveal');
  const qHint = document.getElementById('quality-hint');
  const qBtns = document.querySelectorAll('.q-btn');

  qBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      send('setQuality', { quality: btn.getAttribute('data-q') });
    });
  });

  convertBtn.addEventListener('click', () => {
    if (convertBtn.disabled) return;
    send('convert');
  });

  revealBtn.addEventListener('click', () => {
    send('reveal');
  });

  function render(d) {
    fnameEl.textContent = d.filename || 'No file loaded';

    qBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-q') === d.quality);
    });
    qHint.textContent = 'crf ' + (QUALITY_CRF[d.quality] || QUALITY_CRF.balanced) +
      " · used only when a direct remux isn't possible";

    const busy = d.phase === 'busy';
    convertBtn.disabled = !d.filename || d.isMp4 || busy;

    statusEl.className = d.phase === 'success' ? 'success' : d.phase === 'error' ? 'error' : '';
    statusEl.textContent = d.message || (d.isMp4 ? 'Already an MP4' : d.filename ? 'Ready to convert' : '');

    revealBtn.style.display = d.canReveal ? 'block' : 'none';
  }

  try {
    iina.onMessage('state', render);
    send('ready');
  } catch (_) {}
}());

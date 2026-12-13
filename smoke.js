// Dev-only smoke test: $env:PROSPECT_SMOKE='<output dir>'; npm start
// Drives the UI end to end, checks the Singapore-only rule and the radius control, and saves screenshots.
const fs = require('fs');
const path = require('path');

module.exports = async function smoke(win, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const wc = win.webContents;
  wc.on('console-message', (e) => { if (e.level === 'error' || /PAGE ERROR/.test(e.message)) console.log('[page]', e.level, e.message); });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => wc.executeJavaScript(code, true);
  const shot = async (name) => {
    for (let i = 0; i < 3; i++) {
      try { win.show(); win.focus(); fs.writeFileSync(path.join(outDir, name + '.png'), (await win.capturePage()).toPNG()); return; }
      catch (err) { await wait(800); }
    }
  };
  const step = (...n) => console.log('[smoke]', ...n);
  const waitFor = async (cond, ms = 390000) => { for (let t = 0; t < ms; t += 500) { if (await js(cond)) return true; await wait(500); } return false; };
  const toastText = () => js(`document.querySelector('#toast').textContent`);
  // what the current results contain: count, how many are outside SG, farthest distance
  const audit = () => js(`(() => { const { state, inSG } = window.__debug; const out = state.all.filter((b) => !inSG(b.lat, b.lon)).length;
    const far = state.all.reduce((m, b) => Math.max(m, b.d), 0); const north = state.all.reduce((m, b) => Math.max(m, b.lat), 0);
    return JSON.stringify({ n: state.all.length, outsideSG: out, farthestKm: +(far / 1000).toFixed(2), northmostLat: +north.toFixed(4), radiusKm: state.settings.radiusKm }); })()`);
  const typeRadius = (v) => js(`(() => { const i = document.querySelector('#radiusNum'); i.focus(); i.value = ${JSON.stringify(v)}; i.blur(); return i.value; })()`);
  const searchDone = async () => { await wait(800); await waitFor(`!window.__debug.state.searching && document.body.classList.contains('has-results')`); await wait(2500); };

  try {
    await new Promise((r) => wc.once('did-finish-load', r));
    await wait(5000); step('globe'); await shot('1-globe');
    await js(`document.querySelector('#startBtn').click()`);
    await waitFor(`document.body.classList.contains('stage-ready') && /ready to scan/.test(document.querySelector('#status').textContent)`, 40000);
    await wait(1000); step('located:', await js(`document.querySelector('#status').textContent`)); await shot('2-located');

    // 1. default 15 km search, must contain nothing outside Singapore
    await typeRadius('15');
    await js(`document.querySelector('#searchBtn').click()`);
    await searchDone(); await shot('3-results-15km');
    step('15 km:', await audit(), '|', await js(`document.querySelector('#status').textContent`));

    // 2. absurd radius: capped to all of Singapore, auto re-scan
    step('typed 100000 ->', await typeRadius('100000'), '| toast:', await toastText());
    await searchDone(); await shot('4-results-allsg');
    step('all SG:', await audit(), '|', await js(`document.querySelector('#status').textContent`));

    // 3. small radius via text with units
    step('typed "800 m" ->', await typeRadius('800 m'));
    await searchDone(); await shot('5-results-800m');
    step('800 m:', await audit());

    // 4. junk input is rejected and the value restored
    step('typed "abc" ->', await typeRadius('abc'), '| toast:', await toastText());

    // 5. teleporting to Johor Bahru is refused
    await js(`(() => { const i = document.querySelector('#placeInput'); i.value = '1.4655, 103.7578'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
    await wait(1200); step('move to JB coords -> toast:', await toastText());

    // 6. place search only returns Singapore places
    await js(`(() => { const i = document.querySelector('#placeInput'); i.focus(); i.value = 'Johor Bahru'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
    await wait(4000); step('place search "Johor Bahru" ->', await js(`[...document.querySelectorAll('#placeResults li')].map((li) => li.textContent).join(' || ')`));
    await js(`(() => { const i = document.querySelector('#placeInput'); i.focus(); i.value = 'Tampines'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
    await wait(4000); step('place search "Tampines" ->', await js(`[...document.querySelectorAll('#placeResults li')].slice(0, 2).map((li) => li.textContent).join(' || ')`));
    await js(`document.querySelector('#placeInput').blur()`);

    // 7. card + floating browser still work
    await js(`document.querySelector('#results li')?.click()`);
    await wait(2500); await shot('6-card');
    step('card:', await js(`!!document.querySelector('.biz-popup')`));
  } catch (err) { console.log('[smoke] FAILED', err); }
  // leave the user's saved radius at the default
  try { await typeRadius('15'); await wait(800); } catch {}
  win.close();
};

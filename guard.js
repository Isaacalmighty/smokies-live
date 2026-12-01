/* Smokies Live photo check: stops nude or sexual photos and videos before they upload.
   Every upload in the app (posts, stories, reels, profile photos, the family wall, chat snaps,
   check-ins, business pages and deals) goes through Supabase storage, so this wraps storage's
   upload once and every screen is covered, including ones added later.
   It runs on the phone with a small free model (NSFWJS, MIT licence, models/nsfw1, about 2.7 MB,
   downloaded only the first time someone shares a photo). Nothing is sent anywhere to be checked.
   This is the friendly first line. The server check (scripts/photo_check.py, run by GitHub) has
   the final say, because someone could skip the app and upload straight to storage. */
const PhotoCheck = (() => {
  const TF = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js';
  const MODEL = 'models/nsfw1/model.json';
  const CLASSES = ['drawing', 'hentai', 'neutral', 'porn', 'sexy']; // the model's five answers, in order
  // "sexy" (swimsuits, shirtless, tight clothes) is allowed: only porn and explicit drawings count
  const IMG_BLOCK = 0.7, VID_ONE = 0.8, VID_TWO = 0.6;
  const SIZE = 224;
  let modelP = null;

  const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  function model() {
    if (!modelP) modelP = (async () => {
      if (!window.tf) await loadScript(TF);
      tf.enableProdMode();
      try { await tf.setBackend('webgl'); } catch (e) { await tf.setBackend('cpu'); }
      await tf.ready();
      const m = await tf.loadLayersModel(MODEL);
      tf.tidy(() => m.predict(tf.zeros([1, SIZE, SIZE, 3]))); // warm up once so the first real check is quick
      return m;
    })().catch(e => { modelP = null; throw e; });
    return modelP;
  }
  const canvas = () => { const c = document.createElement('canvas'); c.width = c.height = SIZE; return c; };
  // how sure the model is that this picture is sexual: porn + explicit drawing, from 0 to 1
  async function score(c) {
    const m = await model();
    const out = tf.tidy(() => m.predict(tf.browser.fromPixels(c).toFloat().div(255).expandDims(0)));
    const p = await out.data(); out.dispose();
    return { bad: p[1] + p[3], p: Object.fromEntries(CLASSES.map((k, i) => [k, Math.round(p[i] * 100) / 100])) };
  }
  async function photo(blob) {
    const bmp = await createImageBitmap(blob);
    const c = canvas(); c.getContext('2d').drawImage(bmp, 0, 0, SIZE, SIZE); if (bmp.close) bmp.close();
    return (await score(c)).bad >= IMG_BLOCK;
  }
  // videos: look at several moments spread through the clip, not just the first frame
  async function video(blob) {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto';
    const url = URL.createObjectURL(blob); v.src = url;
    const wait = (ev, ms = 4000) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('video ' + ev)), ms); v.addEventListener(ev, () => { clearTimeout(t); res(); }, { once: true }); });
    try {
      await wait('loadeddata', 8000);
      let dur = v.duration;
      if (!isFinite(dur) || !dur) { v.currentTime = 1e6; await wait('seeked').catch(() => {}); dur = v.duration; } // phone-recorded clips sometimes hide their length
      if (!isFinite(dur) || !dur) dur = 60;
      const n = Math.max(4, Math.min(10, Math.round(dur / 4)));
      const c = canvas(), g = c.getContext('2d'); let two = 0;
      for (let i = 0; i < n; i++) {
        const at = Math.min(dur - 0.05, (i + 0.5) / n * dur);
        if (Math.abs(v.currentTime - at) > 0.01) { v.currentTime = Math.max(0, at); try { await wait('seeked'); } catch (e) { break; } }
        g.drawImage(v, 0, 0, SIZE, SIZE);
        const s = (await score(c)).bad;
        if (s >= VID_ONE) return true;
        if (s >= VID_TWO && ++two >= 2) return true;
      }
      return false;
    } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
  }
  async function isBad(body, type) {
    if (!(body instanceof Blob)) return false;
    const t = (type || body.type || '').toLowerCase();
    if (t.startsWith('image/')) return { bad: await PhotoCheck.photo(body), kind: 'photo' };
    if (t.startsWith('video/')) return { bad: await PhotoCheck.video(body), kind: 'video' };
    return false;
  }
  function tell(kind) {
    const S = window.Social, what = kind === 'video' ? 'video' : 'photo';
    const html = `<div class="pc-block"><div class="pc-ico" aria-hidden="true">🌿</div><h4>This ${what} can't be shared</h4>
      <p>Smokies Live is a family app, so every photo and video gets a quick automatic check for nudity. This ${what} didn't pass, so it was not uploaded and nobody saw it.</p>
      <p class="pc-fine">The check is a computer and it can get it wrong, like with swimsuits, bath time or close-ups of skin. If that happened, try a different ${what} or crop it.</p>
      <button class="btn primary xl" data-pc-ok>OK</button></div>`;
    if (S && S.sheet) S.sheet(html, sh => { const b = sh.querySelector('[data-pc-ok]'); if (b) b.onclick = () => S.closeSheet(); });
    else if (window.showToast) showToast(`This ${what} can't be shared here`);
  }
  // returns an error (and tells the person) when the file should not upload; null when it is fine
  async function verdict(sb, body, opts) {
    let r;
    try { r = await Promise.race([isBad(body, opts && opts.contentType), new Promise((_, rej) => setTimeout(() => rej(new Error('photo check timed out')), 30000))]); }
    catch (e) { console.warn('photo check skipped', e && e.message); return null; } // could not run (offline, old phone): the server check still looks at it
    if (!r || !r.bad) return null;
    tell(r.kind);
    try { sb.rpc('photo_check_blocked', { what: r.kind }).then(() => {}, () => {}); } catch (e) { }
    const err = new Error(`This ${r.kind} can't be shared`); err.blocked = true; err.statusCode = '451';
    return err;
  }
  // wrap storage's upload functions once; every bucket and every screen shares them
  function patch(sb) {
    if (!sb || !sb.storage) return;
    const P = Object.getPrototypeOf(sb.storage.from('photos'));
    if (!P || P.__photoCheck) return; P.__photoCheck = true;
    [['upload', 1], ['update', 1], ['uploadToSignedUrl', 2]].forEach(([k, i]) => {
      const orig = P[k]; if (typeof orig !== 'function') return;
      P[k] = async function (...a) {
        const bad = await verdict(sb, a[i], a[i + 1]);
        if (bad) return { data: null, error: bad };
        return orig.apply(this, a);
      };
    });
  }
  return { patch, photo, video, model, score, tell, limits: { IMG_BLOCK, VID_ONE, VID_TWO } };
})();
window.PhotoCheck = PhotoCheck;
if (window.Social && Social.Cloud && Social.Cloud.sb) PhotoCheck.patch(Social.Cloud.sb); // the app connected before this file loaded

"""Smokies Live server photo check: the final say on nude photos and videos.

The app checks every photo and video on the phone before it uploads (guard.js). Someone could skip
the app and upload straight to Supabase storage, so this looks at every new file on the server too.
GitHub runs it (.github/workflows/photo-check.yml) within about a minute of an upload, because the
database starts it (supabase/33_photo_check_2.sql). It uses NudeNet, a free model that finds exposed
private parts, on the photo or on frames spread through a video. A file it catches is deleted, and
the database hides the post (or profile, chat, check-in or business picture) and tells moderators.

This repository is public and so are its GitHub logs: never print file names, people or links here.

  python3 scripts/photo_check.py              check new uploads (needs SUPABASE_SECRET_KEY)
  python3 scripts/photo_check.py --local a.jpg b.mp4   just print what it thinks of local files
"""
import json, os, re, shutil, subprocess, sys, tempfile, time, urllib.error, urllib.parse, urllib.request

URL = os.environ.get('SUPABASE_URL', 'https://uamuqhkpbszogmdusfqr.supabase.co').rstrip('/')
KEY = os.environ.get('SUPABASE_SECRET_KEY', '').strip()
MAX_BYTES = 150 * 1024 * 1024
RUN_SECONDS = 6 * 60

# how sure NudeNet must be, per body part. Shirtless men, bellies, covered parts and swimsuits are fine.
LIMITS = {
    'FEMALE_GENITALIA_EXPOSED': 0.5,
    'MALE_GENITALIA_EXPOSED': 0.5,
    'ANUS_EXPOSED': 0.5,
    'FEMALE_BREAST_EXPOSED': 0.6,
    'BUTTOCKS_EXPOSED': 0.75,
}
VIDEO_SURE = 0.75   # one frame this sure blocks a video; otherwise it takes 2 frames over the limits

_detector = None
def detector():
    global _detector
    if _detector is None:
        from nudenet import NudeDetector
        _detector = NudeDetector()
    return _detector

def hits(jpg):
    """the exposed parts NudeNet is sure enough about in one picture: [(part, score)]"""
    found = []
    for d in detector().detect(jpg):
        lim = LIMITS.get(d.get('class'))
        if lim is not None and d.get('score', 0) >= lim:
            found.append((d['class'], round(float(d['score']), 2)))
    return found

def ffmpeg():
    """the ffmpeg program: the system one, or the copy that comes with the imageio-ffmpeg package
    (GitHub's newer runners don't include ffmpeg, and installing it there takes about 6 minutes)"""
    exe = shutil.which('ffmpeg')
    if not exe:
        import imageio_ffmpeg
        exe = imageio_ffmpeg.get_ffmpeg_exe()
    return exe

def run(cmd, timeout=60):
    return subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=timeout, check=False)

def duration(path):
    r = subprocess.run([ffmpeg(), '-hide_banner', '-i', path], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=30, check=False)
    m = re.search(r'Duration: (\d+):(\d+):(\d+(?:\.\d+)?)', r.stderr.decode(errors='replace'))
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3)) if m else 0.0

def frames(path, is_video, out_dir):
    """pictures to look at: the photo itself, or moments spread through a video (not just the first)"""
    if not is_video:
        out = os.path.join(out_dir, 'p.jpg')
        run([ffmpeg(), '-v', 'error', '-y', '-i', path, '-frames:v', '1', '-vf', "scale='min(1280,iw)':-2", out])
        return [out] if os.path.exists(out) else [path]
    dur = duration(path) or 60.0
    n = max(6, min(16, round(dur / 3)))
    outs = []
    for i in range(n):
        at = (i + 0.5) / n * dur
        out = os.path.join(out_dir, f'f{i:02d}.jpg')
        run([ffmpeg(), '-v', 'error', '-y', '-ss', f'{at:.2f}', '-i', path, '-frames:v', '1', '-vf', "scale='min(960,iw)':-2", out])
        if os.path.exists(out):
            outs.append(out)
    return outs

def judge(path, is_video):
    """'blocked' or 'ok', and a short reason (no picture data)"""
    with tempfile.TemporaryDirectory() as d:
        pics = frames(path, is_video, d)
        if not pics:
            return 'error', {'why': 'could not read'}
        bad = []
        for p in pics:
            h = hits(p)
            if h:
                bad.append(max(h, key=lambda x: x[1]))
                if not is_video or bad[-1][1] >= VIDEO_SURE or len(bad) >= 2:
                    top = max(bad, key=lambda x: x[1])
                    return 'blocked', {'part': top[0], 'score': top[1], 'frames': len(bad), 'looked_at': len(pics)}
        return 'ok', {'looked_at': len(pics)}

def is_video_file(name, mime):
    return (mime or '').startswith('video/') or name.lower().rsplit('.', 1)[-1] in ('mp4', 'webm', 'mov', 'm4v', '3gp')

# ---- Supabase ----
def headers(extra=None):
    h = {'apikey': KEY, 'User-Agent': 'smokies-photo-check'}
    if KEY.startswith('eyJ'):  # older "service_role" keys also go in Authorization
        h['Authorization'] = 'Bearer ' + KEY
    h.update(extra or {})
    return h

def call(method, path, body=None, raw=False, timeout=60):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(URL + path, data=data, method=method, headers=headers({'Content-Type': 'application/json'} if data else None))
    with urllib.request.urlopen(req, timeout=timeout) as r:
        out = r.read()
    return out if raw else (json.loads(out) if out else None)

def download(bucket, name, dest):
    path = f'/storage/v1/object/authenticated/{bucket}/' + urllib.parse.quote(name)
    req = urllib.request.Request(URL + path, headers=headers())
    try:
        with urllib.request.urlopen(req, timeout=120) as r, open(dest, 'wb') as f:
            got = 0
            while True:
                chunk = r.read(1 << 20)
                if not chunk:
                    break
                got += len(chunk)
                if got > MAX_BYTES:
                    return 'too big'
                f.write(chunk)
        return 'ok'
    except urllib.error.HTTPError as e:
        return 'gone' if e.code in (400, 404) else 'error'

def check_new():
    if not KEY:
        print('No SUPABASE_SECRET_KEY saved in GitHub yet, so there is nothing to check. See the pull request for the steps.')
        return 0
    start, totals = time.time(), {'ok': 0, 'blocked': 0, 'gone': 0, 'error': 0}
    while time.time() - start < RUN_SECONDS:
        todo = call('POST', '/rest/v1/rpc/photo_check_todo', {'lim': 40}) or []
        if not todo:
            break
        results = []
        for f in todo:
            if time.time() - start > RUN_SECONDS:
                break
            b, n = f['bucket'], f['name']
            with tempfile.TemporaryDirectory() as d:
                src = os.path.join(d, 'file')
                got = download(b, n, src)
                if got == 'ok':
                    try:
                        verdict, detail = judge(src, is_video_file(n, f.get('mime')))
                    except Exception as e:  # a broken file: try again next time (3 tries at most)
                        verdict, detail = 'error', {'why': type(e).__name__}
                elif got == 'too big':
                    verdict, detail = 'error', {'why': 'too big'}
                else:
                    verdict, detail = got, None
            results.append({'bucket': b, 'name': n, 'verdict': verdict, 'detail': detail})
            totals[verdict] = totals.get(verdict, 0) + 1
        drop = call('POST', '/rest/v1/rpc/photo_check_done', {'results': results}) or []
        by_bucket = {}
        for x in drop:
            by_bucket.setdefault(x['bucket'], []).append(x['name'])
        for b, names in by_bucket.items():
            try:
                call('DELETE', f'/storage/v1/object/{b}', {'prefixes': names})
            except urllib.error.HTTPError as e:
                print(f'Could not delete {len(names)} blocked file(s) in one bucket: HTTP {e.code}')
    print('Photo check: ' + ', '.join(f'{v} {k}' for k, v in totals.items()) + f' in {round(time.time() - start)} s')
    return 0

if __name__ == '__main__':
    if len(sys.argv) > 2 and sys.argv[1] == '--local':
        for p in sys.argv[2:]:
            print(p, *judge(p, is_video_file(p, '')))
    else:
        sys.exit(check_new())

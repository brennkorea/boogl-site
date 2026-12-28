#!/usr/bin/env python3
"""boogl 반자동 발행 스크립트.

social/NNN.json 하나가 글 한 편의 SNS 정보다.
  {"slug": "014", "prompt": "...", "instagram": "...", "threads": "..."}

명령
  image   : 그림이 없는 글에 Gemini로 만화를 만들고 글/홈에 넣는다
  post    : 그림이 준비됐고 아직 안 올린 글 중 가장 오래된 한 편을 인스타·스레드에 올린다
  refresh : 인스타·스레드 장기 토큰을 연장한다 (새 토큰을 출력)
"""
import base64, glob, io, json, os, re, sys, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = "https://boogl.kr"
MODEL = os.environ.get("GEMINI_IMAGE_MODEL", "gemini-3.1-flash-image")
STYLE = ("사실적인 사진 스타일, 자연광, 일상 다큐멘터리 사진 느낌, 얕은 심도, "
         "가로 4:3 한 장. 사진 안에 글자·간판 문구·로고는 절대 넣지 마세요. ")


def http(method, url, data=None, headers=None, form=False):
    headers = dict(headers or {})
    body = None
    if data is not None:
        if form:
            body = urllib.parse.urlencode(data).encode()
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        else:
            body = json.dumps(data).encode()
            headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        raise SystemExit(f"{method} {url.split('?')[0]} 실패 {e.code}: {e.read().decode()[:500]}")


def entries():
    out = []
    for f in sorted(glob.glob(os.path.join(ROOT, "social", "*.json"))):
        with open(f, encoding="utf-8") as fh:
            out.append((f, json.load(fh)))
    return out


def save(path, d):
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(d, fh, ensure_ascii=False, indent=2)
        fh.write("\n")


def img_path(slug):
    return os.path.join(ROOT, "posts", f"{slug}-cartoon.jpg")


def insert_image(slug, alt):
    """글 맨 위·og:image·홈 목록에 만화를 연결한다. 이미 있으면 건드리지 않는다."""
    p = os.path.join(ROOT, "posts", f"{slug}.html")
    s = open(p, encoding="utf-8").read()
    if f"{slug}-cartoon.jpg" not in s:
        alt = alt.replace('"', "'")
        s = re.sub(r"(    <h1>.*?</h1>\n)",
                   lambda m: m.group(1) + f'\n    <img class="toon" src="/posts/{slug}-cartoon.jpg" alt="{alt}">\n',
                   s, count=1)
        s = s.replace('<meta name="twitter:card"',
                      f'<meta property="og:image" content="{SITE}/posts/{slug}-cartoon.jpg">\n<meta name="twitter:card"', 1)
        open(p, "w", encoding="utf-8").write(s)
    ip = os.path.join(ROOT, "index.html")
    i = open(ip, encoding="utf-8").read()
    i = re.sub(rf'(src="/posts/{slug}-cartoon\.jpg" alt="" loading="lazy") onerror="[^"]*"', r"\1", i)
    open(ip, "w", encoding="utf-8").write(i)


def gemini_image(prompt):
    key = os.environ["GEMINI_API_KEY"]
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent"
    r = http("POST", url, {
        "contents": [{"parts": [{"text": STYLE + prompt}]}],
        "generationConfig": {"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": "4:3"}},
    }, headers={"x-goog-api-key": key})
    for part in r.get("candidates", [{}])[0].get("content", {}).get("parts", []):
        data = (part.get("inlineData") or part.get("inline_data") or {}).get("data")
        if data:
            return base64.b64decode(data)
    raise SystemExit("Gemini가 그림을 돌려주지 않았습니다: " + json.dumps(r)[:500])


def cmd_image():
    from PIL import Image
    made = []
    for f, d in entries():
        slug = d["slug"]
        if os.path.exists(img_path(slug)):
            insert_image(slug, d.get("alt", d.get("title", slug)))
            continue
        raw = gemini_image(d["prompt"])
        Image.open(io.BytesIO(raw)).convert("RGB").save(img_path(slug), quality=85)
        insert_image(slug, d.get("alt", d.get("title", slug)))
        made.append(slug)
        print("그림 생성:", slug)
    print("생성한 그림:", made or "없음")


def wait_public(url, tries=40):
    for _ in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=30) as r:
                if r.status == 200 and "image" in r.headers.get("Content-Type", ""):
                    return
        except Exception:
            pass
        time.sleep(15)
    raise SystemExit("그림이 아직 사이트에 안 올라왔습니다: " + url)


def post_instagram(img, caption):
    uid, tok = os.environ["IG_USER_ID"], os.environ["IG_ACCESS_TOKEN"]
    base = f"https://graph.instagram.com/v25.0/{uid}"
    c = http("POST", f"{base}/media", {"image_url": img, "caption": caption,
                                       "is_ai_generated": "true", "access_token": tok}, form=True)
    cid = c["id"]
    for _ in range(20):
        st = http("GET", f"https://graph.instagram.com/v25.0/{cid}?fields=status_code&access_token={tok}")
        if st.get("status_code") == "FINISHED":
            break
        if st.get("status_code") == "ERROR":
            raise SystemExit("인스타 컨테이너 오류: " + json.dumps(st))
        time.sleep(5)
    return http("POST", f"{base}/media_publish", {"creation_id": cid, "access_token": tok}, form=True)["id"]


def post_threads(img, text):
    if len(text) > 500:
        raise SystemExit(f"스레드 글이 500자를 넘습니다 ({len(text)}자)")
    tok = os.environ["THREADS_ACCESS_TOKEN"]
    uid = os.environ.get("THREADS_USER_ID") or http("GET", f"https://graph.threads.net/v1.0/me?fields=id&access_token={tok}")["id"]
    base = f"https://graph.threads.net/v1.0/{uid}"
    c = http("POST", f"{base}/threads", {"media_type": "IMAGE", "image_url": img, "text": text,
                                         "is_made_with_ai": "true", "access_token": tok}, form=True)
    time.sleep(30)  # 스레드는 컨테이너 처리에 시간이 걸린다
    return http("POST", f"{base}/threads_publish", {"creation_id": c["id"], "access_token": tok}, form=True)["id"]


def cmd_post():
    for f, d in entries():
        slug = d["slug"]
        use_ig = bool(os.environ.get("IG_ACCESS_TOKEN"))
        if d.get("threads_id") and (d.get("instagram_id") or not use_ig):
            continue
        if not os.path.exists(img_path(slug)):
            continue
        img = f"{SITE}/posts/{slug}-cartoon.jpg"
        wait_public(img)
        if use_ig and not d.get("instagram_id"):
            d["instagram_id"] = post_instagram(img, d["instagram"])
            save(f, d)
            print("인스타 발행:", slug)
        if not d.get("threads_id"):
            d["threads_id"] = post_threads(img, d["threads"])
            save(f, d)
            print("스레드 발행:", slug)
        return  # 하루 한 편
    print("올릴 글이 없습니다")


def cmd_refresh():
    ig = None
    if os.environ.get("IG_ACCESS_TOKEN"):
        ig = http("GET", "https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token="
                  + os.environ["IG_ACCESS_TOKEN"])
    th = http("GET", "https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token="
              + os.environ["THREADS_ACCESS_TOKEN"])
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a") as fh:
            if ig:
                fh.write(f"ig={ig['access_token']}\n")
            fh.write(f"th={th['access_token']}\n")
    print("토큰 연장 완료")


if __name__ == "__main__":
    {"image": cmd_image, "post": cmd_post, "refresh": cmd_refresh}[sys.argv[1]]()

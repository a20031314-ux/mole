import json, os, re, sys
R = sys.argv[1]; OUT = sys.argv[2]
S = json.load(open(f"{R}/scripts/structure.json"))
F = json.load(open(f"{R}/scripts/features.json"))
areas, assign = S["areas"], S["assign"]
def area_of(key):
    best = None
    for k in assign:
        if key == k or (k.endswith("/") and key.startswith(k)):
            if best is None or len(k) > len(best): best = k
    return assign[best] if best else None
# 파일 모으기
comps, apis = {}, {}
for root, _, files in os.walk(f"{R}/src/components"):
    for fn in files:
        if not fn.endswith(".tsx"): continue
        p = os.path.join(root, fn)[len(R)+1:]
        key = "components/" + p[len("src/components/"):-4]
        a = area_of(key)
        if a: comps.setdefault(a, []).append(p)
def first_note(path):
    txt = open(f"{R}/{path}", encoding="utf8").read()
    m = re.search(r"/\*\*([\s\S]*?)\*/", txt)
    if not m: return ""
    line = next((l.strip(" *") for l in m.group(1).splitlines() if l.strip(" *")), "")
    return line[:200]
for root, _, files in os.walk(f"{R}/src/app/api"):
    if "route.ts" not in files: continue
    p = os.path.join(root, "route.ts")[len(R)+1:]
    route = p[len("src/app/api/"):-len("/route.ts")]
    a = area_of("api/" + route)
    if a: apis.setdefault(a, []).append((route, p))
SKIP = {"ops", "web"}
live = [f for f in F["features"] if f.get("status") == "live"]
by_area = {}
for f in live: by_area.setdefault(f["area"], []).append(f)
# 기능 id → 묶음 (연결 묶음)
link_of = {}
for g in F["links"]:
    for mid in g["members"]: link_of.setdefault(mid, []).append(g)
fid_area = {f["id"]: f["area"] for f in live}
# 하단 탭 ↔ 영역
TAB = {"map": ("My", ["my"]), "talk": ("대화", ["talk", "chat", "call", "speech"]), "people": ("사람", ["people", "invite"]),
       "rooms": ("Room", ["room"]), "video": ("영상 학습", ["video"])}
tab_of = {a: (t, l) for t, (l, as_) in TAB.items() for a in as_}
def aid(a): return re.sub(r"[^\w-]", "-", a)
features = []
for a, label in areas.items():
    if a in SKIP: continue
    fs = by_area.get(a, [])
    acts = []
    for route, p in sorted(apis.get(a, [])):
        name = route.replace("/", ".")
        acts.append({"id": f"{a}.{name}"[:80], "name": name[:40], "label": route[:40], "args": "", "result": "",
                     "note": first_note(p), "admin": False})
    links, seen = [], set()
    for f in fs:
        for g in link_of.get(f["id"], []):
            for mid in g["members"]:
                b = fid_area.get(mid)
                if b and b != a and b not in SKIP and b not in seen:
                    seen.add(b); links.append({"to": b, "kind": "shared", "label": g["name"][:40]})
    files = [{"kind": "screen", "path": p} for p in sorted(comps.get(a, []))] + [{"kind": "api", "path": p} for _, p in sorted(apis.get(a, []))]
    tabs = [{"id": tab_of[a][0], "label": tab_of[a][1]}] if a in tab_of else []
    short = label.split(" — ")[0].split(" (")[0]
    features.append({"id": aid(a), "label": short[:60], "summary": label[:300],
        "description": " · ".join(f["name"] for f in fs)[:500], "tabs": tabs,
        "actions": acts[:80], "links": links[:20], "files": files[:30]})
screens = []
for t, (lab, as_) in TAB.items():
    parts = []
    for a in as_:
        for f in by_area.get(a, []):
            parts.append({"id": f"{t}.{f['id']}"[:80], "label": f["name"][:40], "path": f["code"][0],
                          "actions": [x["id"] for x in next(ff for ff in features if ff["id"] == aid(a))["actions"]][:40]})
    screens.append({"id": t, "label": lab, "feature": aid(as_[0]), "image": "", "open": f"?screen={t}", "parts": parts[:12]})
json.dump({"version": 1, "source": "english-chat-mvp-android scripts/structure.json + scripts/features.json",
           "features": features, "screens": screens}, open(OUT, "w"), ensure_ascii=False, indent=1)
print(len(features), "features", sum(len(f["actions"]) for f in features), "actions", [ (s["id"], len(s["parts"])) for s in screens])
for f in features: print(f["id"], len(f["files"]), len(f["actions"]), [l["to"] for l in f["links"]])

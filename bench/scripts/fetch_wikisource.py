"""Télécharge le HTML rendu de pages fr.wikisource (API MediaWiki action=parse).

Usage : python3 -I fetch_wikisource.py <dossier-sortie> <œuvre>=<page-racine> ...
  Pour chaque œuvre, prend les sous-pages <page-racine>/* (hors Sommaire, Texte entier,
  Table…) ou, s'il n'y en a pas, la page racine. Écrit <dossier>/<œuvre>/<n>.html et
  <dossier>/manifest.json (titre, revid, URL) pour la reproductibilité.
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

API = "https://fr.wikisource.org/w/api.php"
UA = "RelisCorpusBench/0.1 (banc de mesure d'un correcteur open source)"
SKIP = re.compile(r"/(Sommaire|Texte entier|Table|Chapitre 1)$")


def api(**params):
    params.update(format="json", formatversion="2")
    url = API + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for attempt in range(8):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code not in (429, 503) or attempt == 7:
                raise
            time.sleep(int(e.headers.get("Retry-After") or 0) or 15 * (attempt + 1))
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if attempt == 7:
                raise
            time.sleep(20 * (attempt + 1))


def roman(s):
    vals = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100}
    if not s or any(c not in vals for c in s):
        return None
    total = 0
    for i, c in enumerate(s):
        v = vals[c]
        total += -v if i + 1 < len(s) and vals[s[i + 1]] > v else v
    return total


ORD = {"Première": 1, "Deuxième": 2, "Troisième": 3, "Quatrième": 4}


def order_key(title):
    last = title.rsplit("/", 1)[-1]
    m = re.search(r"(\d+)$", last)
    if m:
        return (0, int(m.group(1)), last)
    r = roman(last.split()[-1])
    if r:
        return (0, r, last)
    for w, n in ORD.items():
        if last.startswith(w):
            return (0, n, last)
    if last.lower().startswith(("avant", "préface", "prologue")):
        return (-1, 0, last)
    return (1, 0, last)


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    mpath = os.path.join(out, "manifest.json")
    manifest = json.load(open(mpath, encoding="utf-8")) if os.path.exists(mpath) else []
    done = {m["title"] for m in manifest}
    for spec in sys.argv[2:]:
        slug, root = spec.split("=", 1)
        sub = api(action="query", list="allpages", apprefix=root + "/", apnamespace=0, aplimit=500)
        pages = [p["title"] for p in sub["query"]["allpages"] if not SKIP.search(p["title"])]
        pages = sorted(pages, key=order_key) or [root]
        os.makedirs(os.path.join(out, slug), exist_ok=True)
        for i, title in enumerate(pages, 1):
            if title in done:
                continue
            res = api(action="parse", page=title, prop="text|revid", disableeditsection=1,
                      disablelimitreport=1)
            html = res["parse"]["text"]
            path = os.path.join(out, slug, f"{i:03d}.html")
            with open(path, "w", encoding="utf-8") as fh:
                fh.write(html)
            manifest.append({"work": slug, "file": f"{slug}/{i:03d}.html", "title": title,
                             "revid": res["parse"]["revid"],
                             "url": "https://fr.wikisource.org/w/index.php?" +
                                    urllib.parse.urlencode({"title": title,
                                                            "oldid": res["parse"]["revid"]})})
            with open(mpath, "w", encoding="utf-8") as fh:
                json.dump(manifest, fh, ensure_ascii=False, indent=1)
            print(slug, i, title, len(html), flush=True)
            time.sleep(2)
    print("FIN", len(manifest), flush=True)


if __name__ == "__main__":
    main()

"""Inspecte des œuvres sur fr.wikisource : sous-pages, catégories de qualité, taille.

Usage : python3 -I wikisource_probe.py "Titre 1" "Titre 2" ...
N'écrit rien sur disque.
"""
import json
import sys
import time
import urllib.parse
import urllib.error
import urllib.request

API = "https://fr.wikisource.org/w/api.php"
UA = "RelisCorpusBench/0.1 (banc de mesure d'un correcteur open source)"


def api(**params):
    params["format"] = "json"
    params["formatversion"] = "2"
    url = API + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for attempt in range(6):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code not in (429, 503) or attempt == 5:
                raise
            time.sleep(int(e.headers.get("Retry-After") or 0) or 10 * (attempt + 1))


def main():
    for title in sys.argv[1:]:
        sub = api(action="query", list="allpages", apprefix=title + "/", apnamespace=0, aplimit=500)
        pages = [p["title"] for p in sub["query"]["allpages"]]
        info = api(action="query", titles=title, prop="categories|info", cllimit=100)
        pg = info["query"]["pages"][0]
        cats = [c["title"].split(":", 1)[1] for c in pg.get("categories", [])]
        print(json.dumps({"title": title, "exists": "missing" not in pg, "length": pg.get("length"),
                          "subpages": len(pages), "first": pages[:6],
                          "cats": [c for c in cats if any(k in c.lower() for k in
                                   ("valid", "%", "corrig", "qualit", "19", "20"))]},
                         ensure_ascii=False))
        time.sleep(3)


if __name__ == "__main__":
    main()

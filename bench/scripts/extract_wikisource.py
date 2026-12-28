"""Convertit le HTML Wikisource téléchargé en texte, une phrase par ligne.

Usage : python3 -I extract_wikisource.py <dossier raw/wikisource> <sortie.txt>

Retire : bandeaux (ws-noexport), numéros de page, notes et appels de note, titres,
tableaux. Garde la forme affichée des {{coquille}} (la correction de l'éditeur Wikisource).
Garde la typographie d'origine (apostrophe ’, espaces insécables U+00A0, « »).
"""
import html.parser
import json
import os
import re
import sys

SKIP_CLASSES = ("ws-noexport", "reference", "references", "mw-editsection", "pagenum",
                "noprint", "ws-summary", "mw-references-wrap", "printfooter")
SKIP_TAGS = {"h1", "h2", "h3", "h4", "h5", "h6", "table", "style", "script", "sup_ref"}
BLOCK = {"p", "div", "li", "dd", "dt", "br", "blockquote", "center"}
VOID = {"br", "img", "link", "meta", "hr", "input", "wbr", "source"}


class Extractor(html.parser.HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []          # (tag, skip)
        self.buf = []
        self.paras = []

    def skipping(self):
        return any(s for _, s in self.stack)

    def flush(self):
        t = "".join(self.buf)
        t = re.sub(r"[ \t\r\n]+", " ", t).strip()
        if t:
            self.paras.append(t)
        self.buf = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        cls = a.get("class") or ""
        skip = tag in SKIP_TAGS or any(c in cls.split() for c in SKIP_CLASSES) \
            or (tag == "sup" and "reference" in cls) or a.get("id") == "headertemplate"
        if tag in BLOCK and not self.skipping():
            self.flush()
        if tag in VOID:
            return
        self.stack.append((tag, skip))

    def handle_endtag(self, tag):
        # dépile jusqu'à la balise correspondante (HTML tolérant)
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break
        if tag in BLOCK and not self.skipping():
            self.flush()

    def handle_data(self, data):
        if not self.skipping():
            self.buf.append(data)


ABBR = {"M", "MM", "Dr", "St", "Ste", "cf", "etc", "p", "vol", "ch", "art", "no", "n°", "Mgr", "S"}
SPLIT = re.compile(r"([.!?…]+(?:[\u00a0\u202f ]?[»”)\]])*)(\s+)(?=[«—–\"“A-ZÀÂÇÉÈÊËÎÏÔŒÙÛÜ0-9])")


def sentences(par):
    out, start = [], 0
    for m in SPLIT.finditer(par):
        before = par[start:m.start(1)]
        last = re.split(r"[\s ]", before)[-1] if before else ""
        if m.group(1) == "." and (last in ABBR or re.fullmatch(r"[A-ZÀ-Ý]", last)):
            continue
        out.append(par[start:m.end(1)].strip())
        start = m.end(2)
    out.append(par[start:].strip())
    return [s for s in out if s]


def keep(s):
    letters = sum(c.isalpha() for c in s)
    return letters >= 3 and any(c.islower() for c in s) and not s.startswith("↑")


def main():
    root, out_path = sys.argv[1], sys.argv[2]
    manifest = json.load(open(os.path.join(root, "manifest.json"), encoding="utf-8"))
    n_sent = n_words = 0
    per_work = {}
    with open(out_path, "w", encoding="utf-8") as out:
        for item in manifest:
            p = Extractor()
            p.feed(open(os.path.join(root, item["file"]), encoding="utf-8").read())
            p.close()
            p.flush()
            for par in p.paras:
                for s in sentences(par):
                    if keep(s):
                        out.write(s + "\n")
                        w = sum(1 for t in s.split() if re.search(r"\w", t))
                        n_sent += 1
                        n_words += w
                        per_work[item["work"]] = per_work.get(item["work"], 0) + w
    print(json.dumps({"phrases": n_sent, "mots": n_words, "par_oeuvre": per_work}, ensure_ascii=False))


if __name__ == "__main__":
    main()

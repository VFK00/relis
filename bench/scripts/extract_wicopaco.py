"""Produit bench/corpus/errors/wicopaco.jsonl à partir de WiCoPaCo v2 + étiquettes orthographiques v3.

Usage : python3 -I extract_wicopaco.py <wrhc-fr_070101-sch1-v2.xml.gz> <spelling_error-v3.xml> <sortie.jsonl>

Ne garde que les modifications étiquetées non_word_error ou real_word_error (fautes d'orthographe
ou de grammaire selon LIMSI). La phrase corrigée est la phrase « avant » où seul le segment <m>
est remplacé par le segment <m> de la phrase « après » : le reste du contexte, qui vient d'une
autre révision, n'est pas repris. Le texte WiCoPaCo est tokenisé (espaces autour de la
ponctuation, « l' homme ») : il est détokenisé de façon prudente. Les métadonnées des
contributeurs (wp_user_id, commentaires) ne sont pas reprises.
"""
import difflib
import gzip
import json
import re
import sys
import xml.etree.ElementTree as ET

LABELS = {"non_word_error", "real_word_error"}


def load_labels(path):
    labels = {}
    for _, el in ET.iterparse(path, events=("end",)):
        if el.tag == "annotation":
            mid = el.findtext("modif_id")
            lab = el.findtext("label")
            if mid and lab:
                labels[mid.strip()] = lab.strip()
            el.clear()
    return labels


def split_m(el):
    """Renvoie (avant_m, m, après_m) pour un élément <before>/<after>."""
    m = el.find("m")
    if m is None:
        return None
    return (el.text or ""), (m.text or ""), (m.tail or "")


def detok(s):
    s = " ".join(s.split())
    s = re.sub(r" ([,.)\]…])", r"\1", s)        # pas d'espace avant , . ) ] …
    s = re.sub(r"([(\[]) ", r"\1", s)            # pas d'espace après ( [
    s = re.sub(r"\b([cdjlmnstCDJLMNST]|qu|Qu|jusqu|Jusqu|lorsqu|Lorsqu|puisqu|Puisqu|quoiqu|Quoiqu"
               r"|presqu|Presqu|quelqu|Quelqu|aujourd|Aujourd)' (?=\w)", r"\1'", s)
    s = re.sub(r"(\w) ' (?=\w)", r"\1'", s)       # jusqu ' à -> jusqu'à
    if s.count('"') % 2 == 0:                     # guillemets droits appariés
        parts = s.split('"')
        for i in range(1, len(parts), 2):
            parts[i] = parts[i].strip()
        s = '"'.join(parts)
    return s.strip()


def main():
    corpus, labels_path, out_path = sys.argv[1:4]
    labels = load_labels(labels_path)
    seen = set()
    stats = {"modifs": 0, "etiquetees": 0, "gardees": 0, "rejet_m": 0, "rejet_sim": 0,
             "rejet_dup": 0, "non_word_error": 0, "real_word_error": 0}
    with gzip.open(corpus, "rb") as fh, open(out_path, "w", encoding="utf-8") as out:
        for _, el in ET.iterparse(fh, events=("end",)):
            if el.tag != "modif":
                continue
            stats["modifs"] += 1
            mid = el.get("id")
            lab = labels.get(mid)
            if lab in LABELS:
                stats["etiquetees"] += 1
                b, a = el.find("before"), el.find("after")
                sb = split_m(b) if b is not None else None
                sa = split_m(a) if a is not None else None
                if not sb or not sa or not sb[1].strip() or not sa[1].strip() \
                        or sb[1].strip() == sa[1].strip():
                    stats["rejet_m"] += 1
                else:
                    wm, cm = sb[1].strip(), sa[1].strip()
                    # garde-fou contre les reformulations mal étiquetées
                    if len(wm.split()) > 3 or len(cm.split()) > 3 or \
                            difflib.SequenceMatcher(None, wm.lower(), cm.lower()).ratio() < 0.5:
                        stats["rejet_sim"] += 1
                    else:
                        wrong = detok(sb[0] + " " + wm + " " + sb[2])
                        correct = detok(sb[0] + " " + cm + " " + sb[2])
                        key = (wrong, correct)
                        if key in seen or wrong == correct:
                            stats["rejet_dup"] += 1
                        else:
                            seen.add(key)
                            stats["gardees"] += 1
                            stats[lab] += 1
                            out.write(json.dumps({"wrong": wrong, "correct": correct,
                                                  "source": "wicopaco", "type": lab, "id": mid},
                                                 ensure_ascii=False) + "\n")
            el.clear()
    print(json.dumps(stats, ensure_ascii=False))


if __name__ == "__main__":
    main()

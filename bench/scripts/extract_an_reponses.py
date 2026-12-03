"""Extrait un échantillon des réponses ministérielles aux questions écrites (AN, 16e législature).

Usage : python3 -I extract_an_reponses.py <Questions_ecrites.json.zip> <sortie.txt> [mots_cible]

Lit les JSON directement dans l'archive (rien n'est décompressé ni exécuté). Ne garde que le
texte des réponses du Gouvernement (pas les questions ni les métadonnées : auteurs, groupes).
Échantillon déterministe : réponses mélangées avec une graine fixe, ajoutées jusqu'au nombre
de mots visé. Une phrase par ligne.
"""
import html
import json
import os
import random
import re
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from extract_wikisource import keep, sentences  # noqa: E402  (module local du banc)


def main():
    src, out_path = sys.argv[1], sys.argv[2]
    target = int(sys.argv[3]) if len(sys.argv) > 3 else 450_000
    z = zipfile.ZipFile(src)
    names = sorted(n for n in z.namelist() if n.endswith(".json"))
    random.Random(16).shuffle(names)
    n_rep = n_sent = n_words = 0
    with open(out_path, "w", encoding="utf-8") as out:
        for name in names:
            if n_words >= target:
                break
            q = json.loads(z.read(name)).get("question", {})
            rep = (q.get("textesReponse") or {}).get("texteReponse")
            if isinstance(rep, list):
                rep = rep[0] if rep else None
            text = (rep or {}).get("texte") or ""
            if not text.strip():
                continue
            text = re.sub(r"<br\s*/?>|</p>", "\n", text)
            text = html.unescape(re.sub(r"<[^>]+>", " ", text))
            n_rep += 1
            for par in re.split(r"\n+", text):
                par = re.sub(r"[ \t]+", " ", par).strip()
                for s in sentences(par):
                    if keep(s):
                        out.write(s + "\n")
                        n_sent += 1
                        n_words += sum(1 for t in s.split() if re.search(r"\w", t))
    print(json.dumps({"reponses": n_rep, "phrases": n_sent, "mots": n_words}))


if __name__ == "__main__":
    main()

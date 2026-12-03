"""Extrait le texte des treebanks UD (.conllu) pour le banc de mesure.

Usage : python3 -I extract_conllu.py <nom-source> <fichier.conllu>...

Écrit :
  bench/corpus/clean/<nom-source>.txt   une phrase par ligne (texte de `# text =`),
                                        sans les phrases qui contiennent un mot annoté Typo=Yes ;
  bench/corpus/errors/ud-french-typo.jsonl  (ajout) une paire par phrase annotée Typo=Yes
                                        avec CorrectForm : la phrase d'origine et la phrase
                                        où chaque forme fautive est remplacée par CorrectForm.

Ne lit que du texte ; n'exécute rien du téléchargement.
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CORPUS = os.path.join(HERE, "..", "corpus")


def misc_dict(misc):
    out = {}
    if misc == "_":
        return out
    for item in misc.split("|"):
        if "=" in item:
            k, v = item.split("=", 1)
            out[k] = v
    return out


def read_sentences(path):
    meta, rows = {}, []
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.rstrip("\n")
            if not line:
                if rows or meta:
                    yield meta, rows
                meta, rows = {}, []
            elif line.startswith("#"):
                m = re.match(r"#\s*([^=]+?)\s*=\s?(.*)$", line)
                if m:
                    meta[m.group(1)] = m.group(2)
            else:
                rows.append(line.split("\t"))
    if rows or meta:
        yield meta, rows


def surface_units(rows):
    """Unités de surface : (forme, espace_après, ids des mots couverts, lignes des mots)."""
    units, skip_until = [], 0
    words = {r[0]: r for r in rows if re.fullmatch(r"\d+", r[0])}
    for r in rows:
        tid = r[0]
        if "." in tid:  # nœud vide
            continue
        if "-" in tid:
            a, b = (int(x) for x in tid.split("-"))
            ids = [str(i) for i in range(a, b + 1)]
            units.append([r[1], misc_dict(r[9]).get("SpaceAfter") != "No", ids, [words[i] for i in ids]])
            skip_until = b
            continue
        if int(tid) <= skip_until:
            continue
        units.append([r[1], misc_dict(r[9]).get("SpaceAfter") != "No", [tid], [r]])
    return units


def render(units):
    return "".join(u[0] + (" " if u[1] else "") for u in units).rstrip(" ")


def has_typo(rows):
    return any("Typo=Yes" in r[5].split("|") for r in rows if len(r) > 5)


def correct(units):
    """Remplace les formes fautives par CorrectForm. Renvoie None si non applicable."""
    out = [list(u) for u in units]
    i, changed = 0, False
    while i < len(out):
        form, sp, ids, wrows = out[i]
        if len(ids) == 1 and "Typo=Yes" in wrows[0][5].split("|"):
            cf = misc_dict(wrows[0][9]).get("CorrectForm")
            if not cf or cf == "_":
                return None
            # mots rattachés par goeswith (mot coupé à tort) : fusionnés dans la correction
            j = i + 1
            while j < len(out) and len(out[j][2]) == 1 and out[j][3][0][7] == "goeswith" \
                    and out[j][3][0][6] == ids[0]:
                j += 1
            out[i] = [cf, out[j - 1][1], ids, wrows]
            del out[i + 1:j]
            changed = True
        elif any("Typo=Yes" in w[5].split("|") for w in wrows):
            return None  # faute à l'intérieur d'un mot composé (du = de le) : non traité
        i += 1
    return out if changed else None


def main():
    source, paths = sys.argv[1], sys.argv[2:]
    clean_dir = os.path.join(CORPUS, "clean")
    err_dir = os.path.join(CORPUS, "errors")
    os.makedirs(clean_dir, exist_ok=True)
    os.makedirs(err_dir, exist_ok=True)
    kept = typo_sent = pairs = mismatch = skipped = 0
    words = 0
    with open(os.path.join(clean_dir, source + ".txt"), "w", encoding="utf-8") as clean, \
            open(os.path.join(err_dir, "ud-french-typo.jsonl"), "a", encoding="utf-8") as err:
        for p in paths:
            for meta, rows in read_sentences(p):
                text = meta.get("text")
                if text is None:
                    continue
                units = surface_units(rows)
                if render(units) != text:
                    mismatch += 1
                if has_typo(rows):
                    typo_sent += 1
                    if render(units) != text:
                        skipped += 1
                        continue
                    fixed = correct(units)
                    if fixed is None:
                        skipped += 1
                        continue
                    corrected = render(fixed)
                    if corrected != text:
                        err.write(json.dumps({"wrong": text, "correct": corrected, "source": source,
                                              "id": meta.get("sent_id", "")}, ensure_ascii=False) + "\n")
                        pairs += 1
                    continue
                clean.write(text + "\n")
                kept += 1
                words += sum(1 for t in text.split() if re.search(r"\w", t))
    print(f"{source}: phrases propres={kept} mots={words} phrases_typo={typo_sent} "
          f"paires={pairs} typo_ignorees={skipped} texte_non_reconstruit={mismatch}")


if __name__ == "__main__":
    main()

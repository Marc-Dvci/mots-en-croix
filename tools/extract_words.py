"""Build the word list for the game from the Grammalecte lexicon (MPL 2.0).

Usage: python tools/extract_words.py <lexique-grammalecte-fr-vX.txt> <out_dir>
Writes mots.txt (every playable word), mots_ordi.txt (the words the computer
may play: mots.txt without the rude words of tools/mots_grossiers.txt) and
mots_courants.txt (the most common of those, for the easier computer levels
and the hint). Words are uppercased, accents removed, letters A-Z only,
length 2 to 15.

Short words follow the official ODS 9 lists: two- and three-letter words are
exactly those of tools/mots_2_3_lettres.txt, and the four-letter words listed
in tools/hors_liste_4_lettres.txt are left out.
"""
import sys, unicodedata, collections, os

HERE = os.path.dirname(os.path.abspath(__file__))

def read_list(name):
    with open(os.path.join(HERE, name), encoding="utf-8") as fh:
        return {w.strip() for w in fh if w.strip() and not w.startswith("#")}

EXCLUDED_TAGS = {"npr", "prn", "patr", "ponc", "err", "sign", "sfx", "pfx",
                 "nbro", "div", "loc.patr", "symb"}
EXCLUDED_SUBDICT = {"X", "X/X", "X/R"}
EXCLUDED_NOTES = {"symb", "abty", "sig"}
EXCLUDED_WORDS = {"AE", "OE", "PT"}

def fold(word):
    word = word.replace("œ", "oe").replace("Œ", "OE").replace("æ", "ae").replace("Æ", "AE")
    nfkd = unicodedata.normalize("NFD", word)
    return "".join(c for c in nfkd if not unicodedata.combining(c)).upper()

def main(src, out_dir):
    words, freq, lemmas = set(), collections.defaultdict(int), collections.defaultdict(set)
    with open(src, encoding="utf-8") as fh:
        header = None
        for line in fh:
            cols = line.rstrip("\n").split("\t")
            if header is None:
                if cols[:3] == ["id", "fid", "Flexion"]:
                    header = cols
                continue
            if len(cols) < len(header):
                continue
            flex, tags, subdict = cols[2], cols[4].split(), cols[10]
            if not tags or tags[0] in EXCLUDED_TAGS or subdict in EXCLUDED_SUBDICT:
                continue
            if tags[0].startswith("loc") or "err" in tags or EXCLUDED_NOTES & set(cols[7].split()):
                continue
            if flex != flex.lower():          # acronyms, names
                continue
            w = fold(flex)
            if not (2 <= len(w) <= 15) or not w.isascii() or not w.isalpha():
                continue
            if w in EXCLUDED_WORDS:
                continue
            words.add(w)
            lemmas[w].add(fold(cols[3]))
            try:
                freq[w] = max(freq[w], int(cols[19]))
            except ValueError:
                pass
    short, not_four = read_list("mots_2_3_lettres.txt"), read_list("hors_liste_4_lettres.txt")
    words = {w for w in words if len(w) > 3 and w not in not_four} | short
    os.makedirs(out_dir, exist_ok=True)
    rude_lemmas = {fold(w) for w in read_list("mots_grossiers.txt")}
    def rude(w):
        # a form is left out only when every word it can come from is rude (FOUS stays: fou)
        return lemmas[w] <= rude_lemmas if lemmas.get(w) else w in rude_lemmas
    allw = sorted(words)
    computer = [w for w in allw if not rude(w)]
    common = [w for w in computer if freq[w] >= 4]
    for name, lst in (("mots.txt", allw), ("mots_ordi.txt", computer), ("mots_courants.txt", common)):
        with open(os.path.join(out_dir, name), "w", encoding="ascii", newline="\n") as fh:
            fh.write("\n".join(lst) + "\n")
    print(f"{len(allw)} words, {len(allw) - len(computer)} left to the player only, {len(common)} common")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])

"""Build playable words from Thecoolsim/ODS9 and rank them using Grammalecte.

Usage: python tools/extract_words.py <lexique-grammalecte-fr-vX.txt> <out_dir> <words.js>
Writes mots.txt (every playable word), mots_ordi.txt (the words the computer
may play: mots.txt without the rude words of tools/mots_grossiers.txt) and
mots_courants.txt (the most common of those, for the easier computer levels
and the hint). Words are uppercased, accents removed, letters A-Z only,
length 2 to 15.

The source revision and license are documented in README.md.
"""
import base64, gzip, hashlib, re
from pathlib import Path
import sys, unicodedata, collections, os

HERE = os.path.dirname(os.path.abspath(__file__))

def read_list(name):
    with open(os.path.join(HERE, name), encoding="utf-8") as fh:
        return {w.strip() for w in fh if w.strip() and not w.startswith("#")}

EXCLUDED_TAGS = {"npr", "prn", "patr", "ponc", "err", "sign", "sfx", "pfx",
                 "nbro", "div", "loc.patr", "symb"}
EXCLUDED_SUBDICT = {"X", "X/X", "X/R"}
EXCLUDED_NOTES = {"symb", "abty", "sig"}

def fold(word):
    word = word.replace("œ", "oe").replace("Œ", "OE").replace("æ", "ae").replace("Æ", "AE")
    nfkd = unicodedata.normalize("NFD", word)
    return "".join(c for c in nfkd if not unicodedata.combining(c)).upper()

def playable_words(path):
    # Read the data declaration without executing any JavaScript.
    data = Path(path).read_bytes().replace(b"\r\n", b"\n")
    if hashlib.sha256(data).hexdigest() != "e6dcb6b51f9ae23786b706ded689ec3e49c888dd3a08620939d0ed3b186c35a0":
        raise ValueError("Unexpected words.js revision. Check the source in README.md")
    payload = re.fullmatch(rb'const WORDS_GZ="([A-Za-z0-9+/=]+)";\s*', data)
    if not payload:
        raise ValueError("Invalid words.js declaration")
    lines = gzip.decompress(base64.b64decode(payload[1], validate=True)).decode("ascii").splitlines()
    if not all(w.isalpha() and w.isupper() for w in lines):
        raise ValueError("Expected A-Z words")
    words = {w for w in lines if 2 <= len(w) <= 15}
    if {w for w in words if len(w) <= 3} != read_list("mots_2_3_lettres.txt"):
        raise ValueError("Short word list mismatch")
    return words

def main(src, out_dir, dictionary):
    words = playable_words(dictionary)
    freq, lemmas = collections.defaultdict(int), collections.defaultdict(set)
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
            if w not in words:
                continue
            lemmas[w].add(fold(cols[3]))
            try:
                freq[w] = max(freq[w], int(cols[19]))
            except ValueError:
                pass
    os.makedirs(out_dir, exist_ok=True)
    rude_lemmas = {fold(w) for w in read_list("mots_grossiers.txt")}
    def rude(w):
        # a form is left out only when every word it can come from is rude (FOUS stays: fou)
        if lemmas.get(w):
            return lemmas[w] <= rude_lemmas
        return w in rude_lemmas or (w.endswith("S") and w[:-1] in rude_lemmas)
    allw = sorted(words)
    computer = [w for w in allw if not rude(w)]
    common = [w for w in computer if freq[w] >= 4]
    for name, lst in (("mots.txt", allw), ("mots_ordi.txt", computer), ("mots_courants.txt", common)):
        with open(os.path.join(out_dir, name), "w", encoding="ascii", newline="\n") as fh:
            fh.write("\n".join(lst) + "\n")
    print(f"{len(allw)} words, {len(allw) - len(computer)} left to the player only, {len(common)} common")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3])

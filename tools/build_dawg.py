"""Compile a sorted word list into a minimal DAWG stored as little-endian uint32 edges.

Usage: python tools/build_dawg.py <words.txt> <out.bin>

Layout: edge 0 is unused, the root's edges start at index 1. Each edge is
  bits 0-4  letter (A=0 .. Z=25)
  bit  5    a word ends after this letter
  bit  6    last edge of its node
  bits 7-31 index of the child's first edge (0 = no children)
"""
import sys, struct

class Node:
    __slots__ = ("final", "edges", "uid")
    def __init__(self):
        self.final, self.edges, self.uid = False, {}, None

def build(words):
    root, register, unchecked, prev, counter = Node(), {}, [], "", [0]

    def minimize(down_to):
        while len(unchecked) > down_to:
            parent, letter, child = unchecked.pop()
            key = (child.final, tuple((l, c.uid) for l, c in sorted(child.edges.items())))
            if key in register:
                parent.edges[letter] = register[key]
            else:
                counter[0] += 1
                child.uid = counter[0]
                register[key] = child

    for word in words:
        if word <= prev:
            raise ValueError(f"input not sorted/unique at {word!r}")
        cp = 0
        while cp < min(len(word), len(prev)) and word[cp] == prev[cp]:
            cp += 1
        minimize(cp)
        node = unchecked[-1][2] if unchecked else root
        for letter in word[cp:]:
            nxt = Node()
            node.edges[letter] = nxt
            unchecked.append((node, letter, nxt))
            node = nxt
        node.final = True
        prev = word
    minimize(0)
    return root

def serialize(root):
    pos, order, queue, nxt = {}, [], [root], 1
    while queue:
        node = queue.pop()
        if id(node) in pos or not node.edges:
            continue
        pos[id(node)] = nxt
        nxt += len(node.edges)
        order.append(node)
        queue.extend(node.edges.values())
    out = [0] * nxt
    for node in order:
        base = pos[id(node)]
        items = sorted(node.edges.items())
        for i, (letter, child) in enumerate(items):
            e = (ord(letter) - 65) | (32 if child.final else 0) | (64 if i == len(items) - 1 else 0)
            e |= pos.get(id(child), 0) << 7
            out[base + i] = e
    return out

def main(src, dst):
    with open(src, encoding="ascii") as fh:
        words = [w.strip() for w in fh if w.strip()]
    edges = serialize(build(words))
    assert len(edges) < (1 << 25)
    with open(dst, "wb") as fh:
        fh.write(struct.pack(f"<{len(edges)}I", *edges))
    print(f"{dst}: {len(words)} words, {len(edges)} edges, {len(edges)*4} bytes")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])

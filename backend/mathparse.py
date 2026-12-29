"""A small, safe maths parser.

SymPy's own parse_expr uses eval(), so it must never see text from a user or an
LLM. This parser accepts only the grammar below and limits the size of powers,
so a request cannot run code or ask for something like 9^9^9.

    problem  := relation ((',' | ';') relation)*
    relation := sum ['=' sum]
    sum      := term (('+' | '-') term)*
    term     := unary (['*' | '/'] unary)*        (a missing sign means multiply)
    unary    := ('+' | '-') unary | power
    power    := atom ['^' unary]
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass

import sympy as sp

MAX_LENGTH = 200
MAX_DEPTH = 25
MAX_DEGREE = 12
MAX_BITS = 2000

FUNCTIONS = {
    "sqrt": sp.sqrt,
    "sin": sp.sin,
    "cos": sp.cos,
    "tan": sp.tan,
    "ln": sp.log,
    "log": lambda x: sp.log(x, 10),
}
REPLACEMENTS = {
    "×": "*", "·": "*", "⋅": "*", "∙": "*", "÷": "/", "−": "-", "–": "-",
    "²": "^2", "³": "^3", "√": "sqrt", "π": "pi", "**": "^",
    "[": "(", "]": ")", "{": "(", "}": ")",
}
TOKEN = re.compile(r"\s*(?:(\d+(?:\.\d+)?|\.\d+)|([A-Za-z]+)|(.))")


class MathError(ValueError):
    """The text is not maths that this app supports."""


@dataclass(frozen=True)
class Node:
    kind: str  # num, sym, const, neg, add, sub, mul, div, pow, func
    value: str = ""
    args: tuple["Node", ...] = ()


@dataclass(frozen=True)
class Relation:
    left: Node
    right: Node | None = None


def _split_word(word: str) -> list[tuple[str, str]]:
    """Read 'xsin' as x * sin, and 'xy' as x * y."""
    out, i = [], 0
    names = sorted([*FUNCTIONS, "pi"], key=len, reverse=True)
    while i < len(word):
        name = next((n for n in names if word[i:].lower().startswith(n)), None)
        if name:
            out.append(("const" if name == "pi" else "func", name))
            i += len(name)
        else:
            out.append(("const", "e") if word[i] == "e" else ("sym", word[i]))
            i += 1
    return out


def tokenize(text: str) -> list[tuple[str, str]]:
    if len(text) > MAX_LENGTH:
        raise MathError(f"Please keep the problem under {MAX_LENGTH} characters.")
    for old, new in REPLACEMENTS.items():
        text = text.replace(old, new)
    tokens: list[tuple[str, str]] = []
    for number, word, other in TOKEN.findall(text.strip()):
        if number:
            tokens.append(("num", number))
        elif word:
            tokens.extend(_split_word(word))
        elif other in "+-*/^()=,;":
            tokens.append(("op", other))
        elif other.strip():
            raise MathError(f"I can't read the symbol '{other}'.")
    return tokens


class _Parser:
    def __init__(self, text: str):
        self.tokens = tokenize(text)
        self.i = 0
        self.depth = 0

    def peek(self) -> tuple[str, str]:
        return self.tokens[self.i] if self.i < len(self.tokens) else ("end", "")

    def take(self, *ops: str) -> str | None:
        kind, value = self.peek()
        if kind == "op" and value in ops:
            self.i += 1
            return value
        return None

    def problem(self) -> list[Relation]:
        relations = [self.relation()]
        while self.take(",", ";"):
            relations.append(self.relation())
        if self.peek()[0] != "end":
            raise MathError(f"I didn't expect '{self.peek()[1]}' there.")
        return relations

    def relation(self) -> Relation:
        left = self.sum()
        return Relation(left, self.sum() if self.take("=") else None)

    def sum(self) -> Node:
        node = self.term()
        while op := self.take("+", "-"):
            node = Node("add" if op == "+" else "sub", args=(node, self.term()))
        return node

    def term(self) -> Node:
        node = self.unary()
        while True:
            if op := self.take("*", "/"):
                node = Node("mul" if op == "*" else "div", args=(node, self.unary()))
            elif self.peek()[0] in ("num", "sym", "const", "func") or self.peek() == ("op", "("):
                node = Node("mul", args=(node, self.power()))
            else:
                return node

    def unary(self) -> Node:
        self.depth += 1
        if self.depth > MAX_DEPTH:
            raise MathError("That problem is nested too deeply.")
        try:
            if op := self.take("+", "-"):
                inner = self.unary()
                return Node("neg", args=(inner,)) if op == "-" else inner
            return self.power()
        finally:
            self.depth -= 1

    def power(self) -> Node:
        base = self.atom()
        return Node("pow", args=(base, self.unary())) if self.take("^") else base

    def atom(self) -> Node:
        kind, value = self.peek()
        if kind in ("num", "sym", "const"):
            self.i += 1
            return Node(kind, value)
        if kind == "func":
            self.i += 1
            if self.peek() == ("op", "("):
                return Node("func", value, (self.atom(),))
            return Node("func", value, (self.power(),))  # e.g. "sin x"
        if self.take("("):
            node = self.sum()
            if not self.take(")"):
                raise MathError("A bracket is not closed.")
            return node
        raise MathError("The problem looks incomplete." if kind == "end" else f"I didn't expect '{value}' there.")


def parse(text: str) -> list[Relation]:
    if not text.strip():
        raise MathError("There is nothing to solve yet.")
    return _Parser(text).problem()


def _combine(kind: str, a: sp.Expr, b: sp.Expr) -> sp.Expr:
    if kind == "add":
        return a + b
    if kind == "sub":
        return a - b
    return a * b if kind == "mul" else a / b


def _build(node: Node) -> tuple[sp.Expr, float]:
    """Return the SymPy expression and an upper bound on its degree."""
    if node.kind == "num":
        return sp.Rational(node.value), 0
    if node.kind == "sym":
        return sp.Symbol(node.value, real=True), 1
    if node.kind == "const":
        return (sp.pi if node.value == "pi" else sp.E), 0

    built = [_build(a) for a in node.args]
    exprs = [b[0] for b in built]
    degrees = [b[1] for b in built]

    if node.kind == "pow":
        base, exponent = exprs
        degree = degrees[0]
        if exponent.is_number:
            size = abs(float(exponent))
            degree = degrees[0] * size
            if degrees[0] and size > MAX_DEGREE:
                raise MathError(f"Powers above {MAX_DEGREE} are not supported.")
            if base.is_Rational and base not in (0, 1, -1):
                bits = max(abs(int(base.p)).bit_length(), int(base.q).bit_length())
                if bits * size > MAX_BITS:
                    raise MathError("That number is too large.")
        result = base**exponent
    elif node.kind == "func":
        result, degree = FUNCTIONS[node.value](exprs[0]), degrees[0]
    elif node.kind == "neg":
        result, degree = -exprs[0], degrees[0]
    else:
        a, b = exprs
        if node.kind == "div" and b.is_zero:
            raise MathError("Division by zero has no answer.")
        result = _combine(node.kind, a, b)
        degree = sum(degrees) if node.kind in ("mul", "div") else max(degrees)

    if degree > MAX_DEGREE:
        raise MathError(f"Powers above {MAX_DEGREE} are not supported.")
    if result.has(sp.zoo, sp.nan, sp.oo):
        raise MathError("Division by zero has no answer.")
    return result, degree


def to_sympy(node: Node) -> sp.Expr:
    return _build(node)[0]


_PRECEDENCE = {"add": 1, "sub": 1, "neg": 1, "mul": 2, "div": 4, "pow": 3}


def to_latex(node: Node) -> str:
    """LaTeX for the problem as written. SymPy would show 2+3 as 5."""

    def wrap(child: Node, level: int) -> str:
        text = to_latex(child)
        return rf"\left({text}\right)" if _PRECEDENCE.get(child.kind, 5) < level else text

    a = node.args
    if node.kind in ("num", "sym"):
        return node.value
    if node.kind == "const":
        return r"\pi" if node.value == "pi" else "e"
    if node.kind == "neg":
        return "-" + wrap(a[0], 2)
    if node.kind == "add":
        return f"{to_latex(a[0])} + {wrap(a[1], 2) if a[1].kind == 'neg' else to_latex(a[1])}"
    if node.kind == "sub":
        return f"{to_latex(a[0])} - {wrap(a[1], 2)}"
    if node.kind == "mul":
        left, right = wrap(a[0], 2), wrap(a[1], 2)
        starts_with_digit = right[0].isdigit() or a[1].kind == "div"
        return left + (r" \times " if starts_with_digit else " ") + right
    if node.kind == "div":
        return rf"\frac{{{to_latex(a[0])}}}{{{to_latex(a[1])}}}"
    if node.kind == "pow":
        base = to_latex(a[0])
        if a[0].kind not in ("num", "sym", "const"):
            base = rf"\left({base}\right)"
        return f"{base}^{{{to_latex(a[1])}}}"
    if node.value == "sqrt":
        return rf"\sqrt{{{to_latex(a[0])}}}"
    name = r"\log_{10}" if node.value == "log" else "\\" + node.value
    return rf"{name}\left({to_latex(a[0])}\right)"


def problem_latex(relations: list[Relation]) -> str:
    parts = [to_latex(r.left) + (f" = {to_latex(r.right)}" if r.right else "") for r in relations]
    return r",\quad ".join(parts)

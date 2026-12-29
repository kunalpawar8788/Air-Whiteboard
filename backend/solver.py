"""Solve with exact maths, then use that to check the LLM's work."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

import sympy as sp
from sympy.solvers.solveset import NonlinearError

from mathparse import MathError, Relation, parse, problem_latex, to_sympy


@dataclass
class Solution:
    kind: str  # expression, equation, system
    latex: str
    # expression: [value]; equation: every real solution; system: one dict
    values: list = field(default_factory=list)
    symbols: list = field(default_factory=list)
    note: str = ""

    @property
    def answers(self) -> list[str]:
        """Answers as LaTeX for the screen."""
        if self.kind == "expression":
            return [sp.latex(v) for v in self.values]
        if self.kind == "equation":
            return [f"{self.symbols[0]} = {sp.latex(v)}" for v in self.values]
        return [f"{s} = {sp.latex(sol[s])}" for sol in self.values for s in self.symbols]


def _difference(relation: Relation) -> sp.Expr:
    return to_sympy(relation.left) - to_sympy(relation.right)


def _solve_equation(expr: sp.Expr, symbol: sp.Symbol) -> tuple[list, str]:
    expr = sp.simplify(expr) if not expr.is_polynomial(symbol) else sp.expand(expr)
    if expr == 0:
        return [], "This is true for every value."
    if not expr.has(symbol):
        return [], "This equation has no solution."
    result = sp.solveset(expr, symbol, domain=sp.S.Reals)
    if result is sp.S.EmptySet:
        return [], "There are no real solutions."
    if isinstance(result, sp.FiniteSet):
        return sorted(result, key=lambda v: float(v)), ""
    raise MathError("This equation has infinitely many solutions or is too hard for the exact checker.")


def solve(text: str) -> Solution:
    relations = parse(text)
    latex = problem_latex(relations)

    if len(relations) == 1 and relations[0].right is None:
        return Solution("expression", latex, [sp.simplify(to_sympy(relations[0].left))])

    if any(r.right is None for r in relations):
        raise MathError("Every part of a system needs an equals sign.")

    exprs = [_difference(r) for r in relations]
    # Read the unknowns from each side: in x = x+1 they cancel out of the difference.
    sides = [to_sympy(side) for r in relations for side in (r.left, r.right)]
    symbols = sorted(set().union(*(side.free_symbols for side in sides)), key=str)

    if len(relations) == 1:
        if len(symbols) > 1:
            raise MathError("One equation can only have one unknown. Add another equation, separated by a comma.")
        if not symbols:
            true = sp.simplify(exprs[0]) == 0
            return Solution("equation", latex, note="This statement is true." if true else "This statement is false.")
        values, note = _solve_equation(exprs[0], symbols[0])
        return Solution("equation", latex, values, symbols, note)

    if len(relations) > 4:
        raise MathError("Systems can have up to 4 equations.")
    try:
        found = sp.linsolve(exprs, *symbols)
    except (NonlinearError, ValueError) as error:
        raise MathError("Only systems of straight-line equations are supported.") from error
    if not found:
        return Solution("system", latex, symbols=symbols, note="This system has no solution.")
    point = next(iter(found))
    if any(v.free_symbols for v in point):
        return Solution("system", latex, symbols=symbols, note="This system has infinitely many solutions.")
    return Solution("system", latex, [dict(zip(symbols, point))], symbols)


def _equal(a: sp.Expr, b: sp.Expr) -> bool:
    difference = a - b
    if difference == 0 or sp.simplify(difference) == 0:
        return True
    if difference.free_symbols:
        return False
    # Accept a rounded decimal, such as 0.333, only when the exact value cannot be
    # written as a decimal. 5.01 is never accepted for 5.
    if _terminates(a) or not _terminates(b):
        return False
    return bool(abs(sp.N(difference)) <= 0.002 * abs(sp.N(a)))


def _terminates(value: sp.Expr) -> bool:
    return bool(value.is_Rational and set(sp.factorint(value.q)) <= {2, 5})


def _same_set(expected: list, given: list) -> bool:
    left = list(given)
    for value in expected:
        match = next((g for g in left if _equal(value, g)), None)
        if match is None:
            return False
        left.remove(match)
    return not left


def _read_answers(answers: list[str]) -> list[tuple[str | None, sp.Expr]]:
    out = []
    for text in answers:
        for relation in parse(text):
            if relation.right is None:
                out.append((None, to_sympy(relation.left)))
            else:
                out.append((str(to_sympy(relation.left)), to_sympy(relation.right)))
    return out


def check_answers(solution: Solution, answers: list[str]) -> bool | None:
    """True or False when SymPy can judge the answers, None when it cannot."""
    if solution.note and not solution.values:
        return True if not answers else None
    if not answers:
        return False
    try:
        given = _read_answers(answers)
    except MathError:
        return None
    if solution.kind == "system":
        expected = {str(k): v for k, v in solution.values[0].items()}
        found = {name: value for name, value in given if name}
        return set(found) == set(expected) and all(_equal(expected[k], found[k]) for k in expected)
    return _same_set(solution.values, [value for _, value in given])


def check_step(solution: Solution, math: str) -> bool:
    """True only when a step provably keeps the value or the solutions.

    False means "not confirmed", not "wrong": useful working, such as a
    discriminant, does not have the same solutions as the whole problem.
    """
    try:
        if solution.kind == "expression":
            # In "2+12 = 14" every side must equal the answer.
            sides = [parse(part) for part in math.split("=")]
            return all(len(s) == 1 and _equal(solution.values[0], to_sympy(s[0].left)) for s in sides)
        if solution.kind == "equation" and solution.values:
            found: list = []
            for part in re.split(r"\bor\b|,|;", math):
                step = solve(part)
                if step.kind != "equation" or step.symbols != solution.symbols:
                    return False
                found += [v for v in step.values if not any(_equal(v, f) for f in found)]
            return _same_set(solution.values, found)
    except (MathError, TypeError, ValueError, NotImplementedError):
        pass
    return False


def step_latex(math: str) -> str | None:
    """LaTeX for one line of working, or None when it should be shown as text."""
    try:
        if "or" in math.split():
            return r"\ \text{or}\ ".join(problem_latex(parse(p)) for p in re.split(r"\bor\b", math))
        return " = ".join(problem_latex(parse(p)) for p in math.split("="))
    except MathError:
        return None

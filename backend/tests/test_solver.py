import time

import pytest
import sympy as sp

from mathparse import MathError, parse, problem_latex
from solver import check_answers, check_step, solve


@pytest.mark.parametrize(
    "text, answers",
    [
        ("2+3*4", ["14"]),
        ("1/2 + 1/3", [r"\frac{5}{6}"]),
        ("-2^2", ["-4"]),
        ("2^3^2", ["512"]),
        ("6/2(1+2)", ["9"]),
        ("0.1+0.2", [r"\frac{3}{10}"]),
        ("√16 + 3²", ["13"]),
        ("2x+3=11", ["x = 4"]),
        ("x^2-5x+6=0", ["x = 2", "x = 3"]),
        ("x^2=2", [r"x = - \sqrt{2}", r"x = \sqrt{2}"]),
        ("(x+1)/2 = 5", ["x = 9"]),
        ("2^x = 8", ["x = 3"]),
        ("1/x = 4", [r"x = \frac{1}{4}"]),
        ("x+y=10, x-y=2", ["x = 6", "y = 4"]),
        ("log(1000)", ["3"]),
    ],
)
def test_exact_answers(text, answers):
    assert solve(text).answers == answers


@pytest.mark.parametrize(
    "text, note",
    [
        ("x^2+1=0", "There are no real solutions."),
        ("x=x+1", "This equation has no solution."),
        ("2(x+1)=2x+2", "This is true for every value."),
        ("2+2=5", "This statement is false."),
        ("x+y=1, x+y=2", "This system has no solution."),
        ("x+y=1, 2x+2y=2", "This system has infinitely many solutions."),
    ],
)
def test_notes(text, note):
    assert solve(text).note == note


@pytest.mark.parametrize(
    "text",
    ["", "2+", "(2+3", "2+)", "1/0", "1/(2-2)", "x+y=3", "x^2+y=1, x-y=0", "hello & bye", "x^50=1",
     "((x+1)^9)^9=0", "9^9^9", "(9^999)^999", "9" * 300, "(" * 100 + "1" + ")" * 100, "sin(x)=0"],
)
def test_rejected_quickly(text):
    start = time.monotonic()
    with pytest.raises(MathError):
        solve(text)
    assert time.monotonic() - start < 2


@pytest.mark.parametrize("text", ["__import__('os').system('id')", "x.__class__", "lambda: 1", "open('a')"])
def test_code_is_never_run(text):
    with pytest.raises(MathError):
        solve(text)


def test_problem_is_shown_as_written():
    assert problem_latex(parse("2+3*4")) == r"2 + 3 \times 4"
    assert problem_latex(parse("2(x+1)=8")) == r"2 \left(x + 1\right) = 8"


@pytest.mark.parametrize(
    "problem, answers, expected",
    [
        ("x^2-5x+6=0", ["x=3", "x=2"], True),
        ("x^2-5x+6=0", ["2, 3"], True),
        ("x^2-5x+6=0", ["x=2"], False),
        ("x^2-5x+6=0", ["x=1", "x=6"], False),
        ("x^2-5x+6=0", [], False),
        ("x^2=2", ["x=sqrt(2)", "x=-sqrt(2)"], True),
        ("3x=1", ["x=0.333"], True),
        ("3x=1", ["x=0.34"], False),
        ("1000x=5000", ["x=5.01"], False),
        ("x+y=10, x-y=2", ["x=6", "y=4"], True),
        ("x+y=10, x-y=2", ["x=4", "y=6"], False),
        ("2+3*4", ["20"], False),
        ("2+3*4", ["around fourteen?"], None),
        ("x^2+1=0", [], True),
    ],
)
def test_ai_answers_are_judged(problem, answers, expected):
    assert check_answers(solve(problem), answers) is expected


def test_steps_are_judged():
    quadratic = solve("x^2-5x+6=0")
    assert check_step(quadratic, "(x-2)(x-3)=0")
    assert check_step(quadratic, "x=2 or x=3")
    assert not check_step(quadratic, "(x-1)(x-6)=0")
    assert not check_step(quadratic, "x=2")
    total = solve("2+3*4")
    assert check_step(total, "2+12 = 14")
    assert not check_step(total, "5*4 = 20")


def test_symbols_are_real():
    assert all(isinstance(v, sp.Integer) for v in solve("x^2=9").values)

from __future__ import annotations

import base64
import binascii

from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, Field

import limits
import llm
from mathparse import MAX_LENGTH, MathError
from solver import check_answers, check_step, solve, step_latex

app = FastAPI(title="Air Whiteboard API", docs_url="/api/docs", openapi_url="/api/openapi.json")

PNG_PREFIX = "data:image/png;base64,"
MAX_IMAGE = 1_500_000


class Drawing(BaseModel):
    image: str = Field(max_length=MAX_IMAGE)


class Problem(BaseModel):
    problem: str = Field(max_length=MAX_LENGTH)


async def spend_ai_call(request: Request) -> bool:
    # Vercel sets x-real-ip itself, so a visitor cannot fake it there.
    ip = request.headers.get("x-real-ip") or (request.client.host if request.client else "unknown")
    return await limits.allow_ai_call(ip)


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "ai": llm.is_configured()}


@app.post("/api/read")
async def read(drawing: Drawing, request: Request) -> dict:
    """Turn a drawing into text, which the user confirms before solving."""
    if not drawing.image.startswith(PNG_PREFIX):
        raise HTTPException(400, "The drawing must be a PNG image.")
    data = drawing.image[len(PNG_PREFIX):]
    try:
        if not base64.b64decode(data, validate=True).startswith(b"\x89PNG"):
            raise ValueError
    except (binascii.Error, ValueError):
        raise HTTPException(400, "The drawing must be a PNG image.") from None
    if not llm.is_configured():
        raise HTTPException(503, "Reading drawings needs an AI key. You can type the problem instead.")
    if not await spend_ai_call(request):
        raise HTTPException(429, "The daily AI limit is used up. You can still type a problem.")
    try:
        result = await llm.read_image(data)
    except llm.LLMError:
        raise HTTPException(502, "The AI could not read this. Try again or type the problem.") from None
    return {"problem": str(result["problem"])[:MAX_LENGTH], "confident": result["confidence"] == "high"}


@app.post("/api/solve")
async def solve_problem(body: Problem, request: Request) -> dict:
    """SymPy finds the answer. The LLM explains it, and SymPy checks the LLM."""
    try:
        exact = solve(body.problem)
    except MathError as error:
        raise HTTPException(422, str(error)) from None
    except Exception as error:  # SymPy can fail in many ways on unusual input
        print(f"Solver error: {type(error).__name__}")
        raise HTTPException(422, "This problem is too hard for the exact checker.") from None

    reply = {
        "latex": exact.latex,
        "answers": exact.answers,
        "note": exact.note,
        "steps": [],
        "ai_answers": [],
        "status": "exact",  # exact: SymPy only; otherwise verified, mismatch or unchecked
        "message": "",
    }
    if not llm.is_configured():
        reply["message"] = "Step-by-step explanations need an AI key."
        return reply
    if not await spend_ai_call(request):
        reply["message"] = "The daily AI limit is used up, so there is no explanation this time."
        return reply
    try:
        explained = await llm.explain(body.problem)
        steps = [(str(s["explain"]), str(s["math"])) for s in explained["steps"][:8]]
        ai_answers = [str(a) for a in explained["answers"][:8]]
    except (llm.LLMError, KeyError, TypeError):
        reply["message"] = "The AI explanation isn't available right now."
        return reply

    verdict = check_answers(exact, ai_answers)
    reply["status"] = {True: "verified", False: "mismatch", None: "unchecked"}[verdict]
    reply["ai_answers"] = ai_answers
    reply["steps"] = [
        {"explain": text, "math": math, "latex": step_latex(math), "checked": check_step(exact, math)}
        for text, math in steps
    ]
    return reply

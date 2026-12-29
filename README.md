# Air Whiteboard

Draw a maths problem in the air with your finger. AI reads it and explains the solution, and exact maths checks the AI.

**Live demo:** _add your Vercel link_

## How it works

1. **MediaPipe** finds 21 points on your hand in each webcam frame, inside the browser.
2. A **gesture classifier** turns those points into draw, move, clear or solve.
3. A **One Euro filter** smooths your finger's path into clean strokes.
4. A **vision model** (Gemini) turns the finished drawing into text, which you confirm.
5. **SymPy** solves the problem exactly, while the AI model writes a step-by-step explanation.
6. SymPy compares the AI's answer with its own. If they differ, the app rejects the AI's answer and shows the exact one.

| Gesture | Action |
|---|---|
| One finger | Draw |
| Two fingers | Move without drawing |
| Open palm, hold 1 second | Clear |
| Thumbs up, hold 1 second | Read the drawing. Do it again to confirm and solve |

Drawing with a mouse or touch, and typing a problem, work too.

**Supported maths:** arithmetic, fractions, powers, roots, equations with one unknown, and systems of linear equations.

## Run it on your computer

You need Node.js 22 and Python 3.11 or newer. The commands below are for Windows PowerShell.

**Terminal 1: the solver**

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
$env:GEMINI_API_KEY = "your-key"
uvicorn main:app --reload --port 8000
```

**Terminal 2: the app**

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. Without an AI key you can still type problems and get exact answers, but not read drawings or see explanations.

## Deploy to Vercel

1. In Vercel, import this repository. `vercel.json` sets up the app and the solver together, so leave the root directory as it is.
2. Add `GEMINI_API_KEY` under Environment Variables.
3. Create a free Upstash Redis database and add `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. Without them the daily limits are only partial, so set this up before sharing the link.
4. Deploy. Also set a spending limit in your AI provider's account.

`.env.example` lists every setting.

## Train the gesture model

The app starts with finger-position rules. To replace them with your own neural network:

1. Open the app and choose **Train the gestures**.
2. Record every gesture, with at least 5 people. Only hand points are saved, never video.
3. Put the downloaded files in `ml/data`.
4. Install the tools and train:

```powershell
pip install -r ml/requirements.txt
python ml/train.py
```

This writes `frontend/public/models/gesture.json`. The app loads it with TensorFlow.js the next time it starts.

The script holds out one person at a time, so its accuracy is for people the model has never seen. A random split would score much higher and mean much less, because neighbouring video frames are almost identical.

## Results

_Fill these in with your own measurements._

| Measure | Rules | Trained model |
|---|---|---|
| Gesture accuracy on unseen people | | |
| Drawings read correctly (out of 100) | | |
| Problems solved correctly (out of 100) | | |
| AI mistakes caught by SymPy | | |

## Design choices

- **Its own maths parser.** SymPy's parser uses Python's `eval`, which is unsafe for text from visitors or an AI. `backend/mathparse.py` accepts only maths, and limits the size of powers so that `9^9^9` can't freeze the server.
- **SymPy has the final say.** The large answer on screen always comes from SymPy, never from the AI.
- **"Checked" steps.** A step is ticked only when SymPy proves that it keeps the same answer.
- **Privacy.** Video never leaves the browser. MediaPipe does send Google usage and performance data.

## Tests

```powershell
cd backend; pytest
cd frontend; npm test
```

## Project layout

```
backend/    FastAPI, maths parser, SymPy solver, AI calls, daily limits
frontend/   React app, hand tracking, gestures, drawing, sample recorder
ml/         TensorFlow training script
```

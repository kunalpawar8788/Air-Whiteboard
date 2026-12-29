"""Train the gesture classifier on samples recorded in the app (open /#train).

    python ml/train.py

Accuracy is measured on people the model has never seen: each person is held out
in turn. A random split would put near-identical video frames of the same hand in
both training and test data, and the score would look much better than it is.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import tensorflow as tf
from sklearn.metrics import classification_report, confusion_matrix

LABELS = ["draw", "move", "clear", "solve", "none"]
FEATURES = 42
ROOT = Path(__file__).resolve().parent


def load(folder: Path) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    samples = [s for file in sorted(folder.glob("*.json")) for s in json.loads(file.read_text(encoding="utf-8"))]
    if not samples:
        raise SystemExit(f"No samples in {folder}. Record some in the app at /#train first.")
    x = np.array([s["features"] for s in samples], dtype="float32")
    y = np.array([LABELS.index(s["gesture"]) for s in samples])
    people = np.array([s["person"].strip().lower() for s in samples])
    if x.shape[1:] != (FEATURES,):
        raise SystemExit(f"Expected {FEATURES} numbers per sample. Were these files made by this version of the app?")
    missing = [name for i, name in enumerate(LABELS) if i not in y]
    if missing:
        raise SystemExit(f"No samples for: {', '.join(missing)}.")
    return x, y, people


def augment(x: np.ndarray, y: np.ndarray, copies: int = 3) -> tuple[np.ndarray, np.ndarray]:
    """Add slightly rotated and shaky copies. Used on training data only."""
    rng = np.random.default_rng(0)
    out = [x]
    for _ in range(copies):
        angle = rng.normal(0, 0.15, len(x))  # about 9 degrees
        cos, sin = np.cos(angle)[:, None], np.sin(angle)[:, None]
        px, py = x[:, 0::2], x[:, 1::2]
        copy = np.empty_like(x)
        copy[:, 0::2], copy[:, 1::2] = px * cos - py * sin, px * sin + py * cos
        out.append(copy + rng.normal(0, 0.02, x.shape))
    return np.concatenate(out).astype("float32"), np.tile(y, copies + 1)


def train(x: np.ndarray, y: np.ndarray, epochs: int) -> tf.keras.Model:
    tf.keras.utils.set_random_seed(0)
    x, y = augment(x, y)
    counts = np.bincount(y, minlength=len(LABELS))
    weights = {i: len(y) / (np.count_nonzero(counts) * c) for i, c in enumerate(counts) if c}
    model = tf.keras.Sequential([
        tf.keras.Input((FEATURES,)),
        tf.keras.layers.Dense(32, activation="relu"),
        tf.keras.layers.Dropout(0.2),
        tf.keras.layers.Dense(16, activation="relu"),
        tf.keras.layers.Dense(len(LABELS), activation="softmax"),
    ])
    model.compile("adam", "sparse_categorical_crossentropy", metrics=["accuracy"])
    model.fit(x, y, epochs=epochs, batch_size=64, class_weight=weights, verbose=0)
    return model


def evaluate(x: np.ndarray, y: np.ndarray, people: np.ndarray, epochs: int) -> float | None:
    names = np.unique(people)
    if len(names) < 2:
        print("Only one person recorded, so accuracy on unseen people can't be measured. Ask at least 5 people.")
        return None
    guesses = np.empty_like(y)
    for name in names:
        held_out = people == name
        guesses[held_out] = train(x[~held_out], y[~held_out], epochs).predict(x[held_out], verbose=0).argmax(1)
        print(f"  without {name}: {np.mean(guesses[held_out] == y[held_out]):.1%} on their {held_out.sum()} samples")
    everything = range(len(LABELS))
    print(classification_report(y, guesses, labels=everything, target_names=LABELS, zero_division=0))
    print("Confusion matrix (rows are true, columns are guessed):", LABELS, sep="\n")
    print(confusion_matrix(y, guesses, labels=everything))
    return float(np.mean(guesses == y))


def save(model: tf.keras.Model, accuracy: float | None, people: int, samples: int, path: Path) -> None:
    dense = [layer for layer in model.layers if isinstance(layer, tf.keras.layers.Dense)]
    layers = []
    for layer in dense:
        kernel, bias = layer.get_weights()
        layers.append({
            "units": layer.units,
            "activation": layer.activation.__name__,
            "kernel": kernel.round(5).tolist(),
            "bias": bias.round(5).tolist(),
        })
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({
        "labels": LABELS,
        "unseen_person_accuracy": accuracy,
        "people": people,
        "samples": samples,
        "layers": layers,
    }))


def main() -> None:
    parser = argparse.ArgumentParser(description="Train the gesture classifier.")
    parser.add_argument("--data", type=Path, default=ROOT / "data")
    parser.add_argument("--out", type=Path, default=ROOT.parent / "frontend/public/models/gesture.json")
    parser.add_argument("--epochs", type=int, default=40)
    args = parser.parse_args()

    x, y, people = load(args.data)
    count = len(np.unique(people))
    print(f"{len(x)} samples from {count} people")
    accuracy = evaluate(x, y, people, args.epochs)
    if accuracy is not None:
        print(f"\nAccuracy on unseen people: {accuracy:.1%}")
    save(train(x, y, args.epochs), accuracy, count, len(x), args.out)
    print(f"Saved the model to {args.out}")


if __name__ == "__main__":
    main()

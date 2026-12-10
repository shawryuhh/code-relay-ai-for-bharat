import json
import math
from pathlib import Path

# Find the practice-data folder next to this Python file.
PROJECT_FOLDER = Path(__file__).resolve().parent
DATA_FOLDER = PROJECT_FOLDER / "practice-data"

LABELS = ["practice-open", "practice-fist"]


def distance(point_a, point_b):
    """Calculate the distance between two 2D points."""
    return math.sqrt(
        (point_a[0] - point_b[0]) ** 2
        + (point_a[1] - point_b[1]) ** 2
    )


def recording_to_features(file_path):
    """
    Turn a recording into one set of numbers describing hand shape.

    For each frame, positions are measured relative to the wrist and scaled
    by hand size. We then average those values across the recording.
    """
    with open(file_path, "r", encoding="utf-8") as file:
        recording = json.load(file)

    frame_features = []

    for frame in recording.get("frames", []):
        hands = frame.get("hands", [])

        if not hands:
            continue

        # For this first experiment, use the first detected hand only.
        hand = hands[0]

        if len(hand) != 21:
            continue

        wrist = (hand[0]["x"], hand[0]["y"])
        middle_knuckle = (hand[9]["x"], hand[9]["y"])

        hand_size = distance(wrist, middle_knuckle)

        # Avoid dividing by zero if the landmarks are unusual.
        if hand_size < 0.000001:
            continue

        features = []

        for point in hand:
            features.append((point["x"] - wrist[0]) / hand_size)
            features.append((point["y"] - wrist[1]) / hand_size)

        frame_features.append(features)

    if not frame_features:
        raise ValueError(
            f"No usable hand landmarks found in {file_path.name}"
        )

    # Average each landmark value across all usable frames.
    feature_count = len(frame_features[0])

    return [
        sum(frame[index] for frame in frame_features) / len(frame_features)
        for index in range(feature_count)
    ]


def average_vectors(vectors):
    """Find the average feature vector for one class."""
    return [
        sum(vector[index] for vector in vectors) / len(vectors)
        for index in range(len(vectors[0]))
    ]


def vector_distance(vector_a, vector_b):
    """Measure how different two sets of features are."""
    return math.sqrt(
        sum((a - b) ** 2 for a, b in zip(vector_a, vector_b))
    )


def main():
    training = {}
    test_files = []

    for label in LABELS:
        folder = DATA_FOLDER / label

        if not folder.exists():
            raise FileNotFoundError(f"Folder not found: {folder}")

        files = sorted(folder.glob("*.json"))

        if len(files) != 5:
            raise ValueError(
                f"Expected 5 JSON files in {folder}, found {len(files)}."
            )

        # First 4 files: training. Last file: testing.
        training_files = files[:4]
        test_file = files[4]

        training[label] = [
            recording_to_features(file_path)
            for file_path in training_files
        ]

        test_files.append((label, test_file))

        print(f"{label}:")
        print(f"  Training recordings: {len(training_files)}")
        print(f"  Test recording: {test_file.name}")
        print()

    # Build one average hand-shape example for each class.
    class_centers = {
        label: average_vectors(training[label])
        for label in LABELS
    }

    correct = 0

    print("TEST RESULTS")
    print("------------")

    for actual_label, file_path in test_files:
        features = recording_to_features(file_path)

        distances = {
            label: vector_distance(features, center)
            for label, center in class_centers.items()
        }

        prediction = min(distances, key=distances.get)

        if prediction == actual_label:
            correct += 1

        print(f"File: {file_path.name}")
        print(f"Actual: {actual_label}")
        print(f"Predicted: {prediction}")
        print(
            "Distances: "
            + ", ".join(
                f"{label} = {distances[label]:.2f}"
                for label in LABELS
            )
        )
        print()

    print(f"Correct: {correct} out of {len(test_files)}")
    print()
    print(
        "This is a tiny practice experiment, not an ISL recognizer "
        "or a reliable accuracy measurement."
    )


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, json.JSONDecodeError) as error:
        print(f"Could not run the experiment: {error}")
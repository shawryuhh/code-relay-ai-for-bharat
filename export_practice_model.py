import json
from pathlib import Path

from practice_recognizer import (
    DATA_FOLDER,
    LABELS,
    average_vectors,
    recording_to_features,
)


def main():
    centers = {}

    for label in LABELS:
        folder = DATA_FOLDER / label
        files = sorted(folder.glob("*.json"))

        if len(files) != 5:
            raise ValueError(
                f"Expected 5 JSON files in {folder}, found {len(files)}."
            )

        # Use the same four training recordings as the previous experiment.
        training_files = files[:4]

        training_vectors = [
            recording_to_features(file_path)
            for file_path in training_files
        ]

        centers[label] = average_vectors(training_vectors)

        print(f"{label}: trained using {len(training_files)} recordings")
        print(f"  Kept aside for testing: {files[4].name}")

    model = {
        "description": "Experimental hand-shape practice model; not ISL.",
        "features": "mean wrist-relative scaled 2D landmarks",
        "centers": centers,
    }

    # Save inside practice-data, which is already ignored by Git.
    output_path = Path(DATA_FOLDER) / "practice-model.json"

    with output_path.open("w", encoding="utf-8") as output_file:
        json.dump(model, output_file, indent=2)

    print()
    print(f"Saved practice model to: {output_path}")
    print("This model is experimental and trained on one person's data.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, json.JSONDecodeError) as error:
        print(f"Could not export the practice model: {error}")
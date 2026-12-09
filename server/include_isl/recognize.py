import json
import math
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np

from model import predict

TARGET_FPS = 25
MAX_FRAMES = 169
MAX_SECONDS = MAX_FRAMES / TARGET_FPS
LABELS = {index: word for word, index in json.loads(Path(__file__).with_name("labels.json").read_text()).items()}


def sample_frames(path, stats):
    """Select the nearest decoded frame at each 25 Hz instant."""
    cap = cv2.VideoCapture(str(path))
    count = 0
    previous = None
    previous_time = 0
    intervals = []
    try:
        fps = cap.get(cv2.CAP_PROP_FPS)
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            stats['captured_frames'] += 1
            if frame.shape[0] * frame.shape[1] > 1920 * 1080:
                raise ValueError("Video resolution exceeds 1080p")
            timestamp = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000
            if not math.isfinite(timestamp) or timestamp < 0 or (previous is not None and timestamp <= previous_time):
                if not math.isfinite(fps) or fps <= 0:
                    raise ValueError("Video has no usable timing information")
                timestamp = previous_time + 1 / fps if previous is not None else 0
            if previous is None:
                first_time = timestamp
            else:
                if timestamp - first_time >= MAX_SECONDS - 1e-8:
                    raise ValueError("Record one sign within 6.76 seconds")
                intervals.append(timestamp - previous_time)
                midpoint = (previous_time + timestamp) / 2 - first_time
                while count / TARGET_FPS <= midpoint and count < MAX_FRAMES:
                    yield previous
                    count += 1
            previous = frame
            previous_time = timestamp
        if previous is None:
            raise ValueError("Video could not be decoded")
        last_interval = np.median(intervals) if intervals else 1 / TARGET_FPS
        duration = previous_time - first_time + last_interval
        stats['duration_seconds'] = float(duration)
        if duration > MAX_SECONDS + 1e-6:
            raise ValueError("Record one sign within 6.76 seconds")
        for _ in range(count, min(MAX_FRAMES, math.ceil(duration * TARGET_FPS - 1e-8))):
            yield previous
    finally:
        cap.release()


def points(result, width):
    if result is None:
        return np.full((width, 2), np.nan, dtype=np.float32)
    return np.array([(p.x, p.y) for p in result.landmark[:width]], dtype=np.float32)


def recognize(path, weights):
    rows = []
    seen_pose = seen_hands = 0
    stats = {'captured_frames': 0, 'duration_seconds': 0.0}
    with mp.solutions.hands.Hands() as hands, mp.solutions.pose.Pose() as pose:
        for frame in sample_frames(path, stats):
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            tracked_hands = hands.process(rgb).multi_hand_landmarks or []
            body = points(pose.process(rgb).pose_landmarks, 25)
            first, second = (points(hand, 21) for hand in (tracked_hands + [None, None])[:2])
            # Preserve the upstream training convention for a single detected hand.
            if len(tracked_hands) == 1 and np.linalg.norm(body[16] - first[0]) < np.linalg.norm(body[15] - first[0]):
                first, second = second, first
            seen_pose += int(np.isfinite(body).all())
            seen_hands += int(bool(tracked_hands))
            rows.append(np.concatenate((body, first, second)))
    stats.update({'model_frames': len(rows), 'pose_frames': seen_pose, 'hand_frames': seen_hands})
    if not seen_pose or not seen_hands:
        return {"status": "insufficient-tracking", "candidates": [], "diagnostics": stats}
    data = np.stack(rows)
    columns = data.reshape(len(rows), -1)
    for col in columns.T:
        valid = np.flatnonzero(np.isfinite(col))
        col[:] = np.interp(np.arange(len(rows)), valid, col[valid]) if len(valid) else 0
    data *= [1920, 1080]
    probabilities = predict(np.pad(columns, ((0, MAX_FRAMES - len(rows)), (0, 0))), weights)
    return {
        "status": "suggestions",
        "diagnostics": stats,
        "candidates": [{"label": LABELS[i], "score": float(probabilities[i])}
                       for i in np.argsort(probabilities)[-3:][::-1]],
    }

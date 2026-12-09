"""Isolated-word ISL landmark extraction, conservative multi-signal gating, and INCLUDE inference.

Limitations:
- Closed-set 263-word vocabulary (labels.json); cannot translate general ISL sentences.
- Raw softmax scores are NOT calibrated probabilities or accuracy percentages.
- Multi-signal rejection (tracking coverage, normalized hand motion, and raw score
  abstention) reduces false positives on frozen, empty, and many out-of-vocabulary clips,
  but cannot reliably reject every high-motion non-signing gesture. Human review before
  sending remains mandatory.
"""
import json
import math
import os
import time
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np

from model import predict

TARGET_FPS = 25
MAX_FRAMES = 169
MAX_SECONDS = MAX_FRAMES / TARGET_FPS
MAX_PIXELS = 1920 * 1080
LABELS = {
    index: word
    for word, index in json.loads(Path(__file__).with_name("labels.json").read_text()).items()
}


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)))
    except ValueError:
        return default


def _env_float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, str(default)))
    except ValueError:
        return default


# Configurable pipeline & rejection thresholds.
MAX_DIM = max(0, _env_int("INCLUDE_MAX_DIM", 960))
MIN_TRACKING_RATIO = max(0.0, min(1.0, _env_float("INCLUDE_MIN_TRACKING_RATIO", 0.25)))
MIN_TRACKING_FRAMES = max(1, _env_int("INCLUDE_MIN_TRACKING_FRAMES", 5))
MIN_GLOBAL_MOTION = max(0.0, _env_float("INCLUDE_MIN_GLOBAL_MOTION", 0.15))
MIN_FINGER_MOTION = max(0.0, _env_float("INCLUDE_MIN_FINGER_MOTION", 0.25))
MIN_SCORE = max(0.0, min(1.0, _env_float("INCLUDE_MIN_SCORE", 0.65)))
MIN_MARGIN = max(0.0, min(1.0, _env_float("INCLUDE_MIN_MARGIN", 0.0)))


def get_config():
    return {
        "maxDim": MAX_DIM,
        "minTrackingRatio": MIN_TRACKING_RATIO,
        "minTrackingFrames": MIN_TRACKING_FRAMES,
        "minGlobalMotion": MIN_GLOBAL_MOTION,
        "minFingerMotion": MIN_FINGER_MOTION,
        "minScore": MIN_SCORE,
        "minMargin": MIN_MARGIN,
    }


class ValidationError(ValueError):
    """Structured video validation failure with a stable client-safe error code."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def plan_sample_indices(path, stats):
    """Pass 1: validate decodeability, resolution, and duration in O(1) memory before MediaPipe.

    Uses frame-0 full decode plus lightweight cap.grab() for subsequent frames so excessive
    duration (> 6.76s) or resolution (> 1080p) rejects quickly without buffering frames or
    running MediaPipe inference. Robust to missing/non-monotonic WebM timestamps.
    """
    cap = cv2.VideoCapture(str(path))
    plan = []
    count = 0
    captured = 0
    previous_index = None
    previous_time = 0.0
    first_time = 0.0
    intervals = []
    try:
        fps = cap.get(cv2.CAP_PROP_FPS)
        while True:
            if previous_index is None:
                ok, frame = cap.read()
                if not ok or frame is None:
                    break
                if frame.shape[0] * frame.shape[1] > MAX_PIXELS:
                    raise ValidationError("excessive_resolution", "Video resolution exceeds 1080p.")
            else:
                if not cap.grab():
                    break

            frame_index = captured
            captured += 1
            timestamp = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000.0
            if (
                not math.isfinite(timestamp)
                or timestamp < 0
                or (previous_index is not None and timestamp <= previous_time)
            ):
                if not math.isfinite(fps) or fps <= 0:
                    raise ValidationError("missing_timing", "Video has no usable timing information.")
                timestamp = previous_time + 1.0 / fps if previous_index is not None else 0.0

            if previous_index is None:
                first_time = timestamp
            else:
                if timestamp - first_time >= MAX_SECONDS - 1e-8:
                    raise ValidationError("excessive_duration", "Record one sign within 6.76 seconds.")
                intervals.append(timestamp - previous_time)
                midpoint = (previous_time + timestamp) / 2.0 - first_time
                while count / TARGET_FPS <= midpoint and count < MAX_FRAMES:
                    plan.append(previous_index)
                    count += 1

            previous_index = frame_index
            previous_time = timestamp

        if previous_index is None:
            raise ValidationError("invalid_video", "Video could not be decoded.")

        last_interval = float(np.median(intervals)) if intervals else 1.0 / TARGET_FPS
        duration = previous_time - first_time + last_interval
        stats["captured_frames"] = captured
        stats["duration_seconds"] = float(duration)
        if duration > MAX_SECONDS + 1e-6:
            raise ValidationError("excessive_duration", "Record one sign within 6.76 seconds.")

        for _ in range(count, min(MAX_FRAMES, math.ceil(duration * TARGET_FPS - 1e-8))):
            plan.append(previous_index)
    finally:
        cap.release()
    return plan


def _downscale_aspect_preserving(frame, max_dim: int):
    if max_dim <= 0:
        return frame
    height, width = frame.shape[:2]
    longest = max(height, width)
    if longest <= max_dim:
        return frame
    scale = max_dim / longest
    new_w = max(1, int(round(width * scale)))
    new_h = max(1, int(round(height * scale)))
    return cv2.resize(frame, (new_w, new_h), interpolation=cv2.INTER_LINEAR)


def iter_sampled_frames(path, plan, max_dim: int = MAX_DIM):
    """Pass 2: stream only the planned 25 Hz frames in O(1) memory, skipping unneeded frames."""
    if not plan:
        return
    cap = cv2.VideoCapture(str(path))
    plan_pos = 0
    total_plan = len(plan)
    src_index = -1
    try:
        while plan_pos < total_plan:
            target = plan[plan_pos]
            while src_index < target:
                if not cap.grab():
                    raise ValidationError("invalid_video", "Video ended unexpectedly during decoding.")
                src_index += 1
            ok, frame = cap.retrieve()
            if not ok or frame is None:
                raise ValidationError("invalid_video", "Video frame could not be decoded.")
            if frame.shape[0] * frame.shape[1] > MAX_PIXELS:
                raise ValidationError("excessive_resolution", "Video resolution exceeds 1080p.")
            resized = _downscale_aspect_preserving(frame, max_dim)
            while plan_pos < total_plan and plan[plan_pos] == target:
                yield resized
                plan_pos += 1
    finally:
        cap.release()


def sample_frames(path, stats):
    """Backwards-compatible generator returning validated 25 Hz frames."""
    plan = plan_sample_indices(path, stats)
    yield from iter_sampled_frames(path, plan, max_dim=MAX_DIM)


def points(result, width):
    if result is None:
        return np.full((width, 2), np.nan, dtype=np.float32)
    return np.array([(p.x, p.y) for p in result.landmark[:width]], dtype=np.float32)


def _assign_consistent_hand_slots(pose: np.ndarray, hand1: np.ndarray, hand2: np.ndarray):
    """Map detected hands into consistent anatomical left/right slots for motion analysis.

    MediaPipe Hands can swap list order across frames (or drop one hand), which would
    otherwise look like a large synthetic jump between left and right hands on a frozen
    frame. This alignment is used only by compute_hand_motion; model input is unchanged.
    """
    num_frames = pose.shape[0]
    left_slot = np.full((num_frames, 21, 2), np.nan, dtype=np.float32)
    right_slot = np.full((num_frames, 21, 2), np.nan, dtype=np.float32)

    for idx in range(num_frames):
        h1_ok = bool(np.isfinite(hand1[idx]).all())
        h2_ok = bool(np.isfinite(hand2[idx]).all())
        if not h1_ok and not h2_ok:
            continue

        # MediaPipe Pose landmarks: 11/12 shoulders, 15/16 wrists
        lw = pose[idx, 15] if np.isfinite(pose[idx, 15]).all() else pose[idx, 11]
        rw = pose[idx, 16] if np.isfinite(pose[idx, 16]).all() else pose[idx, 12]
        anchors_ok = bool(np.isfinite(lw).all() and np.isfinite(rw).all())

        if h1_ok and h2_ok:
            w1, w2 = hand1[idx, 0], hand2[idx, 0]
            if anchors_ok:
                cost_direct = float(np.linalg.norm(w1 - lw) + np.linalg.norm(w2 - rw))
                cost_swap = float(np.linalg.norm(w1 - rw) + np.linalg.norm(w2 - lw))
                if cost_direct <= cost_swap:
                    left_slot[idx] = hand1[idx]
                    right_slot[idx] = hand2[idx]
                else:
                    left_slot[idx] = hand2[idx]
                    right_slot[idx] = hand1[idx]
            else:
                if w1[0] <= w2[0]:
                    right_slot[idx] = hand1[idx]
                    left_slot[idx] = hand2[idx]
                else:
                    left_slot[idx] = hand1[idx]
                    right_slot[idx] = hand2[idx]
        else:
            h = hand1[idx] if h1_ok else hand2[idx]
            w = h[0]
            if anchors_ok:
                if float(np.linalg.norm(w - lw)) <= float(np.linalg.norm(w - rw)):
                    left_slot[idx] = h
                else:
                    right_slot[idx] = h
            else:
                if w[0] < 0.5:
                    right_slot[idx] = h
                else:
                    left_slot[idx] = h

    return left_slot, right_slot


def compute_hand_motion(rows_array: np.ndarray):
    """Measure normalized hand motion across tracked frames.

    Computes two complementary signals so small-movement / finger-articulation signs pass
    while frozen frames and MediaPipe jitter/slot-swaps are rejected:
    - global_motion: max across 21 landmarks of (95th - 5th percentile excursion) / median shoulder width.
    - finger_motion: max across 21 landmarks of wrist-relative (95th - 5th percentile excursion) / hand size.
    """
    pose = rows_array[:, :25, :]
    hand1 = rows_array[:, 25:46, :]
    hand2 = rows_array[:, 46:67, :]

    left_shoulder = pose[:, 11, :]
    right_shoulder = pose[:, 12, :]
    valid_shoulders = np.isfinite(left_shoulder).all(axis=1) & np.isfinite(right_shoulder).all(axis=1)
    if np.any(valid_shoulders):
        widths = np.linalg.norm(left_shoulder[valid_shoulders] - right_shoulder[valid_shoulders], axis=1)
        body_scale = float(np.median(widths))
        if not math.isfinite(body_scale) or body_scale < 0.05:
            body_scale = 0.25
    else:
        body_scale = 0.25

    left_slot, right_slot = _assign_consistent_hand_slots(pose, hand1, hand2)
    global_excursions = []
    finger_excursions = []
    for hand in (left_slot, right_slot):
        valid = np.isfinite(hand).all(axis=(1, 2))
        indices = np.flatnonzero(valid)
        if len(indices) < 2:
            continue
        pts = hand[indices]
        spread = np.linalg.norm(
            np.percentile(pts, 95, axis=0) - np.percentile(pts, 5, axis=0),
            axis=1,
        ) / body_scale
        global_excursions.append(float(np.max(spread)))

        wrist = pts[:, 0:1, :]
        middle_mcp = pts[:, 9:10, :]
        hand_size = np.maximum(np.linalg.norm(middle_mcp - wrist, axis=2, keepdims=True), 1e-4)
        relative = (pts - wrist) / hand_size
        rel_spread = np.linalg.norm(
            np.percentile(relative, 95, axis=0) - np.percentile(relative, 5, axis=0),
            axis=1,
        )
        finger_excursions.append(float(np.max(rel_spread)))

    return {
        "global_motion": round(max(global_excursions, default=0.0), 4),
        "finger_motion": round(max(finger_excursions, default=0.0), 4),
    }


def recognize(path, weights):
    t_total0 = time.perf_counter()
    stats = {"captured_frames": 0, "duration_seconds": 0.0, "max_dim": MAX_DIM}

    # Pass 1: fast pre-validation before loading MediaPipe graphs
    t_val0 = time.perf_counter()
    plan = plan_sample_indices(path, stats)
    t_val = time.perf_counter() - t_val0

    # Per-request MediaPipe graphs eliminate cross-recording tracking contamination (~50ms init)
    t_init0 = time.perf_counter()
    hands = mp.solutions.hands.Hands()
    pose = mp.solutions.pose.Pose()
    t_init = time.perf_counter() - t_init0

    rows = []
    seen_pose = 0
    seen_hands = 0
    tracked_frames = 0
    t_ext0 = time.perf_counter()
    try:
        for frame in iter_sampled_frames(path, plan, max_dim=MAX_DIM):
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            tracked_hands = hands.process(rgb).multi_hand_landmarks or []
            body = points(pose.process(rgb).pose_landmarks, 25)
            first, second = (points(hand, 21) for hand in (tracked_hands + [None, None])[:2])
            # Preserve the upstream training convention for a single detected hand.
            if (
                len(tracked_hands) == 1
                and np.linalg.norm(body[16] - first[0]) < np.linalg.norm(body[15] - first[0])
            ):
                first, second = second, first
            has_pose = bool(np.isfinite(body).all())
            has_hand = bool(tracked_hands)
            seen_pose += int(has_pose)
            seen_hands += int(has_hand)
            tracked_frames += int(has_pose and has_hand)
            rows.append(np.concatenate((body, first, second)))
    finally:
        hands.close()
        pose.close()
    t_ext = time.perf_counter() - t_ext0

    model_frames = len(rows)
    tracking_coverage = round(tracked_frames / max(1, model_frames), 4)
    stats.update(
        {
            "model_frames": model_frames,
            "pose_frames": seen_pose,
            "hand_frames": seen_hands,
            "tracked_frames": tracked_frames,
            "tracking_coverage": tracking_coverage,
        }
    )

    def finish(status, candidates=None, t_infer=0.0):
        stats["timings_ms"] = {
            "decode_validate": round(t_val * 1000, 1),
            "mediapipe_init": round(t_init * 1000, 1),
            "mediapipe_extract": round(t_ext * 1000, 1),
            "model_infer": round(t_infer * 1000, 1),
            "total": round((time.perf_counter() - t_total0) * 1000, 1),
        }
        return {
            "status": status,
            "candidates": candidates or [],
            "diagnostics": stats,
        }

    # Gate A: tracking coverage (pose + >= 1 hand together on enough frames)
    if tracked_frames < MIN_TRACKING_FRAMES or tracking_coverage < MIN_TRACKING_RATIO:
        return finish("insufficient-tracking")

    rows_array = np.stack(rows)

    # Gate B: normalized hand landmark motion (body-scale global OR wrist-relative finger articulation)
    motion = compute_hand_motion(rows_array)
    stats.update(motion)
    if motion["global_motion"] < MIN_GLOBAL_MOTION and motion["finger_motion"] < MIN_FINGER_MOTION:
        return finish("insufficient-motion")

    # Upstream interpolation, [1920, 1080] scaling, zero-padding to 169 frames, and CPU Transformer inference
    t_inf0 = time.perf_counter()
    columns = rows_array.reshape(model_frames, -1)
    for col in columns.T:
        valid = np.flatnonzero(np.isfinite(col))
        col[:] = np.interp(np.arange(model_frames), valid, col[valid]) if len(valid) else 0
    rows_array *= [1920, 1080]
    probabilities = predict(np.pad(columns, ((0, MAX_FRAMES - model_frames), (0, 0))), weights)
    t_inf = time.perf_counter() - t_inf0

    top_indices = np.argsort(probabilities)[-3:][::-1]
    top_candidates = [
        {"label": LABELS[int(i)], "score": float(probabilities[i])}
        for i in top_indices
    ]
    top_score = top_candidates[0]["score"]
    score_margin = top_score - top_candidates[1]["score"] if len(top_candidates) >= 2 else top_score
    stats["top_score"] = round(top_score, 4)
    stats["score_margin"] = round(score_margin, 4)

    # Gate C: conservative raw-score abstention (uncalibrated softmax heuristic, not a confidence probability)
    if top_score < MIN_SCORE or score_margin < MIN_MARGIN:
        return finish("uncertain", t_infer=t_inf)

    return finish("suggestions", candidates=top_candidates, t_infer=t_inf)

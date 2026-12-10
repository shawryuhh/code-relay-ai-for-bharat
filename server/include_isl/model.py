"""CPU inference for the verified AI4Bharat INCLUDE transformer checkpoint."""
import hashlib
import io
import os
import pickle
import zipfile
from collections import OrderedDict
from pathlib import Path

import numpy as np
from scipy.special import erf, softmax

CHECKSUM = "13fc65e0a4c15baff3285b533fc90299a44546f41b548531dfe7494a636b3215"


class TensorMetadata(pickle.Unpickler):
    """Read tensor descriptions without importing objects named by the archive."""
    def find_class(self, module, name):
        allowed = {
            ("torch", "FloatStorage"): "<f4",
            ("torch", "LongStorage"): "<i8",
            ("torch._utils", "_rebuild_tensor_v2"): lambda storage, offset, size, stride, *_: (storage, offset, size, stride),
            ("collections", "OrderedDict"): OrderedDict,
            ("numpy.core.multiarray", "scalar"): lambda *_: None,
            ("numpy", "dtype"): np.dtype,
            ("_codecs", "encode"): lambda value, _: value.encode("latin1"),
        }
        return allowed[module, name]

    def persistent_load(self, description):
        return description


def load_weights():
    path = Path(os.getenv("INCLUDE_CHECKPOINT", Path(__file__).with_name("augs_transformer.pth")))
    with path.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != CHECKSUM:
            raise ValueError("Unexpected INCLUDE checkpoint checksum")
        source.seek(0)
        with zipfile.ZipFile(source) as archive:
            metadata = TensorMetadata(io.BytesIO(archive.read("archive/data.pkl"))).load()
            weights = {}
            for name, (storage, offset, shape, strides) in metadata["model"].items():
                raw = archive.read("archive/data/" + storage[2])
                tensor = np.frombuffer(raw, dtype=storage[1]).reshape(shape)
                if offset or tuple(n // tensor.itemsize for n in tensor.strides) != strides:
                    raise ValueError("Unsupported checkpoint tensor layout")
                weights[name] = tensor
    return weights


def predict(sequence, weights):
    def linear(x, name):
        return x @ weights[name + ".weight"].T + weights[name + ".bias"]

    def normalize(x, name):
        centered = x - x.mean(-1, keepdims=True)
        scale = np.sqrt((centered ** 2).mean(-1, keepdims=True) + 1e-12)
        return centered / scale * weights[name + ".weight"] + weights[name + ".bias"]

    length = len(sequence)
    x = linear(sequence, "l1") + weights["embedding.position_embeddings.weight"][:length]
    x = normalize(x, "embedding.LayerNorm")
    for index in range(4):
        layer = f"layers.{index}."
        query, key, value = (
            linear(x, layer + "attention.self." + kind).reshape(length, 8, 64).transpose(1, 0, 2)
            for kind in ("query", "key", "value")
        )
        context = softmax(query @ key.transpose(0, 2, 1) / 8, axis=-1) @ value
        context = context.transpose(1, 0, 2).reshape(length, 512)
        x = normalize(x + linear(context, layer + "attention.output.dense"), layer + "attention.output.LayerNorm")
        hidden = linear(x, layer + "intermediate.dense")
        hidden = hidden * 0.5 * (1 + erf(hidden / np.sqrt(np.float32(2))))
        x = normalize(x + linear(hidden, layer + "output.dense"), layer + "output.LayerNorm")
    return softmax(linear(x.max(axis=0), "l2"))

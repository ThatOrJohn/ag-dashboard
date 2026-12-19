"""Shared geometry for county observation matching."""
import numpy as np


def inside_ring(px: np.ndarray, py: np.ndarray, rx: np.ndarray, ry: np.ndarray) -> np.ndarray:
    """Even-odd point-in-ring test, vectorized over points."""
    c = np.zeros(px.shape, bool)
    for a, b, a2, b2 in zip(rx, ry, np.roll(rx, -1), np.roll(ry, -1)):
        if b == b2:
            continue
        m = (b > py) != (b2 > py)
        c ^= m & (px < (a2 - a) * (py - b) / (b2 - b) + a)
    return c

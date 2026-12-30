"""Bake the animated station light pools and fixed pier occlusion into an atlas."""

from pathlib import Path

import numpy as np
from PIL import Image

size = 192
x = np.linspace(-24, 24, size)
z = np.linspace(-16, 28, size)
xx, zz = np.meshgrid(x, z)


def linear(hex_colour):
    srgb = np.array([int(hex_colour[i:i + 2], 16) for i in (0, 2, 4)]) / 255
    return np.where(srgb < .04045, srgb / 12.92, ((srgb + .055) / 1.055) ** 2.4)


def irradiance(colour, at, power, radius):
    px, py, pz = at
    dy = py - .085
    square = (xx - px) ** 2 + dy ** 2 + (zz - pz) ** 2
    cutoff = np.maximum(0, 1 - (square / radius ** 2) ** 2) ** 2
    amount = power * cutoff * dy / (square * np.sqrt(square))
    return amount[..., None] * linear(colour)


def bake(focus, pull):
    def mix(a, b):
        return a + (b - a) * pull

    light = (
        irradiance("a4e397", (10.56, 3.2, 4.60), 12 + focus * 51, 13)
        + irradiance("f5f0dc", (10.5, 3.65, 9.5), 30 + focus * 60, 14)
        + irradiance("eeefce", (mix(1.5, -4.8), mix(3.2, 3.95), mix(3.2, 3.8)), mix(11, 23), mix(7, 10))
        + irradiance("9ce98b", (9.4, 3.6, 3.8), 10, 8)
        + irradiance("f6f2e3", (8.9, 1.9, 12.5), mix(13, 9), 7)
    )
    ao = np.ones_like(xx)
    for px, pz in [(-10.45, 3.62), (10.45, 3.62), (-10.45, -3.61), (-.35, -3.61), (10.45, -3.61)]:
        ao -= .12 * np.exp(-((xx - px) ** 2 + (zz - pz) ** 2) / .62 ** 2)
    rgb = np.sqrt(np.clip(light / 16, 0, 1))
    return np.round(np.dstack((rgb, ao)) * 255).astype(np.uint8)


atlas = np.concatenate([bake(.34, 0), bake(.85, 0), bake(.43, 1)], axis=1)
media = Path(__file__).resolve().parents[2] / "public/media/station-world"
Image.fromarray(atlas).save(media / "pavement-lighting.png", optimize=True)

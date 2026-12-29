# Northwood — asset credits

The models and maps used here were supplied by the project owner in the asset archive.
No game assets from DiRT Rally 2.0 are included.

## Trees — LOLIPOP, Sketchfab

- [Pine Trees Pack Lowpoly Game Ready LODs](https://sketchfab.com/3d-models/pine-trees-pack-lowpoly-game-ready-lods-e1e9c07b8e2e445c943fec660beefba2) — Creative Commons Attribution 4.0 International.
- [Realistic Fir Trees Pack LODs Gameready](https://sketchfab.com/3d-models/realistic-fir-trees-pack-lods-gameready-f58e8b6d733e4b0586e5b7db847b89e7) — Creative Commons Attribution 4.0 International.

License: https://creativecommons.org/licenses/by/4.0/
Modifications: selected five original trees and four LODs per tree, converted the geometry to indexed interleaved buffers, normalized the LODs around the authored pivot/height, retained UVs, converted/downscaled textures to WebP and retained alpha cutouts.

## Ground, stones and ferns — Poly Haven (CC0)

- https://polyhaven.com/a/gravel_road
- https://polyhaven.com/a/muddy_tracks
- https://polyhaven.com/a/forrest_ground_03
- https://polyhaven.com/a/rocks_ground_08
- https://polyhaven.com/a/rock_moss_set_01
- https://polyhaven.com/a/fern_02

License: https://polyhaven.com/license
Modifications: resized and packed PBR data textures, simplified rock/fern geometry for real-time rendering, preserved UVs and vertex normals. Generated two rock detail profiles. Procedural layout, original road geometry and material blend implemented for this project.

Existing assets and their credits remain unchanged.

## Northwood v3.2 relief
The four height channels in terrain_height.webp and terrain_height_mobile.webp
come from the original supplied Poly Haven displacement PNGs in the
gravel_road_2k, muddy_tracks_2k, forrest_ground_03_2k and rocks_ground_08_2k
archives (CC0). Converted linearly, resized and packed losslessly; see
tools/prepare-forest-relief.py. No generated forest-floor color map is loaded.
The small roadside stones use the already supplied rock_moss_set_01 geometry
and texture. Density, placement and blend masks are procedural; the surface
color, normal, roughness and height textures are asset-derived.

## Northwood v3.3 — new material palette (Poly Haven CC0)

The seven new terrain layers are derived from the owner-provided 2K Blender ZIPs:
- https://polyhaven.com/a/gravel_ground_01
- https://polyhaven.com/a/dry_mud_field_001
- https://polyhaven.com/a/forrest_ground_01
- https://polyhaven.com/a/forest_leaves_02
- https://polyhaven.com/a/roots
- https://polyhaven.com/a/grass_path_3
- https://polyhaven.com/a/mossy_rock

Original diffuse, OpenGL normal, roughness and displacement maps are used.
Color is WebP 2048² / 1024²; linear R/G normal, roughness and height are
packed losslessly in 1024² / 512² maps. Gravel Ground 01's normal map is
transfer-decoded (source neutral R/G near .735), preserving its tangent information.
No AO map was present in the new ZIPs; none was invented. The blend masks and
placement are procedural, not the underlying material images.
See tools/prepare-northwood-layers.py and tools/prepare-forest-exr.py.
The resupplied Forest Ground 03 and fern/bark files duplicate sources already
in the game. The high-poly Pine Roots model is not included in this update.

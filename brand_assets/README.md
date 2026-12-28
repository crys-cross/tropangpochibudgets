# Brand assets

Artwork for Tropang Pochi. The app doesn't load anything from this folder. It loads small WebP copies from `public/pochi/`.

**Status:** in use since 0.2.0. After changing a picture here, run `node brand_assets/source/optimize.mjs` to remake the copies. It also dims the meadow for dusk.

| File | What it is |
|---|---|
| `pochi-mascot.png` | Pochi standing, 1024×1024, plus `-blink`, `-happy` and `-worried` |
| `pochi-sit.png` | Pochi sitting, 1024×1024, plus `-blink` |
| `pochi-avatar.png` | Pochi's portrait, 512×512, plus `-blink`, `-happy` and `-worried` |
| `pochi-sheet.png` | Every pose and face on one page, for review |
| `scene/` | Island, moon, clouds, meadow, and the coin, scroll and pay box icons |
| `source/` | Blender scripts. `render.sh all final` renders Pochi, `scene.py` the scene. `optimize.mjs` makes the app's copies |
| `old/` | The pixel Pochi originals |

- Backgrounds are transparent, with no ground shadow.
- Faces of the same pose share one outline, so they can be swapped in place.

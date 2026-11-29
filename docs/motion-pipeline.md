# Motion pipeline: from a prompt or a video to the hero

The hero is now driven by animation clips on a named skeleton. Twelve hand-keyed starter clips ship with the game. Any of them can be replaced by a mocap take: generate or capture a `.bvh`, convert it with `tools/bvh2clip.mjs`, and rebuild.

```
text prompt ──> HY-Motion / MoMask ──┐
video ───────> video2mocap / MocapAnything ──> take.bvh ──> bvh2clip.mjs ──> src/anim/clips/<name>.json ──> game
                                                   (Blender polish, optional)
```

## The skeleton

`src/anim/rig.json` holds the hero's skeleton:

- **Joints:** 19 joints with Mixamo names: Hips, Spine, Chest, Neck, Head, and Left/Right Shoulder, Arm, ForeArm, Hand, UpLeg, Leg and Foot.
- **Rest pose:** a T-pose facing +z.
- **Aliases:** each joint lists the names other skeletons use for it (Mixamo `mixamorig:`, CMU, Daz/Poser `lShldr`/`rThigh`, 3ds Max `Bip01 L Thigh`, SMPL-style `left_hip`).

The converter matches source joints by these names and drops everything else: fingers, toes, eyes, face, twist bones and extra spine links. Retargeting uses world-space rotation deltas from each skeleton's own T-pose, so differences in proportions and joint count don't matter.

## The clips the game uses

| Clip | Used for | Game timing it is stretched to |
|---|---|---|
| `idle`, `run` | standing, moving (blended by speed) | `run` plays at speed / `speed` in the file |
| `kora_1`, `kora_2`, `kora_3` | Kora chain: slash, backhand, overhead chop | windup 0.07 / 0.07 / 0.10 s, cut 0.10–0.12 s |
| `djembe_1`, `djembe_2` | Djembe: turning sweep, two-handed smash | windup 0.30 / 0.34 s, cut 0.14 / 0.16 s |
| `drum_1` | Talking drum: straight thrust | windup 0.06 s, cut 0.09 s |
| `parry` | K: guard up by `contact`, held while K is held | parry window 0.22–0.30 s |
| `dash` | L / Shift tap | 0.22 s |
| `stagger` | taking a hit | 0.4 s |
| `death` | the last hit; holds on the last frame | 1.2 s |

Clips never change the game's timing. Each attack clip has two markers: `contact`, where the blade starts cutting, and `release`, where the cut ends. The animator stretches each segment so that `contact` lands exactly when the game's windup ends and `release` lands when its active frames end. Hit-stop freezes the clip with the game. A slow 0.3 s mocap windup therefore still plays in the Kora stance's 0.07 s.

## 1. Get a take

### From a text prompt

**HY-Motion 1.0** (`Tencent-Hunyuan/HY-Motion-1.0`):
- It follows limb and torso instructions well.
- It needs an NVIDIA GPU with 8 to 24 GB. On a smaller machine, use the 0.46B Lite model or a Kaggle/Colab notebook.
- The `rottenvia/hymotion-local` fork runs on 12 GB and exports Mixamo-named `.bvh`.

**MoMask** (`EricGuo5513/momask-codes`) is lighter, and writes `.bvh` straight from a text file.

Generate 2 to 4 seconds, one move per take, and leave a beat of stillness before and after. Prompts that work for this hero, who holds a single-edged blade in his **right** hand:

| Clip | Prompt |
|---|---|
| `idle` | A person stands relaxed in a ready stance holding a sword low in the right hand, breathing slowly, weight shifting slightly. |
| `run` | A person runs forward at a steady pace holding a sword in the right hand, torso leaning forward. |
| `kora_1` | A person quickly slashes a sword diagonally from upper right to lower left with the right hand, stepping forward with the left foot, then returns to a ready stance. |
| `kora_2` | A person quickly swings a sword backhand from left to right with the right hand, turning the torso, then returns to a ready stance. |
| `kora_3` | A person raises a sword overhead with the right hand and chops straight down, lunging forward, then recovers. |
| `djembe_1` | A person winds the torso far to the right and swings a heavy sword in a wide horizontal arc to the left, feet planted wide, then recovers slowly. |
| `djembe_2` | A person lifts a heavy sword overhead with both hands and smashes it down to the ground, bending the knees deeply, then stands back up. |
| `drum_1` | A person pulls a sword back to the right hip and thrusts it straight forward with a long lunge, then steps back to a ready stance. |
| `parry` | A person quickly raises a sword across the body to block a strike from the front and holds the guard. |
| `dash` | A person crouches and dashes quickly forward, leaning low, arms swept back. |
| `stagger` | A person is hit in the chest and staggers backward, arms flung out, then regains balance. |
| `death` | A person is struck, drops to the knees, and falls backward onto the ground. |

**Animato** (`otdnnc/Animato`) runs on the CPU only. Give it a rigged `.glb` of a Mixamo character and the prompts above, export the result to `.bvh` from Blender, then continue at step 3.

### From video

`freddysae0/video2mocap` and `phongdaot/MocapAnything` turn a phone video into `.bvh`. Film one move per clip, side-on or three-quarter, in fitted clothes. Duels work too: video2mocap separates the two fighters.

## 2. Polish in Blender (optional, recommended for attacks)

Realistic mocap is subtle, and subtle motion turns to mush in 7×9 glyph cells. If you have time, before converting:

- Push the wind-up further back and the follow-through further past.
- Key a hard pose at the top of the wind-up and at the end of the cut, and let it hold for 2 to 3 frames.
- For a parry, key the guard pose flat and still.
- Export as `.bvh` (File → Export → Motion Capture).

The converter also does a quick version of the first two steps by itself (step 3), so this is optional.

## 3. Convert

```
node tools/bvh2clip.mjs take.bvh --name kora_1
node tools/bvh2clip.mjs walk.bvh --name run --loop --run-speed 6
node tools/bvh2clip.mjs lefty.bvh --name kora_2 --mirror
```

What the converter does:

- **Retargets** to the hero's skeleton. It keeps only the 19 joints, scales the hips height by leg length, and drops ground travel (the game moves him).
- **Skips** reference T-pose frames at the start of a take.
- **Faces** the take to +z (`--face <deg>` to override).
- **Exaggerates** arms and torso 1.3× away from their average pose (`--exaggerate 1` to keep the take as recorded). Legs stay as recorded so the feet don't slide.
- **Pose-to-pose:** keeps only the frames where the motion slows (the strong poses) and eases between them, so the move snaps and holds (`--no-poses` for loops, or to keep every frame).
- **Markers:** finds `contact` and `release` from the right hand's fastest stretch. If it picks wrong, set them with `--contact 0.31 --release 0.42` (seconds, in the output clip).
- **Trims and retimes:** `--start/--end` trim the take, `--speed` retimes it, and `--loop` blends the end of a loop into its start.

The clip lands in `src/anim/clips/<name>.json`, replacing the starter clip of the same name.

## 4. Check it, then build

```
npx vite
# open http://localhost:5173/tools/preview/?clip=kora_1&grid=1&view=side
```

The preview shows the hero shaded plainly, without the ASCII pass:
- **Slider:** scrubs the clip.
- **`grid=1`:** lays out six frames side by side.
- **`view`:** picks the camera angle (`front`, `side` or `top`).
- **Header:** shows the markers and where the clip came from.

Then run `npm run build`, or `npm run dev`, and play.

## Starter clips

The twelve starter clips come from `tools/make-starter-clips.mjs`. They are hand-keyed poses with eased in-betweens. To tweak one, edit its poses in that file (angles are explained at the top) and run it again. It skips any clip that a converted mocap take has replaced. Pass `--force` to bring the starters back.

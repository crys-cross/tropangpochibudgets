// Pochi's pictures, made from brand_assets by brand_assets/source/optimize.mjs.
// Each sprite is a stack of same-silhouette frames (idle plus faces); CSS swaps them by opacity.
/* eslint-disable @next/next/no-img-element */

export type Reaction = "idle" | "hop" | "cheer" | "shake" | "none";
/** A face to hold instead of the default idle one. */
export type Face = "happy" | "worried";

type Frame = "blink" | Face;

const SPRITES = {
  mascot: { base: "/pochi/pochi-mascot", frames: ["blink", "happy", "worried"], img: "pochi-mascot" },
  sit: { base: "/pochi/pochi-sit", frames: ["blink"], img: "pochi-mascot" },
  avatar: { base: "/pochi/pochi-avatar", frames: ["blink", "happy", "worried"], img: "pochi-avatar" },
} satisfies Record<string, { base: string; frames: Frame[]; img: string }>;

type SpriteProps = {
  sprite: keyof typeof SPRITES;
  size: number;
  reaction: Reaction;
  beat?: number | string;
  face?: Face;
  alt: string;
  className?: string;
  flip?: boolean;
};

function Sprite({ sprite, size, reaction, beat, face, alt, className, flip }: SpriteProps) {
  const { base, frames, img } = SPRITES[sprite];
  const held = face && (frames as Frame[]).includes(face) ? face : undefined;
  const classes = ["pochi", `pochi--${reaction}`, held && `pochi--face-${held}`, className].filter(Boolean).join(" ");
  return (
    <span className={classes} style={{ width: size, height: size }}>
      <span className="pochi__bob" key={`${reaction}-${beat ?? ""}`}>
        <span className={flip ? "pochi__frames pochi__frames--flip" : "pochi__frames"}>
          <img className={`${img} pochi__frame pochi__frame--base`} src={`${base}.webp`} width={size} height={size} alt={alt} draggable={false} />
          {frames.map((f) => (
            <img
              key={f}
              className={`${img} pochi__frame pochi__frame--${f}`}
              src={`${base}-${f}.webp`}
              width={size}
              height={size}
              alt=""
              aria-hidden="true"
              draggable={false}
            />
          ))}
        </span>
      </span>
    </span>
  );
}

type AvatarProps = {
  size?: 64 | 128;
  reaction?: Reaction;
  /** Change to replay a one-shot reaction. */
  beat?: number | string;
  alt?: string;
  className?: string;
};

export function PochiAvatar({ size = 128, reaction = "idle", beat, alt = "", className }: AvatarProps) {
  return <Sprite sprite="avatar" size={size} reaction={reaction} beat={beat} alt={alt} className={className} />;
}

type MascotProps = {
  size?: 256 | 512;
  /** "sit" is the resting pose for empty states; it only blinks. */
  pose?: "stand" | "sit";
  reaction?: Reaction;
  beat?: number | string;
  face?: Face;
  alt?: string;
  className?: string;
  flip?: boolean;
};

export function PochiMascot({ size = 256, pose = "stand", reaction = "idle", beat, face, alt = "", className, flip }: MascotProps) {
  return (
    <Sprite
      sprite={pose === "sit" ? "sit" : "mascot"}
      size={size}
      reaction={reaction}
      beat={beat}
      face={face}
      alt={alt}
      className={className}
      flip={flip}
    />
  );
}

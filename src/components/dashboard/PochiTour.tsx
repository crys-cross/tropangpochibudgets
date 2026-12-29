"use client";

import { useEffect, useId, useRef, useState } from "react";
import { isReducedMotion } from "@/lib/motion";
import scenes from "@/shared/tour.json";
import { CrossIcon } from "../icons";
import { PochiAvatar, type Reaction } from "../Pochi";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Pochi's portrait. Tapping it offers the tour video, which plays in a popup. */
export function PochiTour({ pochi }: { pochi: { r: Reaction; beat: number } }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="hero__portrait" aria-haspopup="dialog" aria-label="Pochi. Watch a one-minute tour of the app" onClick={() => setOpen(true)}>
        <PochiAvatar size={128} reaction={pochi.r} beat={pochi.beat} />
        <span className="hero__play" aria-hidden="true" />
      </button>
      {open ? <TourDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function TourDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  // Chosen when the tour starts: portrait for phones held upright, landscape otherwise.
  const [shape, setShape] = useState<"portrait" | "landscape" | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(60);
  const [failed, setFailed] = useState(false);
  const id = useId();

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  useEffect(() => {
    // With Animations off, it waits for Play. A blocked autoplay simply stays paused.
    if (shape && !isReducedMotion()) void video.current?.play().catch(() => {});
  }, [shape]);

  function toggle() {
    const v = video.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
  }

  const close = () => ref.current?.close();

  if (!shape) {
    return (
      <dialog ref={ref} className="modal" aria-labelledby={`${id}-title`} onClose={onClose}>
        <div className="dialog-box confirm">
          <h2 id={`${id}-title`} className="confirm__title">
            Want a quick tour?
          </h2>
          <p className="confirm__body">I&apos;ll show you how to request a bill, record a payment, read the tabs and use the filter. It takes one minute and has no sound.</p>
          <div className="confirm__actions">
            <button type="button" className="btn btn--paper btn--sm" onClick={close}>
              <span className="btn__face">Not now</span>
            </button>
            <button
              type="button"
              className="btn btn--gold btn--sm"
              autoFocus
              onClick={() => setShape(window.matchMedia("(orientation: portrait)").matches ? "portrait" : "landscape")}
            >
              <span className="btn__face">Yes, show me</span>
            </button>
          </div>
        </div>
      </dialog>
    );
  }

  return (
    <dialog ref={ref} className={`modal tour tour--${shape}`} aria-label="Pochi's tour" onClose={onClose}>
      <div className="dialog-box tour__box">
        <div className="tour__top">
          <h2 className="tour__title">Pochi&apos;s tour</h2>
          <button type="button" className="btn btn--berry tour__close" aria-label="Close the tour" onClick={close}>
            <span className="btn__face">
              <CrossIcon size={20} />
            </span>
          </button>
        </div>
        {failed ? (
          <p className="notice tour__failed" role="alert">
            The video couldn&apos;t load. You can read the steps below instead.
          </p>
        ) : (
          <>
            <video
              ref={video}
              className="tour__video"
              src={`/pochi/tour-${shape}.mp4`}
              muted
              playsInline
              preload="auto"
              aria-describedby={`${id}-steps`}
              onClick={toggle}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => setLength(e.currentTarget.duration)}
              onError={() => setFailed(true)}
            />
            <div className="tour__controls">
              <button type="button" className="btn btn--gold btn--sm" onClick={toggle} autoFocus>
                <span className="btn__face">{playing ? "Pause" : "Play"}</span>
              </button>
              <input
                type="range"
                className="tour__seek"
                aria-label="Jump to a part of the tour"
                aria-valuetext={`${clock(time)} of ${clock(length)}`}
                min={0}
                max={length}
                step={0.1}
                value={time}
                style={{ "--done": `${(time / length) * 100}%` } as React.CSSProperties}
                onChange={(e) => {
                  const t = Number(e.target.value);
                  setTime(t);
                  if (video.current) video.current.currentTime = t;
                }}
              />
              <span className="tour__time num">
                {clock(time)} / {clock(length)}
              </span>
            </div>
          </>
        )}
        <details className="tour__steps" open={failed}>
          <summary>Read the steps</summary>
          <ol id={`${id}-steps`}>
            {scenes.map((s) => (
              <li key={s.at}>{s.text}</li>
            ))}
          </ol>
        </details>
      </div>
    </dialog>
  );
}

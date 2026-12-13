// Animation preference. Animations are on by default for everyone; a viewer can turn them off
// with the in-app switch (stored per browser). The choice lives on <html data-motion>, set before
// first paint by MOTION_BOOT_SCRIPT, so CSS and JS read the same value.

export type MotionPref = "full" | "reduced";
export const MOTION_KEY = "pochi-motion";

export const MOTION_BOOT_SCRIPT = `(function(){var d=document.documentElement,s=null;try{s=localStorage.getItem(${JSON.stringify(
  MOTION_KEY,
)})}catch(e){}d.dataset.motion=s==="reduced"?"reduced":"full"})()`;

export function isReducedMotion(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.dataset.motion === "reduced";
}

export function setMotionPref(pref: MotionPref) {
  document.documentElement.dataset.motion = pref;
  try {
    localStorage.setItem(MOTION_KEY, pref);
  } catch {
    /* storage unavailable: the choice lasts for this page view */
  }
}

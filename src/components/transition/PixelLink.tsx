"use client";

import Link from "next/link";
import type { ComponentProps, MouseEvent } from "react";
import { useTransitionNav } from "./TransitionProvider";
import type { Variant } from "./variants";

type Props = Omit<ComponentProps<typeof Link>, "href"> & { href: string; variant?: Variant; label?: string };

/** A real link (works without JS, middle-click, open-in-new-tab) that plays Pochi's
 *  page-change routine for ordinary clicks. */
export function PixelLink({ href, variant, label, onClick, children, ...rest }: Props) {
  const { navigate } = useTransitionNav();
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || rest.target) return;
    e.preventDefault();
    navigate(href, { variant, label });
  };
  return (
    <Link href={href} onClick={handle} {...rest}>
      {children}
    </Link>
  );
}

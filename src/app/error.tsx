"use client";

import { PochiMascot } from "@/components/Pochi";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="shell">
      <main className="stage lost" id="main">
        <PochiMascot size={256} reaction="idle" face="worried" />
        <div>
          <h1 className="page-title" data-page-heading tabIndex={-1}>
            This page didn&apos;t load
          </h1>
          <p className="page-intro">The server couldn&apos;t finish this request. Nothing you entered was recorded by this error.</p>
          <button type="button" className="btn btn--gold lost__cta" onClick={reset}>
            <span className="btn__face">Try again</span>
          </button>
        </div>
      </main>
    </div>
  );
}

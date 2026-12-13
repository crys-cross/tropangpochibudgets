import { PochiMascot } from "@/components/Pochi";
import { PixelLink } from "@/components/transition/PixelLink";

export default function NotFound() {
  return (
    <div className="shell">
      <main className="stage lost" id="main">
        <PochiMascot size={256} pose="sit" reaction="idle" flip />
        <div>
          <h1 className="page-title" data-page-heading tabIndex={-1}>
            Nothing here
          </h1>
          <p className="page-intro">This page or request doesn&apos;t exist. It may have been typed wrong.</p>
          <PixelLink href="/" className="btn btn--gold lost__cta" variant="run-right" label="Home">
            <span className="btn__face">Back to dashboard</span>
          </PixelLink>
        </div>
      </main>
    </div>
  );
}

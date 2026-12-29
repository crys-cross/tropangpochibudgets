import { CoinIcon, ArrowLeftIcon } from "./icons";
import { LogoutButton } from "./LogoutButton";
import { MotionToggle } from "./MotionToggle";
import { PixelLink } from "./transition/PixelLink";
import { dashboardUrl } from "@/shared/group-links";

type Props = {
  children: React.ReactNode;
  userName?: string;
  /** Show a "Back to dashboard" link (sub-pages). */
  back?: boolean;
  /** The group that link returns to. */
  groupId?: string;
  showLogout?: boolean;
};

export function AppShell({ children, userName, back, groupId, showLogout = true }: Props) {
  return (
    <div className="shell">
      <header className="hud">
        <div className="hud__inner">
          {back ? (
            <PixelLink href={groupId ? dashboardUrl(groupId) : "/"} className="link hud__back" variant="run-right" label="Home">
              <ArrowLeftIcon size={20} />
              Dashboard
            </PixelLink>
          ) : (
            <span className="hud__brand">
              <CoinIcon size={28} />
              <span>Tropang Pochi</span>
            </span>
          )}
          <div className="hud__right">
            <MotionToggle />
            {userName ? (
              <span className="hud__user">
                <span className="sr-only">Logged in as </span>
                {userName}
              </span>
            ) : null}
            {showLogout ? <LogoutButton /> : null}
          </div>
        </div>
      </header>
      <main className="stage" id="main">
        {children}
      </main>
    </div>
  );
}

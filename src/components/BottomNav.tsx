import { NavLink } from "react-router";

export const NAV_ITEMS = [
  { to: "/", label: "Timeline" },
  { to: "/sites", label: "Sites" },
  { to: "/settings", label: "Settings" },
] as const;

export function NavList() {
  return (
    <ul className="nav-list">
      {NAV_ITEMS.map((item) => (
        <li key={item.to}>
          <NavLink className="nav-link" to={item.to} end={item.to === "/"}>
            {item.label}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

/** Mobile navigation; hidden by CSS above 640px (UI 16). */
export function BottomNav() {
  return (
    <nav className="bottom-nav" aria-label="Primary, mobile">
      <NavList />
    </nav>
  );
}

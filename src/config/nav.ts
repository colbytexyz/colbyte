export const PAGES = {
  "/network": "Path of a request",
  "/status": "Machine status",
  "/providers": "Run a machine",
  "/pools": "Shared pools",
  "/build": "Connect apps",
  "/prices": "Prices",
  "/chat": "Chat",
  "/keys": "API keys",
  "/docs": "Docs",
  "/token": "$COLBYTE",
  "/evidence": "Evidence",
  "/roadmap": "Roadmap",
  "/security": "Security",
  "/privacy": "Privacy",
  "/terms": "Terms",
} as const;
export type Page = keyof typeof PAGES;

export const NAV: { label: string; href: Page; items?: { href: Page; note: string }[] }[] = [
  { label: "Network", href: "/network" },
  {
    label: "Machines",
    href: "/status",
    items: [
      { href: "/status", note: "Which ones answer now" },
      { href: "/providers", note: "What the node app does" },
      { href: "/pools", note: "Planned, not open" },
    ],
  },
  { label: "Apps", href: "/build" },
  { label: "Prices", href: "/prices" },
  { label: "Docs", href: "/docs" },
];

export const FOOTER: { title: string; links: Page[] }[] = [
  { title: "Use it", links: ["/chat", "/keys", "/prices", "/build", "/docs"] },
  { title: "Network", links: ["/network", "/status", "/providers", "/pools", "/token"] },
  { title: "Proof", links: ["/evidence", "/security", "/roadmap"] },
  { title: "Legal", links: ["/terms", "/privacy"] },
];

export const DOCS = [
  { href: "/docs", title: "Start here", group: "Begin" },
  { href: "/docs/quickstart", title: "First request", group: "Begin" },
  { href: "/docs/api", title: "API reference", group: "API" },
  { href: "/docs/errors", title: "Errors", group: "API" },
  { href: "/docs/limits", title: "Limits", group: "API" },
  { href: "/docs/budgets", title: "Budgets and money", group: "Money" },
  { href: "/docs/contract", title: "The contract", group: "Money" },
  { href: "/docs/node", title: "The node app", group: "Machines" },
  { href: "/docs/verify", title: "Check it yourself", group: "Machines" },
] as const;

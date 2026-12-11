export interface Project {
  readonly number: string
  readonly name: string
  readonly url: string
  readonly year: string
}

// Real showcase projects, shown on preview and production alike.
export const projects: ReadonlyArray<Project> = [
  { number: "01", name: "wadadlijerk.com", url: "https://wadadlijerk.com", year: "2020" },
  { number: "02", name: "cinghialefilm.com", url: "https://cinghialefilm.com", year: "2025" },
  { number: "03", name: "abrupt.film", url: "https://abrupt.film", year: "2026" },
  { number: "04", name: "nickhamblenfood.com", url: "https://nickhamblenfood.com", year: "2026" },
  { number: "05", name: "celebs.rip", url: "https://celebs.rip", year: "2026" },
  { number: "06", name: "hashi.sh", url: "https://hashi.sh", year: "2026" }
]

export const sides: ReadonlyArray<{
  readonly side: string
  readonly name: string
  readonly items: ReadonlyArray<string>
}> = [
  {
    side: "A",
    name: "Product & Design",
    items: [
      "Product strategy",
      "UX and UI design",
      "Design systems",
      "Design advisory"
    ]
  },
  {
    side: "A",
    name: "Engineering",
    items: ["Web apps", "iOS and Android apps", "APIs and backends", "Audio engineering"]
  },
  {
    side: "B",
    name: "Commerce",
    items: [
      "Storefront operations",
      "Conversion optimization",
      "Inventory and fulfillment integrations"
    ]
  },
  {
    side: "B",
    name: "Ongoing",
    items: ["Retainers", "Maintenance", "Launch support", "Tour & Party DJ"]
  }
]

export const contactEmail = "j@sndsys.co"

// Tools and software the studio works with, in the order given by the user.
export const stack: ReadonlyArray<string> = [
  "SwiftUI",
  "React Native",
  "Expo",
  "Effect",
  "TypeScript",
  "Tailwind CSS",
  "Next.js",
  "Resend",
  "Vercel",
  "T3 Code",
  "Grok",
  "Claude Code",
  "Codex",
  "Shopify",
  "Hermes",
  "Serato DJ",
  "Ableton Live",
  "Logic Pro",
  "Framer"
]

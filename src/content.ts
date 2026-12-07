// Placeholder work is dummy copy, shown only on preview and local builds.
import { showPlaceholders } from "./env.ts"

export interface Project {
  readonly slug: string
  readonly number: string
  readonly title: string
  readonly kind: string
  readonly year: string
  readonly stack: string
  readonly timeline: string
  readonly outcome: string
}

const placeholderProjects: ReadonlyArray<Project> = [
  {
    slug: "placeholder-one",
    number: "01",
    title: "Placeholder project one",
    kind: "Web app",
    year: "2026",
    stack: "TypeScript, Effect",
    timeline: "8 weeks",
    outcome: "Placeholder outcome."
  },
  {
    slug: "placeholder-two",
    number: "02",
    title: "Placeholder project two",
    kind: "Storefront",
    year: "2026",
    stack: "Shopify, TypeScript",
    timeline: "6 weeks",
    outcome: "Placeholder outcome."
  },
  {
    slug: "placeholder-three",
    number: "03",
    title: "Placeholder project three",
    kind: "iOS and Android app",
    year: "2025",
    stack: "TypeScript, Expo",
    timeline: "12 weeks",
    outcome: "Placeholder outcome."
  }
]

export const projects: ReadonlyArray<Project> = showPlaceholders
  ? placeholderProjects
  : []

export const findProject = (slug: string) =>
  projects.find((project) => project.slug === slug)

export const sides: ReadonlyArray<{
  readonly side: string
  readonly name: string
  readonly items: ReadonlyArray<string>
}> = [
  {
    side: "A",
    name: "Product & design",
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
    items: ["Web apps", "iOS and Android apps", "APIs and backends"]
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
    items: ["Retainers", "Maintenance", "Launch support"]
  }
]

export const contactEmail = "j@soundsys.co"

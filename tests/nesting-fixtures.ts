import type { CollectionConfig, Field } from "payload";
import { slugField } from "../src/exports/index.js";
import type { SlugifyFunction } from "../src/types.js";

export type Level = { kind: "group" | "tab"; localized: boolean };

// Every combination of named groups and named tabs in which the slug is localized only through
// an ancestor, at one to three levels of nesting.
export const nestingMatrix: Array<[string, Level[]]> = [
  ["group", [{ kind: "group", localized: true }]],
  ["tab", [{ kind: "tab", localized: true }]],
  [
    "group>group",
    [
      { kind: "group", localized: true },
      { kind: "group", localized: false },
    ],
  ],
  [
    "group>tab",
    [
      { kind: "group", localized: true },
      { kind: "tab", localized: false },
    ],
  ],
  [
    "tab>group",
    [
      { kind: "tab", localized: true },
      { kind: "group", localized: false },
    ],
  ],
  [
    "tab>tab",
    [
      { kind: "tab", localized: true },
      { kind: "tab", localized: false },
    ],
  ],
  [
    "plain group>localized group",
    [
      { kind: "group", localized: false },
      { kind: "group", localized: true },
    ],
  ],
  [
    "plain tab>localized tab",
    [
      { kind: "tab", localized: false },
      { kind: "tab", localized: true },
    ],
  ],
  [
    "plain>localized>plain",
    [
      { kind: "group", localized: false },
      { kind: "tab", localized: true },
      { kind: "group", localized: false },
    ],
  ],
  [
    "localized>plain>plain",
    [
      { kind: "group", localized: true },
      { kind: "group", localized: false },
      { kind: "tab", localized: false },
    ],
  ],
];

export const levelNames = (levels: Level[]) => levels.map((_, index) => `l${index}`);

export const nestedCollection = (slug: string, levels: Level[], slugify?: SlugifyFunction) => {
  const names = levelNames(levels);
  let fields: Field[] = [
    { name: "title", type: "text" },
    slugField({ source: `${names.join(".")}.title`, modeToggle: true, slugify }),
  ];
  for (let level = levels.length - 1; level >= 0; level -= 1) {
    const { kind, localized } = levels[level] as Level;
    const name = names[level] as string;
    fields = [
      kind === "group"
        ? { name, type: "group", localized, fields }
        : { type: "tabs", tabs: [{ name, localized, fields }] },
    ];
  }
  return { slug, versions: { drafts: true }, fields } as CollectionConfig;
};

export const nestedData = (levels: Level[], title?: string) =>
  levelNames(levels)
    .reverse()
    .reduce<Record<string, unknown>>((inner, name) => ({ [name]: inner }), { title });

export const nestedSlug = (levels: Level[], doc: Record<string, unknown>) =>
  levelNames(levels).reduce<unknown>(
    (node, name) => (node as Record<string, unknown> | undefined)?.[name],
    doc,
  ) as { slug?: string } | undefined;

import { generateSlug, slugField } from "@klnap/payload-slug";
import type { CollectionConfig } from "payload";

export const Articles: CollectionConfig = {
  slug: "articles",
  admin: { useAsTitle: "title", defaultColumns: ["title", "slug", "_status", "updatedAt"] },
  versions: { drafts: true },
  fields: [
    { name: "title", type: "text", required: true },
    slugField({ source: "title", modeToggle: true }),
    { name: "summary", type: "textarea" },
    { name: "content", type: "richText" },
  ],
};

export const CaseStudies: CollectionConfig = {
  slug: "case-studies",
  admin: { useAsTitle: "slug", defaultColumns: ["hero.title", "slug", "updatedAt"] },
  versions: { drafts: true },
  fields: [
    {
      name: "hero",
      type: "group",
      fields: [
        {
          name: "title",
          type: "text",
          required: true,
          admin: { description: "The slug source is the nested document path hero.title." },
        },
        { name: "subtitle", type: "text" },
      ],
    },
    slugField({ source: "hero.title", modeToggle: true }),
    {
      name: "details",
      type: "group",
      fields: [
        { name: "client", type: "text" },
        { name: "year", type: "number" },
      ],
    },
  ],
};

const asyncLocalizedSlugify = async ({
  valueToSlugify,
  req,
}: {
  valueToSlugify: unknown;
  req: { locale?: string | null };
}) => {
  const source = typeof valueToSlugify === "string" ? valueToSlugify : "";
  if (source.toLowerCase().includes("slow")) {
    await new Promise((resolve) => setTimeout(resolve, 750));
  }
  const locale = req.locale;
  if (locale !== "en" && locale !== "fr") return undefined;
  const normalized = generateSlug(source, { locale });
  if (!normalized) return undefined;
  const prefix = `${locale}-`;
  return normalized.startsWith(prefix) ? normalized : `${prefix}${normalized}`;
};

export const Stories: CollectionConfig = {
  slug: "stories",
  admin: { useAsTitle: "title", defaultColumns: ["title", "slug", "updatedAt"] },
  versions: { drafts: true },
  fields: [
    { name: "title", type: "text", required: true, localized: true },
    slugField({
      source: "title",
      localized: true,
      modeToggle: true,
      slugify: asyncLocalizedSlugify,
    }),
    { name: "summary", type: "textarea", localized: true },
  ],
};

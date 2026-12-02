import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { getPayload } from "payload";
import config from "../src/payload.config";

await mkdir(resolve(process.cwd(), "data"), { recursive: true });
const payload = await getPayload({ config });
try {
  const email = "editor@slug.local";
  const existingUser = await payload.find({
    collection: "users",
    where: { email: { equals: email } },
    limit: 1,
    overrideAccess: true,
  });
  if (!existingUser.docs.length) {
    const password = process.env.PLAYGROUND_ADMIN_PASSWORD;
    if (!password)
      throw new Error("PLAYGROUND_ADMIN_PASSWORD must be set in the local environment.");
    await payload.create({
      collection: "users",
      overrideAccess: true,
      data: { email, password, role: "admin" },
    });
    console.info("Created local editor account; its password is in the ignored .env file.");
  }

  const article = await payload.find({
    collection: "articles",
    where: { slug: { equals: "a-first-article" } },
    limit: 1,
    overrideAccess: true,
  });
  if (!article.docs.length)
    await payload.create({
      collection: "articles",
      draft: false,
      overrideAccess: true,
      data: {
        title: "A First Article",
        slug: "",
        slugMode: "auto",
        summary: "The simple title source becomes a stable editable slug.",
        _status: "published",
      },
    });

  const caseStudy = await payload.find({
    collection: "case-studies",
    where: { slug: { equals: "nested-source-case-study" } },
    limit: 1,
    overrideAccess: true,
  });
  if (!caseStudy.docs.length)
    await payload.create({
      collection: "case-studies",
      draft: false,
      overrideAccess: true,
      data: {
        slug: "",
        slugMode: "auto",
        hero: { title: "Nested Source Case Study", subtitle: "The source lives inside a group." },
        details: { client: "Northstar Studio", year: 2026 },
        _status: "published",
      },
    });

  const story = await payload.find({
    collection: "stories",
    where: { slug: { equals: "fr-une-histoire-locale" } },
    locale: "fr",
    fallbackLocale: false,
    limit: 1,
    overrideAccess: true,
  });
  if (!story.docs.length) {
    const created = await payload.create({
      collection: "stories",
      locale: "en",
      draft: false,
      overrideAccess: true,
      data: {
        title: "A Local Story",
        slug: "",
        slugMode: "auto",
        summary: "English and French slugs can follow separate localized titles.",
        _status: "published",
      },
    });
    await payload.update({
      collection: "stories",
      id: created.id,
      locale: "fr",
      draft: false,
      overrideAccess: true,
      data: { title: "Une histoire locale", summary: "The French slug follows the French title." },
    });
  }
  console.info("Synthetic slug examples are ready; existing records were preserved.");
} finally {
  await payload.destroy();
}

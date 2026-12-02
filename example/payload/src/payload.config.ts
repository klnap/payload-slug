import { resolve } from "node:path";
import { slug } from "@klnap/payload-slug";
import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { lexicalEditor } from "@payloadcms/richtext-lexical";
import { buildConfig } from "payload";
import { Articles, CaseStudies, Stories } from "./collections/Articles";
import { Users } from "./collections/Users";
import { localEmailOutbox } from "./email";

const secret = process.env.PAYLOAD_SECRET;
if (!secret) throw new Error("PAYLOAD_SECRET is required for this local Payload instance.");

export default buildConfig({
  secret,
  db: sqliteAdapter({ client: { url: process.env.DATABASE_URL ?? "file:./data/payload.db" } }),
  editor: lexicalEditor(),
  email: localEmailOutbox(),
  admin: {
    user: Users.slug,
    importMap: { baseDir: resolve(process.cwd(), "src/app/(payload)/admin") },
  },
  localization: { locales: ["en", "fr"], defaultLocale: "en", fallback: true },
  collections: [Users, Articles, CaseStudies, Stories],
  plugins: [slug()],
  typescript: { outputFile: resolve(process.cwd(), "src/payload-types.ts") },
});

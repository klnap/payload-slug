import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { EmailAdapter } from "payload";
export const localEmailOutbox = (): EmailAdapter<void> => () => ({
  name: "slug-playground-outbox",
  defaultFromAddress: "admin@slug.local",
  defaultFromName: "Slug Playground",
  async sendEmail(message) {
    const directory = resolve(process.cwd(), "data/email-outbox");
    await mkdir(directory, { recursive: true });
    await writeFile(
      resolve(directory, `${Date.now()}-${randomUUID()}.json`),
      JSON.stringify(message, null, 2),
      { mode: 0o600 },
    );
  },
});

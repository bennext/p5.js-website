#!/usr/bin/env tsx
import path from "node:path";
import fs from "node:fs/promises";
import matter from "gray-matter";

/**
 * update-openprocessing-curation.ts
 *
 * This script is meant to be easy to read for beginners.
 * It does two main things:
 * 1. Reads the example metadata from the website content files.
 * 2. Sends that list of examples to OpenProcessing to update a curation.
 *
 * The website remains the source of truth for examples, and this script
 * simply copies the site example metadata into the OpenProcessing curation.
 *
 * Example usage:
 *   npm run update:openprocessing-curation
 *
 *   OP_API_TOKEN="..." OP_CURATION_ID="87649" DRY_RUN=false \
 *   npm run update:openprocessing-curation
 */

// Where the example content lives in this repo.
const CONTENT_DIR = path.join(process.cwd(), "src", "content", "examples");

// Configuration values pulled from environment variables.
// Use these values when you run the script in CI or locally.
const SITE_BASE = process.env.SITE_BASE || "https://beta.p5js.org";
const OP_BASE = process.env.OP_API_BASE || "https://openprocessing.org/api";
const OP_TOKEN = process.env.OP_API_TOKEN || "";
const OP_CURATION_ID = process.env.OP_CURATION_ID || "";
const DRY_RUN = process.env.DRY_RUN !== "false"; // If not set, do not send real requests.

/**
 * Recursively search the example content directory for description.mdx files.
 * Each example has a `description.mdx` file that contains its metadata.
 */
async function getExampleFiles(dir: string): Promise<string[]> {
  const results: string[] = [];

  async function walk(d: string) {
    const entries = await fs.readdir(d, { withFileTypes: true });
    for (const entry of entries) {
      const filePath = path.join(d, entry.name);
      if (entry.isDirectory()) {
        await walk(filePath); // explore nested folders
      } else if (entry.isFile() && /description\.mdx$/.test(entry.name)) {
        results.push(filePath); // keep only example description files
      }
    }
  }

  await walk(dir);
  return results;
}

/**
 * Convert a file path into the public URL for that example on the site.
 * This assumes the content structure is like:
 * src/content/examples/<lang>/<topic>/<example>/description.mdx
 */
function exampleUrlForFile(filePath: string) {
  const rel = path.relative(path.join(process.cwd(), "src", "content"), filePath);
  const parts = rel.split(path.sep);

  // Example path becomes ["examples", "en", "01_Shapes_And_Color", ... , "description.mdx"]
  if (parts[0] !== "examples") return null;

  const lang = parts[1];
  const slugParts = parts.slice(2, parts.length - 1).map((segment) => segment.replace(/_/g, " "));
  const slug = slugParts.join("/");

  // English examples are at /examples/, other languages are at /<lang>/examples/
  const prefix = lang === "en" ? "/examples" : `/${lang}/examples`;
  return `${SITE_BASE}${prefix}/${slug}/`;
}

/**
 * Read every example file and build a small list of data for OpenProcessing.
 * Each item includes the title, the example URL, and a short description.
 */
async function collectExamples() {
  const files = await getExampleFiles(CONTENT_DIR);
  const examples = [] as Array<{ title: string; url: string; description?: string }>;

  for (const filePath of files) {
    const fileText = await fs.readFile(filePath, "utf8");
    const parsed = matter(fileText);

    const title = parsed.data.title || path.basename(path.dirname(filePath));
    const description = parsed.content.trim().split("\n").slice(0, 4).join(" ");
    const url = exampleUrlForFile(filePath);

    if (!url) continue; // skip files that do not match the expected structure

    examples.push({ title, url, description });
  }

  return examples;
}

/**
 * Send the example list to OpenProcessing.
 * This function only sends data if DRY_RUN is false.
 */
async function postToOpenProcessing(items: Array<{ title: string; url: string; description?: string }>) {
  if (!OP_TOKEN || !OP_CURATION_ID) {
    throw new Error("OP_API_TOKEN and OP_CURATION_ID must be set in environment variables.");
  }

  const endpoint = `${OP_BASE}/curation/${OP_CURATION_ID}/items`;

  console.log(`Posting ${items.length} items to ${endpoint} (dryRun=${DRY_RUN})`);

  if (DRY_RUN) {
    console.log("Dry run payload preview:", JSON.stringify(items.slice(0, 5), null, 2));
    return;
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${OP_TOKEN}`,
    },
    body: JSON.stringify({ items }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`OpenProcessing API returned ${response.status}: ${errorText}`);
  }

  const body = await response.json();
  console.log("OpenProcessing response:", body);
}

/**
 * Main entry point for the script.
 * It gathers examples and then sends them to OpenProcessing.
 */
async function main() {
  try {
    const items = await collectExamples();
    console.log(`Collected ${items.length} examples`);
    await postToOpenProcessing(items);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}

if (require.main === module) main();

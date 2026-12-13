import { createHash } from "node:crypto";
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";

export interface ArchiveChange {
  readonly path: string;
  readonly files: string[];
  readonly fingerprint: string | null;
}

async function entries(path: string) {
  try {
    return await readdir(path, { withFileTypes: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return [];
    throw error;
  }
}

// One unit is a dig's related Markdown files or one session's receipt log.
// Originals are immutable and do not contribute to discovery metadata.
async function inspect(root: string, path: string, previous?: string): Promise<ArchiveChange | null> {
  const dir = join(root, path);
  const session = path.split("/")[1] === "sessions";
  const files = session ? ["calls.jsonl"] :
    (await entries(dir)).filter((file) => file.isFile() && file.name.endsWith(".md")).map((file) => file.name).sort();
  if (!session && !files.includes("dig.md")) return { path, files, fingerprint: null };
  const signature = createHash("sha256").update(root);
  for (const name of files) {
    const stat = await lstat(join(dir, name), { bigint: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!stat?.isFile()) return { path, files, fingerprint: null };
    signature.update(`\0${name}\0${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`);
  }
  const fingerprint = signature.digest("hex");
  return previous === fingerprint ? null : { path, files, fingerprint };
}

export async function archiveChanges(
  root: string,
  previous: Map<string, string>,
  target?: string,
): Promise<ArchiveChange[]> {
  const paths: string[] = [];
  if (target) {
    paths.push(target);
  } else {
    for (const project of await entries(root)) {
      if (!project.isDirectory()) continue;
      for (const section of ["digs", "sessions"]) {
        const dir = join(root, project.name, section);
        const stat = await lstat(dir).catch((error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT") return null;
          throw error;
        });
        if (!stat?.isDirectory()) continue;
        for (const child of await entries(dir)) {
          if (child.isDirectory()) paths.push(`${project.name}/${section}/${child.name}`);
        }
      }
    }
  }

  const changes: ArchiveChange[] = [];
  // Bound open directory handles even on a cold scan of a large archive.
  for (let i = 0; i < paths.length; i += 32) {
    const batch = paths.slice(i, i + 32);
    const rows = await Promise.all(batch.map((path) => inspect(root, path, previous.get(path))));
    for (const row of rows) {
      if (row && (row.fingerprint || previous.has(row.path))) changes.push(row);
    }
    for (const path of batch) previous.delete(path);
  }
  for (const path of previous.keys()) changes.push({ path, files: [], fingerprint: null });
  return changes;
}

import { randomUUID } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";

export async function ensurePrivateDirectory(path: string): Promise<void> {
  await mkdir(path, { recursive: true, mode: 0o700 });
  const info = await lstat(path);
  if (
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    (process.getuid && info.uid !== process.getuid())
  )
    throw new Error(
      "Companion profile must use private directories owned by the current user",
    );
  await chmod(path, 0o700);
}

// This profile belongs to the companion. Never traverse a linked account/config
// path or overwrite a shared hard link when preparing its restricted settings.
export async function prepareRuntimeProfile(
  profile: string,
  configuration: string,
) {
  await ensurePrivateDirectory(profile);
  const workspace = join(profile, "workspace");
  const codexHome = join(profile, "codex");
  await ensurePrivateDirectory(workspace);
  await ensurePrivateDirectory(codexHome);
  const configPath = join(codexHome, "config.toml");
  try {
    const info = await lstat(configPath);
    if (
      !info.isFile() ||
      info.isSymbolicLink() ||
      info.nlink !== 1 ||
      (process.getuid && info.uid !== process.getuid())
    )
      throw new Error(
        "Companion configuration must be an unlinked private file",
      );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const temporary = join(codexHome, `config.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, configuration, { flag: "wx", mode: 0o600 });
    await rename(temporary, configPath);
  } finally {
    await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
  return { workspace, codexHome };
}

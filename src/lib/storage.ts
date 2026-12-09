import fs from "node:fs/promises";
import path from "node:path";
import { getServerEnv } from "./env";
import { sha256Hex } from "./crypto";

export interface StoredObject {
  storageKey: string;
  contentHash: string;
  byteLength: number;
}

export interface ObjectStorage {
  putObject(keyPrefix: string, filename: string, content: Buffer): Promise<StoredObject>;
  getObject(storageKey: string): Promise<Buffer>;
}

function sanitizeKeySegment(segment: string): string {
  return segment.replace(/[^a-zA-Z0-9._-]/g, "_");
}

export class LocalPrivateObjectStorage implements ObjectStorage {
  private readonly rootDir: string;

  constructor(rootDir?: string) {
    this.rootDir = path.resolve(rootDir ?? getServerEnv().PRIVATE_STORAGE_DIR);
  }

  async putObject(
    keyPrefix: string,
    filename: string,
    content: Buffer,
  ): Promise<StoredObject> {
    const contentHash = sha256Hex(content);
    const safePrefix = keyPrefix
      .split("/")
      .filter(Boolean)
      .map(sanitizeKeySegment)
      .join("/");
    const safeFilename = sanitizeKeySegment(filename);
    const storageKey = path.posix.join(safePrefix, `${contentHash.slice(0, 16)}-${safeFilename}`);
    const fullPath = path.resolve(this.rootDir, storageKey);

    if (!fullPath.startsWith(this.rootDir + path.sep)) {
      throw new Error("Invalid storage path traversal detected");
    }

    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content);

    return {
      storageKey,
      contentHash,
      byteLength: content.byteLength,
    };
  }

  async getObject(storageKey: string): Promise<Buffer> {
    const fullPath = path.resolve(this.rootDir, storageKey);
    if (!fullPath.startsWith(this.rootDir + path.sep)) {
      throw new Error("Invalid storage path traversal detected");
    }
    return fs.readFile(fullPath);
  }
}

export const privateStorage: ObjectStorage = new LocalPrivateObjectStorage();

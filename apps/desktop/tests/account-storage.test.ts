import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { createAccountStorage } from "../src/main/account-storage";

describe("account credential storage", () => {
	it("persists encrypted bytes atomically and serializes deletion after pending writes", async () => {
		const directory = await mkdtemp(join(tmpdir(), "copyfast-account-test-"));
		try {
			const path = join(directory, "session.enc");
			const storage = createAccountStorage(path, {
				isEncryptionAvailable: () => true,
				encryptString: (value) => Buffer.from(value).reverse(),
				decryptString: (value) => Buffer.from(value).reverse().toString(),
			});
			await storage.write("sensitive-token");
			expect(await readFile(path, "utf8")).not.toContain("sensitive-token");
			expect(await storage.read()).toBe("sensitive-token");
			await Promise.all([
				storage.write("first"),
				storage.write("second"),
				storage.write(null),
			]);
			expect(await storage.read()).toBeNull();
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});
	it("refuses unavailable or plaintext encryption backends", async () => {
		for (const available of [true, false]) {
			const storage = createAccountStorage("/unused", {
				isEncryptionAvailable: () => available,
				getSelectedStorageBackend: () => "basic_text",
				encryptString: (value) => Buffer.from(value),
				decryptString: (value) => value.toString(),
			});
			await expect(storage.write("sensitive-token")).rejects.toThrow("安全存储");
		}
	});
});

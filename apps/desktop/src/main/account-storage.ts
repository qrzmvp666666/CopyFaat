import { readFile, rename, rm, writeFile } from "node:fs/promises";

interface SecureStorage {
	isEncryptionAvailable(): boolean;
	getSelectedStorageBackend?(): string;
	encryptString(value: string): Buffer;
	decryptString(value: Buffer): string;
}

export function createAccountStorage(path: string, secureStorage: SecureStorage) {
	function requireEncryption() {
		if (
			!secureStorage.isEncryptionAvailable() ||
			secureStorage.getSelectedStorageBackend?.() === "basic_text"
		) {
			throw new Error("系统安全存储不可用。");
		}
	}
	let writes: Promise<void> = Promise.resolve();
	async function write(value: string | null) {
		if (value === null) {
			await rm(path, { force: true });
			return;
		}
		requireEncryption();
		const encrypted = secureStorage.encryptString(value);
		const temporary = `${path}.tmp`;
		await writeFile(temporary, encrypted, { mode: 0o600 });
		await rename(temporary, path);
	}
	return {
		verify() {
			requireEncryption();
		},
		async read() {
			requireEncryption();
			try {
				return secureStorage.decryptString(await readFile(path));
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
				throw error;
			}
		},
		write(value: string | null) {
			const next = writes.catch(() => undefined).then(() => write(value));
			writes = next;
			return next;
		},
	};
}

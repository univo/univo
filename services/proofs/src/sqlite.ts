import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { AdapterError, defineAdapter } from "univo/metadata/adapters";

import { chainId } from "./rpc.ts";
import { normalizePath } from "./helpers.ts";

export const databases = new Map<number, DatabaseSync>();

export function initialize(chain: number): DatabaseSync {
	const existing = databases.get(chain);

	if (existing) {
		return existing;
	}

	mkdirSync("./data", { recursive: true });
	const db = new DatabaseSync(join("./data", `${chain}.sqlite`));

	try {
		db.exec(`
			PRAGMA journal_mode = WAL;
			PRAGMA busy_timeout = 5000;
			PRAGMA synchronous = NORMAL;
			CREATE TABLE IF NOT EXISTS blocks (
				number INTEGER PRIMARY KEY CHECK (number >= 0 AND number < 4294967296),
				hash BLOB NOT NULL CHECK (length(hash) = 32)
			);
			CREATE TABLE IF NOT EXISTS merkle_nodes (
				level INTEGER NOT NULL CHECK (level BETWEEN 1 AND 32),
				position INTEGER NOT NULL CHECK (position >= 0),
				hash BLOB NOT NULL CHECK (length(hash) = 32),
				PRIMARY KEY (level, position)
			) WITHOUT ROWID;
			CREATE TABLE IF NOT EXISTS univo_metadata (
				key TEXT PRIMARY KEY COLLATE BINARY,
				body BLOB NOT NULL,
				etag TEXT NOT NULL
			) WITHOUT ROWID;
		`);

		databases.set(chain, db);

		return db;
	} catch (error) {
		db.close();
		throw error;
	}
}

export const sqlite = defineAdapter({
	id: "sqlite",

	async get(path) {
		const client = databases.get(chainId)!;

		const row = client.prepare("SELECT body, etag FROM univo_metadata WHERE key = ?").get(normalizePath(path)) as
			| { body: Uint8Array; etag: string }
			| undefined;

		return row ? { body: Uint8Array.from(row.body).buffer, etag: row.etag } : null;
	},

	async put(path, body, opts) {
		const etag = randomUUID();
		const key = normalizePath(path);
		const client = databases.get(chainId)!;
		const bytes = typeof body === "string" ? new TextEncoder().encode(body) : new Uint8Array(body);

		// A single SQL statement makes each precondition atomic, including across connections.
		const result =
			opts?.ifMatch !== undefined
				? client.prepare("UPDATE univo_metadata SET body = ?, etag = ? WHERE key = ? AND etag = ?").run(bytes, etag, key, opts.ifMatch)
				: opts?.ifNoneMatch === "*"
					? client.prepare("INSERT INTO univo_metadata (key, body, etag) VALUES (?, ?, ?) ON CONFLICT DO NOTHING").run(key, bytes, etag)
					: client
							.prepare(`
							INSERT INTO univo_metadata (key, body, etag) VALUES (?, ?, ?)
							ON CONFLICT (key) DO UPDATE SET body = excluded.body, etag = excluded.etag
						`)
							.run(key, bytes, etag);

		if (result.changes === 0) {
			throw new AdapterError("PreconditionFailed", `Storage precondition failed for path "${key}"`);
		}

		return { etag };
	},

	async delete(paths) {
		const keys = paths.map(normalizePath);
		const client = databases.get(chainId)!;

		for (const key of keys) {
			client.prepare("DELETE FROM univo_metadata WHERE key = ?").run(key);
		}
	},

	async list(opts) {
		const client = databases.get(chainId)!;

		const limit = opts?.limit ?? 1000;

		if (!Number.isSafeInteger(limit) || limit <= 0 || limit >= Number.MAX_SAFE_INTEGER) {
			throw new Error("Storage list limit must be a positive safe integer smaller than Number.MAX_SAFE_INTEGER");
		}

		const prefix = opts?.prefix?.replace(/^\/+/, "") ?? "";

		// substr avoids LIKE's case folding and wildcard interpretation.
		const rows = client
			.prepare(`
				SELECT key FROM univo_metadata
				WHERE substr(key, 1, length(?)) = ? COLLATE BINARY AND key > ? COLLATE BINARY
				ORDER BY key COLLATE BINARY LIMIT ?
			`)
			.all(prefix, prefix, opts?.cursor ?? "", limit + 1) as { key: string }[];

		const keys = rows.slice(0, limit).map((row) => row.key);

		return {
			keys,
			cursor: rows.length > limit ? keys[keys.length - 1] : undefined,
		};
	},
});

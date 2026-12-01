import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import type { Client, Pool, PoolClient } from "pg";

import { AdapterError, defineAdapter } from "../adapters";

type PostgresOptions = {
	client: Pool | Client | PoolClient;
};

function normalizePath(path: string): string {
	const key = path.replace(/^\/+/, "");

	if (key.length === 0) {
		throw new Error("Storage path must not be empty");
	}

	return key;
}

/**
 * Create the table before using the adapter:
 *
 * ```sql
 * CREATE TABLE public.univo_metadata (
 *   key text COLLATE "C" PRIMARY KEY,
 *   body bytea NOT NULL,
 *   etag uuid NOT NULL
 * );
 * ```
 */
function postgres({ client }: PostgresOptions) {
	return defineAdapter({
		id: "postgres",

		async get(path) {
			const key = normalizePath(path);

			const result = await client.query<{ body: Buffer; etag: string }>(
				"SELECT body, etag FROM public.univo_metadata WHERE key = $1", //
				[key],
			);

			const object = result.rows[0];

			if (object === undefined) {
				return null;
			}

			return {
				body: Uint8Array.from(object.body).buffer,
				etag: object.etag,
			};
		},

		async put(path, body, opts) {
			const etag = randomUUID();
			const key = normalizePath(path);
			const bytes = typeof body === "string" ? Buffer.from(body, "utf8") : Buffer.from(body);

			const values: (string | Buffer)[] = [key, bytes, etag];

			let query: string;

			if (opts?.ifMatch !== undefined) {
				// Compare as text so malformed or stale ETags fail the precondition,
				// rather than causing a UUID input error.

				query = `
					UPDATE public.univo_metadata SET body = $2, etag = $3
					WHERE key = $1 AND etag::text = $4
					RETURNING etag
				`;

				values.push(opts.ifMatch);
			} else if (opts?.ifNoneMatch === "*") {
				query = `
					INSERT INTO public.univo_metadata (key, body, etag) VALUES ($1, $2, $3)
					ON CONFLICT (key) DO NOTHING
					RETURNING etag
				`;
			} else {
				query = `
					INSERT INTO public.univo_metadata (key, body, etag) VALUES ($1, $2, $3)
					ON CONFLICT (key) DO UPDATE SET body = EXCLUDED.body, etag = EXCLUDED.etag
					RETURNING etag
				`;
			}

			const result = await client.query<{ etag: string }>(query, values);
			const object = result.rows[0];

			if (object === undefined) {
				throw new AdapterError("PreconditionFailed", `Storage precondition failed for path "${key}"`);
			}

			return {
				etag: object.etag,
			};
		},

		async delete(paths) {
			const keys = paths.map(normalizePath);

			if (keys.length > 0) {
				await client.query("DELETE FROM public.univo_metadata WHERE key = ANY($1::text[])", [keys]);
			}
		},

		async list(opts) {
			const limit = opts?.limit ?? 1000;

			if (!Number.isSafeInteger(limit) || limit <= 0 || limit >= Number.MAX_SAFE_INTEGER) {
				throw new Error("Storage list limit must be a positive safe integer smaller than Number.MAX_SAFE_INTEGER");
			}

			const prefix = opts?.prefix?.replace(/^\/+/, "") ?? "";
			const pattern = `${prefix.replace(/[\\%_]/g, "\\$&")}%`;

			const result = await client.query<{ key: string }>(
				`
					SELECT key FROM public.univo_metadata
					WHERE key LIKE $1 ESCAPE E'\\\\'
						AND ($2::text IS NULL OR key > $2 COLLATE "C")
					ORDER BY key
					LIMIT $3
				`,
				[pattern, opts?.cursor ?? null, limit + 1],
			);

			const keys = result.rows.slice(0, limit).map(({ key }) => key);

			return {
				keys,
				cursor: result.rows.length > limit ? keys[keys.length - 1] : undefined,
			};
		},
	});
}

export { postgres };
export type { PostgresOptions };

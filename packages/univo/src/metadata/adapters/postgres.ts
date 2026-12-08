import type { Client, Pool, PoolClient } from "pg";

import { encoder } from "../../utils";
import { AdapterError, defineAdapter } from "../adapters";

type PostgresClient = Pool | Client | PoolClient;

type PostgresOptions = {
	/**
	 * A client or function that returns a client.
	 *
	 * In Node.js, pass a shared `pg.Pool`. Your application should call
	 * `pool.end()` during application shutdown, not after each request.
	 *
	 * ```ts
	 * import { Pool } from "pg";
	 *
	 * const pool = new Pool({ connectionString: process.env.DATABASE_URL });
	 * const adapter = postgres({ client: pool });
	 * ```
	 *
	 * In Cloudflare Workers with Hyperdrive, pass an async function that creates
	 * and connects a fresh `pg.Client` per operation. Hyperdrive automatically
	 * closes connections when the request invocation ends so calling `client.end()`
	 * is not required.
	 *
	 * ```ts
	 * import { Client } from "pg";
	 * import { env } from "cloudflare:workers";
	 *
	 * const adapter = postgres({
	 *   client: async () => {
	 *     const client = new Client({
	 *       connectionString: env.PG.connectionString,
	 *     });
	 *
	 *     await client.connect();
	 *
	 *     return client;
	 *   },
	 * });
	 * ```
	 */
	client: PostgresClient | (() => PostgresClient | Promise<PostgresClient>);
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
			const db = typeof client === "function" ? await client() : client;
			const key = normalizePath(path);

			const result = await db.query<{ body: Uint8Array; etag: string }>(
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
			const db = typeof client === "function" ? await client() : client;
			const key = normalizePath(path);
			const etag = crypto.randomUUID();
			const bytes = typeof body === "string" ? encoder.encode(body) : new Uint8Array(body);

			const values: (string | Uint8Array)[] = [key, bytes, etag];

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

			const result = await db.query<{ etag: string }>(query, values);
			const object = result.rows[0];

			if (object === undefined) {
				throw new AdapterError("PreconditionFailed", `Storage precondition failed for path "${key}"`);
			}

			return {
				etag: object.etag,
			};
		},

		async delete(paths) {
			const db = typeof client === "function" ? await client() : client;
			const keys = paths.map(normalizePath);

			if (keys.length > 0) {
				await db.query("DELETE FROM public.univo_metadata WHERE key = ANY($1::text[])", [keys]);
			}
		},

		async list(opts) {
			const db = typeof client === "function" ? await client() : client;
			const limit = opts?.limit ?? 1000;

			if (!Number.isSafeInteger(limit) || limit <= 0 || limit >= Number.MAX_SAFE_INTEGER) {
				throw new Error("Storage list limit must be a positive safe integer smaller than Number.MAX_SAFE_INTEGER");
			}

			const prefix = opts?.prefix?.replace(/^\/+/, "") ?? "";
			const pattern = `${prefix.replace(/[\\%_]/g, "\\$&")}%`;

			const result = await db.query<{ key: string }>(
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

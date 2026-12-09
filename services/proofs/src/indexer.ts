import { http } from "univo/proxy";
import { defineStorage } from "univo/metadata";
import { defineEvent, defineIndexer } from "univo";
import { hexToBytes, hexToNumber, numberToHex } from "viem";

import { TREE_DEPTH } from "./helpers.ts";
import { chainId, node } from "./rpc.ts";
import { databases, sqlite } from "./sqlite.ts";

const chain = numberToHex(chainId);

const signingKey = process.env.SIGNING_KEY;

if (!signingKey) {
	throw new Error("SIGNING_KEY is required");
}

const event = defineEvent({
	id: "block-hashes",

	filters: [{ chain: chainId, fromBlock: 0 }],

	handler(block) {
		return [
			{
				hash: block.eth_getBlockByNumber.hash,
				number: hexToNumber(block.eth_getBlockByNumber.number),
			},
		];
	},

	storage: {
		async upsert(blocks) {
			const db = databases.get(chainId)!;

			for (const block of blocks) {
				const hash = hexToBytes(block.hash);

				// Invalidate before replacing data so an interrupted write cannot leave stale nodes.
				for (let level = 1; level <= TREE_DEPTH; level++) {
					db.prepare(`
						DELETE FROM merkle_nodes WHERE level = ? AND position = ?
						AND EXISTS (SELECT 1 FROM blocks WHERE number = ? AND hash != ?)
					`).run(level, Math.floor(block.number / 2 ** level), block.number, hash);
				}

				db.prepare("INSERT INTO blocks (number, hash) VALUES (?, ?) ON CONFLICT (number) DO UPDATE SET hash = excluded.hash").run(
					block.number,
					hash,
				);
			}
		},

		async delete(blocks) {
			const db = databases.get(chainId)!;

			for (const block of blocks) {
				for (let level = 1; level <= TREE_DEPTH; level++) {
					db.prepare(`
						DELETE FROM merkle_nodes WHERE level = ? AND position = ?
					`).run(level, Math.floor(block.number / 2 ** level));
				}

				db.prepare("DELETE FROM blocks WHERE number = ?").run(block.number);
			}
		},
	},
});

export const indexer = defineIndexer({
	actions: [],

	events: [event],

	metadataStorage: defineStorage({
		adapter: sqlite,
	}),

	async getBlock(head) {
		const [eth_getBlockByNumber, eth_getBlockReceipts] = await Promise.all([
			node.request({ method: "eth_getBlockByNumber", params: [head.number, true] }),
			node.request({ method: "eth_getBlockReceipts", params: [head.number] }),
		]);

		return {
			eth_chainId: chain,
			eth_getBlockByNumber,
			eth_getBlockReceipts,
		};
	},
});

export const proxy = http({ indexer, signingKey });

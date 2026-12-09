import { defineEvent, defineIndexer, type Block } from "univo";
import { hexToBytes, hexToNumber, numberToHex, type RpcTransactionReceipt } from "viem";
import { assertHash, assertHeight, TREE_DEPTH } from "./helpers.ts";
import { chainId, node } from "./rpc.ts";
import { databases, sqlite } from "./sqlite.ts";

const chain = numberToHex(chainId);

const event = defineEvent({
	id: "block-hashes",
	filters: [{ chain: chainId, fromBlock: 0 }],
	handler(block) {
		return [{ number: hexToNumber(block.eth_getBlockByNumber.number), hash: block.eth_getBlockByNumber.hash }];
	},
	storage: {
		async upsert(blocks) {
			const db = databases.get(chainId)!;
			for (const block of blocks) {
				assertHeight(block.number);
				assertHash(block.hash);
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
				assertHeight(block.number);
				assertHash(block.hash);
				const hash = hexToBytes(block.hash);
				for (let level = 1; level <= TREE_DEPTH; level++) {
					db.prepare(`
						DELETE FROM merkle_nodes WHERE level = ? AND position = ?
						AND EXISTS (SELECT 1 FROM blocks WHERE number = ? AND hash = ?)
					`).run(level, Math.floor(block.number / 2 ** level), block.number, hash);
				}
				// An old reorg notification must not delete a canonical replacement.
				db.prepare("DELETE FROM blocks WHERE number = ? AND hash = ?").run(block.number, hash);
			}
		},
	},
});

export const indexer = defineIndexer({
	events: [event],
	actions: [],
	metadataStorage: { adapter: sqlite },
	async getBlock(head) {
		const block = (await node.request({
			method: "eth_getBlockByNumber",
			params: [head.number, true],
		})) as Block["eth_getBlockByNumber"] | null;
		if (!block) throw new Error(`Block ${head.number} is unavailable`);
		const receipts = (await node.request({
			method: "eth_getBlockReceipts",
			params: [block.number],
		})) as RpcTransactionReceipt[] | null;
		if (!receipts) throw new Error(`Receipts for ${block.number} are unavailable`);
		return { eth_chainId: chain, eth_getBlockByNumber: block, eth_getBlockReceipts: receipts };
	},
});

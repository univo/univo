import { concatHex, keccak256, numberToHex, type Hex } from "viem";

export const TREE_DEPTH = 32;
export const TREE_CAPACITY = 2 ** TREE_DEPTH;
export const ZERO_HASH = `0x${"00".repeat(32)}` as Hex;

export function parentHash(left: Hex, right: Hex): Hex {
	return keccak256(concatHex(["0x01", left, right]));
}

export function leafHash(chain: number, block: number, hash: Hex): Hex {
	return keccak256(concatHex(["0x00", numberToHex(chain, { size: 32 }), numberToHex(block, { size: 32 }), hash]));
}

export const EMPTY_HASHES: readonly Hex[] = (() => {
	const hashes: Hex[] = [ZERO_HASH];
	for (let level = 0; level < TREE_DEPTH; level++) {
		const hash = hashes[level]!;
		hashes.push(parentHash(hash, hash));
	}
	return hashes;
})();

export function assertHeight(value: number) {
	if (!Number.isSafeInteger(value) || value < 0 || value >= TREE_CAPACITY) {
		throw new Error(`Block height must be an integer between 0 and ${TREE_CAPACITY - 1}`);
	}
}

export function assertChain(value: number) {
	if (!Number.isSafeInteger(value) || value <= 0) throw new Error("Chain must be a positive safe integer");
}

export function assertHash(value: string): asserts value is Hex {
	if (!/^0x[0-9a-fA-F]{64}$/.test(value)) throw new Error("Expected a 32-byte hash");
}

export function normalizePath(path: string) {
	const key = path.replace(/^\/+/, "");
	if (!key) throw new Error("Storage path must not be empty");
	return key;
}

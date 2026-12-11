import { concatHex, keccak256, numberToHex, type Hex } from "viem";

export const TREE_DEPTH = 32;
export const TREE_CAPACITY = 2 ** TREE_DEPTH;
export const ZERO_HASH = "0x0000000000000000000000000000000000000000000000000000000000000000";

export const iife = <T>(fn: () => T): T => fn();

export function parentHash(left: Hex, right: Hex): Hex {
	return keccak256(concatHex(["0x01", left, right]));
}

export function leafHash(chain: number, block: number, hash: Hex): Hex {
	return keccak256(concatHex(["0x00", numberToHex(chain, { size: 32 }), numberToHex(block, { size: 32 }), hash]));
}

export const EMPTY_HASHES: readonly Hex[] = iife(() => {
	const hashes: Hex[] = [ZERO_HASH];

	for (let level = 0; level < TREE_DEPTH; level++) {
		const hash = hashes[level]!;
		hashes.push(parentHash(hash, hash));
	}

	return hashes;
});

export function normalizePath(path: string) {
	const key = path.replace(/^\/+/, "");

	if (!key) {
		throw new Error("Storage path must not be empty");
	}

	return key;
}

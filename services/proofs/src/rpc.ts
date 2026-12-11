import type { Rpc } from "univo/rpc";
import { wss } from "univo/transport";
import { hexToNumber, type Hex } from "viem";

const RPC_URL = process.env.RPC_URL;

if (!RPC_URL) {
	throw new Error("RPC_URL is required");
}

const url = new URL(RPC_URL);

if (url.protocol !== "wss:") {
	throw new Error("RPC_URL must use wss://");
}

export const node = wss<Rpc>(RPC_URL);

export const chainId = hexToNumber((await node.request({ method: "eth_chainId", params: [] })) as Hex);

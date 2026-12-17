import type { Hex } from "viem";
import type { Block, Head, PrivateMetadata, PublicMetadata, Result } from ".";

type Rpc = {
	/**
	 * All available methods that can be requested
	 */
	request: Record<string, any>;

	/**
	 * All available event types to subscribe to a stream of values
	 */
	subscribe: Record<string, any>;
};

/**
 * Indexer -----------------------------------------------------------------------------------------------------------------------------------
 */

type IndexerRpc = {
	request: {
		/**
		 * Accepts a chain identifier
		 * @returns Height of the last finalized block indexed
		 */
		public_getFinalizedHeight: (chain: Hex) => Promise<number>;

		/**
		 * Accepts a reorganised block and deletes all related events from storage
		 */
		public_deleteReorganisedHead: (head: Head) => Promise<void>;

		/**
		 * Accepts an unfinalized head and writes all events to storage
		 */
		public_writeUnfinalizedHead: (head: Head) => Promise<void>;

		/**
		 * Accepts a chain identifier and caches its current finalized height
		 */
		public_writeFinalizedHeight: (chain: Hex) => Promise<void>;

		/**
		 * Accepts a finalized head and executes all actions
		 */
		public_writeFinalizedHead: (head: Head) => Promise<void>;

		/**
		 * Accepts a chain identifier and finalizes the indexer
		 */
		public_finalize: (chain: Hex) => Promise<void>;

		/**
		 * @returns Public metadata about the indexer
		 */
		public_getMetadata: () => Promise<PublicMetadata>;

		/**
		 * @returns Private metadata about the indexer
		 */
		private_getMetadata: () => Promise<PrivateMetadata>;

		/**
		 * Acquires a backfill lease for the selected event IDs and returns its JWT.
		 */
		private_acquireBackfill: (params: { chain: Hex; events: string[] }) => Promise<string>;

		/**
		 * Renews an active backfill lease and returns its updated JWT.
		 */
		private_renewBackfill: (token: string) => Promise<string>;

		/**
		 * Accepts a batch of minified block data and writes events selected by the lease to storage.
		 * @returns A list of results indicating the status of each processed block
		 */
		private_writeEvents: (params: { token: string; blocks: Block[] }) => Promise<{ results: Result[] }>;

		/**
		 * Accepts a block head and writes events selected by the lease to storage.
		 * @returns A list of results and block keys that were accessed as those events were written to storage
		 */
		private_writeEventsAndGetKeys: (params: { token: string; head: Head }) => Promise<{ results: Result[]; keys: string[] }>;

		/**
		 * Acquires an audit lease and returns a JWT containing the generated audit ID.
		 */
		private_acquireAudit: (params: { chain: Hex; height: number }) => Promise<string>;

		/**
		 * Verifies a contiguous ascending batch with a Merkle proof for its last block.
		 */
		private_verifyBlocks: (params: { token: string; blocks: Block[]; siblings: Hex[] }) => Promise<{ results: Result[]; signature: Hex }>;

		/**
		 * Processes signed audit results
		 */
		private_writeResultsAndRenewAudit: (params: { token: string; batches: { results: Result[]; signature: Hex }[] }) => Promise<string>;
	};

	subscribe: Record<string, never>;
};

/**
 * Exports -----------------------------------------------------------------------------------------------------------------------------------
 */

export type { Rpc, IndexerRpc };

import { test, expect } from "vitest";
import { catchException, createException } from "./exceptions";

test.concurrent("should only catch known exceptions", () => {
	const UpdateSyncProgressFailed = createException("Unable to update a sync that isn't in progress");
	expect(catchException(new Error(), UpdateSyncProgressFailed)).toBe(false);
	expect(catchException(new Error(UpdateSyncProgressFailed), UpdateSyncProgressFailed)).toBe(true);
});

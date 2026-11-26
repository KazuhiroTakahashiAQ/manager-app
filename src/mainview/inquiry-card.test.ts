import { describe, expect, test } from "bun:test";
import { canSendReply, inquiryBadge } from "./inquiry-card";

describe("inquiry-card", () => {
	test("inquiryBadge", () => {
		expect(inquiryBadge(0)).toBe("");
		expect(inquiryBadge(3)).toBe("3");
		expect(inquiryBadge(12)).toBe("9+");
	});
	test("canSendReply", () => {
		expect(canSendReply("  \n")).toBe(false);
		expect(canSendReply(" はい ")).toBe(true);
	});
});

import { describe, test, expect } from "vitest";
import { isViteVersionAtLeast } from "../../src/utils";

describe("isViteVersionAtLeast", () => {
    test.each([
        ["7.3.8", false],
        ["8.0.0", false],
        ["8.1.9", false],
        ["8.2.0", true],
        ["8.2.0-beta.1", true],
        ["8.10.0", true],
        ["9.0.0", true],
        ["10.1.0", true],
    ])("%s is at least 8.2: %s", (version, expected) => {
        expect(isViteVersionAtLeast(version, 8, 2)).toBe(expected);
    });

    test.each([
        ["8.3.2", false],
        ["8.4.0", true],
        ["8.4.0-beta.1", true],
        ["9.0.0", true],
    ])("%s is at least 8.4: %s", (version, expected) => {
        expect(isViteVersionAtLeast(version, 8, 4)).toBe(expected);
    });
});

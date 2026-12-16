import { describe, test, expect } from "vitest";
import type { UserConfig } from "vite";
import { addInputs } from "../../src/utils";

// Merging with inputs defined by the user is covered by integration tests
describe("addInputs", () => {
    test.each([
        ["7.3.0", { build: { rollupOptions: { input: ["plugin.js"] } } }],
        ["8.1.0", { build: { rollupOptions: { input: ["plugin.js"] } } }],
        ["8.2.0", { input: ["plugin.js"] }],
        ["9.0.0", { input: ["plugin.js"] }],
    ])("uses supported input option for Vite %s", (version, expected) => {
        const config: UserConfig = {};
        addInputs(config, ["plugin.js"], version);
        expect(config).toEqual(expected);
    });

    test.each([
        ["8.1.0", { build: { rollupOptions: { input: [] } } }],
        ["8.2.0", { input: [] }],
    ])(
        "adds empty input for Vite %s to prevent index.html fallback",
        (version, expected) => {
            const config: UserConfig = {};
            addInputs(config, [], version);
            expect(config).toEqual(expected);
        },
    );

    test("uses top-level input if build options have no input", () => {
        const config: UserConfig = {
            build: { rolldownOptions: { treeshake: false } },
        };
        addInputs(config, ["plugin.js"], "8.2.0");
        expect(config).toEqual({
            build: { rolldownOptions: { treeshake: false } },
            input: ["plugin.js"],
        });
    });
});

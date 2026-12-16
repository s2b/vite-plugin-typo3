import { describe, test, expect } from "vitest";
import type { UserConfig } from "vite";
import { enableCssDevSourcemap } from "../../src/utils";

describe("enableCssDevSourcemap", () => {
    test.each(["7.3.0", "8.0.1", "8.3.2"])(
        "uses css.devSourcemap for Vite %s",
        (version) => {
            const config: UserConfig = {};
            enableCssDevSourcemap(config, version);
            expect(config).toEqual({ css: { devSourcemap: true } });
        },
    );

    test.each(["8.4.0", "8.4.0-beta.1", "8.10.0", "9.0.0", "10.0.0"])(
        "uses dev.sourcemap for Vite %s",
        (version) => {
            const config: UserConfig = {};
            enableCssDevSourcemap(config, version);
            expect(config).toEqual({ dev: { sourcemap: { css: true } } });
        },
    );

    test("keeps existing css.devSourcemap for old Vite versions", () => {
        const config: UserConfig = { css: { devSourcemap: false } };
        enableCssDevSourcemap(config, "8.3.0");
        expect(config).toEqual({ css: { devSourcemap: false } });
    });

    test("keeps explicit css.devSourcemap for new Vite versions", () => {
        const config: UserConfig = { css: { devSourcemap: false } };
        enableCssDevSourcemap(config, "8.4.0");
        expect(config).toEqual({ css: { devSourcemap: false } });
    });

    test("keeps existing dev.sourcemap.css", () => {
        const config: UserConfig = { dev: { sourcemap: { css: false } } };
        enableCssDevSourcemap(config, "8.4.0");
        expect(config).toEqual({ dev: { sourcemap: { css: false } } });
    });

    test("adds css to partial dev.sourcemap object", () => {
        const config: UserConfig = { dev: { sourcemap: { js: false } } };
        enableCssDevSourcemap(config, "8.4.0");
        expect(config).toEqual({
            dev: { sourcemap: { js: false, css: true } },
        });
    });

    test.each([true, false])("keeps boolean dev.sourcemap %s", (value) => {
        const config: UserConfig = { dev: { sourcemap: value } };
        enableCssDevSourcemap(config, "8.4.0");
        expect(config).toEqual({ dev: { sourcemap: value } });
    });
});

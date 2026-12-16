import fs from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
    type Alias,
    type AliasOptions,
    type Logger,
    type UserConfig as ViteUserConfig,
    defaultAllowedOrigins,
    version as viteVersion,
} from "vite";
import { globSync } from "tinyglobby";
import colors from "picocolors";
import type {
    ComposerContext,
    PluginConfig,
    PluginTarget,
    UserConfig,
    Typo3ProjectContext,
    Typo3ExtensionContext,
    AliasConfig,
    DevServerStatusConfig,
} from "./types.js";

// Copied from rollup/rolldown to stay compatible with both
type InputOption = string | string[] | Record<string, string>;

// Vite < 8.2 has neither top-level input nor rolldownOptions in its types
// TODO remove once support for Vite < 8.2 is dropped
type ViteUserConfigWithInput = ViteUserConfig & {
    input?: InputOption;
    build?: { rolldownOptions?: { input?: InputOption } };
};

export function initializePluginConfig<T extends ComposerContext>(
    userConfig: UserConfig,
    root: string,
): PluginConfig<T> {
    const target = userConfig.target ?? "project";

    const composerContext = determineComposerContext<T>(
        target,
        collectComposerChain(root),
    );
    if (!composerContext) {
        const message =
            target === "project"
                ? 'No composer project could be found in parent directories. Make sure to set "type": "project" in your root composer.json.'
                : "No extension composer file could be found in parent directories. Make sure that your extension has a valid composer file.";
        throw new Error(message);
    }

    return {
        target,
        entrypointFile: "Configuration/ViteEntrypoints.json",
        entrypointIgnorePatterns: ["**/node_modules/**", "**/.git/**"],
        debug: false,
        composerContext,
        aliases: true,
        ...userConfig,
        devServerStatus: initializeDevServerStatusConfig(
            userConfig.devServerStatus,
            composerContext.path,
        ),
    };
}

function initializeDevServerStatusConfig(
    userConfig: UserConfig["devServerStatus"],
    basePath: string,
): DevServerStatusConfig {
    const options = typeof userConfig === "object" ? userConfig : {};
    return {
        enabled: !!userConfig,
        envFile: resolve(basePath, options.envFile ?? ".env"),
        variableName: options.variableName ?? "VITE_SERVER_RUNNING",
    };
}

/**
 * Adds a single file to vite's watch ignore list while preserving
 * the existing (user-defined or default) ignore patterns
 */
export function addFileToWatchIgnoreList<T>(
    ignored: T | T[] | undefined,
    file: string,
): (T | ((path: string) => boolean))[] {
    const existing = ignored === undefined ? [] : ([] as T[]).concat(ignored);
    // Use a matcher function to avoid glob interpretation of special characters in the path
    return [...existing, (path: string) => resolve(path) === file];
}

export function collectComposerChain(path: string): ComposerContext[] {
    let contexts: ComposerContext[] = [];

    // Check if composer file exists in current dir
    const composerFile = join(path, "composer.json");
    if (fs.existsSync(composerFile)) {
        const composerJson = readJsonFile(composerFile);
        const composerContext = createComposerContext(composerJson, path);
        contexts.push(composerContext);

        // No need to check further if we already found a project root
        if (composerContext.type === "project") {
            return contexts;
        }
    }

    // Check parent dirs recursively
    const parent = dirname(path);
    if (parent && parent !== path) {
        contexts = contexts.concat(collectComposerChain(parent));
    }

    return contexts;
}

export function createComposerContext(
    json: any,
    path: string,
): ComposerContext {
    switch (json.type) {
        case "project":
            return {
                type: "project",
                path,
                vendorDir: json.config?.["vendor-dir"] ?? "vendor",
                webDir: json.extra?.["typo3/cms"]?.["web-dir"] ?? "public",
            };

        case "typo3-cms-extension":
            return {
                type: "typo3-cms-extension",
                path,
                extensionKey:
                    json.extra?.["typo3/cms"]?.["extension-key"] ?? "",
            };

        default:
            return {
                type: json.type ?? "library",
                path,
            };
    }
}

export function determineComposerContext<T extends ComposerContext>(
    target: PluginTarget,
    chain: ComposerContext[],
): T | undefined {
    const type = target === "extension" ? "typo3-cms-extension" : target;
    return chain.find(
        (context: ComposerContext): context is T => context.type === type,
    );
}

export function findEntrypointsInExtensions(
    extensions: Typo3ExtensionContext[],
    entrypointFile: string,
    entrypointIgnorePatterns: string[],
): string[] {
    let entrypoints: string[] = [];
    extensions.forEach((extension) => {
        const file = join(extension.path, entrypointFile);
        if (!fs.existsSync(file)) {
            return;
        }
        const patterns = readJsonFile(file).map((pattern: string) =>
            resolve(dirname(file), pattern),
        );
        entrypoints = entrypoints.concat(
            globSync(patterns, {
                cwd: dirname(file),
                ignore: entrypointIgnorePatterns,
                absolute: true,
                expandDirectories: false,
            }),
        );
    });
    return entrypoints;
}

export function determineAvailableTypo3Extensions(
    composerContext: Typo3ProjectContext,
): Typo3ExtensionContext[] {
    const composerInstalled = join(
        composerContext.path,
        composerContext.vendorDir,
        "composer/installed.json",
    );
    if (!fs.existsSync(composerInstalled)) {
        throw new Error(
            `Unable to read composer package information from "${composerInstalled}". Try executing "composer install".`,
        );
    }

    const installedPackages = readJsonFile(composerInstalled);
    if (!installedPackages.packages) {
        throw new Error(
            `Invalid composer state in  "${composerInstalled}". Try executing "composer install".`,
        );
    }

    const installedExtensions: Typo3ExtensionContext[] =
        installedPackages.packages
            .filter(
                (extension: any) => extension?.type === "typo3-cms-extension",
            )
            .map((extension: any) =>
                createComposerContext(
                    extension,
                    resolve(
                        dirname(composerInstalled),
                        extension["install-path"],
                    ),
                ),
            );

    return installedExtensions;
}

export function outputDebugInformation(
    availableExtensions: Typo3ExtensionContext[],
    entrypoints: string[],
    composerContext: ComposerContext,
    logger: Logger,
    aliasConfig: AliasConfig = true,
): void {
    if (availableExtensions.length) {
        const extensionList = availableExtensions.map(
            (extension) => extension.extensionKey,
        );
        const aliasList = createAliases(availableExtensions, aliasConfig).map(
            (alias) => alias.find,
        );
        logger.info(
            `The following TYPO3 extensions have been recognized: ${colors.green(extensionList.join(", "))}`,
            { timestamp: true },
        );
        logger.info(
            `The following aliases have been defined: ${colors.green(aliasList.join(", "))}`,
            { timestamp: true },
        );
    }

    if (entrypoints.length) {
        const entrypointList = entrypoints.map((path) =>
            path.replace(composerContext.path + "/", ""),
        );
        logger.info(
            `The following entrypoints will be served:\n` +
                colors.green("➜ " + entrypointList.join("\n➜ ")),
            { timestamp: true },
        );
    }
}

export function addRollupInputs(
    input: InputOption | undefined,
    additionalInputs: string[],
): InputOption {
    // Prevent empty input, which would trigger index.html fallback by vite
    input ??= [];
    if (typeof input === "string") {
        input = [input].concat(additionalInputs);
    } else if (Array.isArray(input)) {
        input = input.concat(additionalInputs);
    } else {
        input = { ...input, ...additionalInputs };
    }
    return input;
}

export function addInputs(
    config: ViteUserConfigWithInput,
    inputs: string[],
    version: string = viteVersion,
): void {
    // Top-level input is available since Vite 8.2
    // TODO remove once support for Vite < 8.2 is dropped
    if (!isViteVersionAtLeast(version, 8, 2)) {
        config.build ??= {};
        config.build.rollupOptions ??= {};
        config.build.rollupOptions.input = addRollupInputs(
            config.build.rollupOptions.input,
            inputs,
        );
        return;
    }

    // Vite ignores top-level input if a build input is defined, so entrypoints
    // need to be added to the build input if the user has defined one
    // (rollupOptions is an alias for rolldownOptions in Vite 8)
    if (config.build?.rolldownOptions?.input !== undefined) {
        config.build.rolldownOptions.input = addRollupInputs(
            config.build.rolldownOptions.input,
            inputs,
        );
        return;
    }

    config.input = addRollupInputs(config.input, inputs);
}

export function addAliases(
    alias: AliasOptions | undefined,
    extensions: Typo3ExtensionContext[],
    config: AliasConfig = true,
): AliasOptions {
    alias ??= [];
    if (!Array.isArray(alias)) {
        alias = Object.entries(alias).map((entry) => ({
            find: entry[0],
            replacement: entry[1],
        }));
    }
    return alias.concat(createAliases(extensions, config));
}

export function createAliases(
    extensions: Typo3ExtensionContext[],
    config: AliasConfig,
) {
    if (config === false) {
        return [];
    }
    return extensions.reduce((aliases: Alias[], extension) => {
        const replacement = extension.path.replace(/\/+$/g, "");
        if (config === "@" || config === true) {
            aliases.push({ find: "@" + extension.extensionKey, replacement });
        }
        if (config === "EXT" || config === true) {
            aliases.push({
                find: "EXT:" + extension.extensionKey,
                replacement,
            });
            // Sass treats "EXT:" as a URL scheme and normalizes it to lowercase
            aliases.push({
                find: "ext:" + extension.extensionKey,
                replacement,
            });
        }
        return aliases;
    }, []);
}

export function readJsonFile(file: string): any {
    return JSON.parse(fs.readFileSync(file, "utf-8"));
}

export function getDefaultIgnoreList(): string[] {
    return [
        "**/.ddev/**",
        "**/var/cache/**",
        "**/var/charset/**",
        "**/var/labels/**",
        "**/var/lock/**",
        "**/var/log/**",
        "**/var/session/**",
        "**/var/tests/**",
        "**/var/transient/**",
        "**/fileadmin/**",
        "**/typo3temp/**",
        "**/_processed_/**",
    ];
}

export function getDefaultAllowedOrigins(): RegExp[] {
    return [defaultAllowedOrigins, /^https?:\/\/.*\.ddev\.site(:\d+)?$/];
}

/**
 * @returns whether the file needed to be changed
 */
export function updateEnvFile(
    devServerStatusConfig: DevServerStatusConfig,
    status: boolean,
): boolean {
    const prefix = `${devServerStatusConfig.variableName}=`;
    const assignment = `${prefix}${Number(status)}`;
    const contents = fs.readFileSync(devServerStatusConfig.envFile, "utf-8");
    const lines = contents.split("\n");
    const lineEnding = contents.includes("\r\n") ? "\r\n" : "\n";
    let updatedContents: string;
    if (lines.some((line) => line.startsWith(prefix))) {
        // Replace the whole line regardless of its current value, but keep the
        // "\r" of CRLF line endings. All occurrences are updated, since
        // duplicate definitions would otherwise override our value.
        updatedContents = lines
            .map((line) =>
                line.startsWith(prefix)
                    ? assignment + (line.endsWith("\r") ? "\r" : "")
                    : line,
            )
            .join("\n");
    } else if (contents === "" || contents.endsWith("\n")) {
        updatedContents = contents + assignment + lineEnding;
    } else {
        updatedContents = contents + lineEnding + assignment;
    }
    if (updatedContents === contents) {
        return false;
    }
    fs.writeFileSync(devServerStatusConfig.envFile, updatedContents);
    return true;
}

export function enableCssDevSourcemap(
    config: ViteUserConfig,
    version: string = viteVersion,
): void {
    // TODO remove switch once support for Vite < 8.4 is dropped
    const supportsDevSourcemap = isViteVersionAtLeast(version, 8, 4);

    // Fall back to deprecated option for older Vite versions
    // or if it has been set explicitly by the user
    if (!supportsDevSourcemap || config.css?.devSourcemap !== undefined) {
        config.css ??= {};
        config.css.devSourcemap ??= true;
        return;
    }

    config.dev ??= {};
    config.dev.sourcemap ??= {};
    // Respect boolean setting by the user
    if (typeof config.dev.sourcemap === "object") {
        config.dev.sourcemap.css ??= true;
    }
}

export function isViteVersionAtLeast(
    version: string,
    major: number,
    minor: number,
): boolean {
    const [actualMajor = 0, actualMinor = 0] = version.split(".").map(Number);
    return (
        actualMajor > major || (actualMajor === major && actualMinor >= minor)
    );
}

(function (Framework) {
    "use strict";

    class DSStoreScanner extends Framework.BaseModule {
        static id = "DS_Store_Scanner";
        static title = "DS_Store Scanner";
        static description = "Fetch and parse exposed macOS directory metadata";
        static scanPolicy = {
            scope: "directory",
            defaultTTL: "7d"
        };

        constructor() {
            super();
            this.KaitaiStream = null;
            this.DsStore = null;
            this.cancelled = false;
        }

        async scan(context = {}) {
            this.available = false;
            this.cancelled = false;

            const pageUrl = typeof context.url === "string"
                ? context.url
                : window.location.href;

            const directoryUrl = context.directoryUrl
                ? new URL(context.directoryUrl, pageUrl).href
                : new URL(".", pageUrl).href;

            const fileUrl = context.fileUrl
                ? new URL(context.fileUrl, directoryUrl).href
                : new URL(".DS_Store", directoryUrl).href;

            let buffer = null;
            let validation = null;

            try {
                // .DS_Store is the one binary format this module is meant to
                // parse. Validate it centrally first so 403/404/redirect and
                // soft-error pages never reach the binary parser.
                validation = await Framework.SiteIntelligence.scan(
                    fileUrl,
                    {
                        source: "DS_Store_Scanner",
                        force: false,
                        needContent: false,
                        validateContent: true,
                        expectedFormat: "ds-store",
                        maxContentSize: 16 * 1024
                    }
                );

                if (
                    validation.status !== 200 ||
                    validation.record?.httpStatus !== 200 ||
                    validation.record?.status !== "accessible" ||
                    ["soft-404", "soft-403", "soft-redirect", "redirect",
                        "authentication-required", "invalid-content", "http-error"]
                        .includes(validation.semanticStatus)
                ) {
                    if (validation.status === 200 && validation.record?.httpStatus === 200) {
                        console.warn("[DS_Store_Scanner] HTTP 200 response rejected:", {
                            url: fileUrl,
                            reason: validation.responseClassification?.evidence?.join(" ") ||
                                validation.semanticStatus || validation.record?.status ||
                                "Central validation did not mark the resource accessible.",
                            semanticStatus: validation.semanticStatus,
                            recordStatus: validation.record?.status,
                            contentType: validation.record?.contentType
                        });
                    }
                    return {
                        available: false,
                        page: pageUrl,
                        directoryUrl,
                        fileUrl,
                        scannedAt: new Date().toISOString(),
                        fileSize: 0,
                        totalRecords: 0,
                        records: [],
                        unavailableReason: "The .DS_Store resource is not publicly accessible or did not pass central HTTP validation.",
                        httpStatus: validation.status ?? validation.record?.httpStatus ?? null
                    };
                }

                const declaredSize = Number(validation.record.contentLength);
                if (Number.isFinite(declaredSize) && declaredSize > 512 * 1024) {
                    throw new Error("The .DS_Store file exceeds the 512 KB safety limit.");
                }

                if (this.cancelled) {
                    throw new Error("DS_Store scan was cancelled.");
                }

                // Fetch the validated binary bytes only after the central
                // GET gate has confirmed the resource is a real HTTP 200.
                buffer = await Framework.requestArrayBuffer(fileUrl);

                if (this.cancelled) {
                    throw new Error("DS_Store scan was cancelled.");
                }
                if (!buffer || buffer.byteLength < 36) {
                    throw new Error("The .DS_Store file is unavailable or too small.");
                }
                if (buffer.byteLength > 512 * 1024) {
                    throw new Error("The .DS_Store file exceeds the 512 KB safety limit.");
                }

                // Kaitai expects the four-byte DS_Store magic header 00 00 00 01.
                // Some servers return an HTML login/error page with HTTP 200 instead.
                const bytes = new Uint8Array(buffer, 0, 4);
                const hasDsStoreMagic = bytes[0] === 0x00 && bytes[1] === 0x00 &&
                    bytes[2] === 0x00 && bytes[3] === 0x01;
                if (!hasDsStoreMagic) {
                    const signature = Array.from(bytes, value =>
                        value.toString(16).padStart(2, "0")
                    ).join(" ");
                    const preview = new TextDecoder().decode(new Uint8Array(buffer, 0, Math.min(160, buffer.byteLength)))
                        .replace(/[\\r\\n\\t]+/g, " ").trim();
                    console.warn("[DS_Store_Scanner] HTTP 200 response is not a DS_Store file:", {
                        url: fileUrl,
                        signature,
                        preview
                    });
                    return {
                        available: false,
                        page: pageUrl,
                        directoryUrl,
                        fileUrl,
                        scannedAt: new Date().toISOString(),
                        fileSize: buffer.byteLength,
                        totalRecords: 0,
                        records: [],
                        unavailableReason: "The server returned HTTP 200, but the response is not a valid .DS_Store binary file.",
                        httpStatus: 200
                    };
                }

                await this.loadParser();

                const records = this.parseFile(buffer);

                this.available = true;

                return {
                    page: pageUrl,
                    directoryUrl,
                    fileUrl,
                    scannedAt: new Date().toISOString(),
                    fileSize: buffer.byteLength,
                    totalRecords: records.length,
                    records: records.map(record => ({
                        name: record.name,
                        property: record.property
                    }))
                };
            } catch (error) {
                if (validation?.status === 200 && validation?.record?.httpStatus === 200) {
                    console.warn("[DS_Store_Scanner] HTTP 200 response failed DS_Store parsing:", {
                        url: fileUrl,
                        reason: error?.message || String(error)
                    });
                }
                throw error;
            } finally {
                buffer = null;
                this.KaitaiStream = null;
                this.DsStore = null;
            }
        }

        async loadParser() {
            let KaitaiStream = globalThis.KaitaiStream;

            if (typeof KaitaiStream !== "function") {
                const runtimeSource = Framework.getAssetTextById("External_KaitaiStream");

                if (!runtimeSource) {
                    throw new Error("KaitaiStream runtime source is empty.");
                }

                const runtimeRoot = {};
                runtimeRoot.self = runtimeRoot;

                new Function(
                    "self",
                    "define",
                    "exports",
                    "require",
                    runtimeSource
                )(
                    runtimeRoot,
                    undefined,
                    undefined,
                    undefined
                );

                KaitaiStream = runtimeRoot.KaitaiStream;
            }

            if (typeof KaitaiStream !== "function") {
                throw new Error("KaitaiStream constructor was not found.");
            }

            let Parser = globalThis.DsStore;

            if (Parser && typeof Parser.DsStore === "function") {
                Parser = Parser.DsStore;
            }

            if (typeof Parser !== "function") {
                const parserSource = Framework.getAssetTextById("External_DsStoreParser");

                if (!parserSource) {
                    throw new Error("DS_Store parser source is empty.");
                }

                const parserRoot = {
                    KaitaiStream
                };

                parserRoot.self = parserRoot;

                new Function(
                    "self",
                    "define",
                    "exports",
                    "require",
                    parserSource
                )(
                    parserRoot,
                    undefined,
                    undefined,
                    undefined
                );

                const namespace = parserRoot.DsStore;

                if (typeof namespace === "function") {
                    Parser = namespace;
                } else if (
                    namespace &&
                    typeof namespace.DsStore === "function"
                ) {
                    Parser = namespace.DsStore;
                }
            }

            if (typeof Parser !== "function") {
                throw new Error("DS_Store constructor was not found.");
            }

            this.KaitaiStream = KaitaiStream;
            this.DsStore = Parser;
        }

        parseFile(buffer) {
            if (typeof this.KaitaiStream !== "function") {
                throw new Error("KaitaiStream is not initialized.");
            }

            if (typeof this.DsStore !== "function") {
                throw new Error("DsStore is not a valid constructor.");
            }

            const stream = new this.KaitaiStream(buffer);
            const ds = new this.DsStore(stream);

            return this.collectRecords(ds);
        }

        collectRecords(ds) {
            const results = [];
            const maxRecords = 2500;
            const body = ds.buddyAllocatorBody;

            if (!body || !body.directoryEntries || !body.directories) {
                throw new Error("Unexpected DS_Store structure.");
            }

            const directoryIndex = body.directoryEntries.findIndex(
                entry => entry.name === "DSDB"
            );

            if (directoryIndex < 0) {
                throw new Error("DSDB directory was not found.");
            }

            const directory = body.directories[directoryIndex];

            if (!directory || !directory.masterBlock) {
                throw new Error("DSDB master block was not found.");
            }

            const visited = new Set();

            const readBlock = block => {
                if (!block || visited.has(block) || results.length >= maxRecords) {
                    return;
                }

                visited.add(block);

                if (Array.isArray(block.data)) {
                    for (const item of block.data) {
                        if (results.length >= maxRecords) break;
                        if (item && item.record) {
                            const record = item.record;
                            const filename =
                                record.filename && record.filename.value;
                            const property =
                                record.structureType && record.structureType.value;

                            if (filename) {
                                results.push({
                                    name: String(filename),
                                    property: property ? String(property) : ""
                                });
                            }
                        }

                        if (item && item.block && results.length < maxRecords) {
                            readBlock(item.block);
                        }
                    }
                }

                if (block.rightmostBlock && results.length < maxRecords) {
                    readBlock(block.rightmostBlock);
                }
            };

            readBlock(directory.masterBlock.rootBlock);

            return results;
        }

        stop() {
            this.cancelled = true;
        }
        destroy() {
            this.cancelled = true;
            this.KaitaiStream = null;
            this.DsStore = null;
        }
    }

    Framework.register(DSStoreScanner.id, DSStoreScanner);
})(Framework);
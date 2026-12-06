import { app } from "@azure/functions";
import { MongoClient } from "mongodb";
import { timingSafeEqual } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

const ALLOWED_RECORDS = new Set([
    "general_config",
    "sites_config",
    "modules_config"
]);

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const COLLECTION_NAME = "sync_records";

let mongoClient;
let mongoClientPromise;

class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function jsonResponse(status, payload) {
    return new Response(JSON.stringify(payload), {
        status,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store"
        }
    });
}

function authenticate(request) {
    const expected = process.env.AIH_API_KEY || "";
    const supplied = request.headers.get("x-api-key") || "";

    if (!expected || !supplied) return false;

    const expectedBytes = Buffer.from(expected, "utf8");
    const suppliedBytes = Buffer.from(supplied, "utf8");

    return expectedBytes.length === suppliedBytes.length &&
        timingSafeEqual(expectedBytes, suppliedBytes);
}

async function getMongoCollection() {
    const uri = process.env.MONGODB_URI;
    const databaseName = process.env.MONGODB_DATABASE;

    if (!uri || !databaseName) {
        throw new HttpError(503, "Cloud database is not configured.");
    }

    if (!mongoClientPromise) {
        mongoClient = new MongoClient(uri, {
            maxPoolSize: 5,
            minPoolSize: 0,
            serverSelectionTimeoutMS: 10000,
            connectTimeoutMS: 10000
        });

        mongoClientPromise = mongoClient.connect().catch(error => {
            mongoClient = undefined;
            mongoClientPromise = undefined;
            throw error;
        });
    }

    await mongoClientPromise;
    return mongoClient.db(databaseName).collection(COLLECTION_NAME);
}

function validateIncomingRecords(body) {
    if (
        !body ||
        typeof body !== "object" ||
        !Array.isArray(body.records) ||
        body.records.length < 1 ||
        body.records.length > ALLOWED_RECORDS.size
    ) {
        throw new HttpError(400, "A records array with 1 to 3 entries is required.");
    }

    const seen = new Set();

    return body.records.map(record => {
        if (!record || typeof record !== "object" || Array.isArray(record)) {
            throw new HttpError(400, "Each record must be an object.");
        }

        const { collection, updatedAt, deleted } = record;

        if (!ALLOWED_RECORDS.has(collection)) {
            throw new HttpError(400, "Unsupported record collection.");
        }

        if (seen.has(collection)) {
            throw new HttpError(400, "Duplicate collection in request.");
        }
        seen.add(collection);

        if (
            !Number.isSafeInteger(Number(updatedAt)) ||
            Number(updatedAt) <= 0 ||
            typeof deleted !== "boolean"
        ) {
            throw new HttpError(400, "Invalid record timestamp or deletion flag.");
        }

        if (!deleted && !Object.prototype.hasOwnProperty.call(record, "value")) {
            throw new HttpError(400, "A non-deleted record must include value.");
        }

        return {
            collection,
            updatedAt: Number(updatedAt),
            deleted,
            value: deleted ? undefined : record.value
        };
    });
}

async function readRecords(collection) {
    const documents = await collection.find({
        _id: { $in: [...ALLOWED_RECORDS] }
    }).toArray();

    const records = {};

    for (const document of documents) {
        const record = {
            updatedAt: Number(document.updatedAt),
            deleted: Boolean(document.deleted)
        };

        if (!record.deleted) record.value = document.value;
        records[String(document._id)] = record;
    }

    return records;
}

async function saveRecords(collection, records) {
    const session = mongoClient.startSession();

    try {
        await session.withTransaction(async () => {
            for (const incoming of records) {
                const existing = await collection.findOne(
                    { _id: incoming.collection },
                    { session }
                );

                if (existing) {
                    const existingTime = Number(existing.updatedAt);

                    if (existingTime > incoming.updatedAt) {
                        throw new HttpError(
                            409,
                            "A newer cloud record already exists for " + incoming.collection + "."
                        );
                    }

                    if (existingTime === incoming.updatedAt) {
                        const sameValue = incoming.deleted ||
                            isDeepStrictEqual(existing.value, incoming.value);

                        if (
                            Boolean(existing.deleted) !== incoming.deleted ||
                            !sameValue
                        ) {
                            throw new HttpError(
                                409,
                                "Timestamp conflict for " + incoming.collection + "."
                            );
                        }

                        continue;
                    }
                }

                const update = {
                    $set: {
                        updatedAt: incoming.updatedAt,
                        deleted: incoming.deleted
                    }
                };

                if (incoming.deleted) {
                    update.$unset = { value: "" };
                } else {
                    update.$set.value = incoming.value;
                }

                await collection.updateOne(
                    { _id: incoming.collection },
                    update,
                    { upsert: true, session }
                );
            }
        }, {
            readConcern: { level: "snapshot" },
            writeConcern: { w: "majority" }
        });
    } finally {
        await session.endSession();
    }
}

app.http("aihCloudSync", {
    route: "sync",
    methods: ["GET", "POST"],
    authLevel: "anonymous",
    handler: async (request, context) => {
        if (!authenticate(request)) {
            return jsonResponse(401, {
                success: false,
                message: "Unauthorized."
            });
        }

        try {
            const collection = await getMongoCollection();

            if (request.method === "GET") {
                const records = await readRecords(collection);
                return jsonResponse(200, {
                    success: true,
                    records
                });
            }

            const rawBody = await request.text();

            if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
                throw new HttpError(413, "Request body is too large.");
            }

            let body;
            try {
                body = JSON.parse(rawBody);
            } catch {
                throw new HttpError(400, "Request body must be valid JSON.");
            }

            const records = validateIncomingRecords(body);
            await saveRecords(collection, records);

            return jsonResponse(200, {
                success: true,
                saved: records.length
            });

        } catch (error) {
            if (error instanceof HttpError) {
                return jsonResponse(error.status, {
                    success: false,
                    message: error.message
                });
            }

            context.error("AIH cloud sync failed.", error);
            return jsonResponse(500, {
                success: false,
                message: "Cloud synchronization failed."
            });
        }
    }
});

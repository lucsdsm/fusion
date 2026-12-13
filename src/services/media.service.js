const fs = require("node:fs");
const crypto = require("node:crypto");
const path = require("node:path");

const key = fs.readFileSync(
    path.resolve(__dirname, "../../data/play.key"),
    "utf8"
).trim();

function sign(data) {
    const payload = Buffer.from(
        JSON.stringify(data)
    ).toString("base64url");

    const signature = crypto
        .createHmac("sha256", key)
        .update(payload)
        .digest("base64url");

    return `${payload}.${signature}`;
}

function verify(token) {
    try {
        const [payload, signature, extra] = token.split(".");

        if (!payload || !signature || extra !== undefined || !/^[A-Za-z0-9_-]{43}$/.test(signature)) return null;

        const expected = crypto
            .createHmac("sha256", key)
            .update(payload)
            .digest();

        const actual = Buffer.from(signature, "base64url");

        if (
            actual.length !== expected.length ||
            !crypto.timingSafeEqual(actual, expected)
        ) return null;

        const data = JSON.parse(
            Buffer.from(payload, "base64url")
        );

        if (!Number.isSafeInteger(data.exp) || data.exp <= Date.now()) return null;

        return data;
    } catch {
        return null;
    }
}

module.exports = { sign, verify };

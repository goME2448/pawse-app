/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file fieldEncryption.js
 * @description Application-layer encryption for individual document fields
 *              (student and staff names). Values are stored as AES-256-GCM
 *              ciphertext and decrypted transparently on every read path the
 *              codebase uses: hydrated documents, `.lean()`, `.select()`,
 *              `populate()` (lean or not), `toJSON()`/`toObject()`, and writes
 *              through `save()`, `create()`, update queries and `bulkWrite()`.
 * @module utils/fieldEncryption
 *
 * What it cannot do, by design: the database never sees a plaintext name, so it
 * cannot filter, regex-search or sort on one. A query that tries is refused
 * with an error rather than silently matching nothing; sort and search in
 * memory instead (see `compareByName`).
 *
 * Stored format: `enc:v1:` + base64(12-byte IV | 16-byte GCM tag | ciphertext).
 * The additional authenticated data is `<Model>.<field>`, so a ciphertext cut
 * from one field and pasted into another fails to decrypt instead of moving a
 * name across fields.
 *
 * Values without the prefix are treated as legacy plaintext and returned as is,
 * so the app keeps working while `scripts/encryptUserNames.js` converts
 * existing rows.
 */

const crypto = require('crypto');

const PREFIX = 'enc:v1:';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

const KEY_HELP =
    'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"';

let cachedKey = null;
let cachedKeySource = null;

/**
 * Read and validate the field-encryption key from `ENCRYPTION_KEY`.
 *
 * @function loadKey
 * @returns {Buffer} The 32-byte AES-256 key
 * @throws {Error} When the variable is missing or is not exactly 32 bytes of
 *                 canonical base64. The message never includes the value.
 */
function loadKey() {
    const raw = (process.env.ENCRYPTION_KEY || '').trim();
    if (cachedKey && raw === cachedKeySource) {
        return cachedKey;
    }
    if (!raw) {
        throw new Error(`ENCRYPTION_KEY is not set. Student and staff names are stored encrypted and cannot be read or written without it. ${KEY_HELP}`);
    }
    const key = Buffer.from(raw, 'base64');
    if (key.length !== KEY_BYTES || key.toString('base64') !== raw) {
        throw new Error(`ENCRYPTION_KEY must be exactly ${KEY_BYTES} random bytes, base64-encoded. ${KEY_HELP}`);
    }
    cachedKey = key;
    cachedKeySource = raw;
    return key;
}

/**
 * Whether a stored value carries the ciphertext prefix.
 *
 * @function isEncrypted
 * @param {*} value - A stored field value
 * @returns {boolean} True for strings in the `enc:v1:` format
 */
function isEncrypted(value) {
    return typeof value === 'string' && value.startsWith(PREFIX);
}

/**
 * Encrypt one field value.
 *
 * @function encrypt
 * @param {string} plaintext - The value to protect
 * @param {string} context - `<Model>.<field>`, bound in as authenticated data
 * @returns {string} `enc:v1:` ciphertext
 */
function encrypt(plaintext, context) {
    const iv = crypto.randomBytes(IV_BYTES);
    const cipher = crypto.createCipheriv('aes-256-gcm', loadKey(), iv);
    cipher.setAAD(Buffer.from(context, 'utf8'));
    const body = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
    return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

/**
 * Decrypt one stored field value. Values without the prefix are returned as is
 * (legacy plaintext, null, undefined).
 *
 * @function decrypt
 * @param {*} value - The stored value
 * @param {string} context - `<Model>.<field>` the value was encrypted under
 * @returns {*} The plaintext, or the value unchanged when it is not ciphertext
 * @throws {Error} When the ciphertext is malformed, was produced under another
 *                 key, or was moved from another field. Deliberately loud: a
 *                 wrong key is a misconfiguration, not something to paper over.
 */
function decrypt(value, context) {
    if (!isEncrypted(value)) {
        return value;
    }
    const packed = Buffer.from(value.slice(PREFIX.length), 'base64');
    if (packed.length < IV_BYTES + TAG_BYTES) {
        throw new Error(`Malformed encrypted value for ${context}.`);
    }
    try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', loadKey(), packed.subarray(0, IV_BYTES));
        decipher.setAAD(Buffer.from(context, 'utf8'));
        decipher.setAuthTag(packed.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
        return Buffer.concat([
            decipher.update(packed.subarray(IV_BYTES + TAG_BYTES)),
            decipher.final()
        ]).toString('utf8');
    } catch (error) {
        if (error.message && error.message.startsWith('ENCRYPTION_KEY')) {
            throw error;
        }
        throw new Error(`Could not decrypt ${context}: wrong ENCRYPTION_KEY, or the value was altered.`);
    }
}

/**
 * Prepare a value for storage: trim it (the schema's old `trim: true`), leave
 * empty and missing values alone so `required` still rejects them, keep a value
 * that is already valid ciphertext for this field, and encrypt anything else.
 *
 * @function encryptForStorage
 * @param {*} value - Incoming value
 * @param {string} context - `<Model>.<field>`
 * @returns {*} Ciphertext, or the empty/missing value unchanged
 */
function encryptForStorage(value, context) {
    if (value === null || value === undefined) {
        return value;
    }
    const trimmed = String(value).trim();
    if (trimmed === '') {
        return trimmed;
    }
    if (isEncrypted(trimmed)) {
        try {
            decrypt(trimmed, context);
            return trimmed;
        } catch {
            // Looks like ciphertext but is not ours for this field: encrypt it
            // as ordinary text, so it is stored and read back verbatim.
        }
    }
    return encrypt(trimmed, context);
}

/**
 * Find a reference to an encrypted field in a query filter or sort, including
 * inside `$or`/`$and`/`$nor`.
 *
 * @function findEncryptedFieldReference
 * @param {*} spec - A filter or sort object
 * @param {string[]} fields - Encrypted field names
 * @returns {string|null} The offending field, or null
 */
function findEncryptedFieldReference(spec, fields) {
    if (!spec || typeof spec !== 'object') {
        return null;
    }
    if (Array.isArray(spec)) {
        for (const item of spec) {
            const found = findEncryptedFieldReference(item, fields);
            if (found) return found;
        }
        return null;
    }
    for (const key of Object.keys(spec)) {
        if (fields.includes(key)) {
            return key;
        }
        if (key === '$or' || key === '$and' || key === '$nor') {
            const found = findEncryptedFieldReference(spec[key], fields);
            if (found) return found;
        }
    }
    return null;
}

/**
 * Decrypt the encrypted fields of plain objects in place (lean query results).
 *
 * @function decryptPlainDocs
 * @param {Object|Object[]|null} result - A lean query result
 * @param {string[]} fields - Encrypted field names
 * @param {string} modelName - Model the documents belong to
 */
function decryptPlainDocs(result, fields, modelName) {
    if (!result) {
        return;
    }
    const docs = Array.isArray(result) ? result : [result];
    for (const doc of docs) {
        if (!doc || typeof doc !== 'object') continue;
        for (const field of fields) {
            if (isEncrypted(doc[field])) {
                doc[field] = decrypt(doc[field], `${modelName}.${field}`);
            }
        }
    }
}

const READ_QUERIES = ['find', 'findOne', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace'];
const FILTERED_QUERIES = [
    ...READ_QUERIES, 'countDocuments', 'updateOne', 'updateMany', 'replaceOne',
    'deleteOne', 'deleteMany', 'distinct'
];

/**
 * Mongoose plugin that stores the named top-level String fields encrypted.
 *
 * @function encryptedFieldsPlugin
 * @param {mongoose.Schema} schema - Schema to protect
 * @param {Object} options
 * @param {string} options.modelName - Model name, used in the authenticated data
 * @param {string[]} options.fields - Top-level String paths to encrypt
 * @throws {Error} At schema definition when ENCRYPTION_KEY is missing or
 *                 invalid, so a misconfigured server fails at boot rather than
 *                 on the first request
 *
 * @example
 * userSchema.plugin(encryptedFieldsPlugin, { modelName: 'User', fields: ['first_name', 'last_name'] });
 */
function encryptedFieldsPlugin(schema, { modelName, fields }) {
    loadKey();

    for (const field of fields) {
        const path = schema.path(field);
        if (!path || path.instance !== 'String') {
            throw new Error(`encryptedFieldsPlugin: ${modelName}.${field} is not a String path.`);
        }
        const context = `${modelName}.${field}`;
        path.set(value => encryptForStorage(value, context));
        path.get(value => decrypt(value, context));
    }

    // Path getters must run when documents are serialized. `virtuals: false`
    // keeps `getters: true` from also adding the `id` virtual to every response.
    for (const option of ['toJSON', 'toObject']) {
        schema.set(option, { ...(schema.get(option) || {}), getters: true, virtuals: false });
    }

    schema.pre(FILTERED_QUERIES, function refuseEncryptedFilterOrSort() {
        const inFilter = findEncryptedFieldReference(this.getFilter(), fields);
        const inSort = findEncryptedFieldReference(this.getOptions().sort, fields);
        const field = inFilter || inSort;
        if (field) {
            throw new Error(
                `${modelName}.${field} is stored encrypted, so the database cannot ` +
                `${inFilter ? 'filter' : 'sort'} on it. Do it in memory after the query.`
            );
        }
    });

    schema.post(READ_QUERIES, function decryptLeanResults(result) {
        if (!this.mongooseOptions().lean) {
            return;
        }
        // findOneAndUpdate with includeResultMetadata wraps the document.
        const docs = result && result.value !== undefined && result.ok !== undefined ? result.value : result;
        decryptPlainDocs(docs, fields, modelName);
    });
}

/**
 * Compare two people by last name, then first name, case-insensitively. Names
 * are ciphertext in the database, so every name-ordered list sorts in memory.
 *
 * @function compareByName
 * @param {{first_name?: string, last_name?: string}} a
 * @param {{first_name?: string, last_name?: string}} b
 * @returns {number} Negative, zero or positive, for Array.prototype.sort
 */
function compareByName(a, b) {
    const options = { sensitivity: 'base' };
    return (a.last_name || '').localeCompare(b.last_name || '', undefined, options)
        || (a.first_name || '').localeCompare(b.first_name || '', undefined, options);
}

module.exports = {
    PREFIX,
    loadKey,
    isEncrypted,
    encrypt,
    decrypt,
    encryptForStorage,
    encryptedFieldsPlugin,
    compareByName
};

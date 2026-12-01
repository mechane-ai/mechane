/** A text with no control character, which a terminal prints as it reads, such as a name a person chose. */
export const PRINTABLE_PATTERN = /^\P{Cc}*$/u;

/**
 * The longest text a record's field holds, in UTF-16 code units: SQLite's 2 MB limit on a Durable Object's row. No
 * stored text exceeds it, since a text's UTF-16 length never exceeds its UTF-8 bytes. Only a request bounds a text
 * below it, so a later deployment may raise a request's limit without breaking an older reader.
 */
export const RECORD_TEXT_MAX_CHARS = 2_000_000;

/** The version of a random UUID, the only kind of id a caller makes for a record. */
export const RANDOM_UUID_VERSION = 4;

/** A complete object ID from a SHA-1 or SHA-256 Git repository. */
export const GIT_OBJECT_ID_PATTERN = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;

/** A SHA-256 digest as lowercase hex. */
export const SHA256_PATTERN = /^[0-9a-f]{64}$/;

/** A content digest with its explicit SHA-256 algorithm, as used by OCI images. */
export const SHA256_DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

/** Base-ten nonnegative integer with no sign or redundant leading zeroes. */
export const UNSIGNED_INTEGER_PATTERN = /^(?:0|[1-9][0-9]*)$/u;

/** UTC accounting days use four-digit years in `YYYY-MM-DD` form. */
export const UTC_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** The prefixes that name a boolean field, which its wire key drops: `isSelfGrading` travels as `self_grading`. */
export const BOOLEAN_PREFIXES = ['is', 'has', 'can', 'should', 'was', 'needs'] as const;

/**
 * The wire keys of a page's fields that `wireKey` cannot derive. A page's `hasMore` travels as `has_more`, the name
 * list pages use elsewhere, where the derivation would drop its prefix and write `more`.
 */
export const PAGE_RENAMES = { hasMore: 'has_more' } as const;

/** The bytes of a kibibyte, the unit a size of 1,024 bytes or more is counted in, such as `50 * BYTES_PER_KIBIBYTE`. */
export const BYTES_PER_KIBIBYTE = 1024;

/** The bytes of a mebibyte, 1,024 kibibytes. */
export const BYTES_PER_MEBIBYTE = BYTES_PER_KIBIBYTE * BYTES_PER_KIBIBYTE;

/** Public Managed Agents sessions use the upstream sesn_ identifier form. */
export const MANAGED_SESSION_ID_PATTERN = /^sesn_[A-Za-z0-9_-]{1,128}$/u;

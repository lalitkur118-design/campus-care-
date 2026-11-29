/** True for a unique-index violation. MongoDB reports code 11000; FerretDB's SQLite handler (used in tests) reports the constraint text instead. */
export const isDuplicateKey = error => Boolean(error) && (error.code === 11000 || /E11000|UNIQUE constraint failed/i.test(String(error.message || '')));

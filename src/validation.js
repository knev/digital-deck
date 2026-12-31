// Thrown for input a person can correct; the server answers it with "400 Bad Request".
export class ValidationError extends Error {}

export const invalid = (what) => { throw new ValidationError(what); };

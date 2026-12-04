/** A conditional field write; comparison and application share one authoritative commit. */
export type ExpectedChange<T> = { expected: T; value: T };

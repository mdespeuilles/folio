/** Also thrown for ids that belong to another team: callers must answer 404. */
export class NotFoundError extends Error {
  constructor() { super('not_found') }
}
/** Data that does not fit its field: callers answer 422. */
export class InvalidError extends Error {
  constructor() { super('invalid_input') }
}
export class ConflictError extends Error {}

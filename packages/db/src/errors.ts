/** Also thrown for ids that belong to another team: callers must answer 404. */
export class NotFoundError extends Error {
  constructor() { super('not_found') }
}
export class ConflictError extends Error {}
